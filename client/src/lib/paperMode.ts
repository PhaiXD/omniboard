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
export const PAPER_PAGE_GAP = 68

let paperSystemMutationDepth = 0

export function runPaperSystemMutation(editor: Editor, fn: () => void): void {
  paperSystemMutationDepth++
  try {
    editor.run(fn, { history: 'ignore', ignoreShapeLock: true })
  } finally {
    paperSystemMutationDepth--
  }
}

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

export function getActiveViewportPaperFrame(
  editor: Editor
): TLFrameShape | null {
  const frames = getPaperFrames(editor)
  if (frames.length === 0) return null

  const vp = editor.getViewportPageBounds()
  const vpTop = vp.y
  const vpBottom = vp.y + vp.h
  const vpCenterY = vp.y + vp.h / 2

  let bestOverlap = 0
  let bestFrame: TLFrameShape | null = null

  for (const frame of frames) {
    const fTop = frame.y
    const fBottom = frame.y + frame.props.h
    const overlap = Math.max(0, Math.min(vpBottom, fBottom) - Math.max(vpTop, fTop))
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      bestFrame = frame
    }
  }

  if (bestFrame) return bestFrame

  return frames.reduce((best, cand) => {
    const bestDist = Math.abs(vpCenterY - (best.y + best.props.h / 2))
    const candDist = Math.abs(vpCenterY - (cand.y + cand.props.h / 2))
    return candDist < bestDist ? cand : best
  }, frames[0])
}

