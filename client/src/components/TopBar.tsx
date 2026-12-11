import {
  Cloud,
  Crosshair,
  Eraser,
  FileText,
  FolderOpen,
  Grid3x3,
  Infinity as InfinityIcon,
  KeyRound,
  Loader2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Sun,
} from 'lucide-react'
import type {
  AISettings,
  AppTheme,
  HealthStatus,
  WorkspaceDocument,
} from '../types/protocol'

interface TopBarProps {
  health: HealthStatus | null
  aiSettings: AISettings
  hasActiveKey: boolean
  activeDoc: WorkspaceDocument
  theme: AppTheme
  isGridMode: boolean
  sidebarOpen: boolean
  onOpenLibrary: () => void
  onToggleTheme: () => void
  onToggleGrid: () => void
  onToggleSidebar: () => void
  onFocusAI: () => void
  onClearAI: () => void
  onOpenApiKey: () => void
  hasAIShapes: boolean
  driveConnected?: boolean
  driveSyncing?: boolean
  driveUserEmail?: string
  onCloudSyncClick?: () => void
}

export function TopBar({
  health,
  aiSettings,
  hasActiveKey,
  activeDoc,
  theme,
  isGridMode,
  sidebarOpen,
  onOpenLibrary,
  onToggleTheme,
  onToggleGrid,
  onToggleSidebar,
  onFocusAI,
  onClearAI,
  onOpenApiKey,
  hasAIShapes,
  driveConnected = false,
  driveSyncing = false,
  driveUserEmail,
  onCloudSyncClick,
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
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            OmniBoard
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex max-w-[210px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/50"
          title="Open Files & Folders Library"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate">{activeDoc.title}</span>
          <span className="hidden items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200 md:inline-flex dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
            {activeDoc.format === 'paper' ? (
              <>
                <FileText className="h-2.5 w-2.5 text-sky-600 dark:text-sky-400" />
                Paper
              </>
            ) : (
              <>
                <InfinityIcon className="h-2.5 w-2.5 text-indigo-600 dark:text-indigo-400" />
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
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800 dark:hover:bg-emerald-900/60'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800 dark:hover:bg-amber-900/60'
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
          onClick={onToggleTheme}
          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleGrid}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            isGridMode
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
          }`}
          title="Toggle graph-paper grid background"
        >
          <Grid3x3 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Grid</span>
        </button>

        <button
          type="button"
          onClick={onOpenApiKey}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
          title="Configure Gemini or OpenAI API key & Web Search"
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">API Key</span>
        </button>

        {onCloudSyncClick && (
          <button
            type="button"
            onClick={onCloudSyncClick}
            disabled={driveSyncing}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 ${
              driveConnected
                ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60'
                : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/40 dark:hover:text-sky-300'
            }`}
            title={
              driveConnected
                ? `Synced with Google Drive (${driveUserEmail || 'Connected'}) — click to sync now`
                : 'Sign in to Google Drive to sync with cloud'
            }
          >
            {driveSyncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600 dark:text-sky-400" />
            ) : (
              <Cloud className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {driveSyncing
                ? 'Syncing...'
                : driveConnected
                  ? 'Sync'
                  : 'Cloud'}
            </span>
            {driveConnected && !driveSyncing && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onFocusAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          title="Zoom camera to the latest AI drawings"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Focus AI</span>
        </button>

        <button
          type="button"
          onClick={onClearAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
          title="Remove only AI-generated drawings (keeps your work)"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Clear AI</span>
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
