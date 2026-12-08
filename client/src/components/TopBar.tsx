import {
  Crosshair,
  Eraser,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
} from 'lucide-react'
import type { HealthStatus } from '../types/protocol'

interface TopBarProps {
  health: HealthStatus | null
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onFocusAI: () => void
  onClearAI: () => void
  hasAIShapes: boolean
}

export function TopBar({
  health,
  sidebarOpen,
  onToggleSidebar,
  onFocusAI,
  onClearAI,
  hasAIShapes,
}: TopBarProps) {
  const ready = health?.ok && health.hasApiKey

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">
            OmniBoard
          </span>
          <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-block">
            AI Whiteboard Tutor
          </span>
        </div>

        <div
          className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            ready
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
          }`}
          title={
            ready
              ? `Connected to ${health?.model}`
              : 'Add GEMINI_API_KEY in .env to enable live AI tutoring, or use Demo buttons in the sidebar.'
          }
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              ready ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          {ready
            ? `Gemini Ready (${health?.model})`
            : health === null
              ? 'Connecting...'
              : 'Demo Mode (Add GEMINI_API_KEY)'}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onFocusAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          title="Zoom camera to the latest AI drawings"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Focus AI</span>
        </button>

        <button
          type="button"
          onClick={onClearAI}
          disabled={!hasAIShapes}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
          title="Remove only AI-generated drawings (keeps your work)"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Clear AI Drawings</span>
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200"
          title={sidebarOpen ? 'Collapse AI Tutor panel' : 'Open AI Tutor panel'}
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
