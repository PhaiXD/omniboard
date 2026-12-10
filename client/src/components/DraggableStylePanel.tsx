import { GripHorizontal, Palette, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DefaultColorStyle,
  DefaultStylePanel,
  DefaultStylePanelContent,
  getDefaultColorTheme,
  useIsDarkMode,
  useRelevantStyles,
  type TLUiStylePanelProps,
} from 'tldraw'

const STORAGE_KEY = 'omniboard_style_panel_v1'
const EDGE_MARGIN = 8
const SNAP_THRESHOLD = 18

interface StylePanelPos {
  alignX: 'left' | 'right'
  offsetX: number
  y: number
}

interface StylePanelState {
  open: boolean
  pos: StylePanelPos | null
}

function loadStylePanelState(): StylePanelState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { open: true, pos: null }
    const parsed = JSON.parse(raw) as {
      open?: unknown
      pos?: Record<string, unknown> | null
    }
    const open = typeof parsed.open === 'boolean' ? parsed.open : true
    const rawPos = parsed.pos
    let pos: StylePanelPos | null = null
    if (rawPos && typeof rawPos === 'object') {
      if (
        (rawPos.alignX === 'left' || rawPos.alignX === 'right') &&
        typeof rawPos.offsetX === 'number' &&
        typeof rawPos.y === 'number'
      ) {
        pos = {
          alignX: rawPos.alignX,
          offsetX: rawPos.offsetX,
          y: rawPos.y,
        }
      } else if (typeof rawPos.x === 'number' && typeof rawPos.y === 'number') {
        pos = {
          alignX: 'left',
          offsetX: rawPos.x,
          y: rawPos.y,
        }
      }
    }
    return { open, pos }
  } catch {
    return { open: true, pos: null }
  }
}

export function DraggableStylePanel(props: TLUiStylePanelProps) {
  if (props.isMobile) {
    return <DefaultStylePanel {...props} />
  }

  return <DesktopDraggableStylePanel {...props} />
}

