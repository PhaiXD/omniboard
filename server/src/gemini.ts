import { GoogleGenAI, type Content, type Part } from '@google/genai'
import {
  formatBoardSummary,
  formatSearchResultsForModel,
  parseAndValidateTutorJson,
  ProviderApiError,
  salvageReplyFromMalformedJson,
} from './parser.js'
import { buildSystemPrompt } from './prompt.js'
import type { TutorRequest, TutorResponse } from './schema.js'
import { searchInternet } from './search.js'

export const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview'
export const DEFAULT_FALLBACK_MODELS = [
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
]

export { ProviderApiError as GeminiApiError }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function parseGeminiError(err: unknown): {
  status: number
  code: string
  message: string
  retryable: boolean
} {
  const rawMessage = err instanceof Error ? err.message : String(err)
  let status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 500
  let apiStatus = ''
  let cleanMessage = rawMessage

  const jsonStart = rawMessage.indexOf('{')
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart))
      const inner = parsed?.error ?? parsed
      if (typeof inner?.code === 'number') status = inner.code
      if (typeof inner?.status === 'string') apiStatus = inner.status
      if (typeof inner?.message === 'string') cleanMessage = inner.message
    } catch {
      // keep rawMessage if JSON extraction fails
    }
  }

  const upper = `${apiStatus} ${cleanMessage}`.toUpperCase()
  const isInvalidKey =
    status === 401 ||
    status === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID')
  const isUnavailable =
    status === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED')
  const isRateLimit =
    status === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')
  const isNotFound = status === 404 || upper.includes('NOT_FOUND')
  const isServerErr = status >= 500 && status < 600

  const retryable = !isInvalidKey && (isUnavailable || isRateLimit || isNotFound || isServerErr)

  let code = 'AI_ERROR'
  if (isInvalidKey) code = 'INVALID_API_KEY'
  else if (isUnavailable) code = 'MODEL_UNAVAILABLE'
  else if (isRateLimit) code = 'RATE_LIMITED'
  else if (isNotFound) code = 'MODEL_NOT_FOUND'

  return { status, code, message: cleanMessage, retryable }
}

function getModelCandidates(overrideModel?: string): string[] {
  const primary =
    overrideModel?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_GEMINI_MODEL
  const envFallbacks = process.env.GEMINI_FALLBACK_MODELS
    ? process.env.GEMINI_FALLBACK_MODELS.split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : DEFAULT_FALLBACK_MODELS

  return [...new Set([primary, ...envFallbacks])]
}

async function callGeminiWithFallback(
  ai: GoogleGenAI,
  models: string[],
  contents: Content[],
  systemInstruction: string,
  allowSearch: boolean
): Promise<TutorResponse> {
  let lastParsedError: ReturnType<typeof parseGeminiError> | null = null
  let lastMalformedRawText: string | null = null

  for (let idx = 0; idx < models.length; idx++) {
    const candidate = models[idx]
    const maxAttempts = idx === 0 ? 2 : 1

    const config = {
      systemInstruction,
      responseMimeType: 'application/json',
      temperature: 0.3,
      maxOutputTokens: 2500,
      ...(candidate === 'gemini-3-flash-preview'
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {}),
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: candidate,
          contents,
          config,
        })

        const rawText = response.text?.trim() || ''
        const valid = parseAndValidateTutorJson(rawText, candidate, allowSearch)
        if (valid) {
          return valid
        }

        lastMalformedRawText = rawText
        lastParsedError = {
          status: 502,
          code: 'MALFORMED_RESPONSE',
          message: `Model ${candidate} returned malformed or degenerate output.`,
          retryable: true,
        }
        console.warn(
          `[OmniBoard] Gemini ${candidate} returned malformed/degenerate JSON (attempt ${attempt}/${maxAttempts}), retrying/falling back...`
        )
        if (idx === 0 && attempt < maxAttempts) {
          await sleep(500)
          continue
        }
        break
      } catch (err) {
        lastParsedError = parseGeminiError(err)
        if (!lastParsedError.retryable) {
          throw new ProviderApiError(
            lastParsedError.message,
            lastParsedError.status,
            lastParsedError.code
          )
        }

        const isTransientPrimary =
          idx === 0 &&
          attempt < maxAttempts &&
          (lastParsedError.code === 'MODEL_UNAVAILABLE' ||
            lastParsedError.status === 503)

        if (isTransientPrimary) {
          console.warn(
            `[OmniBoard] Gemini ${candidate} busy (${lastParsedError.code}), retrying once in 800ms...`
          )
          await sleep(800)
          continue
        }

        const nextModel = models[idx + 1]
        if (nextModel) {
          console.warn(
            `[OmniBoard] Gemini ${candidate} unavailable (${lastParsedError.code}), trying ${nextModel}...`
          )
        }
      }
    }
  }

  if (lastMalformedRawText) {
    const salvaged = salvageReplyFromMalformedJson(lastMalformedRawText)
    if (salvaged) {
      return {
        reply: salvaged,
        actions: [],
      }
    }
    throw new ProviderApiError(
      'The AI returned a malformed response. Please try again.',
      502,
      'MALFORMED_RESPONSE'
    )
  }

  const errInfo = lastParsedError ?? {
    status: 503,
    code: 'MODEL_UNAVAILABLE',
    message:
      'All configured Gemini models are currently unavailable. Please try again shortly.',
  }
  throw new ProviderApiError(
    `Gemini models (${models.join(', ')}) are temporarily unavailable: ${errInfo.message}`,
    errInfo.status === 404 ? 503 : errInfo.status,
    errInfo.code
  )
}

