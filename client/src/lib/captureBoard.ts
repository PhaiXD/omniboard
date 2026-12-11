import { Box, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import type {
  BoardSnapshot,
  CapturePreference,
  ShapeSummary,
} from '../types/protocol'
import {
  findContainingPaperFrame,
  getActiveViewportPaperFrame,
  getPaperFrames,
} from './paperMode'
import { hasClearBlankSpaceInFrame } from './pdfBlankSpace'

const MAX_AUTO_BOARD_SPAN = 2600
const MAX_IMAGE_DIM = 1280
const MAX_SHAPES_METADATA = 150

export interface CaptureRegion {
  x: number
  y: number
  w: number
  h: number
}

function boxesIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  )
}

function extractTextFromRichText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const record = node as Record<string, unknown>
  if (typeof record.text === 'string') {
    return record.text
  }
  if (Array.isArray(record.content)) {
    const joiner = record.type === 'doc' ? '\n' : ''
    return record.content.map(extractTextFromRichText).filter(Boolean).join(joiner)
  }
  return ''
}

function extractShapeText(shape: TLShape): string | undefined {
  const props = shape.props as Record<string, unknown>
  if (shape.type === 'interactive_widget' && typeof props.configJson === 'string') {
    try {
      const cfg = JSON.parse(props.configJson) as {
        widget?: string
        title?: string
      }
      return `[Interactive ${cfg.widget || 'widget'}] ${cfg.title || 'Widget'}`.slice(
        0,
        240
      )
    } catch {
      return '[Interactive Widget]'
    }
  }
  if (props.richText) {
    const text = extractTextFromRichText(props.richText).trim()
    if (text) return text.slice(0, 240)
  }
  if (typeof props.text === 'string' && props.text.trim()) {
    return props.text.trim().slice(0, 240)
  }
  return undefined
}

function resolveTargetShapes(
  editor: Editor,
  preference: CapturePreference,
  selectedRegion?: CaptureRegion | null
): {
  shapeIds: TLShapeId[]
  effectiveMode: string
  cropBounds?: Box
} {
  const allIds = [...editor.getCurrentPageShapeIds()].filter((id) => {
    const s = editor.getShape(id)
    return s && !s.meta?.isPaperTemplate
  })
  if (allIds.length === 0) {
    return {
      shapeIds: [],
      effectiveMode: selectedRegion ? 'selected area' : 'empty',
    }
  }

  const selectedIds = editor.getSelectedShapeIds().filter((id) => {
    const s = editor.getShape(id)
    return s && !s.meta?.isPaperTemplate
  })

  if (selectedIds.length > 0 && preference !== 'all' && preference !== 'viewport') {
    return {
      shapeIds: selectedIds,
      effectiveMode: preference === 'selection' ? 'selection' : 'auto (selection)',
    }
  }

  if (
    selectedRegion &&
    (preference === 'auto' || preference === 'selection')
  ) {
    const padded = new Box(
      selectedRegion.x - 12,
      selectedRegion.y - 12,
      selectedRegion.w + 24,
      selectedRegion.h + 24
    )
    const intersectingIds = allIds.filter((id) => {
      const b = editor.getShapePageBounds(id)
      return b ? boxesIntersect(b, padded) : false
    })
    return {
      shapeIds: intersectingIds,
      effectiveMode: 'selected area',
      cropBounds: padded,
    }
  }

  if (preference === 'selection') {
    if (selectedIds.length > 0) {
      return { shapeIds: selectedIds, effectiveMode: 'selection' }
    }
    return { shapeIds: allIds, effectiveMode: 'all (no selection)' }
  }

  if (preference === 'all') {
    return { shapeIds: allIds, effectiveMode: 'whole board' }
  }

  const getViewportIds = () => {
    const vp = editor.getViewportPageBounds()
    const inView = allIds.filter((id) => {
      const b = editor.getShapePageBounds(id)
      return b ? boxesIntersect(b, vp) : false
    })
    return inView
  }

  if (preference === 'viewport') {
    const inView = getViewportIds()
    return inView.length > 0
      ? { shapeIds: inView, effectiveMode: 'viewport' }
      : { shapeIds: allIds, effectiveMode: 'whole board' }
  }

  // Paper Mode (especially multi-page PDFs): focus on the active page or zoomed area
  if (getPaperFrames(editor).length > 0) {
    const activeFrame = getActiveViewportPaperFrame(editor)
    if (activeFrame) {
      const frameBox = new Box(
        activeFrame.x,
        activeFrame.y,
        activeFrame.props.w,
        activeFrame.props.h
      )
      const pageIds = allIds.filter((id) => {
        const b = editor.getShapePageBounds(id)
        return b ? boxesIntersect(b, frameBox) : false
      })
      if (pageIds.length > 0) {
        const vp = editor.getViewportPageBounds()
        const ix1 = Math.max(frameBox.x, vp.x)
        const iy1 = Math.max(frameBox.y, vp.y)
        const ix2 = Math.min(frameBox.x + frameBox.w, vp.x + vp.w)
        const iy2 = Math.min(frameBox.y + frameBox.h, vp.y + vp.h)
        const iw = ix2 - ix1
        const ih = iy2 - iy1

        if (iw >= 140 && ih >= 140 && iw * ih < frameBox.w * frameBox.h * 0.85) {
          const pad = 24
          const cx1 = Math.max(frameBox.x, ix1 - pad)
          const cy1 = Math.max(frameBox.y, iy1 - pad)
          const cx2 = Math.min(frameBox.x + frameBox.w, ix2 + pad)
          const cy2 = Math.min(frameBox.y + frameBox.h, iy2 + pad)
          return {
            shapeIds: pageIds,
            effectiveMode: 'auto (visible page area)',
            cropBounds: new Box(cx1, cy1, Math.max(10, cx2 - cx1), Math.max(10, cy2 - cy1)),
          }
        }

        return {
          shapeIds: pageIds,
          effectiveMode: 'auto (current page)',
          cropBounds: frameBox,
        }
      }
    }
  }

  const contentBoxes = allIds
    .map((id) => editor.getShapePageBounds(id))
    .filter((b): b is Box => Boolean(b))
  const contentBounds = combineBounds(contentBoxes)
  if (
    contentBounds &&
    contentBounds.w <= MAX_AUTO_BOARD_SPAN &&
    contentBounds.h <= MAX_AUTO_BOARD_SPAN
  ) {
    return { shapeIds: allIds, effectiveMode: 'auto (whole board)' }
  }

  const inView = getViewportIds()
  if (inView.length > 0) {
    return { shapeIds: inView, effectiveMode: 'auto (viewport)' }
  }

  return { shapeIds: allIds, effectiveMode: 'auto (whole board)' }
}

