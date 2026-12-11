import {
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef } from 'react'
import { useEditor, useValue } from 'tldraw'
import { PAPER_PAGE_H, PAPER_PAGE_W, getPaperFrames } from '../lib/paperMode'

export interface SelectedRegionBox {
  x: number
  y: number
  w: number
  h: number
}

export interface Point2D {
  x: number
  y: number
}

export interface PaperPageControlsOverlayProps {
  enabled: boolean
  selectedRegion: SelectedRegionBox | null
  lassoPoints: Point2D[]
  selectedLassoPath: Point2D[] | null
  importingLabel?: string | null
  onInsertPageAfter: (pageNumber: number) => void
  onDeletePage: (pageNumber: number) => void
  onMovePage: (pageNumber: number, direction: 'up' | 'down') => void
  onAddPageAtEnd: () => void
  onImportFileAtEnd: (file: File) => void
  onClearRegion: () => void
}

interface ProjectedPageBar {
  id: string
  pageNumber: number
  left: number
  top: number
  bottom: number
  width: number
}

interface ProjectedOverlayState {
  pages: ProjectedPageBar[]
  totalPages: number
  lastPage: ProjectedPageBar | null
  showBottomBar: boolean
  regionRect: { left: number; top: number; width: number; height: number } | null
  projectedLassoPts: Point2D[]
  projectedSelectedLasso: Point2D[] | null
  lassoClosePos: Point2D | null
}

function toSvgPoints(pts: Point2D[]): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
}