export async function verifyGeminiKey(
  apiKey: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = apiKey.trim()
  if (!trimmed) {
    return { ok: false, error: 'Gemini API key is empty.' }
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(trimmed)}`,
      { signal: AbortSignal.timeout(7000) }
    )
    if (res.ok) {
      return { ok: true }
    }
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string }
    }
    return {
      ok: false,
      error: data?.error?.message || `Gemini returned HTTP ${res.status}`,
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error verifying Gemini key',
    }
  }
}

export async function askGeminiTutor(
  input: TutorRequest,
  overrides?: { apiKey?: string; model?: string }
): Promise<TutorResponse> {
  const apiKey = overrides?.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new ProviderApiError('MISSING_API_KEY', 503, 'MISSING_API_KEY')
  }

  const models = getModelCandidates(overrides?.model || input.model)
  const ai = new GoogleGenAI({ apiKey })

  const historyContents: Content[] = input.history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.text }],
  }))

  const board = input.board
  const userParts: Part[] = []
  if (board?.imageBase64) {
    userParts.push({
      inlineData: {
        mimeType: board.mimeType || 'image/png',
        data: board.imageBase64,
      },
    })
  }

  userParts.push({
    text: `${formatBoardSummary(board)}

STUDENT MESSAGE:
${input.message}`,
  })

  const contents: Content[] = [
    ...historyContents,
    {
      role: 'user',
      parts: userParts,
    },
  ]

  const allowSearch = input.webSearch !== false
  const preferChat = Boolean(board?.preferChatExplanation)
  const firstPass = await callGeminiWithFallback(
    ai,
    models,
    contents,
    buildSystemPrompt(input.mode, allowSearch, preferChat),
    allowSearch
  )

  if (!firstPass.searchQuery) {
    return firstPass
  }

  const query = firstPass.searchQuery
  const sources = await searchInternet(query)
  console.log(`[OmniBoard] Web search for "${query}" -> ${sources.length} sources`)

  const secondPassContents: Content[] = [
    ...contents,
    {
      role: 'model',
      parts: [{ text: JSON.stringify({ searchQuery: query, reply: '', actions: [] }) }],
    },
    {
      role: 'user',
      parts: [{ text: formatSearchResultsForModel(query, sources) }],
    },
  ]

  const finalResult = await callGeminiWithFallback(
    ai,
    models,
    secondPassContents,
    buildSystemPrompt(input.mode, false, preferChat),
    false
  )

  return {
    ...finalResult,
    searchQuery: query,
    sources,
  }
}
