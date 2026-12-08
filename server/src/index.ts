import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import {
  askGeminiTutor,
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
} from './gemini.js'
import { TutorRequestSchema } from './schema.js'

const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../.env'),
]
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath })
  }
}

const app = express()
const port = Number(process.env.PORT || 3001)

app.use(cors())
app.use(express.json({ limit: '15mb' }))

app.get('/api/health', (_req, res) => {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  res.json({
    ok: true,
    hasApiKey: Boolean(apiKey && apiKey !== 'your_gemini_api_key_here'),
    model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  })
})

app.post('/api/tutor', async (req, res) => {
  const parsed = TutorRequestSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid request payload',
      details: parsed.error.flatten(),
    })
    return
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured in .env',
      code: 'MISSING_API_KEY',
    })
    return
  }

  try {
    const result = await askGeminiTutor(parsed.data)
    res.json(result)
  } catch (err) {
    if (err instanceof GeminiApiError) {
      console.error(`[POST /api/tutor] ${err.code} (${err.status}):`, err.message)
      res.status(err.status).json({
        error: err.message,
        code: err.code,
      })
      return
    }
    const message = err instanceof Error ? err.message : 'Unknown Gemini API error'
    console.error('[POST /api/tutor] Error:', message)
    res.status(500).json({
      error: message,
      code: 'AI_ERROR',
    })
  }
})

app.listen(port, () => {
  const hasKey = Boolean(
    process.env.GEMINI_API_KEY?.trim() &&
      process.env.GEMINI_API_KEY?.trim() !== 'your_gemini_api_key_here'
  )
  console.log(
    `[OmniBoard Server] Listening on http://localhost:${port} (Gemini configured: ${hasKey})`
  )
})
