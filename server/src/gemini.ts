import { GoogleGenAI, type Content, type Part } from '@google/genai'
import { buildSystemPrompt } from './prompt.js'
import {
  DrawActionSchema,
  type DrawAction,
  type TutorRequest,
  type TutorResponse,
} from './schema.js'
import { searchInternet, type SearchSource } from './search.js'

export const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview'
export const DEFAULT_FALLBACK_MODELS = [
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class GeminiApiError extends Error {
  status: number
  code: string

  constructor(message: string, status = 500, code = 'AI_ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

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
  const isUnavailable =
    status === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED')
  const isRateLimit =
    status === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')
  const isNotFound = status === 404 || upper.includes('NOT_FOUND')
  const isServerErr = status >= 500 && status < 600

  const retryable = isUnavailable || isRateLimit || isNotFound || isServerErr

  let code = 'AI_ERROR'
  if (isUnavailable) code = 'MODEL_UNAVAILABLE'
  else if (isRateLimit) code = 'RATE_LIMITED'
  else if (isNotFound) code = 'MODEL_NOT_FOUND'

  return { status, code, message: cleanMessage, retryable }
}

function getModelCandidates(): string[] {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL
  const envFallbacks = process.env.GEMINI_FALLBACK_MODELS
    ? process.env.GEMINI_FALLBACK_MODELS.split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : DEFAULT_FALLBACK_MODELS

  return [...new Set([primary, ...envFallbacks])]
}

function hasDegenerationLoop(text: string): boolean {
  const cleaned = text.replace(/https?:\/\/\S+/g, '')
  if (/[a-z0-9]{45,}/i.test(cleaned)) {
    return true
  }
  if (/(.{12,80}?)\1{4,}/.test(cleaned)) {
    return true
  }
  return false
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim()
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
  }
  return trimmed
}

function parseAndValidateTutorJson(
  rawText: string,
  modelUsed: string,
  allowSearch: boolean
): TutorResponse | null {
  const cleaned = stripJsonCodeFences(rawText)
  if (!cleaned || hasDegenerationLoop(cleaned)) {
    return null
  }

  try {
    const parsedJson = JSON.parse(cleaned)

    if (
      allowSearch &&
      typeof parsedJson?.searchQuery === 'string' &&
      parsedJson.searchQuery.trim()
    ) {
      return {
        reply: '',
        actions: [],
        searchQuery: parsedJson.searchQuery.trim(),
        modelUsed,
      }
    }

    if (
      typeof parsedJson?.reply !== 'string' ||
      !parsedJson.reply.trim() ||
      hasDegenerationLoop(parsedJson.reply)
    ) {
      return null
    }

    const validActions: DrawAction[] = []
    if (Array.isArray(parsedJson.actions)) {
      for (const item of parsedJson.actions) {
        const res = DrawActionSchema.safeParse(item)
        if (res.success) {
          validActions.push(res.data)
        }
      }
    }

    return {
      reply: parsedJson.reply.trim(),
      subject:
        typeof parsedJson.subject === 'string' && parsedJson.subject.trim()
          ? parsedJson.subject.trim()
          : undefined,
      actions: validActions,
      modelUsed,
    }
  } catch {
    return null
  }
}

function salvageReplyFromMalformedJson(rawText: string): string | null {
  const match = rawText.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/)
  if (!match) return null
  try {
    const decoded = JSON.parse(`"${match[1]}"`)
    if (typeof decoded === 'string' && decoded.trim() && !hasDegenerationLoop(decoded)) {
      return decoded
    }
  } catch {
    // ignore
  }
  return null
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
          `[OmniBoard] Model ${candidate} returned malformed/degenerate JSON (attempt ${attempt}/${maxAttempts}), retrying/falling back...`
        )
        if (idx === 0 && attempt < maxAttempts) {
          await sleep(500)
          continue
        }
        break
      } catch (err) {
        lastParsedError = parseGeminiError(err)
        if (!lastParsedError.retryable) {
          throw new GeminiApiError(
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
            `[OmniBoard] Model ${candidate} busy (${lastParsedError.code}), retrying once in 800ms...`
          )
          await sleep(800)
          continue
        }

        const nextModel = models[idx + 1]
        if (nextModel) {
          console.warn(
            `[OmniBoard] Model ${candidate} unavailable (${lastParsedError.code}), trying ${nextModel}...`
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
    throw new GeminiApiError(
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
  throw new GeminiApiError(
    `Gemini models (${models.join(', ')}) are temporarily unavailable: ${errInfo.message}`,
    errInfo.status === 404 ? 503 : errInfo.status,
    errInfo.code
  )
}

function formatSearchResultsForModel(query: string, sources: SearchSource[]): string {
  if (sources.length === 0) {
    return `WEB SEARCH RESULTS for "${query}":
No results were returned. Answer using your best knowledge and mention clearly if recent real-time verification could not be fetched.`
  }

  const formatted = sources
    .map(
      (s, idx) =>
        `[${idx + 1}] ${s.title}\nURL: ${s.url}\nSummary: ${s.snippet}`
    )
    .join('\n\n')

  return `WEB SEARCH RESULTS for "${query}":
${formatted}

Now respond with the final JSON object ("reply", "subject", "actions") grounding your facts in these search results. Do NOT include "searchQuery".`
}

export async function askGeminiTutor(input: TutorRequest): Promise<TutorResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    throw new GeminiApiError('MISSING_API_KEY', 503, 'MISSING_API_KEY')
  }

  const models = getModelCandidates()
  const ai = new GoogleGenAI({ apiKey })

  const historyContents: Content[] = input.history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.text }],
  }))

  const board = input.board
  const boardSummaryText = board
    ? `BOARD SNAPSHOT:
- Capture mode: ${board.captureMode}
- Captured shape count: ${board.shapeCount}
- Shape metadata (use exact \`id\` for highlight_shape / annotate_shape):
${JSON.stringify(board.shapes, null, 2)}`
    : 'BOARD SNAPSHOT: No board data provided.'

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
    text: `${boardSummaryText}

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
  const firstPass = await callGeminiWithFallback(
    ai,
    models,
    contents,
    buildSystemPrompt(input.mode, allowSearch),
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
    buildSystemPrompt(input.mode, false),
    false
  )

  return {
    ...finalResult,
    searchQuery: query,
    sources,
  }
}
