import { GripHorizontal, Palette, Pencil, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DefaultColorStyle,
  DefaultStylePanel,
  DefaultStylePanelContent,
  getDefaultColorTheme,
  useEditor,
  useIsDarkMode,
  useRelevantStyles,
  type TLDefaultColorStyle,
  type TLUiStylePanelProps,
} from 'tldraw'
import {
  customColorIdToHex,
  hexToCustomColorId,
  loadCustomColors,
  normalizeHex,
  registerCustomColorInPalette,
  saveCustomColors,
} from '../lib/customColors'

const STORAGE_KEY = 'omniboard_style_panel_v1'
const EDGE_MARGIN = 8
const SNAP_THRESHOLD = 24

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
  const styles = useRelevantStyles()

  if (props.isMobile) {
    if (!styles) return null
    return (
      <DefaultStylePanel {...props}>
        <DefaultStylePanelContent styles={styles} />
        <CustomColorsSection
          activeColorId={
            styles.get(DefaultColorStyle)?.type === 'shared'
              ? (styles.get(DefaultColorStyle) as { type: 'shared'; value: string })
                  .value
              : undefined
          }
          show={styles.get(DefaultColorStyle) !== undefined}
        />
      </DefaultStylePanel>
    )
  }

  return <DesktopDraggableStylePanel {...props} />
}

function CustomColorsSection({
  activeColorId,
  show,
}: {
  activeColorId?: string
  show: boolean
}) {
  const editor = useEditor()
  const [customColors, setCustomColors] = useState<string[]>(() =>
    loadCustomColors()
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [draftHex, setDraftHex] = useState('#ec4899')
  const [hexInput, setHexInput] = useState('#ec4899')

  useEffect(() => {
    saveCustomColors(customColors)
    for (const hex of customColors) {
      registerCustomColorInPalette(hexToCustomColorId(hex), hex)
    }
  }, [customColors])

  const applyCustomHex = useCallback(
    (hex: string) => {
      const colorId = hexToCustomColorId(hex)
      registerCustomColorInPalette(colorId, hex)
      editor.markHistoryStoppingPoint('set custom color')
      editor.setStyleForSelectedShapes(
        DefaultColorStyle,
        colorId as TLDefaultColorStyle
      )
      editor.setStyleForNextShapes(
        DefaultColorStyle,
        colorId as TLDefaultColorStyle
      )
    },
    [editor]
  )

  const handleAddColor = useCallback(() => {
    const norm = normalizeHex(hexInput) || normalizeHex(draftHex)
    if (!norm) return
    setCustomColors((prev) => (prev.includes(norm) ? prev : [...prev, norm]))
    setDraftHex(norm)
    setHexInput(norm)
    setPickerOpen(false)
    applyCustomHex(norm)
  }, [applyCustomHex, draftHex, hexInput])

  const handleRemoveColor = useCallback((hex: string) => {
    setCustomColors((prev) => prev.filter((c) => c !== hex))
  }, [])

  if (!show) return null

  return (
    <div
      className="border-b border-slate-200/80 px-2 py-1.5 dark:border-slate-700/80"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          Custom
        </span>
        <div className="flex items-center gap-0.5">
          {customColors.length > 0 && (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              title={editMode ? 'Done removing colors' : 'Remove custom colors'}
              className={`rounded p-0.5 transition-colors ${
                editMode
                  ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/70 dark:text-rose-300'
                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            title="Add custom color"
            aria-label="Add custom color"
            className={`rounded p-0.5 transition-colors ${
              pickerOpen
                ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {customColors.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5 py-0.5">
          {customColors.map((hex) => {
            const cid = hexToCustomColorId(hex)
            const isActive = activeColorId === cid
            return (
              <div key={hex} className="relative flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => applyCustomHex(hex)}
                  title={hex.toUpperCase()}
                  className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                    isActive
                      ? 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900'
                      : 'ring-1 ring-black/20 dark:ring-white/25'
                  }`}
                  style={{ backgroundColor: hex }}
                />
                {editMode && (
                  <button
                    type="button"
                    aria-label={`Remove ${hex}`}
                    onClick={() => handleRemoveColor(hex)}
                    className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-600 text-white shadow hover:bg-rose-700"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {pickerOpen && (
        <div className="mt-1.5 space-y-1.5 rounded-lg border border-slate-200/90 bg-slate-50/90 p-1.5 dark:border-slate-700 dark:bg-slate-800/80">
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={draftHex}
              onChange={(e) => {
                setDraftHex(e.target.value)
                setHexInput(e.target.value)
              }}
              aria-label="Pick custom color"
              className="h-6 w-7 shrink-0 cursor-pointer rounded border border-slate-300 bg-transparent p-0 dark:border-slate-600"
            />
            <input
              type="text"
              value={hexInput}
              onChange={(e) => {
                const v = e.target.value
                setHexInput(v)
                const norm = normalizeHex(v)
                if (norm) setDraftHex(norm)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddColor()
                }
              }}
              placeholder="#rrggbb"
              maxLength={7}
              className="w-full min-w-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={handleAddColor}
            className="w-full rounded-md bg-indigo-600 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
          >
            Add Color
          </button>
        </div>
      )}
    </div>
  )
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
  const colorTheme = getDefaultColorTheme({ isDarkMode }) as unknown as Record<
    string,
    { solid?: string }
  >
  const sharedColorId =
    colorStyle?.type === 'shared' ? String(colorStyle.value) : undefined
  const activeColor =
    (sharedColorId &&
      (colorTheme[sharedColorId]?.solid || customColorIdToHex(sharedColorId))) ||
    colorTheme.black?.solid ||
    '#1d1d1d'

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
          <CustomColorsSection
            activeColorId={sharedColorId}
            show={colorStyle !== undefined}
          />
        </DefaultStylePanel>
      )}
    </div>
  )
}
