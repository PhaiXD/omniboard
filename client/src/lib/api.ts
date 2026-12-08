import type {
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

export async function sendTutorMessage(payload: {
  message: string
  mode?: TutorMode
  webSearch?: boolean
  history: Array<{ role: 'user' | 'assistant'; text: string }>
  board: BoardSnapshot
}): Promise<TutorResponse> {
  const res = await fetch('/api/tutor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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
