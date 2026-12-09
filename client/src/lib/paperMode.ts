import {
  createShapeId,
  type Editor,
  type TLFrameShape,
  type TLShape,
  type TLShapeId,
} from 'tldraw'
import type { PaperStyle } from '../types/protocol'
import { focusBounds } from './drawEngine'

export const PAPER_PAGE_W = 794
export const PAPER_PAGE_H = 1123
export const PAPER_PAGE_GAP = 56

export function getPaperPageOriginY(pageNumber: number): number {
  return (Math.max(1, pageNumber) - 1) * (PAPER_PAGE_H + PAPER_PAGE_GAP)
}

export function getPaperFrames(editor: Editor): TLFrameShape[] {
  const frames: TLFrameShape[] = []
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id)
    if (shape && shape.type === 'frame' && shape.meta?.isPaperPage) {
      frames.push(shape as TLFrameShape)
    }
  }
  return frames.sort((a, b) => a.y - b.y)
}

export function findContainingPaperFrame(
  editor: Editor,
  pt: { x: number; y: number },
  tolerance = 0
): TLFrameShape | null {
  const frames = getPaperFrames(editor)
  for (const frame of frames) {
    if (
      pt.x >= frame.x - tolerance &&
      pt.x <= frame.x + frame.props.w + tolerance &&
      pt.y >= frame.y - tolerance &&
      pt.y <= frame.y + frame.props.h + tolerance
    ) {
      return frame
    }
  }
  return null
}

export function isPointInsidePaper(
  editor: Editor,
  pt: { x: number; y: number }
): boolean {
  return Boolean(findContainingPaperFrame(editor, pt))
}

function buildPaperFrameAndLines(
  editor: Editor,
  pageNumber: number,
  paperStyle: PaperStyle
): TLFrameShape {
  const y0 = getPaperPageOriginY(pageNumber)
  const frameId = createShapeId()

  editor.createShape({
    id: frameId,
    type: 'frame',
    x: 0,
    y: y0,
    isLocked: true,
    meta: {
      isPaperTemplate: true,
      isPaperPage: true,
      pageNumber,
    },
    props: {
      w: PAPER_PAGE_W,
      h: PAPER_PAGE_H,
      name: `Page ${pageNumber}`,
      color: 'grey',
    },
  })

  const childTemplateIds: TLShapeId[] = []
  const step = 32

  if (paperStyle === 'ruled' || paperStyle === 'grid') {
    for (let y = 64; y <= PAPER_PAGE_H - 36; y += step) {
      const lineId = createShapeId()
      editor.createShape({
        id: lineId,
        type: 'arrow',
        parentId: frameId,
        x: 24,
        y,
        isLocked: true,
        opacity: 0.25,
        meta: {
          isPaperTemplate: true,
          pageNumber,
        },
        props: {
          color: 'light-blue',
          size: 's',
          dash: 'solid',
          start: { x: 0, y: 0 },
          end: { x: PAPER_PAGE_W - 48, y: 0 },
          arrowheadStart: 'none',
          arrowheadEnd: 'none',
        },
      })
      childTemplateIds.push(lineId)
    }
  }

  if (paperStyle === 'grid') {
    for (let x = 24; x <= PAPER_PAGE_W - 24; x += step) {
      const lineId = createShapeId()
      editor.createShape({
        id: lineId,
        type: 'arrow',
        parentId: frameId,
        x,
        y: 36,
        isLocked: true,
        opacity: 0.22,
        meta: {
          isPaperTemplate: true,
          pageNumber,
        },
        props: {
          color: 'light-blue',
          size: 's',
          dash: 'solid',
          start: { x: 0, y: 0 },
          end: { x: 0, y: PAPER_PAGE_H - 60 },
          arrowheadStart: 'none',
          arrowheadEnd: 'none',
        },
      })
      childTemplateIds.push(lineId)
    }
  }

  if (paperStyle === 'ruled') {
    const marginId = createShapeId()
    editor.createShape({
      id: marginId,
      type: 'arrow',
      parentId: frameId,
      x: 78,
      y: 28,
      isLocked: true,
      opacity: 0.3,
      meta: {
        isPaperTemplate: true,
        pageNumber,
      },
      props: {
        color: 'light-red',
        size: 's',
        dash: 'solid',
        start: { x: 0, y: 0 },
        end: { x: 0, y: PAPER_PAGE_H - 52 },
        arrowheadStart: 'none',
        arrowheadEnd: 'none',
      },
    })
    childTemplateIds.push(marginId)
  }

  if (childTemplateIds.length > 0) {
    editor.sendToBack(childTemplateIds)
  }

  return editor.getShape(frameId) as TLFrameShape
}

