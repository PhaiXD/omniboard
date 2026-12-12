import dagre from '@dagrejs/dagre'
import {
  createShapeId,
  toRichText,
  type Box,
  type Editor,
  type TLDrawShapeSegment,
  type TLFrameShape,
  type TLShapeId,
} from 'tldraw'
import type { DrawAction, PaperStyle, TldrawColor } from '../types/protocol'
import { createInteractiveWidgetShape } from '../shapes/InteractiveWidgetShapeUtil'
import {
  animateCurveDraw,
  animateHighlightSweep,
  animatePopBox,
  animateSlideFade,
  animateStrokeDraw,
  animateWriteText,
} from './animations'
import { focusBounds } from './camera'
import { compileMathExpr } from './mathEval'
import { cleanCanvasMath } from './mathSymbols'

export { cleanCanvasMath }
import {
  PAPER_PAGE_W,
  findContainingPaperFrame,
  getActiveViewportPaperFrame,
  getPaperFrames,
  reparentShapesIntoPaperPages,
  runPaperSystemMutation,
} from './paperMode'
import {
  getFrameInkGrid,
  isRectBlankInInkGrid,
  type PageInkGrid,
} from './pdfBlankSpace'

const AI_META_TAG = 'omniboard-ai'
const PAPER_MARGIN_X = 28
const PAPER_MAX_W = PAPER_PAGE_W - PAPER_MARGIN_X * 2
const PAPER_SCALE = 0.72

export interface DrawContextOptions {
  anchorBounds?: { x: number; y: number; w: number; h: number } | null
  viewportFocusRect?: { x: number; y: number; w: number; h: number } | null
  paperStyle?: PaperStyle
  onEnsurePaperPages?: (minPages: number) => void
}

const rich = (text: string) => toRichText(cleanCanvasMath(text))

function validColor(color?: string): TldrawColor {
  const allowed: Set<string> = new Set([
    'black',
    'grey',
    'light-violet',
    'violet',
    'blue',
    'light-blue',
    'yellow',
    'orange',
    'green',
    'light-green',
    'light-red',
    'red',
  ])
  return (color && allowed.has(color) ? color : 'blue') as TldrawColor
}

function estimateTextHeight(
  text: string,
  charsPerLine: number,
  minH: number,
  lineHeight = 28,
  padY = 34
): number {
  const rawLines = text.split('\n')
  let wrappedLines = 0
  for (const line of rawLines) {
    wrappedLines += Math.max(1, Math.ceil(line.length / charsPerLine))
  }
  return Math.max(minH, wrappedLines * lineHeight + padY)
}

function getActualBottom(
  editor: Editor,
  id: TLShapeId,
  fallbackBottom: number
): number {
  const b = editor.getShapePageBounds(id)
  return b ? Math.max(fallbackBottom, b.y + b.h) : fallbackBottom
}

function rectEdgePoint(
  rect: { x: number; y: number; w: number; h: number },
  targetCenter: { x: number; y: number }
): { x: number; y: number } {
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const dx = targetCenter.x - cx
  const dy = targetCenter.y - cy
  if (dx === 0 && dy === 0) return { x: cx, y: cy }
  const halfW = rect.w / 2
  const halfH = rect.h / 2
  const scaleX = Math.abs(dx) > 0 ? halfW / Math.abs(dx) : Infinity
  const scaleY = Math.abs(dy) > 0 ? halfH / Math.abs(dy) : Infinity
  const t = Math.min(scaleX, scaleY)
  return {
    x: cx + dx * t,
    y: cy + dy * t,
  }
}

type RectBox = { x: number; y: number; w: number; h: number }

function boxesOverlap(a: RectBox, b: RectBox, pad = 12): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  )
}

function getFrameObstacles(editor: Editor, frameId: TLShapeId): RectBox[] {
  const obstacles: RectBox[] = []
  for (const cid of editor.getSortedChildIdsForParent(frameId)) {
    const s = editor.getShape(cid)
    if (!s || s.meta?.isPaperTemplate || s.meta?.isImportedPage) continue
    const b = editor.getShapePageBounds(cid)
    if (b) {
      obstacles.push({ x: b.x, y: b.y, w: b.w, h: b.h })
    }
  }
  return obstacles
}

function formatOverflowActionAsMarkdown(action: DrawAction): string | null {
  switch (action.type) {
    case 'step_card': {
      const lines: string[] = []
      if (action.title?.trim()) {
        lines.push(`### ${cleanCanvasMath(action.title.trim())}`)
      }
      for (const s of action.steps || []) {
        const heading = cleanCanvasMath((s.heading || '').trim())
        const content = cleanCanvasMath((s.content || '').trim())
        if (heading && content) {
          lines.push(`**${heading}**\n${content}`)
        } else if (content) {
          lines.push(content)
        } else if (heading) {
          lines.push(`**${heading}**`)
        }
      }
      return lines.length > 0 ? lines.join('\n\n') : null
    }
    case 'equation_steps': {
      const lines: string[] = []
      if (action.title?.trim()) {
        lines.push(`### ${cleanCanvasMath(action.title.trim())}`)
      }
      for (const l of action.lines || []) {
        const lhs = cleanCanvasMath((l.lhs || '').trim())
        const rhs = cleanCanvasMath((l.rhs || '').trim())
        const op = l.op !== undefined ? cleanCanvasMath(l.op.trim()) : '='
        const eq = [lhs, op, rhs].filter(Boolean).join(' ')
        const note = l.note?.trim() ? ` — *${cleanCanvasMath(l.note.trim())}*` : ''
        if (eq) {
          lines.push(`- **${eq}**${note}`)
        }
      }
      return lines.length > 0 ? lines.join('\n') : null
    }
    case 'callout_note': {
      const body = cleanCanvasMath((action.text || '').trim())
      if (!body) return null
      const title = action.title?.trim() ? cleanCanvasMath(action.title.trim()) : ''
      return title ? `> **${title}:** ${body}` : `> ${body}`
    }
    case 'annotate_shape': {
      const body = cleanCanvasMath((action.text || '').trim())
      return body ? `> **Note:** ${body}` : null
    }
    case 'flowchart': {
      const lines: string[] = []
      if (action.title?.trim()) {
        lines.push(`### ${cleanCanvasMath(action.title.trim())}`)
      }
      const nodeMap = new Map<string, string>()
      for (const n of action.nodes || []) {
        nodeMap.set(n.id, cleanCanvasMath((n.label || n.id).trim()))
      }
      if (action.edges && action.edges.length > 0) {
        for (const e of action.edges) {
          const fromLabel = nodeMap.get(e.from) || cleanCanvasMath(e.from)
          const toLabel = nodeMap.get(e.to) || cleanCanvasMath(e.to)
          const edgeLabel = e.label?.trim() ? ` *(${cleanCanvasMath(e.label.trim())})*` : ''
          lines.push(`- **${fromLabel}** → **${toLabel}**${edgeLabel}`)
        }
      } else {
        ;(action.nodes || []).forEach((n, idx) => {
          lines.push(`${idx + 1}. **${cleanCanvasMath((n.label || n.id).trim())}**`)
        })
      }
      return lines.length > 0 ? lines.join('\n') : null
    }
    case 'geometry_diagram': {
      const bullets: string[] = []
      const labelPairs: Array<[string, string | undefined]> = [
        ['Hypotenuse', action.hypotenuseLabel],
        ['Opposite', action.oppositeLabel],
        ['Adjacent', action.adjacentLabel],
        ['Angle', action.angleLabel],
        ['Radius', action.radiusLabel],
        ['Diameter', action.diameterLabel],
      ]
      for (const [k, v] of labelPairs) {
        if (v?.trim()) bullets.push(`- **${k}:** ${cleanCanvasMath(v.trim())}`)
      }
      for (const vec of action.vectors || []) {
        if (vec.label?.trim()) {
          bullets.push(`- **Vector:** ${cleanCanvasMath(vec.label.trim())}`)
        }
      }
      for (const c of action.callouts || []) {
        if (c.text?.trim()) {
          bullets.push(`- ${cleanCanvasMath(c.text.trim())}`)
        }
      }
      const title = action.title?.trim() ? cleanCanvasMath(action.title.trim()) : ''
      if (!title && bullets.length === 0) return null
      const header = title ? `### ${title}` : '### Diagram Summary'
      return bullets.length > 0 ? `${header}\n${bullets.join('\n')}` : header
    }
    case 'plot_graph': {
      const curves = (action.curves || []).map((c) => {
        const prefix = c.label?.trim() ? `**${cleanCanvasMath(c.label.trim())}**: ` : ''
        return `- ${prefix}\`y = ${c.expr}\``
      })
      const title = action.title?.trim() ? cleanCanvasMath(action.title.trim()) : ''
      if (!title && curves.length === 0) return null
      const header = title ? `### ${title}` : '### Graph'
      return curves.length > 0 ? `${header}\n${curves.join('\n')}` : header
    }
    case 'interactive_widget': {
      if (action.widget === 'step_reveal' && action.cards?.length) {
        const title = cleanCanvasMath((action.title || 'Guided Steps').trim())
        const items = action.cards.map(
          (c, i) =>
            `${i + 1}. **${cleanCanvasMath(c.prompt.trim())}** — ${cleanCanvasMath(c.reveal.trim())}`
        )
        return `### ${title}\n${items.join('\n')}`
      }
      return `> **${cleanCanvasMath((action.title || 'Interactive Visual').trim())}**`
    }
    default:
      return null
  }
}

