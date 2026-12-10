import { BookOpen, CheckCircle2, Compass, X } from 'lucide-react'

interface SelectionQuickBarProps {
  selectedCount: number
  hasRegionSelection: boolean
  isLoading: boolean
  onQuickAction: (prompt: string) => void
  onClearRegion?: () => void
}

export function SelectionQuickBar({
  selectedCount,
  hasRegionSelection,
  isLoading,
  onQuickAction,
  onClearRegion,
}: SelectionQuickBarProps) {
  if (selectedCount <= 0 && !hasRegionSelection) return null

  return (
    <div className="pointer-events-auto absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-indigo-200/90 bg-white/95 px-3 py-1.5 shadow-lg backdrop-blur-sm dark:border-indigo-800/80 dark:bg-slate-900/95">
      <span className="mr-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
        {selectedCount > 0 ? `${selectedCount} selected` : 'Area selected'}
      </span>

      <button
        type="button"
        disabled={isLoading}
        onClick={() =>
          onQuickAction(
            'Guide me step-by-step on what I selected on the board without spoiling the final answer yet.'
          )
        }
        className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
      >
        <Compass className="h-3.5 w-3.5" />
        Guide me
      </button>

      <button
        type="button"
        disabled={isLoading}
        onClick={() =>
          onQuickAction(
            'Explain clearly what I selected on the board and walk through how it works.'
          )
        }
        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <BookOpen className="h-3.5 w-3.5" />
        Explain this
      </button>

      <button
        type="button"
        disabled={isLoading}
        onClick={() =>
          onQuickAction(
            'Check my selected work on the board. Highlight any mistake and tell me what to fix.'
          )
        }
        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-800 dark:hover:bg-emerald-900/70"
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        Check my work
      </button>

      {hasRegionSelection && selectedCount === 0 && onClearRegion && (
        <button
          type="button"
          onClick={onClearRegion}
          className="ml-0.5 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          title="Clear area selection"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  )
}