export function reparentShapesIntoPaperPages(
  editor: Editor,
  shapeIds: TLShapeId[]
): void {
  const frames = getPaperFrames(editor)
  if (frames.length === 0 || shapeIds.length === 0) return

  const frameIdSet = new Set<string>(frames.map((f) => f.id))
  const grouped = new Map<TLFrameShape['id'], TLShapeId[]>()

  for (const id of shapeIds) {
    const shape = editor.getShape(id)
    if (!shape) continue
    if (shape.meta?.isPaperTemplate || shape.meta?.isPaperPage) continue
    if (frameIdSet.has(shape.parentId)) continue

    const bounds = editor.getShapePageBounds(id)
    const cx = bounds ? bounds.x + bounds.w / 2 : shape.x
    const cy = bounds ? bounds.y + bounds.h / 2 : shape.y

    let target =
      findContainingPaperFrame(editor, { x: cx, y: cy }) ||
      findContainingPaperFrame(editor, { x: shape.x, y: shape.y }, 24)

    if (!target) {
      // Snap to nearest vertical page frame if close
      target = frames.reduce((best, cand) => {
        const bestDist = Math.abs(cy - (best.y + best.props.h / 2))
        const candDist = Math.abs(cy - (cand.y + cand.props.h / 2))
        return candDist < bestDist ? cand : best
      }, frames[0])
    }

    if (target) {
      const list = grouped.get(target.id) || []
      list.push(id)
      grouped.set(target.id, list)
    }
  }

  if (grouped.size === 0) return

  editor.run(
    () => {
      for (const [frameId, ids] of grouped.entries()) {
        editor.reparentShapes(ids, frameId)
      }
    },
    { history: 'ignore', ignoreShapeLock: true }
  )
}

export function ensurePaperPages(
  editor: Editor,
  pageCount: number,
  paperStyle: PaperStyle = 'ruled',
  shouldFocus = true
): void {
  const allIds = [...editor.getCurrentPageShapeIds()]
  const hasLegacyGeoPages = allIds.some((id) => {
    const s = editor.getShape(id)
    return s?.meta?.isPaperPage && s.type !== 'frame'
  })

  if (hasLegacyGeoPages) {
    const legacyIds = allIds.filter((id) =>
      Boolean(editor.getShape(id)?.meta?.isPaperTemplate)
    )
    if (legacyIds.length > 0) {
      editor.run(
        () => {
          editor.deleteShapes(legacyIds)
        },
        { history: 'ignore', ignoreShapeLock: true }
      )
    }
  }

  const existingPages = new Set<number>()
  const createdFrameIds: TLShapeId[] = []
  for (const frame of getPaperFrames(editor)) {
    if (typeof frame.meta?.pageNumber === 'number') {
      existingPages.add(frame.meta.pageNumber)
    }
  }

  const targetCount = Math.max(1, pageCount)
  editor.run(
    () => {
      for (let p = 1; p <= targetCount; p++) {
        if (!existingPages.has(p)) {
          const frame = buildPaperFrameAndLines(editor, p, paperStyle)
          createdFrameIds.push(frame.id)
        }
      }
      if (createdFrameIds.length > 0) {
        editor.sendToBack(createdFrameIds)
      }
    },
    { history: 'ignore', ignoreShapeLock: true }
  )

  // Reparent any orphaned content shapes into matching paper page frames
  const nonTemplateIds = [...editor.getCurrentPageShapeIds()].filter((id) => {
    const s = editor.getShape(id)
    return s && !s.meta?.isPaperTemplate && !s.meta?.isPaperPage
  })
  reparentShapesIntoPaperPages(editor, nonTemplateIds)

  if (shouldFocus && existingPages.size === 0) {
    focusBounds(
      editor,
      { x: 0, y: 0, w: PAPER_PAGE_W, h: Math.min(PAPER_PAGE_H, 740) },
      250
    )
  }
}

