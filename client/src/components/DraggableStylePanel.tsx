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

interface StylePanelState {
  open: boolean
  pos: { x: number; y: number } | null
}

function loadStylePanelState(): StylePanelState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { open: true, pos: null }
    const parsed = JSON.parse(raw) as Partial<StylePanelState>
    const open = typeof parsed.open === 'boolean' ? parsed.open : true
    const pos =
      parsed.pos &&
      typeof parsed.pos.x === 'number' &&
      typeof parsed.pos.y === 'number'
        ? { x: parsed.pos.x, y: parsed.pos.y }
        : null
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

  const setPos = useCallback((nextPos: { x: number; y: number } | null) => {
    setPanelState((prev) => ({ ...prev, pos: nextPos }))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(panelState))
    } catch {
      // ignore storage quota errors
    }
  }, [panelState])

  const clampPos = useCallback(
    (x: number, y: number, panelW: number, panelH: number) => {
      const layoutEl = wrapperRef.current?.closest(
        '.tlui-layout'
      ) as HTMLElement | null
      if (!layoutEl) return { x, y }
      const rect = layoutEl.getBoundingClientRect()
      const maxX = Math.max(EDGE_MARGIN, rect.width - panelW - EDGE_MARGIN)
      const maxY = Math.max(EDGE_MARGIN, rect.height - panelH - EDGE_MARGIN)
      return {
        x: Math.min(maxX, Math.max(EDGE_MARGIN, x)),
        y: Math.min(maxY, Math.max(EDGE_MARGIN, y)),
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
        const clamped = clampPos(
          prev.pos.x,
          prev.pos.y,
          panelRect.width,
          panelRect.height
        )
        if (clamped.x === prev.pos.x && clamped.y === prev.pos.y) return prev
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
  }, [pos, open, clampPos])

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
          const nextPos = clampPos(startLeft + dx, startTop + dy, panelW, panelH)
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
    [clampPos]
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
          ? { position: 'absolute', left: pos.x, top: pos.y, zIndex: 300 }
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
