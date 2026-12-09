import type {
  AIProvider,
  BoardSnapshot,
  HealthStatus,
  TutorMode,
  TutorResponse,
} from '../types/protocol'

export class ApiError extends Error {
  code?: string
  status: number

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch('/api/health')
  if (!res.ok) {
    throw new ApiError('Failed to check backend health', res.status)
  }
  return res.json()
}

export async function verifyApiKey(payload: {
  provider: AIProvider
  apiKey?: string
}): Promise<{ ok: boolean; error?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (payload.apiKey?.trim()) {
    headers['x-ai-api-key'] = payload.apiKey.trim()
  }

  const res = await fetch('/api/verify-key', {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider: payload.provider }),
  })
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
  }
  return {
    ok: Boolean(res.ok && data.ok),
    error: data.error,
  }
}

export async function sendTutorMessage(payload: {
  message: string
  provider?: AIProvider
  model?: string
  apiKey?: string
  mode?: TutorMode
  webSearch?: boolean
  history: Array<{ role: 'user' | 'assistant'; text: string }>
  board: BoardSnapshot
}): Promise<TutorResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (payload.apiKey?.trim()) {
    headers['x-ai-api-key'] = payload.apiKey.trim()
  }

  const { apiKey: _omitted, ...body } = payload
  const res = await fetch('/api/tutor', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      data?.error || 'Request failed',
      res.status,
      data?.code
    )
  }

  return data as TutorResponse
}
