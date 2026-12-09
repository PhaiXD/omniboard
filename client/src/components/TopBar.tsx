import {
  Crosshair,
  Eraser,
  FileText,
  FolderOpen,
  Grid3x3,
  Infinity as InfinityIcon,
  KeyRound,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
} from 'lucide-react'
import type {
  AISettings,
  HealthStatus,
  WorkspaceDocument,
} from '../types/protocol'

interface TopBarProps {
  health: HealthStatus | null
  aiSettings: AISettings
  hasActiveKey: boolean
  activeDoc: WorkspaceDocument
  isGridMode: boolean
  sidebarOpen: boolean
  onOpenLibrary: () => void
  onToggleGrid: () => void
  onToggleSidebar: () => void
  onFocusAI: () => void
  onClearAI: () => void
  onOpenApiKey: () => void
  hasAIShapes: boolean
}

export function TopBar({
  health,
  aiSettings,
  hasActiveKey,
  activeDoc,
  isGridMode,
  sidebarOpen,
  onOpenLibrary,
  onToggleGrid,
  onToggleSidebar,
  onFocusAI,
  onClearAI,
  onOpenApiKey,
  hasAIShapes,
}: TopBarProps) {
  const isOpenAI = aiSettings.provider === 'openai'
  const providerName = isOpenAI ? 'OpenAI' : 'Gemini'
  const activeModel = isOpenAI
    ? aiSettings.openaiModel || health?.providers?.openai?.defaultModel || 'gpt-4o-mini'
    : aiSettings.geminiModel || health?.providers?.gemini?.defaultModel || health?.model || 'gemini-3-flash-preview'
  const hasCustomKey = isOpenAI
    ? Boolean(aiSettings.openaiApiKey.trim())
    : Boolean(aiSettings.geminiApiKey.trim())

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">
            OmniBoard
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex max-w-[210px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50/50"
          title="Open Files & Folders Library"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
          <span className="truncate">{activeDoc.title}</span>
          <span className="hidden items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200 md:inline-flex">
            {activeDoc.format === 'paper' ? (
              <>
                <FileText className="h-2.5 w-2.5 text-sky-600" />
                Paper
              </>
            ) : (
              <>
                <InfinityIcon className="h-2.5 w-2.5 text-indigo-600" />
                Board
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenApiKey}
          className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition lg:flex ${
            hasActiveKey
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
          }`}
          title={
            hasActiveKey
              ? `${providerName} Ready (${activeModel}) — ${hasCustomKey ? 'Custom browser key' : 'Server .env key'}. Click to change.`
              : 'Click to set your Gemini or OpenAI API key'
          }
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              hasActiveKey ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          {hasActiveKey
            ? `${providerName} · ${activeModel}`
            : health === null
              ? 'Connecting...'
              : `Demo · Set ${providerName} Key`}
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleGrid}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            isGridMode
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
          title="Toggle graph-paper grid background"
        >
          <Grid3x3 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Grid</span>
        </button>

        <button
          type="button"
          onClick={onOpenApiKey}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700"
          title="Configure Gemini or OpenAI API key"
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">API Key</span>
        </button>

        <button
          type="button"
          onClick={onFocusAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          title="Zoom camera to the latest AI drawings"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Focus AI</span>
        </button>

        <button
          type="button"
          onClick={onClearAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
          title="Remove only AI-generated drawings (keeps your work)"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Clear AI</span>
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200"
          title={sidebarOpen ? 'Hide AI Tutor panel' : 'Show AI Tutor panel'}
        >
          {sidebarOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
          <span className="hidden md:inline">
            {sidebarOpen ? 'Hide Tutor' : 'Show Tutor'}
          </span>
        </button>
      </div>
    </header>
  )
}
