import {
  GripHorizontal,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DefaultColorStyle,
  DefaultSizeStyle,
  DefaultStylePanel,
  DefaultStylePanelContent,
  getDefaultColorTheme,
  useEditor,
  useIsDarkMode,
  useRelevantStyles,
  useValue,
  type TLDefaultColorStyle,
  type TLUiStylePanelProps,
} from 'tldraw'
import {
  MAX_BRUSH_PX,
  MIN_BRUSH_PX,
  STEP_BRUSH_PX,
  STROKE_BASE_BY_SIZE,
  computeScaleForBrushPx,
  getCustomBrushSizePx,
  setCustomBrushSizePx,
} from '../lib/brushSize'
import {
  customColorIdToHex,
  hexToCustomColorId,
  loadColorPalette,
  normalizeHex,
  registerCustomColorInPalette,
  resetColorPalette,
  resolveSwatchHex,
  saveColorPalette,
  type PaletteSwatch,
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

function resolveActiveHex(
  styles: NonNullable<ReturnType<typeof useRelevantStyles>>,
  isDarkMode: boolean
): { sharedColorId: string | undefined; activeColor: string } {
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
  return { sharedColorId, activeColor }
}

const SIZE_PRESET_TYPES = new Set(['text', 'note', 'geo', 'arrow', 'line'])

function useIsBrushContext(): {
  showBrushSlider: boolean
  hideSizePresets: boolean
} {
  const editor = useEditor()
  return useValue(
    'omniboard-brush-context',
    () => {
      const inBrushTool = editor.isInAny('draw', 'highlight')
      const inSizePresetTool = editor.isInAny(
        'text',
        'note',
        'geo',
        'arrow',
        'line'
      )
      const selected = editor.getSelectedShapes()
      const hasSelectedBrush = selected.some(
        (s) => s.type === 'draw' || s.type === 'highlight'
      )
      const hasSelectedSizePresetShape = selected.some((s) =>
        SIZE_PRESET_TYPES.has(s.type)
      )
      return {
        showBrushSlider: inBrushTool || hasSelectedBrush,
        hideSizePresets: !(inSizePresetTool || hasSelectedSizePresetShape),
      }
    },
    [editor]
  )
}

export function DraggableStylePanel(props: TLUiStylePanelProps) {
  const styles = useRelevantStyles()
  const isDarkMode = useIsDarkMode()
  const { showBrushSlider, hideSizePresets } = useIsBrushContext()

  if (props.isMobile) {
    if (!styles) return null
    const colorStyle = styles.get(DefaultColorStyle)
    const sizeStyle = styles.get(DefaultSizeStyle)
    const { sharedColorId, activeColor } = resolveActiveHex(styles, isDarkMode)
    const sharedSizeKey =
      sizeStyle?.type === 'shared' ? String(sizeStyle.value) : undefined

    return (
      <div
        className={`omniboard-style-panel ${hideSizePresets ? 'omniboard-hide-size-picker' : ''}`}
      >
        <DefaultStylePanel {...props}>
          <CustomizableColorPalette
            activeColorId={sharedColorId}
            isDarkMode={isDarkMode}
            show={colorStyle !== undefined}
          />
          <DefaultStylePanelContent styles={styles} />
          <BrushSizeSlider
            sizeKey={sharedSizeKey}
            show={sizeStyle !== undefined && showBrushSlider}
            activeColor={activeColor}
          />
        </DefaultStylePanel>
      </div>
    )
  }

  return <DesktopDraggableStylePanel {...props} />
}

function CustomizableColorPalette({
  activeColorId,
  isDarkMode,
  show,
}: {
  activeColorId?: string
  isDarkMode: boolean
  show: boolean
}) {
  const editor = useEditor()
  const [swatches, setSwatches] = useState<PaletteSwatch[]>(() =>
    loadColorPalette()
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [draftHex, setDraftHex] = useState('#ec4899')
  const [hexInput, setHexInput] = useState('#ec4899')

  useEffect(() => {
    saveColorPalette(swatches)
    for (const sw of swatches) {
      if (sw.hex) {
        registerCustomColorInPalette(sw.id, sw.hex)
      }
    }
  }, [swatches])

  const applyColorId = useCallback(
    (colorId: string, hex: string | null) => {
      if (hex) {
        registerCustomColorInPalette(colorId, hex)
      }
      editor.markHistoryStoppingPoint('set color')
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

  const handleSaveColor = useCallback(() => {
    const norm = normalizeHex(hexInput) || normalizeHex(draftHex)
    if (!norm) return
    const nextId = hexToCustomColorId(norm)
    registerCustomColorInPalette(nextId, norm)

    if (editingIndex !== null && swatches[editingIndex]) {
      setSwatches((prev) => {
        const copy = [...prev]
        copy[editingIndex] = { id: nextId, hex: norm }
        return copy
      })
    } else {
      setSwatches((prev) =>
        prev.some((s) => s.id === nextId)
          ? prev
          : [...prev, { id: nextId, hex: norm }]
      )
    }

    setDraftHex(norm)
    setHexInput(norm)
    setEditingIndex(null)
    setPickerOpen(false)
    applyColorId(nextId, norm)
  }, [applyColorId, draftHex, editingIndex, hexInput, swatches])

  const handleRemoveIndex = useCallback((idx: number) => {
    setSwatches((prev) => {
      if (prev.length <= 1) return prev
      return prev.filter((_, i) => i !== idx)
    })
    setEditingIndex((prev) => (prev === idx ? null : prev))
  }, [])

  const handleResetPalette = useCallback(() => {
    const fresh = resetColorPalette()
    setSwatches(fresh)
    setEditingIndex(null)
    setPickerOpen(false)
    setEditMode(false)
  }, [])

  if (!show) return null

  return (
    <div
      className="border-b border-slate-200/80 px-2 py-1.5 dark:border-slate-700/80"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          Colors
        </span>
        <div className="flex items-center gap-0.5">
          {editMode && (
            <button
              type="button"
              onClick={handleResetPalette}
              title="Reset to default colors"
              aria-label="Reset to default colors"
              className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v)
              setEditingIndex(null)
            }}
            title={
              editMode
                ? 'Done editing colors'
                : 'Customize or remove any color (including defaults)'
            }
            aria-label="Edit palette colors"
            className={`rounded p-0.5 transition-colors ${
              editMode
                ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Pencil className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingIndex(null)
              setPickerOpen((v) => !v)
            }}
            title="Add custom color"
            aria-label="Add custom color"
            className={`rounded p-0.5 transition-colors ${
              pickerOpen && editingIndex === null
                ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 py-0.5">
        {swatches.map((swatch, idx) => {
          const displayHex = resolveSwatchHex(swatch, isDarkMode)
          const isActive = activeColorId === swatch.id
          const isBeingEdited = editMode && editingIndex === idx
          return (
            <div
              key={`${swatch.id}-${idx}`}
              className="relative flex items-center justify-center"
            >
              <button
                type="button"
                onClick={() => {
                  if (editMode) {
                    setEditingIndex(idx)
                    setDraftHex(displayHex)
                    setHexInput(displayHex)
                    setPickerOpen(true)
                  } else {
                    applyColorId(swatch.id, swatch.hex)
                  }
                }}
                title={
                  editMode
                    ? `Customize ${swatch.hex ? swatch.hex.toUpperCase() : swatch.id}`
                    : swatch.hex
                      ? swatch.hex.toUpperCase()
                      : swatch.id
                }
                className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                  isBeingEdited
                    ? 'ring-2 ring-amber-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900'
                    : isActive
                      ? 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900'
                      : 'ring-1 ring-black/20 dark:ring-white/25'
                }`}
                style={{ backgroundColor: displayHex }}
              />
              {editMode && swatches.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${swatch.id}`}
                  onClick={() => handleRemoveIndex(idx)}
                  className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-600 text-white shadow hover:bg-rose-700"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>

      {pickerOpen && (
        <div className="mt-1.5 space-y-1.5 rounded-lg border border-slate-200/90 bg-slate-50/95 p-1.5 dark:border-slate-700 dark:bg-slate-800/90">
          {editingIndex !== null && (
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-500 dark:text-slate-300">
              <span>Edit swatch #{editingIndex + 1}</span>
              <button
                type="button"
                onClick={() => {
                  setEditingIndex(null)
                  setPickerOpen(false)
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={draftHex}
              onChange={(e) => {
                setDraftHex(e.target.value)
                setHexInput(e.target.value)
              }}
              aria-label="Pick color"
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
                  handleSaveColor()
                }
              }}
              placeholder="#rrggbb"
              maxLength={7}
              className="w-full min-w-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={handleSaveColor}
            className="w-full rounded-md bg-indigo-600 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
          >
            {editingIndex !== null ? 'Save Swatch' : 'Add Color'}
          </button>
        </div>
      )}
    </div>
  )
}

function BrushSizeSlider({
  sizeKey,
  show,
  activeColor,
}: {
  sizeKey?: string
  show: boolean
  activeColor: string
}) {
  const editor = useEditor()
  const effectiveSizeKey = sizeKey || 'm'
  const [brushPx, setBrushPx] = useState<number>(
    () =>
      getCustomBrushSizePx() ?? STROKE_BASE_BY_SIZE[effectiveSizeKey] ?? 4.5
  )

  const handleBrushChange = useCallback(
    (nextPx: number) => {
      setBrushPx(nextPx)
      setCustomBrushSizePx(nextPx)

      const selectedDraw = editor
        .getSelectedShapes()
        .filter((s) => s.type === 'draw' || s.type === 'highlight')
      if (selectedDraw.length > 0) {
        editor.updateShapes(
          selectedDraw.map((s) => ({
            id: s.id,
            type: s.type,
            props: {
              scale: computeScaleForBrushPx(
                (s.props as { size?: string }).size || 'm',
                nextPx
              ),
            },
          }))
        )
      }
    },
    [editor]
  )

  if (!show) return null

  const dotDiameter = Math.max(4, Math.min(20, brushPx))

  return (
    <div
      className="border-t border-slate-200/80 px-2.5 py-2 dark:border-slate-700/80"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          Brush
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className="inline-block shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/25"
            style={{
              width: `${dotDiameter}px`,
              height: `${dotDiameter}px`,
              backgroundColor: activeColor,
            }}
          />
          <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200">
            {brushPx} px
          </span>
        </div>
      </div>
      <input
        type="range"
        min={MIN_BRUSH_PX}
        max={MAX_BRUSH_PX}
        step={STEP_BRUSH_PX}
        value={brushPx}
        onChange={(e) => handleBrushChange(Number(e.target.value))}
        aria-label="Brush stroke width"
        className="h-1.5 w-full touch-none cursor-pointer accent-indigo-600"
      />
    </div>
  )
}

function DesktopDraggableStylePanel(props: TLUiStylePanelProps) {
  const styles = useRelevantStyles()
  const isDarkMode = useIsDarkMode()
  const { showBrushSlider, hideSizePresets } = useIsBrushContext()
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
  const sizeStyle = styles.get(DefaultSizeStyle)
  const { sharedColorId, activeColor } = resolveActiveHex(styles, isDarkMode)
  const sharedSizeKey =
    sizeStyle?.type === 'shared' ? String(sizeStyle.value) : undefined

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
          ? `omniboard-style-panel ${hideSizePresets ? 'omniboard-hide-size-picker' : ''} pointer-events-auto max-h-[calc(100%-16px)] [&_.tlui-style-panel__wrapper]:!m-0`
          : `omniboard-style-panel ${hideSizePresets ? 'omniboard-hide-size-picker' : ''} pointer-events-auto relative m-2 max-h-[calc(100%-16px)] [&_.tlui-style-panel__wrapper]:!m-0`
      }
    >
      {!open ? (
        <button
          type="button"
          onPointerDown={(e) => startDrag(e, () => setOpen(true))}
          onDoubleClick={() => setPos(null)}
          title="Click to open style bar · Drag to move · Double-click to reset"
          className={`flex touch-none select-none items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-md transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800 ${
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
          <CustomizableColorPalette
            activeColorId={sharedColorId}
            isDarkMode={isDarkMode}
            show={colorStyle !== undefined}
          />
          <DefaultStylePanelContent styles={styles} />
          <BrushSizeSlider
            sizeKey={sharedSizeKey}
            show={sizeStyle !== undefined && showBrushSlider}
            activeColor={activeColor}
          />
        </DefaultStylePanel>
      )}
    </div>
  )
}
