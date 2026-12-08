import { GoogleGenAI, type Content, type Part } from '@google/genai'
import { buildSystemPrompt } from './prompt.js'
import {
  GEMINI_RESPONSE_SCHEMA,
  TutorResponseSchema,
  type TutorRequest,
  type TutorResponse,
} from './schema.js'

export async function askGeminiTutor(input: TutorRequest): Promise<TutorResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    throw new Error('MISSING_API_KEY')
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash'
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

  const response = await ai.models.generateContent({
    model,
    contents: [
      ...historyContents,
      {
        role: 'user',
        parts: userParts,
      },
    ],
    config: {
      systemInstruction: buildSystemPrompt(input.mode),
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RESPONSE_SCHEMA,
      temperature: 0.3,
    },
  })

  const rawText = response.text?.trim()
  if (!rawText) {
    return {
      reply: 'I had trouble generating a response for that. Could you try asking again?',
      actions: [],
    }
  }

  try {
    const parsedJson = JSON.parse(rawText)
    const validated = TutorResponseSchema.safeParse(parsedJson)
    if (validated.success) {
      return validated.data
    }
    return {
      reply:
        typeof parsedJson?.reply === 'string'
          ? parsedJson.reply
          : rawText,
      subject:
        typeof parsedJson?.subject === 'string'
          ? parsedJson.subject
          : undefined,
      actions: [],
    }
  } catch {
    return {
      reply: rawText,
      actions: [],
    }
  }
}