export function PaperPageControlsOverlay({
  enabled,
  selectedRegion,
  lassoPoints,
  selectedLassoPath,
  importingLabel,
  onInsertPageAfter,
  onDeletePage,
  onMovePage,
  onAddPageAtEnd,
  onImportFileAtEnd,
  onClearRegion,
}: PaperPageControlsOverlayProps) {
  const editor = useEditor()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const {
    pages,
    totalPages,
    lastPage,
    showBottomBar,
    regionRect,
    projectedLassoPts,
    projectedSelectedLasso,
    lassoClosePos,
  } = useValue<ProjectedOverlayState>(
    'omniboard-paper-and-region-overlay',
    () => {
      editor.getCamera()
      const vpBounds = editor.getViewportScreenBounds()

      const allProjectedPages: ProjectedPageBar[] = enabled
        ? getPaperFrames(editor).map((frame, idx) => {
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
        : []

      const visiblePages = allProjectedPages.filter(
        (p) => p.bottom >= -60 && p.top <= vpBounds.h + 60
      )
      const tailPage =
        allProjectedPages.length > 0
          ? allProjectedPages[allProjectedPages.length - 1]
          : null
      const bottomBarVisible = Boolean(
        tailPage &&
          tailPage.bottom <= vpBounds.h + 120 &&
          tailPage.bottom >= -120
      )

      let projectedRegion: ProjectedOverlayState['regionRect'] = null
      if (selectedRegion && !selectedLassoPath) {
        const tl = editor.pageToViewport({
          x: selectedRegion.x,
          y: selectedRegion.y,
        })
        const br = editor.pageToViewport({
          x: selectedRegion.x + selectedRegion.w,
          y: selectedRegion.y + selectedRegion.h,
        })
        projectedRegion = {
          left: Math.min(tl.x, br.x),
          top: Math.min(tl.y, br.y),
          width: Math.max(8, Math.abs(br.x - tl.x)),
          height: Math.max(8, Math.abs(br.y - tl.y)),
        }
      }

      const projectedLasso =
        lassoPoints.length > 0
          ? lassoPoints.map((pt) => {
              const v = editor.pageToViewport(pt)
              return { x: v.x, y: v.y }
            })
          : []

      let projectedClosed: Point2D[] | null = null
      let closeBtn: Point2D | null = null
      if (selectedLassoPath && selectedLassoPath.length >= 3) {
        projectedClosed = selectedLassoPath.map((pt) => {
          const v = editor.pageToViewport(pt)
          return { x: v.x, y: v.y }
        })
        const maxX = Math.max(...projectedClosed.map((p) => p.x))
        const minY = Math.min(...projectedClosed.map((p) => p.y))
        closeBtn = { x: maxX, y: minY }
      }

      return {
        pages: visiblePages,
        totalPages: allProjectedPages.length,
        lastPage: tailPage,
        showBottomBar: bottomBarVisible,
        regionRect: projectedRegion,
        projectedLassoPts: projectedLasso,
        projectedSelectedLasso: projectedClosed,
        lassoClosePos: closeBtn,
      }
    },
    [editor, enabled, selectedRegion, lassoPoints, selectedLassoPath]
  )

  const hasAnyOverlay =
    (enabled && totalPages > 0) ||
    Boolean(regionRect) ||
    projectedLassoPts.length > 0 ||
    Boolean(projectedSelectedLasso)

  if (!hasAnyOverlay) return null

  const barWidth = lastPage ? Math.min(794, Math.max(240, lastPage.width)) : 0
  const barLeft = lastPage ? lastPage.left + (lastPage.width - barWidth) / 2 : 0

  return (
    <div
      data-paper-ui="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ zIndex: 120 }}
    >
      {/* GoodNotes-style Freehand Lasso SVG Layer */}
      {(projectedLassoPts.length > 1 || projectedSelectedLasso) && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {projectedLassoPts.length > 1 && (
            <polygon
              points={toSvgPoints(projectedLassoPts)}
              fill="rgba(99, 102, 241, 0.14)"
              stroke="#4f46e5"
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeLinejoin="round"
            />
          )}
          {projectedSelectedLasso && (
            <polygon
              points={toSvgPoints(projectedSelectedLasso)}
              fill="rgba(99, 102, 241, 0.12)"
              stroke="#4f46e5"
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeLinejoin="round"
            />
          )}
        </svg>
      )}

      {projectedSelectedLasso && lassoClosePos && (
        <button
          type="button"
          data-paper-ui="true"
          style={{
            left: `${lassoClosePos.x - 10}px`,
            top: `${Math.max(6, lassoClosePos.y - 10)}px`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClearRegion}
          className="pointer-events-auto absolute flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700"
          title="Clear lasso selection"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {/* Rectangular Marquee Region Highlight Fallback */}
      {regionRect && (
        <div
          data-paper-ui="true"
          style={{
            left: `${regionRect.left}px`,
            top: `${regionRect.top}px`,
            width: `${regionRect.width}px`,
            height: `${regionRect.height}px`,
          }}
          className="pointer-events-none absolute rounded-lg border-2 border-dashed border-indigo-500 bg-indigo-500/10 shadow-xs"
        >
          <button
            type="button"
            data-paper-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClearRegion}
            className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700"
            title="Clear selected area"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {enabled &&
        pages.map((page) => (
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
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-slate-600 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-900/95 dark:text-slate-300 dark:ring-slate-700/80">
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
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/95 text-slate-600 shadow-2xs ring-1 ring-slate-200/90 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-slate-900/95 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
                    title="Move page up"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    data-paper-ui="true"
                    disabled={page.pageNumber === totalPages}
                    onClick={() => onMovePage(page.pageNumber, 'down')}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/95 text-slate-600 shadow-2xs ring-1 ring-slate-200/90 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-slate-900/95 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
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
                className="inline-flex h-6 items-center gap-1 rounded-md bg-white/95 px-2 text-[11px] font-medium text-slate-600 shadow-2xs ring-1 ring-slate-200/90 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-900/95 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-indigo-950/70 dark:hover:text-indigo-300"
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
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/95 text-slate-500 shadow-2xs ring-1 ring-slate-200/90 transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200 dark:bg-slate-900/95 dark:text-slate-400 dark:ring-slate-700 dark:hover:bg-rose-950/70 dark:hover:text-rose-400 dark:hover:ring-rose-800"
                  title={`Delete Page ${page.pageNumber}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        ))}

      {/* Canva-style bottom "+ Add page" + "Import file" bar centered below the last page */}
      {enabled && lastPage && showBottomBar && (
        <div
          data-paper-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${barLeft}px`,
            top: `${lastPage.bottom + 18}px`,
            width: `${barWidth}px`,
          }}
          className="pointer-events-auto absolute flex items-center gap-2 select-none"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,image/*,.txt,.md"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) onImportFileAtEnd(file)
            }}
          />

          <button
            type="button"
            data-paper-ui="true"
            onClick={onAddPageAtEnd}
            className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300/90 bg-white text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-400 hover:bg-indigo-50/90 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/80 dark:hover:text-indigo-300"
            title="Add a new paper page below"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>+ Add page</span>
          </button>

          <button
            type="button"
            data-paper-ui="true"
            disabled={Boolean(importingLabel)}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-400 hover:bg-indigo-50/90 hover:text-indigo-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/80 dark:hover:text-indigo-300"
            title="Import a PDF, image, or text file as new paper pages"
          >
            {importingLabel ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{importingLabel || 'Import file'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