function estimateActionDimensions(
  action: DrawAction,
  isPaperMode: boolean
): { w: number; h: number } {
  const s = isPaperMode ? PAPER_SCALE : 1
  const capW = (w: number) => (isPaperMode ? Math.min(w, PAPER_MAX_W) : w)
  const sc = (n: number) => Math.round(n * s)
  switch (action.type) {
    case 'step_card': {
      const w = capW(sc(460))
      const count = Math.max(1, action.steps?.length || 1)
      return { w, h: Math.min(820, sc(74 + count * 105)) }
    }
    case 'equation_steps': {
      const count = Math.max(1, action.lines?.length || 2)
      return {
        w: capW(sc(640)),
        h: Math.min(760, sc(110 + count * 74)),
      }
    }
    case 'flowchart': {
      const count = Math.max(2, action.nodes?.length || 3)
      const isLR =
        action.direction === 'LR' && (!isPaperMode || count <= 2)
      return {
        w: capW(sc(isLR ? 640 : 480)),
        h: Math.min(760, sc(isLR ? 320 : 120 + count * 140)),
      }
    }
    case 'geometry_diagram':
      return {
        w: capW(sc(action.preset === 'right_triangle' ? 620 : 540)),
        h: sc(400),
      }
    case 'plot_graph':
      return { w: capW(sc(580)), h: sc(440) }
    case 'interactive_widget': {
      const widget = action.widget || 'function_explorer'
      const sliderExtra =
        widget === 'function_explorer'
          ? Math.max(0, (action.sliders?.length || 2) - 2) * 28
          : 0
      const cardExtra =
        widget === 'step_reveal'
          ? Math.max(0, (action.cards?.length || 3) - 2) * 58
          : 0
      const baseH =
        widget === 'trig_triangle'
          ? 425
          : widget === 'physics_sim'
            ? 435
            : widget === 'step_reveal'
              ? 280 + cardExtra
              : 390 + sliderExtra
      return {
        w: capW(isPaperMode ? 440 : 560),
        h: Math.min(680, baseH),
      }
    }
    case 'callout_note': {
      const textLen = (action.title?.length || 0) + (action.text?.length || 0)
      return {
        w: capW(sc(220)),
        h: sc(Math.max(200, Math.min(340, 140 + Math.ceil(textLen / 18) * 26))),
      }
    }
    default:
      return { w: capW(sc(420)), h: sc(260) }
  }
}

function findNonOverlappingSlotInFrame(
  frame: { x: number; y: number; props: { w: number; h: number } },
  obstacles: RectBox[],
  estW: number,
  estH: number,
  preferredAnchor?: RectBox | null,
  viewportFocusRect?: RectBox | null,
  inkGrid?: PageInkGrid | null
): { x: number; y: number } | null {
  const safeW = Math.min(estW, frame.props.w - PAPER_MARGIN_X * 2)
  const minX = frame.x + PAPER_MARGIN_X
  const maxX = Math.max(minX, frame.x + frame.props.w - PAPER_MARGIN_X - safeW)
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x))

  const minY = frame.y + 40
  const maxY = frame.y + frame.props.h - 28 - Math.min(estH, frame.props.h - 90)
  if (maxY < minY) return null

  const fits = (cand: RectBox) => {
    if (
      cand.x < minX - 2 ||
      cand.x + cand.w > frame.x + frame.props.w - PAPER_MARGIN_X + 2 ||
      cand.y < minY - 2 ||
      cand.y + cand.h > frame.y + frame.props.h - 20
    ) {
      return false
    }
    if (obstacles.some((ob) => boxesOverlap(cand, ob, 14))) {
      return false
    }
    if (inkGrid && !isRectBlankInInkGrid(inkGrid, frame, cand)) {
      return false
    }
    return true
  }

  // 1. Check spots right around the student's question/selection first
  if (preferredAnchor) {
    const alignedY = Math.min(maxY, Math.max(minY, preferredAnchor.y))
    const aroundCandidates: Array<{ x: number; y: number }> = [
      // Directly below the question
      { x: clampX(preferredAnchor.x), y: preferredAnchor.y + preferredAnchor.h + 18 },
      { x: minX, y: preferredAnchor.y + preferredAnchor.h + 18 },
      { x: maxX, y: preferredAnchor.y + preferredAnchor.h + 18 },
      // To the right of the question
      { x: preferredAnchor.x + preferredAnchor.w + 18, y: alignedY },
      // To the left of the question
      { x: preferredAnchor.x - safeW - 18, y: alignedY },
      // Directly above the question
      { x: clampX(preferredAnchor.x), y: preferredAnchor.y - estH - 18 },
      { x: minX, y: preferredAnchor.y - estH - 18 },
      { x: maxX, y: preferredAnchor.y - estH - 18 },
    ]
    for (const c of aroundCandidates) {
      if (fits({ x: c.x, y: c.y, w: safeW, h: estH })) {
        return c
      }
    }
  }

  // 2. Scan outward symmetrically from preferredAnchor or visible viewport center
  const rawCenterY = preferredAnchor
    ? preferredAnchor.y + preferredAnchor.h + 18
    : viewportFocusRect
      ? viewportFocusRect.y + Math.min(120, Math.round(viewportFocusRect.h * 0.25))
      : minY
  const centerY = Math.min(maxY, Math.max(minY, rawCenterY))

  const focusX = preferredAnchor
    ? preferredAnchor.x
    : viewportFocusRect
      ? viewportFocusRect.x + Math.max(0, Math.round((viewportFocusRect.w - safeW) / 2))
      : minX
  const baseXCandidates = [
    clampX(focusX),
    minX,
    maxX,
    Math.max(minX, Math.round((minX + maxX) / 2)),
  ]
  if (inkGrid) {
    for (let sx = minX; sx <= maxX; sx += 40) {
      baseXCandidates.push(sx)
    }
  }
  const xCandidates = Array.from(new Set(baseXCandidates))

  const maxSpan = Math.max(centerY - minY, maxY - centerY)
  for (let delta = 0; delta <= maxSpan + 28; delta += 28) {
    const yOptions =
      delta === 0
        ? [centerY]
        : [centerY + delta, centerY - delta].filter(
            (y) => y >= minY && y <= maxY
          )
    for (const y of yOptions) {
      for (const x of xCandidates) {
        if (fits({ x, y, w: safeW, h: estH })) {
          return { x, y }
        }
      }
    }
  }

  return null
}

async function findSmartPaperAnchor(
  editor: Editor,
  preferredAnchor: RectBox | null,
  viewportFocusRect: RectBox | null,
  estW: number,
  estH: number,
  extraObstacles: RectBox[]
): Promise<{ x: number; y: number; frame: TLFrameShape | null } | null> {
  const frames = getPaperFrames(editor)
  if (frames.length === 0) {
    return { x: PAPER_MARGIN_X, y: 64, frame: null }
  }

  const targetFrame =
    (preferredAnchor
      ? findContainingPaperFrame(editor, {
          x: preferredAnchor.x + preferredAnchor.w / 2,
          y: preferredAnchor.y + preferredAnchor.h / 2,
        })
      : null) ||
    getActiveViewportPaperFrame(editor) ||
    frames[0]

  const baseObstacles = [
    ...getFrameObstacles(editor, targetFrame.id),
    ...extraObstacles,
    ...(preferredAnchor ? [preferredAnchor] : []),
  ]

  const targetInkGrid = await getFrameInkGrid(editor, targetFrame)

  const slot = findNonOverlappingSlotInFrame(
    targetFrame,
    baseObstacles,
    estW,
    estH,
    preferredAnchor,
    viewportFocusRect,
    targetInkGrid
  )
  if (slot) return { ...slot, frame: targetFrame }

  return null
}

function clampAndReparentActionInFrame(
  editor: Editor,
  actionIds: TLShapeId[],
  targetFrame: TLFrameShape | null
): void {
  if (actionIds.length === 0 || getPaperFrames(editor).length === 0) return
  const initialBounds = computeCombinedBounds(editor, actionIds)
  if (!initialBounds) return

  const frame =
    targetFrame ||
    findContainingPaperFrame(editor, {
      x: initialBounds.x + initialBounds.w / 2,
      y: initialBounds.y + initialBounds.h / 2,
    }) ||
    getActiveViewportPaperFrame(editor) ||
    getPaperFrames(editor)[0]
  if (!frame) return

  const unparented = actionIds.filter((id) => {
    const s = editor.getShape(id)
    return s && s.parentId !== frame.id
  })
  if (unparented.length > 0) {
    runPaperSystemMutation(editor, () => {
      editor.reparentShapes(unparented, frame.id)
    })
  }

  const b = computeCombinedBounds(editor, actionIds)
  if (!b) return
  const fb = editor.getShapePageBounds(frame.id) ?? {
    x: frame.x,
    y: frame.y,
    w: frame.props.w,
    h: frame.props.h,
  }

  const minLeft = fb.x + 18
  const maxRight = fb.x + fb.w - 18
  const minTop = fb.y + 24
  const maxBottom = fb.y + fb.h - 20

  let dx = 0
  if (b.x + b.w > maxRight) {
    dx = maxRight - (b.x + b.w)
  }
  if (b.x + dx < minLeft) {
    dx = minLeft - b.x
  }

  let dy = 0
  if (b.y + b.h > maxBottom) {
    dy = maxBottom - (b.y + b.h)
  }
  if (b.y + dy < minTop) {
    dy = minTop - b.y
  }

  if (Math.abs(dx) >= 2 || Math.abs(dy) >= 2) {
    const updates: Array<Parameters<Editor['updateShapes']>[0][number]> = []
    for (const id of actionIds) {
      const s = editor.getShape(id)
      if (!s) continue
      updates.push({
        id: s.id,
        type: s.type,
        x: s.x + dx,
        y: s.y + dy,
      })
    }
    if (updates.length > 0) {
      editor.updateShapes(updates)
    }
  }
}

