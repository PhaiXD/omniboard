import type { Editor, TLDrawShape, TLHighlightShape, TLShape } from 'tldraw'

export const BRUSH_SIZE_STORAGE_KEY = 'omniboard_brush_size_v1'

export const STROKE_BASE_BY_SIZE: Record<string, number> = {
  s: 3,
  m: 4.5,
  l: 6,
  xl: 11,
}

export const MIN_BRUSH_PX = 1
export const MAX_BRUSH_PX = 32
export const STEP_BRUSH_PX = 0.5

let customBrushPx: number | null | undefined = undefined

function loadBrushSizeFromStorage(): number | null {
  try {
    const raw = localStorage.getItem(BRUSH_SIZE_STORAGE_KEY)
    if (!raw) return null
    const parsed = Number(raw)
    if (
      !Number.isFinite(parsed) ||
      parsed < MIN_BRUSH_PX ||
      parsed > MAX_BRUSH_PX
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function getCustomBrushSizePx(): number | null {
  if (customBrushPx === undefined) {
    customBrushPx = loadBrushSizeFromStorage()
  }
  return customBrushPx
}

export function setCustomBrushSizePx(px: number | null): void {
  if (px === null) {
    customBrushPx = null
    try {
      localStorage.removeItem(BRUSH_SIZE_STORAGE_KEY)
    } catch {
      // ignore storage errors
    }
    return
  }

  const clamped = Math.min(MAX_BRUSH_PX, Math.max(MIN_BRUSH_PX, px))
  const stepped = Math.round(clamped / STEP_BRUSH_PX) * STEP_BRUSH_PX
  customBrushPx = Number(stepped.toFixed(1))
  try {
    localStorage.setItem(BRUSH_SIZE_STORAGE_KEY, String(customBrushPx))
  } catch {
    // ignore storage errors
  }
}

export function computeScaleForBrushPx(
  sizeKey: string,
  targetPx: number
): number {
  const base = STROKE_BASE_BY_SIZE[sizeKey] ?? 4.5
  return Math.max(0.15, Math.min(12, Number((targetPx / base).toFixed(3))))
}

export function installBrushSizeHandler(editor: Editor): () => void {
  getCustomBrushSizePx()

  return editor.sideEffects.registerBeforeCreateHandler(
    'shape',
    (shape: TLShape) => {
      if (shape.type !== 'draw' && shape.type !== 'highlight') {
        return shape
      }
      if (
        shape.meta?.createdBy === 'omniboard-ai' ||
        shape.meta?.isPaperTemplate
      ) {
        return shape
      }
      const targetPx = getCustomBrushSizePx()
      if (targetPx === null) {
        return shape
      }
      const typedShape = shape as TLDrawShape | TLHighlightShape
      const scale = computeScaleForBrushPx(typedShape.props.size, targetPx)
      if (typedShape.props.scale === scale) {
        return shape
      }
      return {
        ...typedShape,
        props: {
          ...typedShape.props,
          scale,
        },
      }
    }
  )
}