function combineBounds(boxes: Box[]): { w: number; h: number } | null {
  if (boxes.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of boxes) {
    if (b.x < minX) minX = b.x
    if (b.y < minY) minY = b.y
    if (b.x + b.w > maxX) maxX = b.x + b.w
    if (b.y + b.h > maxY) maxY = b.y + b.h
  }
  return { w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = () => reject(new Error('Failed to encode board image'))
    reader.readAsDataURL(blob)
  })
}

export function getCapturePreviewLabel(
  editor: Editor | null,
  preference: CapturePreference,
  selectedRegion?: CaptureRegion | null
): string {
  if (!editor) return 'Canvas loading...'
  const { shapeIds, effectiveMode, cropBounds } = resolveTargetShapes(
    editor,
    preference,
    selectedRegion
  )
  if (cropBounds) {
    return shapeIds.length > 0
      ? `selected area · ${shapeIds.length} ${shapeIds.length === 1 ? 'item' : 'items'}`
      : 'selected area'
  }
  if (shapeIds.length === 0) return 'Empty board'
  return `${effectiveMode} · ${shapeIds.length} ${shapeIds.length === 1 ? 'shape' : 'shapes'}`
}

export async function captureBoardForAI(
  editor: Editor,
  preference: CapturePreference,
  selectedRegion?: CaptureRegion | null
): Promise<BoardSnapshot> {
  const { shapeIds, effectiveMode, cropBounds } = resolveTargetShapes(
    editor,
    preference,
    selectedRegion
  )
  if (shapeIds.length === 0) {
    return {
      imageBase64: null,
      mimeType: 'image/png',
      captureMode: effectiveMode,
      shapeCount: 0,
      shapes: [],
    }
  }

  const boxes: Box[] = []
  const shapes: ShapeSummary[] = []

  for (const id of shapeIds.slice(0, MAX_SHAPES_METADATA)) {
    const shape = editor.getShape(id)
    const bounds = editor.getShapePageBounds(id)
    if (!shape || !bounds) continue
    // Keep locked PDF/image page backgrounds in the visual screenshot,
    // but exclude them from targetable object metadata so AI doesn't treat the whole page as 1 shape.
    if (shape.meta?.isImportedPage) continue
    boxes.push(bounds)
    shapes.push({
      id: shape.id,
      type: shape.type,
      text: extractShapeText(shape),
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      w: Math.round(bounds.w),
      h: Math.round(bounds.h),
      createdBy:
        typeof shape.meta?.createdBy === 'string'
          ? shape.meta.createdBy
          : undefined,
    })
  }

  const maxSpan = cropBounds
    ? Math.max(cropBounds.w, cropBounds.h)
    : (() => {
        const combined = combineBounds(boxes)
        return combined ? Math.max(combined.w, combined.h) : 800
      })()
  const scale = Math.min(1.5, Math.max(0.35, MAX_IMAGE_DIM / maxSpan))

  const exported = await editor.toImage(shapeIds, {
    ...(cropBounds ? { bounds: cropBounds } : {}),
    format: 'png',
    background: true,
    padding: cropBounds ? 12 : 32,
    pixelRatio: 1,
    scale,
  })

  const imageBase64 = await blobToBase64(exported.blob)

  let preferChatExplanation = false
  if (getPaperFrames(editor).length > 0) {
    const activeFrame = selectedRegion
      ? findContainingPaperFrame(editor, {
          x: selectedRegion.x + selectedRegion.w / 2,
          y: selectedRegion.y + selectedRegion.h / 2,
        }) || getActiveViewportPaperFrame(editor)
      : getActiveViewportPaperFrame(editor)

    if (activeFrame) {
      const hasSpace = await hasClearBlankSpaceInFrame(
        editor,
        activeFrame,
        selectedRegion ? [selectedRegion] : []
      )
      preferChatExplanation = !hasSpace
    }
  }

  return {
    imageBase64,
    mimeType: 'image/png',
    captureMode: effectiveMode,
    shapeCount: shapes.length,
    shapes,
    ...(preferChatExplanation ? { preferChatExplanation: true } : {}),
  }
}
