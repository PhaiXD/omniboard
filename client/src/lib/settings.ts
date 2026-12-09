import type { AISettings } from '../types/protocol'

const STORAGE_KEY = 'omniboard_ai_settings_v1'

export const GEMINI_MODEL_PRESETS = [
  'gemini-3-flash-preview',
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
]

export const OPENAI_MODEL_PRESETS = [
  'gpt-4o-mini',
  'gpt-4o',
  'gpt-4.1-mini',
  'gpt-4.1',
]

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-3-flash-preview',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  webSearch: true,
}

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_AI_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AISettings>
    return {
      provider: parsed.provider === 'openai' ? 'openai' : 'gemini',
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      geminiModel:
        typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
          ? parsed.geminiModel
          : DEFAULT_AI_SETTINGS.geminiModel,
      openaiApiKey: typeof parsed.openaiApiKey === 'string' ? parsed.openaiApiKey : '',
      openaiModel:
        typeof parsed.openaiModel === 'string' && parsed.openaiModel.trim()
          ? parsed.openaiModel
          : DEFAULT_AI_SETTINGS.openaiModel,
      webSearch: typeof parsed.webSearch === 'boolean' ? parsed.webSearch : true,
    }
  } catch {
    return { ...DEFAULT_AI_SETTINGS }
  }
}

export function saveAISettings(settings: AISettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // ignore storage quota / privacy mode errors
  }
}