function getTurnAnchor(editor: Editor): { x: number; y: number } {
  const allIds = [...editor.getCurrentPageShapeIds()]
  const contentIds = allIds.filter((id) => {
    const s = editor.getShape(id)
    return s && !s.meta?.isPaperTemplate && !s.meta?.isImportedPage
  })
  const contentBounds = computeCombinedBounds(editor, contentIds)

  if (!contentBounds) {
    const vp = editor.getViewportPageBounds()
    return { x: vp.x + 80, y: vp.y + 80 }
  }
  if (contentBounds.w > 2200) {
    return { x: contentBounds.x, y: contentBounds.y + contentBounds.h + 100 }
  }
  return { x: contentBounds.x + contentBounds.w + 100, y: contentBounds.y }
}

export function computeCombinedBounds(
  editor: Editor,
  ids: TLShapeId[]
): { x: number; y: number; w: number; h: number } | null {
  const boxes: Box[] = []
  for (const id of ids) {
    const b = editor.getShapePageBounds(id)
    if (b) boxes.push(b)
  }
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
  return {
    x: minX,
    y: minY,
    w: maxX - minX,
    h: maxY - minY,
  }
}

export { focusBounds }

export function focusShapes(editor: Editor, ids: TLShapeId[]): void {
  const bounds = computeCombinedBounds(editor, ids)
  if (!bounds) return
  focusBounds(editor, bounds, 450)
}

export function clearAIDrawings(editor: Editor): number {
  const aiIds = [...editor.getCurrentPageShapeIds()].filter((id) => {
    const shape = editor.getShape(id)
    return shape?.meta?.createdBy === AI_META_TAG
  })
  if (aiIds.length > 0) {
    editor.deleteShapes(aiIds)
  }
  return aiIds.length
}

export function getAIShapeIds(editor: Editor): TLShapeId[] {
  return [...editor.getCurrentPageShapeIds()].filter((id) => {
    const shape = editor.getShape(id)
    return shape?.meta?.createdBy === AI_META_TAG
  })
}

