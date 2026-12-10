import {
  CheckpointSchema,
  DrawActionSchema,
  type DrawAction,
  type TutorRequest,
  type TutorResponse,
} from './schema.js'
import type { SearchSource } from './search.js'

export class ProviderApiError extends Error {
  status: number
  code: string

  constructor(message: string, status = 500, code = 'AI_ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

export function hasDegenerationLoop(text: string): boolean {
  const cleaned = text.replace(/https?:\/\/\S+/g, '')
  if (/[a-z0-9]{45,}/i.test(cleaned)) {
    return true
  }
  if (/(.{12,80}?)\1{4,}/.test(cleaned)) {
    return true
  }
  return false
}

export function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim()
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
  }
  return trimmed
}

export function parseAndValidateTutorJson(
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

    const checkpointRes = parsedJson.checkpoint
      ? CheckpointSchema.safeParse(parsedJson.checkpoint)
      : null

    let validCheckpoint = undefined
    if (checkpointRes?.success) {
      const q = checkpointRes.data.question.trim()
      const opts = checkpointRes.data.options.filter((o) => o.label.trim().length > 0)
      if (q.length > 0 && opts.length >= 2) {
        validCheckpoint = {
          question: q,
          options: opts.map((o) => ({
            ...o,
            label: o.label.trim(),
            ...(o.feedback?.trim() ? { feedback: o.feedback.trim() } : {}),
          })),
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
      ...(validCheckpoint ? { checkpoint: validCheckpoint } : {}),
      modelUsed,
    }
  } catch {
    return null
  }
}

export function salvageReplyFromMalformedJson(rawText: string): string | null {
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

export function formatBoardSummary(board?: TutorRequest['board']): string {
  if (!board) {
    return 'BOARD SNAPSHOT: No board data provided.'
  }
  return `BOARD SNAPSHOT:
- Capture mode: ${board.captureMode}
- Captured shape count: ${board.shapeCount}
- Shape metadata (use exact \`id\` for highlight_shape / annotate_shape):
${JSON.stringify(board.shapes, null, 2)}`
}

export function formatSearchResultsForModel(
  query: string,
  sources: SearchSource[]
): string {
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
