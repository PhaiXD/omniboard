import { toRichText, type Editor, type TLDrawShapeSegment, type TLShapeId } from 'tldraw'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
const easeInOutCubic = (t: number) => {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}
const easeOutBack = (t: number) => {
  const x = clamp01(t)
  const c1 = 1.35
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

function pagePointToParentSpace(
  editor: Editor,
  id: TLShapeId,
  pt: { x: number; y: number }
): { x: number; y: number } {
  const shape = editor.getShape(id)
  if (!shape) return pt
  const parent = editor.getShape(shape.parentId)
  if (!parent) return pt
  return editor.getPointInShapeSpace(parent, pt)
}

function runTween(
  editor: Editor,
  id: TLShapeId,
  durationMs: number,
  onFrame: (rawT: number) => void
): Promise<void> {
  if (durationMs <= 0) {
    if (editor.getShape(id)) {
      editor.run(() => onFrame(1), { history: 'ignore' })
    }
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const start = performance.now()
    const tick = (now: number) => {
      if (!editor.getShape(id)) {
        resolve()
        return
      }
      const rawT = clamp01((now - start) / durationMs)
      try {
        editor.run(() => onFrame(rawT), { history: 'ignore' })
      } catch {
        try {
          editor.run(() => onFrame(1), { history: 'ignore' })
        } catch {
          // ignore
        }
        resolve()
        return
      }
      if (rawT < 1) {
        requestAnimationFrame(tick)
      } else {
        resolve()
      }
    }
    requestAnimationFrame(tick)
  })
}

/**
 * Manim GrowFromCenter + FadeIn for geo boxes (cards, flowchart nodes, highlights).
 */
export function animatePopBox(
  editor: Editor,
  id: TLShapeId,
  target: { x: number; y: number; w: number; h: number },
  durationMs = 230
): Promise<void> {
  const localOrigin = pagePointToParentSpace(editor, id, {
    x: target.x,
    y: target.y,
  })
  const cx = localOrigin.x + target.w / 2
  const cy = localOrigin.y + target.h / 2

  return runTween(editor, id, durationMs, (rawT) => {
    const s = 0.86 + 0.14 * easeOutBack(rawT)
    const w = Math.max(8, target.w * s)
    const h = Math.max(8, target.h * s)
    const shiftY = (1 - easeOutCubic(rawT)) * 8
    const opacity = clamp01(0.05 + 0.95 * easeOutCubic(rawT))

    editor.updateShape({
      id,
      type: 'geo',
      x: cx - w / 2,
      y: cy - h / 2 + shiftY,
      opacity,
      props: { w, h },
    })
  })
}

/**
 * Manim Create() for arrows, line segments, arcs, and vectors.
 */
export function animateStrokeDraw(
  editor: Editor,
  id: TLShapeId,
  dx: number,
  dy: number,
  durationMs = 240,
  bend = 0
): Promise<void> {
  return runTween(editor, id, durationMs, (rawT) => {
    const p = Math.max(0.02, easeInOutCubic(rawT))
    const opacity = clamp01(0.25 + 0.75 * easeOutCubic(rawT))

    editor.updateShape({
      id,
      type: 'arrow',
      opacity,
      props: {
        end: { x: dx * p, y: dy * p },
        bend: bend * p,
      },
    })
  })
}

/**
 * Manim Write() character-by-character reveal for text shapes.
 */
export function animateWriteText(
  editor: Editor,
  id: TLShapeId,
  cleanText: string,
  durationMs = 220
): Promise<void> {
  const chars = Array.from(cleanText)
  if (chars.length === 0) return Promise.resolve()

  return runTween(editor, id, durationMs, (rawT) => {
    const p = easeOutCubic(rawT)
    const count = rawT >= 1 ? chars.length : Math.max(1, Math.ceil(chars.length * p))
    const slice = chars.slice(0, count).join('')
    const opacity = clamp01(0.3 + 0.7 * p)

    editor.updateShape({
      id,
      type: 'text',
      opacity,
      props: {
        richText: toRichText(slice),
      },
    })
  })
}

/**
 * Manim FadeIn(shift=UP) for sticky notes, labels, and margin notes.
 */
export function animateSlideFade(
  editor: Editor,
  id: TLShapeId,
  shapeType: 'text' | 'note' | 'geo',
  targetY: number,
  durationMs = 200,
  offsetY = 14
): Promise<void> {
  const localTargetY = pagePointToParentSpace(editor, id, {
    x: 0,
    y: targetY,
  }).y
  return runTween(editor, id, durationMs, (rawT) => {
    const p = easeOutCubic(rawT)
    const y = localTargetY + (1 - p) * offsetY
    const opacity = clamp01(0.05 + 0.95 * p)

    editor.updateShape({
      id,
      type: shapeType,
      y,
      opacity,
    })
  })
}

/**
 * Manim highlighter sweep expanding left-to-right behind final equation answers.
 */
export function animateHighlightSweep(
  editor: Editor,
  id: TLShapeId,
  targetW: number,
  durationMs = 250
): Promise<void> {
  return runTween(editor, id, durationMs, (rawT) => {
    const p = easeInOutCubic(rawT)
    const w = Math.max(12, targetW * p)
    const opacity = clamp01(0.2 + 0.8 * easeOutCubic(rawT))

    editor.updateShape({
      id,
      type: 'geo',
      opacity,
      props: { w },
    })
  })
}

/**
 * Manim-style left-to-right curve plotting reveal for TLDraw 'draw' shapes.
 */
export function animateCurveDraw(
  editor: Editor,
  id: TLShapeId,
  fullSegments: TLDrawShapeSegment[],
  durationMs = 340
): Promise<void> {
  const flatPoints: Array<{ segIdx: number; ptIdx: number }> = []
  fullSegments.forEach((seg, segIdx) => {
    seg.points.forEach((_pt, ptIdx) => {
      flatPoints.push({ segIdx, ptIdx })
    })
  })

  if (flatPoints.length <= 1) return Promise.resolve()

  return runTween(editor, id, durationMs, (rawT) => {
    const p = easeInOutCubic(rawT)
    const count =
      rawT >= 1 ? flatPoints.length : Math.max(2, Math.ceil(flatPoints.length * p))
    const cutoff = flatPoints[count - 1]
    const partialSegments: TLDrawShapeSegment[] = []

    for (let s = 0; s <= cutoff.segIdx; s++) {
      const sourceSeg = fullSegments[s]
      const endSlice =
        s < cutoff.segIdx ? sourceSeg.points.length : cutoff.ptIdx + 1
      const pts = sourceSeg.points.slice(0, endSlice)
      if (pts.length > 0) {
        partialSegments.push({
          type: sourceSeg.type,
          points: pts,
        })
      }
    }

    editor.updateShape({
      id,
      type: 'draw',
      opacity: clamp01(0.3 + 0.7 * easeOutCubic(rawT)),
      props: {
        segments: partialSegments,
      },
    })
  })
}
