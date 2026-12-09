import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { verifyApiKey } from '../lib/api'
import {
  GEMINI_MODEL_PRESETS,
  OPENAI_MODEL_PRESETS,
} from '../lib/settings'
import type { AIProvider, AISettings, HealthStatus } from '../types/protocol'

interface ApiKeyModalProps {
  open: boolean
  settings: AISettings
  health: HealthStatus | null
  onClose: () => void
  onSave: (next: AISettings) => void
}

export function ApiKeyModal({
  open,
  settings,
  health,
  onClose,
  onSave,
}: ApiKeyModalProps) {
  const [draft, setDraft] = useState<AISettings>(settings)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)

  useEffect(() => {
    if (open) {
      setDraft(settings)
      setShowKey(false)
      setTestResult(null)
    }
  }, [open, settings])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const provider = draft.provider
  const isGemini = provider === 'gemini'
  const activeKey = isGemini ? draft.geminiApiKey : draft.openaiApiKey
  const activeModel = isGemini ? draft.geminiModel : draft.openaiModel
  const presets = isGemini ? GEMINI_MODEL_PRESETS : OPENAI_MODEL_PRESETS
  const hasEnvFallback = isGemini
    ? Boolean(health?.providers?.gemini?.hasEnvKey ?? health?.hasApiKey)
    : Boolean(health?.providers?.openai?.hasEnvKey)

  const setProvider = (p: AIProvider) => {
    setDraft((prev) => ({ ...prev, provider: p }))
    setTestResult(null)
  }

  const setKey = (val: string) => {
    setDraft((prev) =>
      isGemini
        ? { ...prev, geminiApiKey: val }
        : { ...prev, openaiApiKey: val }
    )
    setTestResult(null)
  }

  const setModel = (val: string) => {
    setDraft((prev) =>
      isGemini
        ? { ...prev, geminiModel: val }
        : { ...prev, openaiModel: val }
    )
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await verifyApiKey({
        provider,
        apiKey: activeKey,
      })
      if (res.ok) {
        setTestResult({
          ok: true,
          message: `${isGemini ? 'Gemini' : 'OpenAI'} connection verified!`,
        })
      } else {
        setTestResult({
          ok: false,
          message: res.error || 'Invalid API key.',
        })
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection failed.',
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSave = () => {
    onSave({
      ...draft,
      geminiApiKey: draft.geminiApiKey.trim(),
      geminiModel: draft.geminiModel.trim() || GEMINI_MODEL_PRESETS[0],
      openaiApiKey: draft.openaiApiKey.trim(),
      openaiModel: draft.openaiModel.trim() || OPENAI_MODEL_PRESETS[0],
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                AI Provider &amp; API Key
              </h2>
              <p className="text-[11px] text-slate-500">
                Enter your key directly — no .env edits needed
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Provider Tabs */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Provider
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setProvider('gemini')}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  isGemini
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Google Gemini
              </button>
              <button
                type="button"
                onClick={() => setProvider('openai')}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  !isGemini
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                OpenAI
              </button>
            </div>
          </div>

          {/* API Key Field */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                {isGemini ? 'Gemini API Key' : 'OpenAI API Key'}
              </label>
              <span
                className={`text-[11px] font-medium ${
                  activeKey.trim()
                    ? 'text-indigo-600'
                    : hasEnvFallback
                      ? 'text-emerald-600'
                      : 'text-amber-600'
                }`}
              >
                {activeKey.trim()
                  ? 'Using custom browser key'
                  : hasEnvFallback
                    ? 'Using server .env key'
                    : 'Not configured'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={activeKey}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={
                    isGemini
                      ? hasEnvFallback
                        ? 'Leave blank to use .env key, or paste AIza...'
                        : 'Paste your Gemini API key (AIza...)'
                      : hasEnvFallback
                        ? 'Leave blank to use .env key, or paste sk-...'
                        : 'Paste your OpenAI API key (sk-...)'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  title={showKey ? 'Hide key' : 'Show key'}
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {activeKey.trim() && (
                <button
                  type="button"
                  onClick={() => setKey('')}
                  className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  title="Clear custom key"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Model Field + Presets */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Model
            </label>
            <input
              type="text"
              value={activeModel}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setModel(preset)}
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                    activeModel === preset
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Test Result */}
          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                testResult.ok
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                  : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-slate-400">
            Keys entered here are saved only in this browser&apos;s{' '}
            <code>localStorage</code> and sent only to your local OmniBoard
            server when making requests.
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3.5">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || (!activeKey.trim() && !hasEnvFallback)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Test Key
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
