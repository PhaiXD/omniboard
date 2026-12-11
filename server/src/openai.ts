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

export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini'
export const DEFAULT_OPENAI_FALLBACK_MODELS = ['gpt-4.1-mini', 'gpt-4o']

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | OpenAIContentPart[]
}

function getOpenAIBaseUrl(): string {
  const raw = process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1'
  return raw.replace(/\/+$/, '')
}

function getModelCandidates(overrideModel?: string): string[] {
  const primary =
    overrideModel?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    DEFAULT_OPENAI_MODEL
  const envFallbacks = process.env.OPENAI_FALLBACK_MODELS
    ? process.env.OPENAI_FALLBACK_MODELS.split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : DEFAULT_OPENAI_FALLBACK_MODELS

  return [...new Set([primary, ...envFallbacks])]
}

function classifyOpenAIError(
  status: number,
  message: string,
  apiCode?: string
): {
  status: number
  code: string
  message: string
  retryable: boolean
} {
  const upper = `${apiCode || ''} ${message}`.toUpperCase()
  const isInvalidKey =
    status === 401 ||
    upper.includes('INVALID_API_KEY') ||
    upper.includes('INCORRECT API KEY')
  const isRateLimit = status === 429 || upper.includes('RATE_LIMIT')
  const isNotFound = status === 404 || upper.includes('MODEL_NOT_FOUND')
  const isServerErr = status >= 500 && status < 600

  let code = 'AI_ERROR'
  if (isInvalidKey) code = 'INVALID_API_KEY'
  else if (isRateLimit) code = 'RATE_LIMITED'
  else if (isNotFound) code = 'MODEL_NOT_FOUND'
  else if (status === 503) code = 'MODEL_UNAVAILABLE'

  const retryable = !isInvalidKey && (isRateLimit || isNotFound || isServerErr)
  return { status, code, message, retryable }
}

async function callOpenAIWithFallback(
  apiKey: string,
  models: string[],
  messages: OpenAIMessage[],
  allowSearch: boolean
): Promise<TutorResponse> {
  const baseUrl = getOpenAIBaseUrl()
  let lastParsedError: ReturnType<typeof classifyOpenAIError> | null = null
  let lastMalformedRawText: string | null = null

  for (let idx = 0; idx < models.length; idx++) {
    const candidate = models[idx]
    const maxAttempts = idx === 0 ? 2 : 1

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: candidate,
            messages,
            response_format: { type: 'json_object' },
            temperature: 0.3,
            max_tokens: 2500,
          }),
          signal: AbortSignal.timeout(45000),
        })

        const data = (await res.json().catch(() => ({}))) as {
          choices?: Array<{ message?: { content?: string | null } }>
          error?: { message?: string; code?: string }
        }

        if (!res.ok) {
          const msg = data?.error?.message || `OpenAI returned HTTP ${res.status}`
          const errInfo = classifyOpenAIError(res.status, msg, data?.error?.code)
          lastParsedError = errInfo

          if (!errInfo.retryable) {
            throw new ProviderApiError(errInfo.message, errInfo.status, errInfo.code)
          }

          if (idx === 0 && attempt < maxAttempts && (res.status === 503 || res.status === 500)) {
            console.warn(`[OmniBoard] OpenAI ${candidate} busy (${errInfo.code}), retrying in 800ms...`)
            await sleep(800)
            continue
          }

          const nextModel = models[idx + 1]
          if (nextModel) {
            console.warn(`[OmniBoard] OpenAI ${candidate} unavailable (${errInfo.code}), trying ${nextModel}...`)
          }
          break
        }

        const rawText = data?.choices?.[0]?.message?.content?.trim() || ''
        const valid = parseAndValidateTutorJson(rawText, candidate, allowSearch)
        if (valid) {
          return valid
        }

        lastMalformedRawText = rawText
        lastParsedError = {
          status: 502,
          code: 'MALFORMED_RESPONSE',
          message: `OpenAI model ${candidate} returned malformed output.`,
          retryable: true,
        }
        if (idx === 0 && attempt < maxAttempts) {
          await sleep(500)
          continue
        }
        break
      } catch (err) {
        if (err instanceof ProviderApiError) throw err
        const msg = err instanceof Error ? err.message : String(err)
        lastParsedError = {
          status: 502,
          code: 'NETWORK_ERROR',
          message: msg,
          retryable: true,
        }
      }
    }
  }

  if (lastMalformedRawText) {
    const salvaged = salvageReplyFromMalformedJson(lastMalformedRawText)
    if (salvaged) {
      return { reply: salvaged, actions: [] }
    }
    throw new ProviderApiError(
      'OpenAI returned a malformed response. Please try again.',
      502,
      'MALFORMED_RESPONSE'
    )
  }

  const errInfo = lastParsedError ?? {
    status: 503,
    code: 'MODEL_UNAVAILABLE',
    message: 'OpenAI models are currently unavailable.',
  }
  throw new ProviderApiError(errInfo.message, errInfo.status, errInfo.code)
}

