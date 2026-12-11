import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import { z } from 'zod'
import {
  askGeminiTutor,
  DEFAULT_GEMINI_MODEL,
  verifyGeminiKey,
} from './gemini.js'
import {
  askOpenAITutor,
  DEFAULT_OPENAI_MODEL,
  verifyOpenAIKey,
} from './openai.js'
import { ProviderApiError } from './parser.js'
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

function hasValidEnvKey(val: string | undefined, placeholder: string): boolean {
  const trimmed = val?.trim()
  return Boolean(trimmed && trimmed !== placeholder)
}

function getProviderEnvInfo() {
  const hasGemini = hasValidEnvKey(
    process.env.GEMINI_API_KEY,
    'your_gemini_api_key_here'
  )
  const hasOpenAI = hasValidEnvKey(
    process.env.OPENAI_API_KEY,
    'your_openai_api_key_here'
  )
  return {
    gemini: {
      hasEnvKey: hasGemini,
      defaultModel: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    },
    openai: {
      hasEnvKey: hasOpenAI,
      defaultModel: process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    },
  }
}

app.get('/api/health', (_req, res) => {
  const providers = getProviderEnvInfo()
  res.json({
    ok: true,
    hasApiKey: providers.gemini.hasEnvKey || providers.openai.hasEnvKey,
    model: providers.gemini.defaultModel,
    providers,
    googleDriveClientId: process.env.GOOGLE_CLIENT_ID?.trim() || undefined,
  })
})

const VerifyKeySchema = z.object({
  provider: z.enum(['gemini', 'openai']),
})

app.post('/api/verify-key', async (req, res) => {
  const parsed = VerifyKeySchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid provider' })
    return
  }

  const headerKey = req.header('x-ai-api-key')?.trim()
  const { provider } = parsed.data
  const envKey =
    provider === 'openai'
      ? hasValidEnvKey(process.env.OPENAI_API_KEY, 'your_openai_api_key_here')
        ? process.env.OPENAI_API_KEY!.trim()
        : ''
      : hasValidEnvKey(process.env.GEMINI_API_KEY, 'your_gemini_api_key_here')
        ? process.env.GEMINI_API_KEY!.trim()
        : ''

  const keyToTest = headerKey || envKey
  if (!keyToTest) {
    res.status(400).json({
      ok: false,
      error: `No ${provider === 'openai' ? 'OpenAI' : 'Gemini'} API key provided or found in .env.`,
    })
    return
  }

  const result =
    provider === 'openai'
      ? await verifyOpenAIKey(keyToTest)
      : await verifyGeminiKey(keyToTest)

  if (result.ok) {
    res.json({ ok: true })
    return
  }

  res.status(401).json({
    ok: false,
    error: result.error || 'Key verification failed',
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

  const provider = parsed.data.provider
  const headerKey = req.header('x-ai-api-key')?.trim()
  const envKey =
    provider === 'openai'
      ? hasValidEnvKey(process.env.OPENAI_API_KEY, 'your_openai_api_key_here')
        ? process.env.OPENAI_API_KEY!.trim()
        : ''
      : hasValidEnvKey(process.env.GEMINI_API_KEY, 'your_gemini_api_key_here')
        ? process.env.GEMINI_API_KEY!.trim()
        : ''

  const activeKey = headerKey || envKey
  if (!activeKey) {
    const label = provider === 'openai' ? 'OpenAI' : 'Gemini'
    res.status(503).json({
      error: `${label} API key is not configured. Click "API Key" in the top bar to enter it.`,
      code: 'MISSING_API_KEY',
    })
    return
  }

  try {
    const result =
      provider === 'openai'
        ? await askOpenAITutor(parsed.data, {
            apiKey: activeKey,
            model: parsed.data.model,
          })
        : await askGeminiTutor(parsed.data, {
            apiKey: activeKey,
            model: parsed.data.model,
          })
    res.json(result)
  } catch (err) {
    if (err instanceof ProviderApiError) {
      console.error(
        `[POST /api/tutor:${provider}] ${err.code} (${err.status}):`,
        err.message
      )
      res.status(err.status).json({
        error: err.message,
        code: err.code,
      })
      return
    }
    const message = err instanceof Error ? err.message : 'Unknown AI API error'
    console.error(`[POST /api/tutor:${provider}] Error:`, message)
    res.status(500).json({
      error: message,
      code: 'AI_ERROR',
    })
  }
})

// DirectAdmin / single-app production static serving
const staticCandidates = [
  path.resolve(process.cwd(), '../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(process.cwd(), 'public'),
]
const staticDir = staticCandidates.find((dir) =>
  fs.existsSync(path.join(dir, 'index.html'))
)
if (staticDir) {
  app.use(express.static(staticDir))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next()
      return
    }
    res.sendFile(path.join(staticDir, 'index.html'))
  })
}

app.listen(port, () => {
  const providers = getProviderEnvInfo()
  console.log(
    `[OmniBoard Server] Listening on http://localhost:${port} (Gemini .env: ${providers.gemini.hasEnvKey}, OpenAI .env: ${providers.openai.hasEnvKey}${staticDir ? `, serving UI from ${staticDir}` : ''})`
  )
})