export async function executeDrawActions(
  editor: Editor,
  actions: DrawAction[],
  turnId: string,
  optionsOrCallback?: DrawContextOptions | ((minPages: number) => void)
): Promise<{
  createdIds: TLShapeId[]
  drawnActionsCount: number
  overflowSummary?: string
}> {
  const opts: DrawContextOptions =
    typeof optionsOrCallback === 'function'
      ? { onEnsurePaperPages: optionsOrCallback }
      : optionsOrCallback || {}

  const createdIds: TLShapeId[] = []
  const overflowMarkdownBlocks: string[] = []
  let drawnActionsCount = 0
  const meta = { createdBy: AI_META_TAG, turnId }
  const isPaperMode = getPaperFrames(editor).length > 0
  const ps = isPaperMode ? PAPER_SCALE : 1
  const sc = (n: number) => Math.round(n * ps)
  const textW = (visualW: number) => Math.max(24, Math.round(visualW / ps))

  let blockCursor = isPaperMode
    ? { x: PAPER_MARGIN_X, y: 64 }
    : getTurnAnchor(editor)
  let currentAnchorHint: RectBox | null = opts.anchorBounds ?? null
  const viewportFocusRect: RectBox | null = opts.viewportFocusRect ?? null
  const turnObstacles: RectBox[] = opts.anchorBounds
    ? [{ ...opts.anchorBounds }]
    : []

  for (const action of actions) {
    const beforeIdx = createdIds.length
    const isTargetedOverlay =
      (action.type === 'highlight_shape' || action.type === 'annotate_shape') &&
      Boolean(action.targetShapeId)

    let actionTargetFrame: TLFrameShape | null = null
    if (isPaperMode && !isTargetedOverlay) {
      const est = estimateActionDimensions(action, true)
      const anchorSlot = await findSmartPaperAnchor(
        editor,
        currentAnchorHint,
        viewportFocusRect,
        est.w,
        est.h,
        turnObstacles
      )
      if (!anchorSlot) {
        const md = formatOverflowActionAsMarkdown(action)
        if (md) overflowMarkdownBlocks.push(md)
        continue
      }
      blockCursor = { x: anchorSlot.x, y: anchorSlot.y }
      actionTargetFrame = anchorSlot.frame
    }

    const finalizePaperAction = () => {
      const actionIds = createdIds.slice(beforeIdx)
      if (actionIds.length > 0) {
        drawnActionsCount++
        if (isPaperMode) {
          clampAndReparentActionInFrame(editor, actionIds, actionTargetFrame)
          const actual = computeCombinedBounds(editor, actionIds)
          if (actual) {
            turnObstacles.push(actual)
            currentAnchorHint = actual
            blockCursor = { x: actual.x, y: actual.y + actual.h + 24 }
          }
        }
      }
    }

    try {
      if (action.type === 'highlight_shape' && action.targetShapeId) {
        const targetShape = editor.getShape(action.targetShapeId as TLShapeId)
        const rawTargetBounds =
          targetShape && !targetShape.meta?.isImportedPage
            ? editor.getShapePageBounds(targetShape.id)
            : null
        const targetBounds = rawTargetBounds || opts.anchorBounds || null
        if (!targetBounds) continue

        if (isPaperMode) {
          actionTargetFrame = findContainingPaperFrame(editor, {
            x: targetBounds.x + targetBounds.w / 2,
            y: targetBounds.y + targetBounds.h / 2,
          })
        }

        const pad = 16
        const boxTarget = {
          x: targetBounds.x - pad,
          y: targetBounds.y - pad,
          w: Math.max(48, targetBounds.w + pad * 2),
          h: Math.max(48, targetBounds.h + pad * 2),
        }
        focusBounds(editor, boxTarget, 300)

        const color = validColor(action.color || 'red')
        const boxId = createShapeId()
        editor.createShape({
          id: boxId,
          type: 'geo',
          x: boxTarget.x,
          y: boxTarget.y,
          opacity: 0.05,
          meta,
          props: {
            geo: 'rectangle',
            w: boxTarget.w,
            h: boxTarget.h,
            color,
            fill: 'none',
            dash: 'dashed',
            size: 'm',
            scale: ps,
          },
        })
        createdIds.push(boxId)
        await animatePopBox(editor, boxId, boxTarget, 220)

        if (action.label) {
          const cleanLabel = cleanCanvasMath(action.label)
          const labelY = boxTarget.y - sc(30)
          const labelId = createShapeId()
          editor.createShape({
            id: labelId,
            type: 'text',
            x: boxTarget.x,
            y: labelY + 12,
            opacity: 0.05,
            meta,
            props: {
              richText: toRichText(cleanLabel),
              color,
              size: 's',
              font: 'draw',
              scale: ps,
            },
          })
          createdIds.push(labelId)
          await animateSlideFade(editor, labelId, 'text', labelY, 180, 12)
        }

        finalizePaperAction()
        continue
      }

      if (action.type === 'annotate_shape' && action.targetShapeId) {
        const targetShape = editor.getShape(action.targetShapeId as TLShapeId)
        const rawTargetBounds =
          targetShape && !targetShape.meta?.isImportedPage
            ? editor.getShapePageBounds(targetShape.id)
            : null
        const targetBounds = rawTargetBounds || opts.anchorBounds || null
        const noteText = action.text?.trim()
        if (!targetBounds || !noteText) continue

        const color = validColor(action.color || 'green')
        const placement = action.placement || 'right'
        const boxW = sc(270)
        const boxH = sc(estimateTextHeight(noteText, 21, 84, 28, 34))
        const gap = sc(42)

        let boxX = targetBounds.x + targetBounds.w + gap
        let boxY = targetBounds.y
        const drawConnectingArrow = true

        if (isPaperMode) {
          actionTargetFrame =
            findContainingPaperFrame(editor, {
              x: targetBounds.x + targetBounds.w / 2,
              y: targetBounds.y + targetBounds.h / 2,
            }) || getActiveViewportPaperFrame(editor)

          if (actionTargetFrame) {
            const frameInkGrid = await getFrameInkGrid(editor, actionTargetFrame)
            const fMinX = actionTargetFrame.x + 20
            const fMaxX = actionTargetFrame.x + actionTargetFrame.props.w - 20 - boxW
            const fMinY = actionTargetFrame.y + 32
            const fMaxY = actionTargetFrame.y + actionTargetFrame.props.h - 24 - boxH
            const fitsFrame = (x: number, y: number) =>
              x >= fMinX - 2 &&
              x <= fMaxX + 2 &&
              y >= fMinY - 2 &&
              y <= fMaxY + 2 &&
              !turnObstacles.some((ob) =>
                boxesOverlap({ x, y, w: boxW, h: boxH }, ob, 10)
              ) &&
              (!frameInkGrid ||
                isRectBlankInInkGrid(frameInkGrid, actionTargetFrame!, {
                  x,
                  y,
                  w: boxW,
                  h: boxH,
                }))

            const bySide: Record<
              'right' | 'left' | 'bottom' | 'top',
              { x: number; y: number }
            > = {
              right: {
                x: targetBounds.x + targetBounds.w + gap,
                y: targetBounds.y,
              },
              left: { x: targetBounds.x - boxW - gap, y: targetBounds.y },
              bottom: {
                x: targetBounds.x,
                y: targetBounds.y + targetBounds.h + gap,
              },
              top: { x: targetBounds.x, y: targetBounds.y - boxH - gap },
            }
            const sideOrder: Array<'right' | 'left' | 'bottom' | 'top'> = [
              placement,
              'bottom',
              'right',
              'left',
              'top',
            ]
            let picked: { x: number; y: number } | null = null
            for (const side of sideOrder) {
              const cand = bySide[side]
              if (fitsFrame(cand.x, cand.y)) {
                picked = cand
                break
              }
            }
            if (!picked) {
              const blankSlot = await findSmartPaperAnchor(
                editor,
                currentAnchorHint || targetBounds,
                viewportFocusRect,
                boxW,
                boxH,
                turnObstacles
              )
              if (!blankSlot) {
                const md = formatOverflowActionAsMarkdown(action)
                if (md) overflowMarkdownBlocks.push(md)
                continue
              }
              actionTargetFrame = blankSlot.frame || actionTargetFrame
              picked = { x: blankSlot.x, y: blankSlot.y }
            }
            boxX = picked.x
            boxY = picked.y
          }
        } else {
          if (placement === 'left') {
            boxX = targetBounds.x - boxW - gap
          } else if (placement === 'top') {
            boxX = targetBounds.x
            boxY = targetBounds.y - boxH - gap
          } else if (placement === 'bottom') {
            boxX = targetBounds.x
            boxY = targetBounds.y + targetBounds.h + gap
          }
        }

        focusBounds(
          editor,
          {
            x: Math.min(targetBounds.x, boxX),
            y: Math.min(targetBounds.y, boxY),
            w:
              Math.max(targetBounds.x + targetBounds.w, boxX + boxW) -
              Math.min(targetBounds.x, boxX),
            h:
              Math.max(targetBounds.y + targetBounds.h, boxY + boxH) -
              Math.min(targetBounds.y, boxY),
          },
          320
        )

        const boxId = createShapeId()
        editor.createShape({
          id: boxId,
          type: 'geo',
          x: boxX,
          y: boxY,
          opacity: 0.05,
          meta,
          props: {
            geo: 'rectangle',
            w: boxW,
            h: boxH,
            color,
            fill: 'semi',
            dash: 'draw',
            size: 's',
            font: 'draw',
            align: 'start',
            verticalAlign: 'middle',
            scale: ps,
            richText: rich(noteText),
          },
        })
        createdIds.push(boxId)
        await animatePopBox(editor, boxId, { x: boxX, y: boxY, w: boxW, h: boxH }, 220)

        const actualBoxBounds = editor.getShapePageBounds(boxId)
        const boxRect = actualBoxBounds
          ? {
              x: actualBoxBounds.x,
              y: actualBoxBounds.y,
              w: actualBoxBounds.w,
              h: actualBoxBounds.h,
            }
          : { x: boxX, y: boxY, w: boxW, h: boxH }
        const targetRect = {
          x: targetBounds.x,
          y: targetBounds.y,
          w: targetBounds.w,
          h: targetBounds.h,
        }
        const startPt = rectEdgePoint(boxRect, {
          x: targetRect.x + targetRect.w / 2,
          y: targetRect.y + targetRect.h / 2,
        })
        const endPt = rectEdgePoint(targetRect, {
          x: boxRect.x + boxRect.w / 2,
          y: boxRect.y + boxRect.h / 2,
        })

        const dx = endPt.x - startPt.x
        const dy = endPt.y - startPt.y
        if (drawConnectingArrow) {
          const arrowId = createShapeId()
          editor.createShape({
            id: arrowId,
            type: 'arrow',
            x: startPt.x,
            y: startPt.y,
            opacity: 0.25,
            meta,
            props: {
              color,
              size: 'm',
              dash: 'draw',
              start: { x: 0, y: 0 },
              end: { x: dx * 0.05, y: dy * 0.05 },
              arrowheadEnd: 'arrow',
              scale: ps,
            },
          })
          createdIds.push(arrowId)
          await animateStrokeDraw(editor, arrowId, dx, dy, 210)
        }

        finalizePaperAction()
        continue
      }

      if (action.type === 'step_card') {
        const steps =
          action.steps && action.steps.length > 0
            ? action.steps
            : action.text?.trim()
              ? [{ heading: 'Step 1', content: action.text.trim() }]
              : []
        if (steps.length === 0) continue

        const cardW = sc(460)
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        let currentY = blockCursor.y

        const headerTitle = cleanCanvasMath(
          action.title?.trim() || 'Step-by-Step Guide'
        )
        const headerH = sc(estimateTextHeight(headerTitle, 28, 60, 34, 30))
        const stepBodies = steps.map((s) =>
          cleanCanvasMath(`${s.heading}\n${s.content}`)
        )
        const stepHeights = stepBodies.map((body) =>
          sc(estimateTextHeight(body, 32, 80, 29, 36))
        )
        const stepGap = sc(14)
        const estTotalH =
          headerH + stepGap + stepHeights.reduce((a, b) => a + b + stepGap, 0)

        focusBounds(
          editor,
          { x: originX, y: currentY, w: cardW, h: estTotalH },
          340
        )

        const headerId = createShapeId()
        editor.createShape({
          id: headerId,
          type: 'geo',
          x: originX,
          y: currentY,
          opacity: 0.05,
          meta,
          props: {
            geo: 'rectangle',
            w: cardW,
            h: headerH,
            color: baseColor,
            fill: 'solid',
            dash: 'draw',
            size: 'm',
            font: 'draw',
            align: 'start',
            verticalAlign: 'middle',
            scale: ps,
            richText: toRichText(headerTitle),
          },
        })
        createdIds.push(headerId)
        await animatePopBox(
          editor,
          headerId,
          { x: originX, y: currentY, w: cardW, h: headerH },
          210
        )
        const actualHeaderBottom = getActualBottom(
          editor,
          headerId,
          currentY + headerH
        )
        currentY = actualHeaderBottom + stepGap

        for (let i = 0; i < steps.length; i++) {
          const step = steps[i]
          const body = stepBodies[i]
          const stepH = stepHeights[i]
          const stepId = createShapeId()
          editor.createShape({
            id: stepId,
            type: 'geo',
            x: originX,
            y: currentY,
            opacity: 0.05,
            meta,
            props: {
              geo: 'rectangle',
              w: cardW,
              h: stepH,
              color: step.highlight ? 'orange' : baseColor,
              fill: step.highlight ? 'solid' : 'semi',
              dash: 'draw',
              size: 's',
              font: 'draw',
              align: 'start',
              verticalAlign: 'middle',
              scale: ps,
              richText: toRichText(body),
            },
          })
          createdIds.push(stepId)
          await animatePopBox(
            editor,
            stepId,
            { x: originX, y: currentY, w: cardW, h: stepH },
            210
          )
          const actualStepBottom = getActualBottom(
            editor,
            stepId,
            currentY + stepH
          )
          currentY = actualStepBottom + stepGap
        }

        blockCursor = { x: originX, y: currentY + sc(48) }
        finalizePaperAction()
        continue
      }

      if (action.type === 'flowchart' && action.nodes && action.nodes.length > 0) {
        const g = new dagre.graphlib.Graph()
        g.setGraph({
          rankdir:
            isPaperMode && action.nodes.length > 2
              ? 'TB'
              : action.direction || 'TB',
          nodesep: sc(65),
          ranksep: sc(88),
          marginx: sc(20),
          marginy: sc(20),
        })
        g.setDefaultEdgeLabel(() => ({}))

        const nodeDims = new Map<string, { w: number; h: number }>()
        for (const node of action.nodes) {
          const cleanLabel = cleanCanvasMath(node.label)
          const rawW = Math.min(280, Math.max(175, cleanLabel.length * 10 + 48))
          const rawH = estimateTextHeight(
            cleanLabel,
            Math.max(13, Math.floor((rawW - 36) / 10.5)),
            74,
            28,
            34
          )
          const w = sc(rawW)
          const h = sc(rawH)
          nodeDims.set(node.id, { w, h })
          g.setNode(node.id, { width: w, height: h })
        }

        for (const edge of action.edges || []) {
          if (nodeDims.has(edge.from) && nodeDims.has(edge.to)) {
            g.setEdge(edge.from, edge.to)
          }
        }

        dagre.layout(g)

        const originX = blockCursor.x
        let contentTopY = blockCursor.y

        const graphInfo = g.graph()
        const graphW = Math.max(sc(360), graphInfo.width || sc(420))
        const graphH = Math.max(
          sc(240),
          (graphInfo.height || sc(300)) + (action.title ? sc(48) : 0)
        )
        focusBounds(editor, { x: originX, y: contentTopY, w: graphW, h: graphH }, 350)

        if (action.title) {
          const cleanTitle = cleanCanvasMath(action.title)
          const titleId = createShapeId()
          editor.createShape({
            id: titleId,
            type: 'text',
            x: originX,
            y: contentTopY,
            opacity: 0.3,
            meta,
            props: {
              richText: toRichText(cleanTitle.slice(0, 1)),
              color: validColor(action.color || 'black'),
              size: 'l',
              font: 'draw',
              scale: ps,
            },
          })
          createdIds.push(titleId)
          await animateWriteText(editor, titleId, cleanTitle, 200)
          contentTopY += sc(48)
        }

        const nodeRects = new Map<
          string,
          { x: number; y: number; w: number; h: number }
        >()
        let maxBottomY = contentTopY

        for (const node of action.nodes) {
          const pos = g.node(node.id)
          const dim = nodeDims.get(node.id)
          if (!pos || !dim) continue

          const x = originX + pos.x - dim.w / 2
          const y = contentTopY + pos.y - dim.h / 2
          nodeRects.set(node.id, { x, y, w: dim.w, h: dim.h })
          maxBottomY = Math.max(maxBottomY, y + dim.h)

          const nodeId = createShapeId()
          editor.createShape({
            id: nodeId,
            type: 'geo',
            x,
            y,
            opacity: 0.05,
            meta,
            props: {
              geo: node.shape || 'rectangle',
              w: dim.w,
              h: dim.h,
              color: validColor(node.color || action.color || 'blue'),
              fill: 'semi',
              dash: 'draw',
              size: 's',
              font: 'draw',
              align: 'middle',
              verticalAlign: 'middle',
              scale: ps,
              richText: rich(node.label),
            },
          })
          createdIds.push(nodeId)
          await animatePopBox(editor, nodeId, { x, y, w: dim.w, h: dim.h }, 180)
          const actualBounds = editor.getShapePageBounds(nodeId)
          if (actualBounds) {
            nodeRects.set(node.id, {
              x: actualBounds.x,
              y: actualBounds.y,
              w: actualBounds.w,
              h: actualBounds.h,
            })
            maxBottomY = Math.max(maxBottomY, actualBounds.y + actualBounds.h)
          }
        }

        for (const edge of action.edges || []) {
          const fromRect = nodeRects.get(edge.from)
          const toRect = nodeRects.get(edge.to)
          if (!fromRect || !toRect) continue

          const startPt = rectEdgePoint(fromRect, {
            x: toRect.x + toRect.w / 2,
            y: toRect.y + toRect.h / 2,
          })
          const endPt = rectEdgePoint(toRect, {
            x: fromRect.x + fromRect.w / 2,
            y: fromRect.y + fromRect.h / 2,
          })

          const dx = endPt.x - startPt.x
          const dy = endPt.y - startPt.y
          const edgeId = createShapeId()
          editor.createShape({
            id: edgeId,
            type: 'arrow',
            x: startPt.x,
            y: startPt.y,
            opacity: 0.25,
            meta,
            props: {
              color: 'black',
              size: 's',
              dash: 'draw',
              font: 'draw',
              start: { x: 0, y: 0 },
              end: { x: dx * 0.05, y: dy * 0.05 },
              text: cleanCanvasMath(edge.label || ''),
              arrowheadEnd: 'arrow',
              scale: ps,
            },
          })
          createdIds.push(edgeId)
          await animateStrokeDraw(editor, edgeId, dx, dy, 150)
        }

        blockCursor = { x: originX, y: maxBottomY + sc(64) }
        finalizePaperAction()
        continue
      }

      if (action.type === 'equation_steps' && action.lines && action.lines.length > 0) {
        const lines = action.lines
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        const originY = blockCursor.y

        const cleanedLines = lines.map((l) => ({
          lhs: cleanCanvasMath(l.lhs || ''),
          op: cleanCanvasMath(l.op ?? '='),
          rhs: cleanCanvasMath(l.rhs || ''),
          note: l.note?.trim() ? cleanCanvasMath(l.note.trim()) : '',
          operation: Boolean(l.operation),
          highlight: Boolean(l.highlight),
        }))

        const maxLhsLen = Math.max(4, ...cleanedLines.map((l) => l.lhs.length))
        const maxRhsLen = Math.max(4, ...cleanedLines.map((l) => l.rhs.length))
        let lhsW = sc(Math.max(120, Math.min(320, maxLhsLen * 14 + 32)))
        const opW = sc(40)
        let rhsW = sc(Math.max(120, Math.min(320, maxRhsLen * 14 + 32)))
        const hasNotes = cleanedLines.some((l) => Boolean(l.note))
        let noteW = hasNotes ? sc(265) : 0
        const noteGap = hasNotes ? sc(24) : 0
        const padX = sc(28)
        const padY = sc(22)

        if (isPaperMode) {
          const fixedW = padX * 2 + opW + noteGap
          const maxFlexW = Math.max(240, PAPER_MAX_W - fixedW)
          const totalFlexW = lhsW + rhsW + noteW
          if (totalFlexW > maxFlexW) {
            const scale = maxFlexW / totalFlexW
            lhsW = Math.max(sc(96), Math.floor(lhsW * scale))
            rhsW = Math.max(sc(96), Math.floor(rhsW * scale))
            if (hasNotes) {
              noteW = Math.max(sc(130), maxFlexW - lhsW - rhsW)
            }
          }
        }

        const cleanTitle = cleanCanvasMath(
          action.title?.trim() || 'Step-by-Step Solution'
        )
        const cardW = padX * 2 + lhsW + opW + rhsW + noteGap + noteW
        const headerH = sc(
          Math.max(
            46,
            estimateTextHeight(
              cleanTitle,
              Math.max(20, Math.floor((cardW - padX * 2) / Math.max(8, 14 * ps))),
              44,
              34,
              12
            )
          )
        )

        const rowHeights = cleanedLines.map((line) => {
          const lhsWrapped = Math.max(1, Math.ceil(line.lhs.length / 18))
          const rhsWrapped = Math.max(1, Math.ceil(line.rhs.length / 18))
          const noteWrapped = line.note
            ? Math.max(1, Math.ceil(line.note.length / 18))
            : 1
          const maxLines = Math.max(lhsWrapped, rhsWrapped, noteWrapped)
          return sc(Math.max(48, maxLines * 32 + 18))
        })

        const rowGap = sc(12)
        const bodyH = rowHeights.reduce((sum, h) => sum + h + rowGap, 0)
        const totalH = padY + headerH + rowGap + bodyH + padY

        focusBounds(editor, { x: originX, y: originY, w: cardW, h: totalH }, 340)

        const bgId = createShapeId()
        editor.createShape({
          id: bgId,
          type: 'geo',
          x: originX,
          y: originY,
          opacity: 0.05,
          meta,
          props: {
            geo: 'rectangle',
            w: cardW,
            h: totalH,
            color: baseColor,
            fill: 'semi',
            dash: 'draw',
            size: 's',
            scale: ps,
          },
        })
        createdIds.push(bgId)
        await animatePopBox(
          editor,
          bgId,
          { x: originX, y: originY, w: cardW, h: totalH },
          220
        )

        const titleId = createShapeId()
        editor.createShape({
          id: titleId,
          type: 'text',
          x: originX + padX,
          y: originY + padY - 2,
          opacity: 0.3,
          meta,
          props: {
            richText: toRichText(cleanTitle.slice(0, 1)),
            color: baseColor,
            size: 'm',
            font: 'draw',
            autoSize: false,
            w: textW(cardW - padX * 2),
            scale: ps,
            textAlign: 'start',
          },
        })
        createdIds.push(titleId)
        await animateWriteText(editor, titleId, cleanTitle, 180)

        const lhsX = originX + padX
        const opX = lhsX + lhsW
        const rhsX = opX + opW
        const noteX = rhsX + rhsW + noteGap
        let rowY = Math.max(
          originY + padY + headerH,
          getActualBottom(editor, titleId, originY + padY + headerH) + rowGap
        )

        for (let i = 0; i < cleanedLines.length; i++) {
          const line = cleanedLines[i]
          const rowH = rowHeights[i]
          let hlId: TLShapeId | null = null
          const rowShapeIds: TLShapeId[] = []

          if (line.highlight) {
            const targetW = lhsW + opW + rhsW + sc(20)
            hlId = createShapeId()
            editor.createShape({
              id: hlId,
              type: 'geo',
              x: lhsX - sc(10),
              y: rowY - sc(4),
              opacity: 0.2,
              meta,
              props: {
                geo: 'rectangle',
                w: 12,
                h: rowH - 2,
                color: 'light-green',
                fill: 'solid',
                size: 's',
                scale: ps,
              },
            })
            createdIds.push(hlId)
            await animateHighlightSweep(editor, hlId, targetW, 240)
          }

          const eqColor: TldrawColor = line.operation ? 'blue' : 'black'

          if (line.lhs) {
            const lhsId = createShapeId()
            editor.createShape({
              id: lhsId,
              type: 'text',
              x: lhsX,
              y: rowY,
              opacity: 0.3,
              meta,
              props: {
                richText: toRichText(line.lhs.slice(0, 1)),
                color: eqColor,
                size: 'm',
                font: 'draw',
                autoSize: false,
                w: textW(lhsW),
                scale: ps,
                textAlign: 'end',
              },
            })
            createdIds.push(lhsId)
            rowShapeIds.push(lhsId)
            await animateWriteText(editor, lhsId, line.lhs, 130)
          }

          if (line.op) {
            const opId = createShapeId()
            editor.createShape({
              id: opId,
              type: 'text',
              x: opX,
              y: rowY + 8,
              opacity: 0.05,
              meta,
              props: {
                richText: toRichText(line.op),
                color: eqColor,
                size: 'm',
                font: 'draw',
                autoSize: false,
                w: textW(opW),
                scale: ps,
                textAlign: 'middle',
              },
            })
            createdIds.push(opId)
            rowShapeIds.push(opId)
            await animateSlideFade(editor, opId, 'text', rowY, 90, 8)
          }

          if (line.rhs) {
            const rhsId = createShapeId()
            editor.createShape({
              id: rhsId,
              type: 'text',
              x: rhsX,
              y: rowY,
              opacity: 0.3,
              meta,
              props: {
                richText: toRichText(line.rhs.slice(0, 1)),
                color: eqColor,
                size: 'm',
                font: 'draw',
                autoSize: false,
                w: textW(rhsW),
                scale: ps,
                textAlign: 'start',
              },
            })
            createdIds.push(rhsId)
            rowShapeIds.push(rhsId)
            await animateWriteText(editor, rhsId, line.rhs, 130)
          }

          if (line.note) {
            const noteY = rowY + sc(3)
            const noteId = createShapeId()
            editor.createShape({
              id: noteId,
              type: 'text',
              x: noteX,
              y: noteY + 10,
              opacity: 0.05,
              meta,
              props: {
                richText: toRichText(`(${line.note})`),
                color: line.operation ? 'blue' : 'grey',
                size: 's',
                font: 'draw',
                autoSize: false,
                w: textW(noteW),
                scale: ps,
                textAlign: 'start',
              },
            })
            createdIds.push(noteId)
            rowShapeIds.push(noteId)
            await animateSlideFade(editor, noteId, 'text', noteY, 130, 10)
          }

          let actualRowBottom = rowY + rowH
          for (const sid of rowShapeIds) {
            actualRowBottom = getActualBottom(editor, sid, actualRowBottom)
          }

          if (hlId && actualRowBottom - rowY + 6 > rowH - 2) {
            editor.updateShape({
              id: hlId,
              type: 'geo',
              props: { h: Math.round(actualRowBottom - rowY + 8) },
            })
          }

          rowY = Math.max(rowY + rowH, actualRowBottom + rowGap)
        }

        const finalCardH = Math.max(totalH, rowY + padY - originY)
        if (finalCardH > totalH) {
          editor.updateShape({
            id: bgId,
            type: 'geo',
            props: { h: Math.round(finalCardH) },
          })
        }

        blockCursor = { x: originX, y: originY + finalCardH + sc(56) }
        finalizePaperAction()
        continue
      }

      if (action.type === 'geometry_diagram') {
        const preset = action.preset || 'right_triangle'
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        const originY = blockCursor.y

        const createAnimatedSeg = async (
          x1: number,
          y1: number,
          x2: number,
          y2: number,
          opts: {
            color?: TldrawColor
            size?: 's' | 'm' | 'l'
            dash?: 'draw' | 'solid' | 'dashed' | 'dotted'
            arrowEnd?: boolean
            bend?: number
            label?: string
            duration?: number
          } = {}
        ) => {
          const dx = x2 - x1
          const dy = y2 - y1
          const bend = opts.bend ?? 0
          const id = createShapeId()
          editor.createShape({
            id,
            type: 'arrow',
            x: x1,
            y: y1,
            opacity: 0.25,
            meta,
            props: {
              color: opts.color || 'black',
              size: opts.size || 'm',
              dash: opts.dash || 'draw',
              font: 'draw',
              start: { x: 0, y: 0 },
              end: { x: dx * 0.02, y: dy * 0.02 },
              bend: bend * 0.02,
              arrowheadStart: 'none',
              arrowheadEnd: opts.arrowEnd ? 'arrow' : 'none',
              scale: ps,
              text: opts.label ? cleanCanvasMath(opts.label) : '',
            },
          })
          createdIds.push(id)
          await animateStrokeDraw(editor, id, dx, dy, opts.duration ?? 210, bend)
          return id
        }

        const createAnimatedLabel = async (
          x: number,
          y: number,
          w: number,
          text: string,
          opts: {
            color?: TldrawColor
            size?: 's' | 'm' | 'l'
            align?: 'start' | 'middle' | 'end'
            duration?: number
          } = {}
        ) => {
          const id = createShapeId()
          editor.createShape({
            id,
            type: 'text',
            x,
            y: y + sc(10),
            opacity: 0.05,
            meta,
            props: {
              richText: rich(text),
              color: opts.color || 'black',
              size: opts.size || 's',
              font: 'draw',
              autoSize: false,
              w: textW(w),
              scale: ps,
              textAlign: opts.align || 'start',
            },
          })
          createdIds.push(id)
          await animateSlideFade(editor, id, 'text', y, opts.duration ?? 150, sc(10))
          return id
        }

        const createCardFrame = async (
          cardW: number,
          cardH: number,
          defaultTitle: string
        ) => {
          focusBounds(editor, { x: originX, y: originY, w: cardW, h: cardH }, 340)

          const bgId = createShapeId()
          editor.createShape({
            id: bgId,
            type: 'geo',
            x: originX,
            y: originY,
            opacity: 0.05,
            meta,
            props: {
              geo: 'rectangle',
              w: cardW,
              h: cardH,
              color: baseColor,
              fill: 'semi',
              dash: 'draw',
              size: 's',
              scale: ps,
            },
          })
          createdIds.push(bgId)
          await animatePopBox(
            editor,
            bgId,
            { x: originX, y: originY, w: cardW, h: cardH },
            220
          )

          const cleanTitle = cleanCanvasMath(action.title?.trim() || defaultTitle)
          const titleId = createShapeId()
          editor.createShape({
            id: titleId,
            type: 'text',
            x: originX + sc(24),
            y: originY + sc(18),
            opacity: 0.3,
            meta,
            props: {
              richText: toRichText(cleanTitle.slice(0, 1)),
              color: baseColor,
              size: 'm',
              font: 'draw',
              autoSize: false,
              w: textW(cardW - sc(48)),
              scale: ps,
              textAlign: 'start',
            },
          })
          createdIds.push(titleId)
          await animateWriteText(editor, titleId, cleanTitle, 170)
        }

        if (preset === 'right_triangle') {
          const cardW = sc(620)
          const cardH = sc(400)
          await createCardFrame(cardW, cardH, 'Right Triangle Diagram')

          const Ax = originX + sc(145)
          const Ay = originY + sc(310)
          const Cx = originX + sc(410)
          const Cy = originY + sc(310)
          const Bx = originX + sc(410)
          const By = originY + sc(105)

          const findCallout = (key: string) =>
            action.callouts?.find((c) => c.target?.toLowerCase() === key)?.text
          const hypText =
            action.hypotenuseLabel || findCallout('hypotenuse') || 'Hypotenuse'
          const oppText =
            action.oppositeLabel || findCallout('opposite') || 'Opposite'
          const adjText =
            action.adjacentLabel || findCallout('adjacent') || 'Adjacent'
          const thetaText = action.angleLabel || findCallout('angle') || 'θ'
          const rightText =
            action.rightAngleLabel || findCallout('right_angle') || '90°'

          await createAnimatedSeg(Ax, Ay, Cx, Cy, { color: 'green', size: 'm', duration: 220 })
          await createAnimatedSeg(Cx, Cy, Bx, By, { color: 'red', size: 'm', duration: 220 })
          await createAnimatedSeg(Ax, Ay, Bx, By, { color: 'blue', size: 'm', duration: 240 })

          const sq = sc(22)
          await createAnimatedSeg(Cx - sq, Cy, Cx - sq, Cy - sq, {
            color: 'grey',
            size: 's',
            duration: 100,
          })
          await createAnimatedSeg(Cx - sq, Cy - sq, Cx, Cy - sq, {
            color: 'grey',
            size: 's',
            duration: 100,
          })
          await createAnimatedLabel(Cx - sc(56), Cy - sc(28), sc(34), rightText, {
            color: 'grey',
            size: 's',
            align: 'end',
            duration: 110,
          })

          await createAnimatedSeg(Ax + sc(44), Ay, Ax + sc(35), Ay - sc(27), {
            color: 'violet',
            size: 's',
            bend: sc(6),
            duration: 130,
          })
          await createAnimatedLabel(Ax + sc(48), Ay - sc(30), sc(60), thetaText, {
            color: 'violet',
            size: 'm',
            align: 'start',
            duration: 110,
          })

          const hypMidX = (Ax + Bx) / 2
          const hypMidY = (Ay + By) / 2
          await createAnimatedSeg(originX + sc(198), hypMidY - sc(52), hypMidX - sc(10), hypMidY - sc(8), {
            color: 'blue',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(originX + sc(20), hypMidY - sc(70), sc(175), hypText, {
            color: 'blue',
            size: 's',
            align: 'end',
            duration: 130,
          })

          const oppMidX = Cx
          const oppMidY = (Cy + By) / 2
          await createAnimatedSeg(oppMidX + sc(42), oppMidY, oppMidX + sc(8), oppMidY, {
            color: 'red',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(oppMidX + sc(46), oppMidY - sc(14), sc(155), oppText, {
            color: 'red',
            size: 's',
            align: 'start',
            duration: 130,
          })

          const adjMidX = (Ax + Cx) / 2
          const adjMidY = Cy
          await createAnimatedSeg(adjMidX, adjMidY + sc(30), adjMidX, adjMidY + sc(8), {
            color: 'green',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(adjMidX - sc(110), adjMidY + sc(34), sc(220), adjText, {
            color: 'green',
            size: 's',
            align: 'middle',
            duration: 130,
          })

          blockCursor = { x: originX, y: originY + cardH + sc(56) }
          finalizePaperAction()
          continue
        }

        if (preset === 'circle') {
          const cardW = sc(540)
          const cardH = sc(380)
          await createCardFrame(cardW, cardH, 'Circle Diagram')

          const r = sc(105)
          const cx = originX + cardW / 2
          const cy = originY + sc(215)

          const circleId = createShapeId()
          editor.createShape({
            id: circleId,
            type: 'geo',
            x: cx - r,
            y: cy - r,
            opacity: 0.05,
            meta,
            props: {
              geo: 'ellipse',
              w: r * 2,
              h: r * 2,
              color: baseColor,
              fill: 'none',
              dash: 'draw',
              size: 'm',
              scale: ps,
            },
          })
          createdIds.push(circleId)
          await animatePopBox(
            editor,
            circleId,
            { x: cx - r, y: cy - r, w: r * 2, h: r * 2 },
            260
          )

          const dotR = sc(5)
          const dotId = createShapeId()
          editor.createShape({
            id: dotId,
            type: 'geo',
            x: cx - dotR,
            y: cy - dotR,
            meta,
            props: {
              geo: 'ellipse',
              w: dotR * 2,
              h: dotR * 2,
              color: 'black',
              fill: 'solid',
              size: 's',
              scale: ps,
            },
          })
          createdIds.push(dotId)

          if (action.centerLabel) {
            await createAnimatedLabel(cx - sc(28), cy - sc(28), sc(30), action.centerLabel, {
              color: 'black',
              size: 's',
              align: 'end',
              duration: 110,
            })
          }

          await createAnimatedSeg(cx, cy, cx + r, cy, {
            color: 'blue',
            size: 'm',
            duration: 210,
          })
          await createAnimatedSeg(cx + r + sc(28), cy, cx + r / 2, cy + sc(4), {
            color: 'blue',
            size: 's',
            arrowEnd: true,
            duration: 150,
          })
          await createAnimatedLabel(cx + r + sc(32), cy - sc(12), sc(120), action.radiusLabel || 'r', {
            color: 'blue',
            size: 's',
            align: 'start',
            duration: 130,
          })

          if (action.diameterLabel) {
            await createAnimatedSeg(cx - r, cy + sc(36), cx + r, cy + sc(36), {
              color: 'green',
              size: 's',
              dash: 'dashed',
              duration: 210,
            })
            await createAnimatedLabel(cx - sc(80), cy + r + sc(16), sc(160), action.diameterLabel, {
              color: 'green',
              size: 's',
              align: 'middle',
              duration: 130,
            })
          }

          blockCursor = { x: originX, y: originY + cardH + sc(56) }
          finalizePaperAction()
          continue
        }

        if (preset === 'axes_vectors') {
          const cardW = sc(540)
          const cardH = sc(400)
          await createCardFrame(cardW, cardH, 'Vector Diagram')

          const vectors = action.vectors || []
          const xs = [0, ...vectors.flatMap((v) => [v.from[0], v.to[0]])]
          const ys = [0, ...vectors.flatMap((v) => [v.from[1], v.to[1]])]
          const minX = Math.min(...xs)
          const maxX = Math.max(...xs, 1)
          const minY = Math.min(...ys)
          const maxY = Math.max(...ys, 1)
          const padLeft = sc(75)
          const padTop = sc(75)
          const plotW = cardW - sc(150)
          const plotH = cardH - sc(135)
          const spanX = Math.max(1, maxX - minX)
          const spanY = Math.max(1, maxY - minY)
          const scale = Math.min(plotW / spanX, plotH / spanY)

          const toCanvas = (vx: number, vy: number) => ({
            x: originX + padLeft + (vx - minX) * scale,
            y: originY + padTop + plotH - (vy - minY) * scale,
          })

          const originPt = toCanvas(0, 0)
          await createAnimatedSeg(
            originX + padLeft - sc(15),
            originPt.y,
            originX + padLeft + plotW + sc(20),
            originPt.y,
            { color: 'grey', size: 's', arrowEnd: true, duration: 170 }
          )
          await createAnimatedSeg(
            originPt.x,
            originY + padTop + plotH + sc(15),
            originPt.x,
            originY + padTop - sc(15),
            { color: 'grey', size: 's', arrowEnd: true, duration: 170 }
          )
          await createAnimatedLabel(
            originX + padLeft + plotW + sc(24),
            originPt.y - sc(12),
            sc(40),
            action.xLabel || 'x',
            { color: 'grey', size: 's', duration: 90 }
          )
          await createAnimatedLabel(
            originPt.x - sc(16),
            originY + padTop - sc(36),
            sc(40),
            action.yLabel || 'y',
            { color: 'grey', size: 's', align: 'middle', duration: 90 }
          )

          for (const vec of vectors) {
            const p1 = toCanvas(vec.from[0], vec.from[1])
            const p2 = toCanvas(vec.to[0], vec.to[1])
            const col = validColor(vec.color || 'blue')
            await createAnimatedSeg(p1.x, p1.y, p2.x, p2.y, {
              color: col,
              size: 'm',
              arrowEnd: true,
              duration: 210,
            })
            if (vec.label) {
              const midX = (p1.x + p2.x) / 2
              const midY = (p1.y + p2.y) / 2
              await createAnimatedLabel(midX + sc(8), midY - sc(24), sc(140), vec.label, {
                color: col,
                size: 's',
                duration: 120,
              })
            }
          }

          blockCursor = { x: originX, y: originY + cardH + sc(56) }
          finalizePaperAction()
          continue
        }

        const cardW = sc(540)
        const cardH = sc(380)
        await createCardFrame(cardW, cardH, 'Geometry Diagram')

        const ptsMap = new Map<string, { x: number; y: number; label?: string }>()
        const innerX = originX + sc(70)
        const innerY = originY + sc(75)
        const innerW = cardW - sc(140)
        const innerH = cardH - sc(135)

        for (const p of action.points || []) {
          const cx = innerX + (p.x / 100) * innerW
          const cy = innerY + ((100 - p.y) / 100) * innerH
          ptsMap.set(p.id, { x: cx, y: cy, label: p.label })
          if (p.label) {
            await createAnimatedLabel(cx - sc(18), cy - sc(26), sc(40), p.label, {
              color: 'black',
              size: 's',
              align: 'middle',
              duration: 100,
            })
          }
        }

        for (const seg of action.segments || []) {
          const p1 = ptsMap.get(seg.from)
          const p2 = ptsMap.get(seg.to)
          if (!p1 || !p2) continue
          const col = validColor(seg.color || 'blue')
          await createAnimatedSeg(p1.x, p1.y, p2.x, p2.y, {
            color: col,
            size: 'm',
            dash: seg.dashed ? 'dashed' : 'draw',
            arrowEnd: Boolean(seg.arrow),
            label: seg.label,
            duration: 190,
          })
        }

        blockCursor = { x: originX, y: originY + cardH + sc(56) }
        finalizePaperAction()
        continue
      }

      if (action.type === 'plot_graph') {
        const cardW = isPaperMode ? Math.min(sc(580), PAPER_MAX_W) : 580
        const cardH = sc(440)
        const originX = blockCursor.x
        const originY = blockCursor.y
        const baseColor = validColor(action.color || 'blue')

        focusBounds(editor, { x: originX, y: originY, w: cardW, h: cardH }, 340)

        const bgId = createShapeId()
        editor.createShape({
          id: bgId,
          type: 'geo',
          x: originX,
          y: originY,
          opacity: 0.05,
          meta,
          props: {
            geo: 'rectangle',
            w: cardW,
            h: cardH,
            color: baseColor,
            fill: 'semi',
            dash: 'draw',
            size: 's',
            scale: ps,
          },
        })
        createdIds.push(bgId)
        await animatePopBox(editor, bgId, { x: originX, y: originY, w: cardW, h: cardH }, 220)

        const cleanTitle = cleanCanvasMath(action.title?.trim() || 'Function Graph')
        const titleId = createShapeId()
        editor.createShape({
          id: titleId,
          type: 'text',
          x: originX + sc(24),
          y: originY + sc(18),
          opacity: 0.3,
          meta,
          props: {
            richText: toRichText(cleanTitle.slice(0, 1)),
            color: baseColor,
            size: 'm',
            font: 'draw',
            autoSize: false,
            w: textW(cardW - sc(48)),
            scale: ps,
            textAlign: 'start',
          },
        })
        createdIds.push(titleId)
        await animateWriteText(editor, titleId, cleanTitle, 170)

        const xMin = action.xRange?.[0] ?? -6
        const xMax = action.xRange?.[1] !== undefined && action.xRange[1] > xMin ? action.xRange[1] : xMin + 12
        const yMin = action.yRange?.[0] ?? -6
        const yMax = action.yRange?.[1] !== undefined && action.yRange[1] > yMin ? action.yRange[1] : yMin + 12

        const plotX = originX + sc(66)
        const plotY = originY + sc(70)
        const plotW = cardW - sc(104)
        const plotH = cardH - sc(124)

        const mapX = (x: number) => plotX + ((x - xMin) / (xMax - xMin)) * plotW
        const mapY = (y: number) => plotY + plotH - ((y - yMin) / (yMax - yMin)) * plotH

        const drawLine = async (
          x1: number,
          y1: number,
          x2: number,
          y2: number,
          opts: {
            color?: TldrawColor
            size?: 's' | 'm'
            dash?: 'solid' | 'draw' | 'dashed'
            arrowEnd?: boolean
            opacity?: number
            animate?: boolean
          } = {}
        ) => {
          const dx = x2 - x1
          const dy = y2 - y1
          const id = createShapeId()
          editor.createShape({
            id,
            type: 'arrow',
            x: x1,
            y: y1,
            opacity: opts.animate ? 0.25 : opts.opacity ?? 1,
            meta,
            props: {
              color: opts.color || 'grey',
              size: opts.size || 's',
              dash: opts.dash || 'solid',
              font: 'draw',
              start: { x: 0, y: 0 },
              end: opts.animate ? { x: dx * 0.02, y: dy * 0.02 } : { x: dx, y: dy },
              arrowheadStart: 'none',
              arrowheadEnd: opts.arrowEnd ? 'arrow' : 'none',
              scale: ps,
            },
          })
          createdIds.push(id)
          if (opts.animate) {
            await animateStrokeDraw(editor, id, dx, dy, 170)
          }
        }

        // Subtle grid lines (5 steps)
        const steps = 6
        for (let i = 0; i <= steps; i++) {
          const gx = plotX + (i / steps) * plotW
          const gy = plotY + (i / steps) * plotH
          await drawLine(gx, plotY, gx, plotY + plotH, {
            color: 'grey',
            dash: 'solid',
            opacity: 0.22,
          })
          await drawLine(plotX, gy, plotX + plotW, gy, {
            color: 'grey',
            dash: 'solid',
            opacity: 0.22,
          })
        }

        // X and Y axes
        const axisY = yMin <= 0 && yMax >= 0 ? mapY(0) : plotY + plotH
        const axisX = xMin <= 0 && xMax >= 0 ? mapX(0) : plotX
        await drawLine(plotX - sc(8), axisY, plotX + plotW + sc(12), axisY, {
          color: 'black',
          size: 's',
          dash: 'draw',
          arrowEnd: true,
          animate: true,
        })
        await drawLine(axisX, plotY + plotH + sc(8), axisX, plotY - sc(12), {
          color: 'black',
          size: 's',
          dash: 'draw',
          arrowEnd: true,
          animate: true,
        })

        // Min/Max tick labels
        const addTickLabel = (x: number, y: number, txt: string, align: 'start' | 'middle' | 'end' = 'middle') => {
          const tid = createShapeId()
          editor.createShape({
            id: tid,
            type: 'text',
            x,
            y,
            meta,
            props: {
              richText: toRichText(txt),
              color: 'grey',
              size: 's',
              font: 'draw',
              autoSize: false,
              w: textW(sc(48)),
              scale: ps,
              textAlign: align,
            },
          })
          createdIds.push(tid)
        }
        addTickLabel(plotX - sc(24), axisY + sc(6), String(Number(xMin.toFixed(1))), 'middle')
        addTickLabel(plotX + plotW - sc(24), axisY + sc(6), String(Number(xMax.toFixed(1))), 'middle')
        addTickLabel(axisX - sc(54), plotY - sc(10), String(Number(yMax.toFixed(1))), 'end')
        addTickLabel(axisX - sc(54), plotY + plotH - sc(12), String(Number(yMin.toFixed(1))), 'end')

        // Plot each mathematical curve
        const curves = action.curves || []
        let legendY = originY + sc(58)
        for (const curve of curves) {
          const fn = compileMathExpr(curve.expr)
          if (!fn) continue

          const col = validColor(curve.color || baseColor)
          const samples = 90
          const segments: TLDrawShapeSegment[] = []
          let currentPts: Array<{ x: number; y: number }> = []
          let prevPy: number | null = null

          for (let i = 0; i <= samples; i++) {
            const xVal = xMin + (i / samples) * (xMax - xMin)
            let yVal: number
            try {
              yVal = fn(xVal)
            } catch {
              yVal = NaN
            }

            const yMargin = (yMax - yMin) * 0.08
            const inRange =
              Number.isFinite(yVal) &&
              yVal >= yMin - yMargin &&
              yVal <= yMax + yMargin

            if (!inRange) {
              if (currentPts.length >= 2) {
                segments.push({ type: 'free', points: currentPts })
              }
              currentPts = []
              prevPy = null
              continue
            }

            const px = mapX(xVal) - plotX
            const py = mapY(yVal) - plotY
            if (prevPy !== null && Math.abs(py - prevPy) > plotH * 0.72) {
              if (currentPts.length >= 2) {
                segments.push({ type: 'free', points: currentPts })
              }
              currentPts = []
            }
            currentPts.push({ x: Number(px.toFixed(2)), y: Number(py.toFixed(2)) })
            prevPy = py
          }

          if (currentPts.length >= 2) {
            segments.push({ type: 'free', points: currentPts })
          }

          if (segments.length > 0) {
            const curveId = createShapeId()
            editor.createShape({
              id: curveId,
              type: 'draw',
              x: plotX,
              y: plotY,
              opacity: 0.3,
              meta,
              props: {
                color: col,
                fill: 'none',
                dash: curve.dashed ? 'dashed' : 'draw',
                size: 'm',
                scale: ps,
                segments: [
                  {
                    type: segments[0].type,
                    points: segments[0].points.slice(0, 1),
                  },
                ],
                isComplete: true,
                isClosed: false,
                isPen: false,
              },
            })
            createdIds.push(curveId)
            await animateCurveDraw(editor, curveId, segments, 340)
          }

          if (curve.label) {
            const legId = createShapeId()
            editor.createShape({
              id: legId,
              type: 'text',
              x: originX + cardW - sc(220),
              y: legendY + sc(10),
              opacity: 0.05,
              meta,
              props: {
                richText: rich(curve.label),
                color: col,
                size: 's',
                font: 'draw',
                autoSize: false,
                w: textW(sc(196)),
                scale: ps,
                textAlign: 'end',
              },
            })
            createdIds.push(legId)
            await animateSlideFade(editor, legId, 'text', legendY, 130, sc(10))
            legendY += sc(24)
          }
        }

        // Plot highlighted points (roots, vertices, intersections)
        for (const pt of action.plotPoints || []) {
          if (pt.x < xMin || pt.x > xMax || pt.y < yMin || pt.y > yMax) continue
          const cx = mapX(pt.x)
          const cy = mapY(pt.y)
          const col = validColor(pt.color || 'red')
          const dotR = sc(6)

          const dotId = createShapeId()
          editor.createShape({
            id: dotId,
            type: 'geo',
            x: cx - dotR,
            y: cy - dotR,
            opacity: 0.05,
            meta,
            props: {
              geo: 'ellipse',
              w: dotR * 2,
              h: dotR * 2,
              color: col,
              fill: 'solid',
              size: 's',
              scale: ps,
            },
          })
          createdIds.push(dotId)
          await animatePopBox(editor, dotId, { x: cx - dotR, y: cy - dotR, w: dotR * 2, h: dotR * 2 }, 150)

          if (pt.label) {
            const lblY = cy - sc(28)
            const lblId = createShapeId()
            editor.createShape({
              id: lblId,
              type: 'text',
              x: cx + sc(10),
              y: lblY + sc(10),
              opacity: 0.05,
              meta,
              props: {
                richText: rich(pt.label),
                color: col,
                size: 's',
                font: 'draw',
                autoSize: false,
                w: textW(sc(160)),
                scale: ps,
                textAlign: 'start',
              },
            })
            createdIds.push(lblId)
            await animateSlideFade(editor, lblId, 'text', lblY, 130, sc(10))
          }
        }

        blockCursor = { x: originX, y: originY + cardH + sc(56) }
        finalizePaperAction()
        continue
      }

      if (action.type === 'callout_note' && (action.text || action.title)) {
        const fullText = [action.title, action.text].filter(Boolean).join('\n\n')
        const targetY = blockCursor.y
        const noteSize = sc(220)
        focusBounds(
          editor,
          { x: blockCursor.x, y: targetY, w: noteSize, h: noteSize },
          300
        )

        const noteId = createShapeId()
        editor.createShape({
          id: noteId,
          type: 'note',
          x: blockCursor.x,
          y: targetY + 16,
          opacity: 0.05,
          meta,
          props: {
            color: validColor(action.color || 'yellow'),
            size: 's',
            font: 'draw',
            align: 'start',
            verticalAlign: 'middle',
            scale: ps,
            richText: rich(fullText),
          },
        })
        createdIds.push(noteId)
        await animateSlideFade(editor, noteId, 'note', targetY, 210, 16)
        blockCursor = {
          x: blockCursor.x,
          y: getActualBottom(editor, noteId, targetY + noteSize) + sc(48),
        }
        finalizePaperAction()
        continue
      }

      if (action.type === 'interactive_widget') {
        const widget = action.widget || 'function_explorer'
        const est = estimateActionDimensions(action, isPaperMode)
        const cardW = isPaperMode ? Math.min(est.w, PAPER_MAX_W) : 560
        const cardH = est.h
        const originX = blockCursor.x
        const originY = blockCursor.y

        focusBounds(
          editor,
          { x: originX, y: originY, w: cardW, h: cardH },
          320
        )

        const widgetId = createShapeId()
        const shapePartial = createInteractiveWidgetShape({
          id: widgetId as ReturnType<typeof createShapeId> & { __brand?: never },
          x: originX,
          y: originY,
          w: cardW,
          h: cardH,
          meta,
          config: {
            widget,
            title:
              action.title?.trim() ||
              (widget === 'trig_triangle'
                ? 'Interactive SOH CAH TOA'
                : widget === 'physics_sim'
                  ? 'Interactive Physics Lab'
                  : widget === 'step_reveal'
                    ? 'Interactive Study Cards'
                    : 'Interactive Function Explorer'),
            color: action.color,
            xRange: action.xRange,
            yRange: action.yRange,
            curves: action.curves,
            sliders: action.sliders,
            metrics: action.metrics,
            cards: action.cards,
            simKind: action.simKind,
            initialAngle: action.initialAngle,
            initialHypotenuse: action.initialHypotenuse,
            initialSpeed: action.initialSpeed,
            initialGravity: action.initialGravity,
            initialAmplitude: action.initialAmplitude,
            initialFrequency: action.initialFrequency,
            initialWavelength: action.initialWavelength,
          },
        })
        editor.createShape(shapePartial)
        createdIds.push(widgetId)
        blockCursor = { x: originX, y: originY + cardH + 56 }
        finalizePaperAction()
      }
    } catch (err) {
      console.warn('[OmniBoard] Failed to draw action:', action.type, err)
    }
  }

  if (createdIds.length > 0 && getPaperFrames(editor).length > 0) {
    reparentShapesIntoPaperPages(editor, createdIds)
  }

  if (createdIds.length > 0) {
    const createdBounds = computeCombinedBounds(editor, createdIds)
    if (isPaperMode && opts.anchorBounds && createdBounds) {
      const anchorFrame = findContainingPaperFrame(editor, {
        x: opts.anchorBounds.x + opts.anchorBounds.w / 2,
        y: opts.anchorBounds.y + opts.anchorBounds.h / 2,
      })
      const createdFrame = findContainingPaperFrame(editor, {
        x: createdBounds.x + createdBounds.w / 2,
        y: createdBounds.y + createdBounds.h / 2,
      })
      if (anchorFrame && createdFrame && anchorFrame.id === createdFrame.id) {
        const minX = Math.min(opts.anchorBounds.x, createdBounds.x)
        const minY = Math.min(opts.anchorBounds.y, createdBounds.y)
        const maxX = Math.max(
          opts.anchorBounds.x + opts.anchorBounds.w,
          createdBounds.x + createdBounds.w
        )
        const maxY = Math.max(
          opts.anchorBounds.y + opts.anchorBounds.h,
          createdBounds.y + createdBounds.h
        )
        focusBounds(
          editor,
          { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
          420
        )
      } else {
        focusBounds(editor, createdBounds, 450)
      }
    } else if (drawnActionsCount > 1) {
      focusShapes(editor, createdIds)
    }
  }

  return {
    createdIds,
    drawnActionsCount,
    ...(overflowMarkdownBlocks.length > 0
      ? { overflowSummary: overflowMarkdownBlocks.join('\n\n') }
      : {}),
  }
}