export function addNextPaperPage(
  editor: Editor,
  nextPageNumber: number,
  paperStyle: PaperStyle = 'ruled'
): void {
  ensurePaperPages(editor, nextPageNumber, paperStyle, false)
  const y0 = getPaperPageOriginY(nextPageNumber)
  focusBounds(
    editor,
    { x: 0, y: y0, w: PAPER_PAGE_W, h: Math.min(PAPER_PAGE_H, 740) },
    400
  )
}

function clampShapeInsidePaper(prev: TLShape, next: TLShape): TLShape {
  const minX = -20
  const maxX = PAPER_PAGE_W - 24
  const minY = -20
  const maxY = PAPER_PAGE_H - 24
  const clampedX = Math.min(maxX, Math.max(minX, next.x))
  const clampedY = Math.min(maxY, Math.max(minY, next.y))

  if (clampedX === next.x && clampedY === next.y && next.parentId === prev.parentId) {
    return next
  }

  return {
    ...next,
    parentId: prev.parentId,
    x: clampedX,
    y: clampedY,
  }
}

export function installPaperModeGuards(
  editor: Editor,
  onBlockedOutside?: () => void
): () => void {
  const unsubAfterCreate = editor.sideEffects.registerAfterCreateHandler(
    'shape',
    (shape) => {
      if (
        shape.meta?.isPaperTemplate ||
        shape.meta?.isPaperPage ||
        shape.meta?.isImportedPage ||
        shape.meta?.createdBy === 'omniboard-ai'
      ) {
        return
      }

      const frames = getPaperFrames(editor)
      if (frames.length === 0) return

      const frameIdSet = new Set<string>(frames.map((f) => f.id))
      if (frameIdSet.has(shape.parentId)) return

      const bounds = editor.getShapePageBounds(shape.id)
      const frame =
        findContainingPaperFrame(editor, { x: shape.x, y: shape.y }) ||
        (bounds
          ? findContainingPaperFrame(editor, {
              x: bounds.x + bounds.w / 2,
              y: bounds.y + bounds.h / 2,
            })
          : null)

      if (frame) {
        editor.run(
          () => {
            if (editor.getShape(shape.id)) {
              editor.reparentShapes([shape.id], frame.id)
            }
          },
          { history: 'ignore', ignoreShapeLock: true }
        )
        return
      }

      // Created outside every paper page (e.g. paste outside page): remove cleanly
      queueMicrotask(() => {
        editor.run(
          () => {
            if (editor.getShape(shape.id)) {
              editor.deleteShape(shape.id)
            }
          },
          { history: 'ignore', ignoreShapeLock: true }
        )
      })
      onBlockedOutside?.()
    }
  )

  const unsubBeforeChange = editor.sideEffects.registerBeforeChangeHandler(
    'shape',
    (prev, next) => {
      if (
        prev.meta?.isPaperTemplate ||
        prev.meta?.isPaperPage ||
        prev.meta?.isImportedPage
      ) {
        return prev
      }

      if (next.meta?.createdBy === 'omniboard-ai') {
        return next
      }

      const frameIds = new Set<string>(getPaperFrames(editor).map((f) => f.id))
      if (!frameIds.has(prev.parentId)) {
        return next
      }

      // Keep shapes attached to a paper page frame and clamped within page boundaries
      if (next.parentId !== prev.parentId && !frameIds.has(next.parentId)) {
        return clampShapeInsidePaper(prev, { ...next, parentId: prev.parentId })
      }

      return clampShapeInsidePaper(prev, next)
    }
  )

  const unsubBeforeDelete = editor.sideEffects.registerBeforeDeleteHandler(
    'shape',
    (shape) => {
      if (shape.meta?.isPaperTemplate || shape.meta?.isPaperPage) {
        return false
      }
    }
  )

  return () => {
    unsubAfterCreate()
    unsubBeforeChange()
    unsubBeforeDelete()
  }
}
