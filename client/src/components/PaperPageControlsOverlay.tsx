import { ChevronDown, ChevronUp, FilePlus2, Plus, Trash2 } from 'lucide-react'
import { useEditor, useValue } from 'tldraw'
import { PAPER_PAGE_H, PAPER_PAGE_W, getPaperFrames } from '../lib/paperMode'

export interface PaperPageControlsOverlayProps {
  enabled: boolean
  onInsertPageAfter: (pageNumber: number) => void
  onDeletePage: (pageNumber: number) => void
  onMovePage: (pageNumber: number, direction: 'up' | 'down') => void
  onAddPageAtEnd: () => void
}

interface ProjectedPageBar {
  id: string
  pageNumber: number
  left: number
  top: number
  bottom: number
  width: number
}

export function PaperPageControlsOverlay({
  enabled,
  onInsertPageAfter,
  onDeletePage,
  onMovePage,
  onAddPageAtEnd,
}: PaperPageControlsOverlayProps) {
  const editor = useEditor()

  const pages = useValue<ProjectedPageBar[]>(
    'omniboard-paper-page-bars',
    () => {
      if (!enabled) return []
      // Touch camera + viewport screen bounds so position stays reactive on pan/zoom/resize
      editor.getCamera()
      editor.getViewportScreenBounds()

      const frames = getPaperFrames(editor)
      return frames.map((frame, idx) => {
        const pageNumber =
          typeof frame.meta?.pageNumber === 'number'
            ? frame.meta.pageNumber
            : idx + 1
        const w = frame.props.w || PAPER_PAGE_W
        const h = frame.props.h || PAPER_PAGE_H
        const topLeft = editor.pageToViewport({ x: frame.x, y: frame.y })
        const bottomRight = editor.pageToViewport({
          x: frame.x + w,
          y: frame.y + h,
        })
        return {
          id: frame.id,
          pageNumber,
          left: topLeft.x,
          top: topLeft.y,
          bottom: bottomRight.y,
          width: Math.max(120, bottomRight.x - topLeft.x),
        }
      })
    },
    [editor, enabled]
  )

  if (!enabled || pages.length === 0) return null

  const totalPages = pages.length
  const lastPage = pages[pages.length - 1]
  const addButtonWidth = Math.min(794, Math.max(180, lastPage.width))
  const addButtonLeft = lastPage.left + (lastPage.width - addButtonWidth) / 2

  return (
    <div
      data-paper-ui="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ zIndex: 120 }}
    >
      {pages.map((page) => (
        <div
          key={page.id}
          data-paper-ui="true"
          style={{
            left: `${page.left}px`,
            top: `${page.top - 30}px`,
            width: `${page.width}px`,
          }}
          className="pointer-events-auto absolute flex h-7 items-center justify-between gap-2 px-0.5 select-none"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="inline-flex items-center gap-1.5 rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-slate-600 shadow-2xs ring-1 ring-slate-200/80 backdrop-blur-xs dark:bg-slate-900/85 dark:text-slate-300 dark:ring-slate-700/80">
            Page {page.pageNumber}
          </span>

          <div className="flex items-center gap-1">
            {totalPages > 1 && (
              <>
                <button
                  type="button"
                  data-paper-ui="true"
                  disabled={page.pageNumber === 1}
                  onClick={() => onMovePage(page.pageNumber, 'up')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-600 shadow-2xs ring-1 ring-slate-200/90 backdrop-blur-xs transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-slate-900/90 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
                  title="Move page up"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-paper-ui="true"
                  disabled={page.pageNumber === totalPages}
                  onClick={() => onMovePage(page.pageNumber, 'down')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-600 shadow-2xs ring-1 ring-slate-200/90 backdrop-blur-xs transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-slate-900/90 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
                  title="Move page down"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              data-paper-ui="true"
              onClick={() => onInsertPageAfter(page.pageNumber)}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-white/90 px-2 text-[11px] font-medium text-slate-600 shadow-2xs ring-1 ring-slate-200/90 backdrop-blur-xs transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-900/90 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
              title={`Add new page after Page ${page.pageNumber}`}
            >
              <Plus className="h-3 w-3" />
              <span className="hidden sm:inline">Add</span>
            </button>

            {totalPages > 1 && (
              <button
                type="button"
                data-paper-ui="true"
                onClick={() => onDeletePage(page.pageNumber)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-500 shadow-2xs ring-1 ring-slate-200/90 backdrop-blur-xs transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200 dark:bg-slate-900/90 dark:text-slate-400 dark:ring-slate-700 dark:hover:bg-rose-950/70 dark:hover:text-rose-400 dark:hover:ring-rose-800"
                title={`Delete Page ${page.pageNumber}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      ))}

      {/* Canva-style bottom "+ Add page" bar centered below the last page */}
      <button
        type="button"
        data-paper-ui="true"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onAddPageAtEnd}
        style={{
          left: `${addButtonLeft}px`,
          top: `${lastPage.bottom + 18}px`,
          width: `${addButtonWidth}px`,
        }}
        className="pointer-events-auto absolute flex h-9 items-center justify-center gap-2 rounded-xl border border-slate-300/90 bg-white/95 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur-xs transition hover:border-indigo-400 hover:bg-indigo-50/90 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/80 dark:hover:text-indigo-300"
        title="Add a new paper page below"
      >
        <FilePlus2 className="h-3.5 w-3.5" />
        <span>+ Add page</span>
      </button>
    </div>
  )
}