function buildPaperFrameAndLines(
  editor: Editor,
  pageNumber: number,
  paperStyle: PaperStyle
): TLFrameShape {
  const y0 = getPaperPageOriginY(pageNumber)
  const frameId = createShapeId()

  // Keep frame unlocked so Tldraw's isShapeOrAncestorLocked never blocks drawing inside it;
  // installPaperModeGuards prevents moving, resizing, selecting, or deleting the frame.
  editor.createShape({
    id: frameId,
    type: 'frame',
    x: 0,
    y: y0,
    isLocked: false,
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

  runPaperSystemMutation(editor, () => {
    for (const [frameId, ids] of grouped.entries()) {
      editor.reparentShapes(ids, frameId)
    }
  })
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
      runPaperSystemMutation(editor, () => {
        editor.deleteShapes(legacyIds)
      })
    }
  }

  // Heal previously saved paper frames that had isLocked: true (which blocks child drawing)
  const lockedFrames = getPaperFrames(editor).filter((f) => f.isLocked)
  if (lockedFrames.length > 0) {
    runPaperSystemMutation(editor, () => {
      editor.updateShapes(
        lockedFrames.map((f) => ({
          id: f.id,
          type: 'frame' as const,
          isLocked: false,
        }))
      )
    })
  }

  const existingPages = new Set<number>()
  const createdFrameIds: TLShapeId[] = []
  for (const frame of getPaperFrames(editor)) {
    if (typeof frame.meta?.pageNumber === 'number') {
      existingPages.add(frame.meta.pageNumber)
    }
  }

  const targetCount = Math.max(1, pageCount)
  runPaperSystemMutation(editor, () => {
    for (let p = 1; p <= targetCount; p++) {
      if (!existingPages.has(p)) {
        const frame = buildPaperFrameAndLines(editor, p, paperStyle)
        createdFrameIds.push(frame.id)
      }
    }
    if (createdFrameIds.length > 0) {
      editor.sendToBack(createdFrameIds)
    }
  })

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

function renumberFramesAndChildren(
  editor: Editor,
  orderedFrames: TLFrameShape[]
): void {
  const updates: Array<Parameters<Editor['updateShapes']>[0][number]> = []

  for (let i = 0; i < orderedFrames.length; i++) {
    const frame = orderedFrames[i]
    const pageNumber = i + 1
    const y0 = getPaperPageOriginY(pageNumber)
    updates.push({
      id: frame.id,
      type: 'frame',
      isLocked: false,
      x: 0,
      y: y0,
      props: {
        name: `Page ${pageNumber}`,
      },
      meta: {
        ...frame.meta,
        pageNumber,
      },
    })

    const childIds = editor.getSortedChildIdsForParent(frame.id)
    for (const cid of childIds) {
      const child = editor.getShape(cid)
      if (!child) continue
      if (child.meta?.isPaperTemplate || child.meta?.isImportedPage) {
        updates.push({
          id: child.id,
          type: child.type,
          meta: {
            ...child.meta,
            pageNumber,
          },
        })
      }
    }
  }

  if (updates.length > 0) {
    editor.updateShapes(updates)
  }
}

export function insertPaperPageAfter(
  editor: Editor,
  afterPageNumber: number,
  paperStyle: PaperStyle = 'ruled'
): number {
  const frames = getPaperFrames(editor)
  const newPageNum = Math.min(
    frames.length + 1,
    Math.max(1, afterPageNumber + 1)
  )

  let newFrameId: TLShapeId | null = null
  let totalPages = frames.length

  runPaperSystemMutation(editor, () => {
    const before = frames.filter((_, idx) => idx + 1 <= afterPageNumber)
    const after = frames.filter((_, idx) => idx + 1 > afterPageNumber)

    // Create new frame initially at target Y slot
    const newFrame = buildPaperFrameAndLines(editor, newPageNum, paperStyle)
    newFrameId = newFrame.id

    const ordered = [...before, newFrame, ...after]
    renumberFramesAndChildren(editor, ordered)
    editor.sendToBack(ordered.map((f) => f.id))
    totalPages = ordered.length
  })

  if (newFrameId) {
    const created = editor.getShape(newFrameId)
    if (created) {
      focusBounds(
        editor,
        {
          x: 0,
          y: created.y,
          w: PAPER_PAGE_W,
          h: Math.min(PAPER_PAGE_H, 740),
        },
        360
      )
    }
  }

  return totalPages
}

export function deletePaperPage(editor: Editor, pageNumber: number): number {
  const frames = getPaperFrames(editor)
  if (frames.length <= 1) return frames.length

  const targetIdx = frames.findIndex((f, idx) => {
    const num =
      typeof f.meta?.pageNumber === 'number' ? f.meta.pageNumber : idx + 1
    return num === pageNumber
  })
  const removeIdx = targetIdx >= 0 ? targetIdx : frames.length - 1
  const targetFrame = frames[removeIdx]
  if (!targetFrame) return frames.length

  let remainingCount = frames.length - 1

  runPaperSystemMutation(editor, () => {
    editor.deleteShapes([targetFrame.id])
    const remaining = getPaperFrames(editor)
    renumberFramesAndChildren(editor, remaining)
    remainingCount = remaining.length
  })

  const focusIdx = Math.min(removeIdx, Math.max(0, remainingCount - 1))
  const remaining = getPaperFrames(editor)
  const nextFrame = remaining[focusIdx]
  if (nextFrame) {
    focusBounds(
      editor,
      {
        x: 0,
        y: nextFrame.y,
        w: PAPER_PAGE_W,
        h: Math.min(PAPER_PAGE_H, 740),
      },
      300
    )
  }

  return remainingCount
}

export function movePaperPage(
  editor: Editor,
  pageNumber: number,
  direction: 'up' | 'down'
): void {
  const frames = getPaperFrames(editor)
  if (frames.length <= 1) return

  const foundIdx = frames.findIndex((f, i) => {
    const num =
      typeof f.meta?.pageNumber === 'number' ? f.meta.pageNumber : i + 1
    return num === pageNumber
  })
  const idx = foundIdx >= 0 ? foundIdx : pageNumber - 1
  if (idx < 0 || idx >= frames.length) return

  const targetIdx = direction === 'up' ? idx - 1 : idx + 1
  if (targetIdx < 0 || targetIdx >= frames.length) return

  const ordered = [...frames]
  ;[ordered[idx], ordered[targetIdx]] = [ordered[targetIdx], ordered[idx]]

  runPaperSystemMutation(editor, () => {
    renumberFramesAndChildren(editor, ordered)
    editor.sendToBack(ordered.map((f) => f.id))
  })

  focusBounds(
    editor,
    {
      x: 0,
      y: getPaperPageOriginY(targetIdx + 1),
      w: PAPER_PAGE_W,
      h: Math.min(PAPER_PAGE_H, 740),
    },
    320
  )
}

function clampShapeInsidePaper(prev: TLShape, next: TLShape): TLShape {
  const minX = -20
  const maxX = PAPER_PAGE_W - 24
  const minY = -20
  const maxY = PAPER_PAGE_H - 24
  const clampedX = Math.min(maxX, Math.max(minX, next.x))
  const clampedY = Math.min(maxY, Math.max(minY, next.y))

  if (
    clampedX === next.x &&
    clampedY === next.y &&
    next.parentId === prev.parentId
  ) {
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
  const originalCanBindShapes = editor.canBindShapes.bind(editor)
  editor.canBindShapes = (opts) => {
    const toShape =
      typeof opts.toShape === 'object' &&
      opts.toShape !== null &&
      'meta' in opts.toShape
        ? (opts.toShape as TLShape)
        : null
    if (
      toShape?.meta?.isPaperPage ||
      toShape?.meta?.isPaperTemplate ||
      toShape?.meta?.isImportedPage
    ) {
      return false
    }
    return originalCanBindShapes(opts)
  }

  const originalPutContent = editor.putContentOntoCurrentPage.bind(editor)
  editor.putContentOntoCurrentPage = (content, opts = {}) => {
    const targetFrame = getActiveViewportPaperFrame(editor)
    if (!targetFrame) {
      return originalPutContent(content, opts)
    }

    const vp = editor.getViewportPageBounds()
    const useExplicitPoint = Boolean(opts.point && isPointInsidePaper(editor, opts.point))

    const visTop = Math.max(targetFrame.y + 40, vp.y + 40)
    const visBottom = Math.min(targetFrame.y + targetFrame.props.h - 40, vp.y + vp.h - 40)
    const centerY =
      visBottom > visTop
        ? (visTop + visBottom) / 2
        : targetFrame.y + targetFrame.props.h / 2

    const desiredPoint = useExplicitPoint
      ? opts.point!
      : {
          x: Math.min(
            targetFrame.x + targetFrame.props.w - 60,
            Math.max(targetFrame.x + 60, targetFrame.x + targetFrame.props.w / 2)
          ),
          y: centerY,
        }

    const destFrame =
      findContainingPaperFrame(editor, desiredPoint) || targetFrame

    runPaperSystemMutation(editor, () => {
      originalPutContent(content, {
        ...opts,
        point: desiredPoint,
        preservePosition: false,
        select: true,
      })

      const pastedIds = editor
        .getSelectedShapeIds()
        .filter((id) => {
          const s = editor.getShape(id)
          return s && !s.meta?.isPaperTemplate && !s.meta?.isPaperPage
        })

      if (pastedIds.length > 0) {
        editor.reparentShapes(pastedIds, destFrame.id)

        // Ensure pasted shapes fit cleanly inside destFrame boundaries
        const clampUpdates: Array<Parameters<Editor['updateShapes']>[0][number]> = []
        for (const id of pastedIds) {
          const s = editor.getShape(id)
          const b = editor.getShapePageBounds(id)
          if (!s || !b) continue
          let dx = 0
          let dy = 0
          if (b.x < destFrame.x + 12) {
            dx = destFrame.x + 12 - b.x
          } else if (b.x + b.w > destFrame.x + destFrame.props.w - 12) {
            dx = destFrame.x + destFrame.props.w - 12 - (b.x + b.w)
          }
          if (b.y < destFrame.y + 12) {
            dy = destFrame.y + 12 - b.y
          } else if (b.y + b.h > destFrame.y + destFrame.props.h - 12) {
            dy = destFrame.y + destFrame.props.h - 12 - (b.y + b.h)
          }
          if (dx !== 0 || dy !== 0) {
            clampUpdates.push({
              id: s.id,
              type: s.type,
              x: Math.max(8, Math.min(destFrame.props.w - 24, s.x + dx)),
              y: Math.max(8, Math.min(destFrame.props.h - 24, s.y + dy)),
            })
          }
        }
        if (clampUpdates.length > 0) {
          editor.updateShapes(clampUpdates)
        }
      }
    })

    return editor
  }

  const unsubAfterCreate = editor.sideEffects.registerAfterCreateHandler(
    'shape',
    (shape) => {
      if (paperSystemMutationDepth > 0) return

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
        runPaperSystemMutation(editor, () => {
          if (editor.getShape(shape.id)) {
            editor.reparentShapes([shape.id], frame.id)
          }
        })
        return
      }

      // Created outside every paper page (e.g. paste outside page): remove cleanly
      queueMicrotask(() => {
        runPaperSystemMutation(editor, () => {
          if (editor.getShape(shape.id)) {
            editor.deleteShape(shape.id)
          }
        })
      })
      onBlockedOutside?.()
    }
  )

  const unsubBeforeChange = editor.sideEffects.registerBeforeChangeHandler(
    'shape',
    (prev, next) => {
      if (paperSystemMutationDepth > 0) {
        return next
      }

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

      // Leave live stroke/text/prop edits untouched when position & parent didn't change
      if (
        next.parentId === prev.parentId &&
        next.x === prev.x &&
        next.y === prev.y
      ) {
        return next
      }

      // Never revert arrow reparenting synchronously (ArrowBindingUtil reparents bound arrows)
      if (prev.type === 'arrow' && next.parentId !== prev.parentId) {
        return next
      }

      // Keep shapes attached to a paper page frame and clamped within page boundaries
      if (next.parentId !== prev.parentId && !frameIds.has(next.parentId)) {
        return clampShapeInsidePaper(prev, { ...next, parentId: prev.parentId })
      }

      return clampShapeInsidePaper(prev, next)
    }
  )

  const unsubBeforeInstanceState =
    editor.sideEffects.registerBeforeChangeHandler(
      'instance_page_state',
      (_prev, next) => {
        if (paperSystemMutationDepth > 0) return next
        const frames = getPaperFrames(editor)
        if (frames.length === 0) return next
        const frameIds = new Set<string>(frames.map((f) => f.id))

        const filteredSelected = next.selectedShapeIds.filter(
          (id) => !frameIds.has(id)
        )
        const editedBlocked =
          next.editingShapeId && frameIds.has(next.editingShapeId)
        const hoveredBlocked =
          next.hoveredShapeId && frameIds.has(next.hoveredShapeId)

        if (
          filteredSelected.length === next.selectedShapeIds.length &&
          !editedBlocked &&
          !hoveredBlocked
        ) {
          return next
        }

        return {
          ...next,
          selectedShapeIds: filteredSelected,
          editingShapeId: editedBlocked ? null : next.editingShapeId,
          hoveredShapeId: hoveredBlocked ? null : next.hoveredShapeId,
        }
      }
    )

  const unsubBeforeDelete = editor.sideEffects.registerBeforeDeleteHandler(
    'shape',
    (shape) => {
      if (paperSystemMutationDepth > 0) return
      if (shape.meta?.isPaperTemplate || shape.meta?.isPaperPage) {
        return false
      }
    }
  )

  return () => {
    editor.canBindShapes = originalCanBindShapes
    editor.putContentOntoCurrentPage = originalPutContent
    unsubAfterCreate()
    unsubBeforeChange()
    unsubBeforeInstanceState()
    unsubBeforeDelete()
  }
}