function DesktopDraggableStylePanel(props: TLUiStylePanelProps) {
  const styles = useRelevantStyles()
  const isDarkMode = useIsDarkMode()
  const wrapperRef = useRef<HTMLDivElement>(null)

  const [panelState, setPanelState] = useState<StylePanelState>(() =>
    loadStylePanelState()
  )
  const [isDragging, setIsDragging] = useState(false)

  const { open, pos } = panelState

  const setOpen = useCallback((nextOpen: boolean) => {
    setPanelState((prev) => ({ ...prev, open: nextOpen }))
  }, [])

  const setPos = useCallback((nextPos: StylePanelPos | null) => {
    setPanelState((prev) => ({ ...prev, pos: nextPos }))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(panelState))
    } catch {
      // ignore storage quota errors
    }
  }, [panelState])

  const toAnchoredPos = useCallback(
    (
      rawLeft: number,
      rawTop: number,
      panelW: number,
      panelH: number
    ): StylePanelPos => {
      const layoutEl = wrapperRef.current?.closest(
        '.tlui-layout'
      ) as HTMLElement | null
      if (!layoutEl) {
        return {
          alignX: 'left',
          offsetX: Math.max(EDGE_MARGIN, rawLeft),
          y: Math.max(EDGE_MARGIN, rawTop),
        }
      }
      const rect = layoutEl.getBoundingClientRect()
      const maxLeft = Math.max(EDGE_MARGIN, rect.width - panelW - EDGE_MARGIN)
      const maxTop = Math.max(EDGE_MARGIN, rect.height - panelH - EDGE_MARGIN)
      const clampedLeft = Math.min(maxLeft, Math.max(EDGE_MARGIN, rawLeft))
      const y = Math.min(maxTop, Math.max(EDGE_MARGIN, rawTop))
      const distLeft = clampedLeft - EDGE_MARGIN
      const distRight = maxLeft - clampedLeft

      if (distRight <= SNAP_THRESHOLD) {
        return { alignX: 'right', offsetX: EDGE_MARGIN, y }
      }
      if (distLeft <= SNAP_THRESHOLD) {
        return { alignX: 'left', offsetX: EDGE_MARGIN, y }
      }
      if (distRight < distLeft) {
        return {
          alignX: 'right',
          offsetX: Math.max(EDGE_MARGIN, rect.width - panelW - clampedLeft),
          y,
        }
      }
      return { alignX: 'left', offsetX: clampedLeft, y }
    },
    []
  )

  const clampAnchoredPos = useCallback(
    (p: StylePanelPos, panelW: number, panelH: number): StylePanelPos => {
      const layoutEl = wrapperRef.current?.closest(
        '.tlui-layout'
      ) as HTMLElement | null
      if (!layoutEl) return p
      const rect = layoutEl.getBoundingClientRect()
      const maxOffsetX = Math.max(EDGE_MARGIN, rect.width - panelW - EDGE_MARGIN)
      const maxY = Math.max(EDGE_MARGIN, rect.height - panelH - EDGE_MARGIN)
      return {
        alignX: p.alignX,
        offsetX: Math.min(maxOffsetX, Math.max(EDGE_MARGIN, p.offsetX)),
        y: Math.min(maxY, Math.max(EDGE_MARGIN, p.y)),
      }
    },
    []
  )

  // Keep custom position clamped inside .tlui-layout on resize or open/close transitions
  useEffect(() => {
    if (!pos) return
    const wrapperEl = wrapperRef.current
    const layoutEl = wrapperEl?.closest('.tlui-layout') as HTMLElement | null
    if (!wrapperEl || !layoutEl) return

    const reclamp = () => {
      const panelRect = wrapperEl.getBoundingClientRect()
      if (panelRect.width === 0 || panelRect.height === 0) return
      setPanelState((prev) => {
        if (!prev.pos) return prev
        const clamped = clampAnchoredPos(
          prev.pos,
          panelRect.width,
          panelRect.height
        )
        if (
          clamped.alignX === prev.pos.alignX &&
          clamped.offsetX === prev.pos.offsetX &&
          clamped.y === prev.pos.y
        ) {
          return prev
        }
        return { ...prev, pos: clamped }
      })
    }

    const rafId = window.requestAnimationFrame(reclamp)
    const ro = new ResizeObserver(reclamp)
    ro.observe(layoutEl)
    window.addEventListener('resize', reclamp)
    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      window.removeEventListener('resize', reclamp)
    }
  }, [pos, open, clampAnchoredPos])

  const startDrag = useCallback(
    (e: React.PointerEvent, onClickWithoutDrag?: () => void) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.stopPropagation()

      const wrapperEl = wrapperRef.current
      const layoutEl = wrapperEl?.closest('.tlui-layout') as HTMLElement | null
      if (!wrapperEl || !layoutEl) return

      const panelRect = wrapperEl.getBoundingClientRect()
      const containerRect = layoutEl.getBoundingClientRect()
      const startLeft = panelRect.left - containerRect.left
      const startTop = panelRect.top - containerRect.top
      const panelW = panelRect.width
      const panelH = panelRect.height
      const startX = e.clientX
      const startY = e.clientY
      const pointerId = e.pointerId
      let moved = false

      const handleMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true
          setIsDragging(true)
        }
        if (moved) {
          const nextPos = toAnchoredPos(
            startLeft + dx,
            startTop + dy,
            panelW,
            panelH
          )
          setPanelState((prev) => ({ ...prev, pos: nextPos }))
        }
      }

      const handleEnd = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        window.removeEventListener('pointermove', handleMove)
        window.removeEventListener('pointerup', handleEnd)
        window.removeEventListener('pointercancel', handleEnd)
        setIsDragging(false)
        if (!moved && onClickWithoutDrag && ev.type === 'pointerup') {
          onClickWithoutDrag()
        }
      }

      window.addEventListener('pointermove', handleMove)
      window.addEventListener('pointerup', handleEnd)
      window.addEventListener('pointercancel', handleEnd)
    },
    [toAnchoredPos]
  )

  if (!styles) return null

  const colorStyle = styles.get(DefaultColorStyle)
  const colorTheme = getDefaultColorTheme({ isDarkMode })
  const activeColor =
    colorStyle?.type === 'shared'
      ? colorTheme[colorStyle.value].solid
      : colorTheme.black.solid

  return (
    <div
      ref={wrapperRef}
      style={
        pos
          ? pos.alignX === 'right'
            ? { position: 'absolute', right: pos.offsetX, top: pos.y, zIndex: 300 }
            : { position: 'absolute', left: pos.offsetX, top: pos.y, zIndex: 300 }
          : undefined
      }
      className={
        pos
          ? 'pointer-events-auto max-h-[calc(100%-16px)] [&_.tlui-style-panel__wrapper]:!m-0'
          : 'pointer-events-auto relative m-2 max-h-[calc(100%-16px)] [&_.tlui-style-panel__wrapper]:!m-0'
      }
    >
      {!open ? (
        <button
          type="button"
          onPointerDown={(e) => startDrag(e, () => setOpen(true))}
          onDoubleClick={() => setPos(null)}
          title="Click to open style bar · Drag to move · Double-click to reset"
          className={`flex touch-none select-none items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-md backdrop-blur transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <span
            className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/25"
            style={{ backgroundColor: activeColor }}
          />
          <Palette className="h-3.5 w-3.5" />
          <span>Style</span>
        </button>
      ) : (
        <DefaultStylePanel {...props}>
          <div
            onPointerDown={(e) => startDrag(e)}
            onDoubleClick={() => setPos(null)}
            title="Drag to move · Double-click to reset"
            className={`flex touch-none select-none items-center justify-between gap-1 border-b border-slate-200/80 px-2 py-1.5 dark:border-slate-700/80 ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/25"
                style={{ backgroundColor: activeColor }}
              />
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Style
              </span>
            </div>
            <button
              type="button"
              aria-label="Close style panel"
              title="Close style panel"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setOpen(false)}
              className="rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <DefaultStylePanelContent styles={styles} />
        </DefaultStylePanel>
      )}
    </div>
  )
}