export async function verifyOpenAIKey(
  apiKey: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = apiKey.trim()
  if (!trimmed) {
    return { ok: false, error: 'OpenAI API key is empty.' }
  }

  try {
    const res = await fetch(`${getOpenAIBaseUrl()}/models`, {
      headers: { Authorization: `Bearer ${trimmed}` },
      signal: AbortSignal.timeout(7000),
    })
    if (res.ok) {
      return { ok: true }
    }
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string }
    }
    return {
      ok: false,
      error: data?.error?.message || `OpenAI returned HTTP ${res.status}`,
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error verifying OpenAI key',
    }
  }
}

export async function askOpenAITutor(
  input: TutorRequest,
  overrides?: { apiKey?: string; model?: string }
): Promise<TutorResponse> {
  const apiKey = overrides?.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_openai_api_key_here') {
    throw new ProviderApiError('MISSING_API_KEY', 503, 'MISSING_API_KEY')
  }

  const models = getModelCandidates(overrides?.model || input.model)
  const allowSearch = input.webSearch !== false

  const historyMsgs: OpenAIMessage[] = input.history.map((msg) => ({
    role: msg.role,
    content: msg.text,
  }))

  const board = input.board
  const userContent: OpenAIContentPart[] = []
  if (board?.imageBase64) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${board.mimeType || 'image/png'};base64,${board.imageBase64}`,
      },
    })
  }
  userContent.push({
    type: 'text',
    text: `${formatBoardSummary(board)}

STUDENT MESSAGE:
${input.message}`,
  })

  const firstPassMessages: OpenAIMessage[] = [
    {
      role: 'system',
      content: buildSystemPrompt(
        input.mode,
        allowSearch,
        Boolean(board?.preferChatExplanation)
      ),
    },
    ...historyMsgs,
    { role: 'user', content: userContent },
  ]

  const firstPass = await callOpenAIWithFallback(
    apiKey,
    models,
    firstPassMessages,
    allowSearch
  )

  if (!firstPass.searchQuery) {
    return firstPass
  }

  const query = firstPass.searchQuery
  const sources = await searchInternet(query)
  console.log(`[OmniBoard] Web search for "${query}" -> ${sources.length} sources`)

  const secondPassMessages: OpenAIMessage[] = [
    {
      role: 'system',
      content: buildSystemPrompt(
        input.mode,
        false,
        Boolean(board?.preferChatExplanation)
      ),
    },
    ...historyMsgs,
    { role: 'user', content: userContent },
    {
      role: 'assistant',
      content: JSON.stringify({ searchQuery: query, reply: '', actions: [] }),
    },
    {
      role: 'user',
      content: formatSearchResultsForModel(query, sources),
    },
  ]

  const finalResult = await callOpenAIWithFallback(
    apiKey,
    models,
    secondPassMessages,
    false
  )

  return {
    ...finalResult,
    searchQuery: query,
    sources,
  }
}
