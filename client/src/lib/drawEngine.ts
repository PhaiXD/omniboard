import dagre from '@dagrejs/dagre'
import {
  createShapeId,
  toRichText,
  type Box,
  type Editor,
  type TLDrawShapeSegment,
  type TLShapeId,
} from 'tldraw'
import type { DrawAction, PaperStyle, TldrawColor } from '../types/protocol'
import {
  animateCurveDraw,
  animateHighlightSweep,
  animatePopBox,
  animateSlideFade,
  animateStrokeDraw,
  animateWriteText,
} from './animations'
import { compileMathExpr } from './mathEval'
import {
  PAPER_PAGE_GAP,
  PAPER_PAGE_H,
  PAPER_PAGE_W,
  findContainingPaperFrame,
  getActiveViewportPaperFrame,
  getPaperFrames,
  insertPaperPageAfter,
  reparentShapesIntoPaperPages,
} from './paperMode'

const AI_META_TAG = 'omniboard-ai'
const PAPER_MARGIN_X = 28
const PAPER_MAX_W = PAPER_PAGE_W - PAPER_MARGIN_X * 2

export interface DrawContextOptions {
  anchorBounds?: { x: number; y: number; w: number; h: number } | null
  paperStyle?: PaperStyle
  onEnsurePaperPages?: (minPages: number) => void
}

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
  x: 'ˣ',
  t: 'ᵗ',
  k: 'ᵏ',
}

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
}

function mapScriptChars(text: string, table: Record<string, string>): string | null {
  const mapped: string[] = []
  for (const ch of text) {
    if (ch === ' ') continue
    const sub = table[ch]
    if (!sub) return null
    mapped.push(sub)
  }
  return mapped.length > 0 ? mapped.join('') : null
}

export function cleanCanvasMath(input: string): string {
  if (!input) return ''
  let s = input
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\\[|\\\]|\\\(|\\\)/g, '')

  for (let i = 0; i < 4; i++) {
    s = s.replace(
      /\\(?:text|mathrm|mathbf|textbf|mathit|textit|operatorname|vec|hat|overline|bar)\{([^{}]*)\}/g,
      '$1'
    )
  }

  for (let i = 0; i < 4; i++) {
    const next = s.replace(
      /\\(?:d?frac)\{([^{}]+)\}\{([^{}]+)\}/g,
      (_m, num: string, den: string) => {
        const cleanNum = num.trim()
        const cleanDen = den.trim()
        const wrapNum = /[+-]\s|\s[+-]/.test(cleanNum) ? `(${cleanNum})` : cleanNum
        const wrapDen = /[+-]\s|\s[+-]/.test(cleanDen) ? `(${cleanDen})` : cleanDen
        return `${wrapNum} / ${wrapDen}`
      }
    )
    if (next === s) break
    s = next
  }

  s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner: string) => {
    const trimmed = inner.trim()
    return trimmed.length <= 2 ? `√${trimmed}` : `√(${trimmed})`
  })

  const replacements: Array<[RegExp, string]> = [
    [/\\(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|log|ln|lim)\b/g, '$1'],
    [/\\theta\b/g, 'θ'],
    [/\\alpha\b/g, 'α'],
    [/\\beta\b/g, 'β'],
    [/\\gamma\b/g, 'γ'],
    [/\\delta\b/g, 'δ'],
    [/\\Delta\b/g, 'Δ'],
    [/\\pi\b/g, 'π'],
    [/\\phi\b/g, 'φ'],
    [/\\omega\b/g, 'ω'],
    [/\\Omega\b/g, 'Ω'],
    [/\\sigma\b/g, 'σ'],
    [/\\Sigma\b/g, 'Σ'],
    [/\\mu\b/g, 'μ'],
    [/\\lambda\b/g, 'λ'],
    [/\\rho\b/g, 'ρ'],
    [/\\tau\b/g, 'τ'],
    [/\\eta\b/g, 'η'],
    [/\\sum\b/g, '∑'],
    [/\\int\b/g, '∫'],
    [/\\partial\b/g, '∂'],
    [/\\nabla\b/g, '∇'],
    [/\\propto\b/g, '∝'],
    [/\\equiv\b/g, '≡'],
    [/\\perp\b/g, '⊥'],
    [/\\parallel\b/g, '∥'],
    [/\\times\b/g, '×'],
    [/\\cdot\b/g, '·'],
    [/\\div\b/g, '÷'],
    [/\\pm\b/g, '±'],
    [/\\approx\b/g, '≈'],
    [/\\neq\b|\\ne\b/g, '≠'],
    [/\\leq\b|\\le\b/g, '≤'],
    [/\\geq\b|\\ge\b/g, '≥'],
    [/\\rightarrow\b|\\to\b/g, '→'],
    [/\\leftarrow\b/g, '←'],
    [/\\infty\b/g, '∞'],
    [/\^?\\circ\b|\\degree\b/g, '°'],
    [/\\angle\b/g, '∠'],
    [/\\left\s*/g, ''],
    [/\\right\s*/g, ''],
    [/\\[,;:!]/g, ' '],
  ]
  for (const [pattern, rep] of replacements) {
    s = s.replace(pattern, rep)
  }

  // Convert braced & single-char superscripts (e.g. t^2, 10^{-3})
  s = s.replace(/\^\{([^{}]+)\}/g, (_m, inner: string) => {
    const mapped = mapScriptChars(inner.trim(), SUPERSCRIPTS)
    return mapped ?? `^(${inner.trim()})`
  })
  s = s.replace(/\^([0-9+\-=()nixtk])\b/g, (_m, ch: string) => {
    return SUPERSCRIPTS[ch] ?? `^${ch}`
  })

  // Convert braced & single-char subscripts (e.g. v_0, F_x, H_2O, C_6H_{12}O_6)
  s = s.replace(/_\{([^{}]+)\}/g, (_m, inner: string) => {
    const mapped = mapScriptChars(inner.trim(), SUBSCRIPTS)
    return mapped ?? `_${inner.trim()}`
  })
  s = s.replace(/([A-Za-z0-9)])_([0-9+\-aehijklmnoprstuvx])/g, (_m, pre: string, ch: string) => {
    return `${pre}${SUBSCRIPTS[ch] ?? `_${ch}`}`
  })

  // ASCII math & arrow shorthands
  s = s
    .replace(/<=>/g, '⇔')
    .replace(/=>/g, '⇒')
    .replace(/->/g, '→')
    .replace(/<-/g, '←')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/~=/g, '≈')
    .replace(/\+\/-/g, '±')

  // Convert '*' multiplication (e.g. 2 * 3 -> 2 × 3, g * sin(θ) -> g · sin(θ), v₀*t -> v₀ · t)
  s = s.replace(/(\d)\s*\*\s*(?=\d)/g, '$1 × ')
  s = s.replace(
    /([A-Za-z0-9)\u2070-\u209F\u0370-\u03FF²³¹⁰])\s*\*\s*(?=[A-Za-z0-9(\u0370-\u03FF√])/g,
    '$1 · '
  )

  s = s.replace(/\{([^{}]{1,24})\}/g, '$1')

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim()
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

function frameHasImportedBackground(editor: Editor, frameId: TLShapeId): boolean {
  for (const cid of editor.getSortedChildIdsForParent(frameId)) {
    const s = editor.getShape(cid)
    if (s?.meta?.isImportedPage) return true
  }
  return false
}

function estimateActionDimensions(
  action: DrawAction,
  isPaperMode: boolean
): { w: number; h: number } {
  const capW = (w: number) => (isPaperMode ? Math.min(w, PAPER_MAX_W) : w)
  switch (action.type) {
    case 'step_card': {
      const w = capW(460)
      const count = Math.max(1, action.steps?.length || 1)
      return { w, h: Math.min(820, 74 + count * 105) }
    }
    case 'equation_steps': {
      const count = Math.max(1, action.lines?.length || 2)
      return { w: capW(640), h: Math.min(760, 96 + count * 64) }
    }
    case 'flowchart': {
      const count = Math.max(2, action.nodes?.length || 3)
      const isLR = action.direction === 'LR'
      return {
        w: capW(isLR ? 640 : 480),
        h: Math.min(760, isLR ? 320 : 120 + count * 140),
      }
    }
    case 'geometry_diagram':
      return { w: capW(action.preset === 'right_triangle' ? 620 : 540), h: 400 }
    case 'plot_graph':
      return { w: capW(580), h: 440 }
    case 'callout_note':
      return { w: capW(220), h: 220 }
    default:
      return { w: capW(420), h: 260 }
  }
}

function findNonOverlappingSlotInFrame(
  frame: { x: number; y: number; props: { w: number; h: number } },
  obstacles: RectBox[],
  estW: number,
  estH: number,
  preferredAnchor?: RectBox | null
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
    return !obstacles.some((ob) => boxesOverlap(cand, ob, 14))
  }

  // 1. Check spots right around the student's question/selection first
  if (preferredAnchor) {
    const aroundCandidates: Array<{ x: number; y: number }> = [
      // Directly below the question
      { x: clampX(preferredAnchor.x), y: preferredAnchor.y + preferredAnchor.h + 20 },
      { x: minX, y: preferredAnchor.y + preferredAnchor.h + 20 },
      // To the right of the question
      { x: preferredAnchor.x + preferredAnchor.w + 22, y: Math.max(minY, preferredAnchor.y) },
      // Directly above the question
      { x: clampX(preferredAnchor.x), y: preferredAnchor.y - estH - 20 },
      // To the left of the question
      { x: preferredAnchor.x - safeW - 22, y: Math.max(minY, preferredAnchor.y) },
    ]
    for (const c of aroundCandidates) {
      if (fits({ x: c.x, y: c.y, w: safeW, h: estH })) {
        return c
      }
    }
  }

  // 2. Scan downward from anchor (or top of page) in clean increments
  const startScanY = preferredAnchor
    ? Math.max(minY, Math.min(maxY, preferredAnchor.y + preferredAnchor.h + 20))
    : minY
  const xCandidates = Array.from(
    new Set([
      preferredAnchor ? clampX(preferredAnchor.x) : minX,
      minX,
      Math.max(minX, Math.round((minX + maxX) / 2)),
    ])
  )

  for (let y = startScanY; y <= maxY; y += 28) {
    for (const x of xCandidates) {
      if (fits({ x, y, w: safeW, h: estH })) {
        return { x, y }
      }
    }
  }

  // Also scan above if we started mid-page
  for (let y = minY; y < startScanY; y += 28) {
    for (const x of xCandidates) {
      if (fits({ x, y, w: safeW, h: estH })) {
        return { x, y }
      }
    }
  }

  return null
}

function findSmartPaperAnchor(
  editor: Editor,
  preferredAnchor: RectBox | null,
  estW: number,
  estH: number,
  extraObstacles: RectBox[],
  paperStyle: PaperStyle,
  onEnsurePaperPages?: (minPages: number) => void
): { x: number; y: number } {
  const frames = getPaperFrames(editor)
  if (frames.length === 0) {
    return { x: PAPER_MARGIN_X, y: 64 }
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

  const slot = findNonOverlappingSlotInFrame(
    targetFrame,
    baseObstacles,
    estW,
    estH,
    preferredAnchor
  )
  if (slot) return slot

  const targetIdx = frames.findIndex((f) => f.id === targetFrame.id)
  const targetPageNum =
    typeof targetFrame.meta?.pageNumber === 'number'
      ? targetFrame.meta.pageNumber
      : Math.max(1, targetIdx + 1)

  // Check immediate next page ONLY if it's an editable scratch page (not an imported worksheet page)
  const nextFrame = targetIdx >= 0 ? frames[targetIdx + 1] : undefined
  if (nextFrame && !frameHasImportedBackground(editor, nextFrame.id)) {
    const nextObstacles = [
      ...getFrameObstacles(editor, nextFrame.id),
      ...extraObstacles,
    ]
    const nextSlot = findNonOverlappingSlotInFrame(
      nextFrame,
      nextObstacles,
      estW,
      estH,
      null
    )
    if (nextSlot) return nextSlot
  }

  // Insert a fresh continuation page right AFTER targetFrame (e.g. Page 4 right below Page 3)
  const newTotal = insertPaperPageAfter(editor, targetPageNum, paperStyle)
  onEnsurePaperPages?.(newTotal)
  const updatedFrames = getPaperFrames(editor)
  const insertedFrame = updatedFrames[Math.min(targetIdx + 1, updatedFrames.length - 1)]
  if (insertedFrame) {
    return {
      x: insertedFrame.x + PAPER_MARGIN_X,
      y: insertedFrame.y + 44,
    }
  }
  return {
    x: PAPER_MARGIN_X,
    y: targetFrame.y + PAPER_PAGE_H + PAPER_PAGE_GAP + 44,
  }
}

function clampActionShapesToPaperWidth(
  editor: Editor,
  actionIds: TLShapeId[]
): void {
  if (actionIds.length === 0 || getPaperFrames(editor).length === 0) return
  const b = computeCombinedBounds(editor, actionIds)
  if (!b) return

  const minLeft = PAPER_MARGIN_X - 6
  const maxRight = PAPER_PAGE_W - PAPER_MARGIN_X + 6
  let dx = 0
  if (b.x + b.w > maxRight) {
    dx = maxRight - (b.x + b.w)
  }
  if (b.x + dx < minLeft) {
    dx = minLeft - b.x
  }
  if (Math.abs(dx) < 2) return

  const updates: Array<Parameters<Editor['updateShapes']>[0][number]> = []
  for (const id of actionIds) {
    const s = editor.getShape(id)
    if (!s) continue
    updates.push({
      id: s.id,
      type: s.type,
      x: s.x + dx,
    })
  }
  if (updates.length > 0) {
    editor.updateShapes(updates)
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

export function focusBounds(
  editor: Editor,
  bounds: { x: number; y: number; w: number; h: number },
  duration = 380
): void {
  const minW = 460
  const minH = 340
  const paddedW = Math.max(bounds.w, minW)
  const paddedH = Math.max(bounds.h, minH)
  const cx = bounds.x + bounds.w / 2
  const cy = bounds.y + bounds.h / 2

  const vp = editor.getViewportScreenBounds()
  const fitZoom = Math.min(
    1,
    Math.max(0.25, Math.min((vp.w - 144) / paddedW, (vp.h - 144) / paddedH))
  )

  editor.zoomToBounds(
    {
      x: cx - paddedW / 2,
      y: cy - paddedH / 2,
      w: paddedW,
      h: paddedH,
    },
    {
      inset: 72,
      targetZoom: fitZoom,
      animation: { duration },
    }
  )
}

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
): Promise<{ createdIds: TLShapeId[]; drawnActionsCount: number }> {
  const opts: DrawContextOptions =
    typeof optionsOrCallback === 'function'
      ? { onEnsurePaperPages: optionsOrCallback }
      : optionsOrCallback || {}

  const createdIds: TLShapeId[] = []
  let drawnActionsCount = 0
  const meta = { createdBy: AI_META_TAG, turnId }
  const isPaperMode = getPaperFrames(editor).length > 0
  const paperStyle: PaperStyle = opts.paperStyle || 'ruled'

  let blockCursor = isPaperMode
    ? { x: PAPER_MARGIN_X, y: 64 }
    : getTurnAnchor(editor)
  let currentAnchorHint: RectBox | null = opts.anchorBounds ?? null
  const turnObstacles: RectBox[] = []

  for (const action of actions) {
    const beforeIdx = createdIds.length
    const isTargetedOverlay =
      (action.type === 'highlight_shape' || action.type === 'annotate_shape') &&
      Boolean(action.targetShapeId)

    if (isPaperMode && !isTargetedOverlay) {
      const est = estimateActionDimensions(action, true)
      blockCursor = findSmartPaperAnchor(
        editor,
        currentAnchorHint,
        est.w,
        est.h,
        turnObstacles,
        paperStyle,
        opts.onEnsurePaperPages
      )
    }

    const finalizePaperAction = () => {
      const actionIds = createdIds.slice(beforeIdx)
      if (actionIds.length > 0) {
        drawnActionsCount++
        if (isPaperMode) {
          clampActionShapesToPaperWidth(editor, actionIds)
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
        const targetBounds = editor.getShapePageBounds(
          action.targetShapeId as TLShapeId
        )
        if (!targetBounds) continue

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
          },
        })
        createdIds.push(boxId)
        await animatePopBox(editor, boxId, boxTarget, 220)

        if (action.label) {
          const cleanLabel = cleanCanvasMath(action.label)
          const labelY = boxTarget.y - 30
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
            },
          })
          createdIds.push(labelId)
          await animateSlideFade(editor, labelId, 'text', labelY, 180, 12)
        }

        if (createdIds.length > beforeIdx) {
          clampActionShapesToPaperWidth(editor, createdIds.slice(beforeIdx))
          drawnActionsCount++
        }
        continue
      }

      if (action.type === 'annotate_shape' && action.targetShapeId) {
        const targetBounds = editor.getShapePageBounds(
          action.targetShapeId as TLShapeId
        )
        const noteText = action.text?.trim()
        if (!targetBounds || !noteText) continue

        const color = validColor(action.color || 'green')
        const placement = action.placement || 'right'
        const boxW = 270
        const boxH = estimateTextHeight(noteText, 21, 84, 28, 34)
        const gap = 75

        let boxX = targetBounds.x + targetBounds.w + gap
        let boxY = targetBounds.y

        if (placement === 'left') {
          boxX = targetBounds.x - boxW - gap
        } else if (placement === 'top') {
          boxX = targetBounds.x
          boxY = targetBounds.y - boxH - gap
        } else if (placement === 'bottom') {
          boxX = targetBounds.x
          boxY = targetBounds.y + targetBounds.h + gap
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
          },
        })
        createdIds.push(arrowId)
        await animateStrokeDraw(editor, arrowId, dx, dy, 210)

        if (createdIds.length > beforeIdx) {
          clampActionShapesToPaperWidth(editor, createdIds.slice(beforeIdx))
          drawnActionsCount++
        }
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

        const cardW = 460
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        let currentY = blockCursor.y

        const headerTitle = cleanCanvasMath(
          action.title?.trim() || 'Step-by-Step Guide'
        )
        const headerH = estimateTextHeight(headerTitle, 28, 60, 34, 30)
        const stepBodies = steps.map((s) =>
          cleanCanvasMath(`${s.heading}\n${s.content}`)
        )
        const stepHeights = stepBodies.map((body) =>
          estimateTextHeight(body, 32, 80, 29, 36)
        )
        const estTotalH =
          headerH + 14 + stepHeights.reduce((a, b) => a + b + 14, 0)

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
        currentY = actualHeaderBottom + 14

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
          currentY = actualStepBottom + 14
        }

        blockCursor = { x: originX, y: currentY + 48 }
        finalizePaperAction()
        continue
      }

      if (action.type === 'flowchart' && action.nodes && action.nodes.length > 0) {
        const g = new dagre.graphlib.Graph()
        g.setGraph({
          rankdir: action.direction || 'TB',
          nodesep: 65,
          ranksep: 88,
          marginx: 20,
          marginy: 20,
        })
        g.setDefaultEdgeLabel(() => ({}))

        const nodeDims = new Map<string, { w: number; h: number }>()
        for (const node of action.nodes) {
          const cleanLabel = cleanCanvasMath(node.label)
          const maxNodeW = isPaperMode ? 220 : 280
          const w = Math.min(maxNodeW, Math.max(175, cleanLabel.length * 10 + 48))
          const h = estimateTextHeight(
            cleanLabel,
            Math.max(13, Math.floor((w - 36) / 10.5)),
            74,
            28,
            34
          )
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
        const graphW = Math.max(360, graphInfo.width || 420)
        const graphH = Math.max(240, (graphInfo.height || 300) + (action.title ? 48 : 0))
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
            },
          })
          createdIds.push(titleId)
          await animateWriteText(editor, titleId, cleanTitle, 200)
          contentTopY += 48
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
            },
          })
          createdIds.push(edgeId)
          await animateStrokeDraw(editor, edgeId, dx, dy, 150)
        }

        blockCursor = { x: originX, y: maxBottomY + 64 }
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
        let lhsW = Math.max(120, Math.min(320, maxLhsLen * 14 + 32))
        const opW = 40
        let rhsW = Math.max(120, Math.min(320, maxRhsLen * 14 + 32))
        const hasNotes = cleanedLines.some((l) => Boolean(l.note))
        let noteW = hasNotes ? 265 : 0
        const noteGap = hasNotes ? 24 : 0
        const padX = 28
        const padY = 22

        if (isPaperMode) {
          const fixedW = padX * 2 + opW + noteGap
          const maxFlexW = Math.max(280, PAPER_MAX_W - fixedW)
          const totalFlexW = lhsW + rhsW + noteW
          if (totalFlexW > maxFlexW) {
            const scale = maxFlexW / totalFlexW
            lhsW = Math.max(96, Math.floor(lhsW * scale))
            rhsW = Math.max(96, Math.floor(rhsW * scale))
            if (hasNotes) {
              noteW = Math.max(130, maxFlexW - lhsW - rhsW)
            }
          }
        }

        const cleanTitle = cleanCanvasMath(
          action.title?.trim() || 'Step-by-Step Solution'
        )
        const cardW = padX * 2 + lhsW + opW + rhsW + noteGap + noteW
        const headerH = Math.max(
          46,
          estimateTextHeight(
            cleanTitle,
            Math.max(20, Math.floor((cardW - padX * 2) / 14)),
            44,
            34,
            12
          )
        )

        const rowHeights = cleanedLines.map((line) => {
          const lhsWrapped = Math.max(1, Math.ceil(line.lhs.length / 18))
          const rhsWrapped = Math.max(1, Math.ceil(line.rhs.length / 18))
          const noteWrapped = line.note
            ? Math.max(1, Math.ceil(line.note.length / 18))
            : 1
          const maxLines = Math.max(lhsWrapped, rhsWrapped, noteWrapped)
          return Math.max(48, maxLines * 32 + 18)
        })

        const bodyH = rowHeights.reduce((sum, h) => sum + h + 12, 0)
        const totalH = padY + headerH + 12 + bodyH + padY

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
            w: cardW - padX * 2,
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
          getActualBottom(editor, titleId, originY + padY + headerH) + 12
        )

        for (let i = 0; i < cleanedLines.length; i++) {
          const line = cleanedLines[i]
          const rowH = rowHeights[i]
          let hlId: TLShapeId | null = null
          const rowShapeIds: TLShapeId[] = []

          if (line.highlight) {
            const targetW = lhsW + opW + rhsW + 20
            hlId = createShapeId()
            editor.createShape({
              id: hlId,
              type: 'geo',
              x: lhsX - 10,
              y: rowY - 4,
              opacity: 0.2,
              meta,
              props: {
                geo: 'rectangle',
                w: 12,
                h: rowH - 2,
                color: 'light-green',
                fill: 'solid',
                size: 's',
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
                w: lhsW,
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
                w: opW,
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
                w: rhsW,
                textAlign: 'start',
              },
            })
            createdIds.push(rhsId)
            rowShapeIds.push(rhsId)
            await animateWriteText(editor, rhsId, line.rhs, 130)
          }

          if (line.note) {
            const noteY = rowY + 3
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
                w: noteW,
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

          rowY = Math.max(rowY + rowH, actualRowBottom + 12)
        }

        const finalCardH = Math.max(totalH, rowY + padY - originY)
        if (finalCardH > totalH) {
          editor.updateShape({
            id: bgId,
            type: 'geo',
            props: { h: Math.round(finalCardH) },
          })
        }

        blockCursor = { x: originX, y: originY + finalCardH + 56 }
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
            y: y + 10,
            opacity: 0.05,
            meta,
            props: {
              richText: rich(text),
              color: opts.color || 'black',
              size: opts.size || 's',
              font: 'draw',
              autoSize: false,
              w,
              textAlign: opts.align || 'start',
            },
          })
          createdIds.push(id)
          await animateSlideFade(editor, id, 'text', y, opts.duration ?? 150, 10)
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
            x: originX + 24,
            y: originY + 18,
            opacity: 0.3,
            meta,
            props: {
              richText: toRichText(cleanTitle.slice(0, 1)),
              color: baseColor,
              size: 'm',
              font: 'draw',
              autoSize: false,
              w: cardW - 48,
              textAlign: 'start',
            },
          })
          createdIds.push(titleId)
          await animateWriteText(editor, titleId, cleanTitle, 170)
        }

        if (preset === 'right_triangle') {
          const cardW = 620
          const cardH = 400
          await createCardFrame(cardW, cardH, 'Right Triangle Diagram')

          const Ax = originX + 145
          const Ay = originY + 310
          const Cx = originX + 410
          const Cy = originY + 310
          const Bx = originX + 410
          const By = originY + 105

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

          const sq = 22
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
          await createAnimatedLabel(Cx - 56, Cy - 28, 34, rightText, {
            color: 'grey',
            size: 's',
            align: 'end',
            duration: 110,
          })

          await createAnimatedSeg(Ax + 44, Ay, Ax + 35, Ay - 27, {
            color: 'violet',
            size: 's',
            bend: 6,
            duration: 130,
          })
          await createAnimatedLabel(Ax + 48, Ay - 30, 60, thetaText, {
            color: 'violet',
            size: 'm',
            align: 'start',
            duration: 110,
          })

          const hypMidX = (Ax + Bx) / 2
          const hypMidY = (Ay + By) / 2
          await createAnimatedSeg(originX + 198, hypMidY - 52, hypMidX - 10, hypMidY - 8, {
            color: 'blue',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(originX + 20, hypMidY - 70, 175, hypText, {
            color: 'blue',
            size: 's',
            align: 'end',
            duration: 130,
          })

          const oppMidX = Cx
          const oppMidY = (Cy + By) / 2
          await createAnimatedSeg(oppMidX + 42, oppMidY, oppMidX + 8, oppMidY, {
            color: 'red',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(oppMidX + 46, oppMidY - 14, 155, oppText, {
            color: 'red',
            size: 's',
            align: 'start',
            duration: 130,
          })

          const adjMidX = (Ax + Cx) / 2
          const adjMidY = Cy
          await createAnimatedSeg(adjMidX, adjMidY + 30, adjMidX, adjMidY + 8, {
            color: 'green',
            size: 's',
            arrowEnd: true,
            duration: 160,
          })
          await createAnimatedLabel(adjMidX - 110, adjMidY + 34, 220, adjText, {
            color: 'green',
            size: 's',
            align: 'middle',
            duration: 130,
          })

          blockCursor = { x: originX, y: originY + cardH + 56 }
          finalizePaperAction()
          continue
        }

        if (preset === 'circle') {
          const cardW = 540
          const cardH = 380
          await createCardFrame(cardW, cardH, 'Circle Diagram')

          const r = 105
          const cx = originX + cardW / 2
          const cy = originY + 215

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
            },
          })
          createdIds.push(circleId)
          await animatePopBox(
            editor,
            circleId,
            { x: cx - r, y: cy - r, w: r * 2, h: r * 2 },
            260
          )

          const dotId = createShapeId()
          editor.createShape({
            id: dotId,
            type: 'geo',
            x: cx - 5,
            y: cy - 5,
            meta,
            props: {
              geo: 'ellipse',
              w: 10,
              h: 10,
              color: 'black',
              fill: 'solid',
              size: 's',
            },
          })
          createdIds.push(dotId)

          if (action.centerLabel) {
            await createAnimatedLabel(cx - 28, cy - 28, 30, action.centerLabel, {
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
          await createAnimatedSeg(cx + r + 28, cy, cx + r / 2, cy + 4, {
            color: 'blue',
            size: 's',
            arrowEnd: true,
            duration: 150,
          })
          await createAnimatedLabel(cx + r + 32, cy - 12, 120, action.radiusLabel || 'r', {
            color: 'blue',
            size: 's',
            align: 'start',
            duration: 130,
          })

          if (action.diameterLabel) {
            await createAnimatedSeg(cx - r, cy + 36, cx + r, cy + 36, {
              color: 'green',
              size: 's',
              dash: 'dashed',
              duration: 210,
            })
            await createAnimatedLabel(cx - 80, cy + r + 16, 160, action.diameterLabel, {
              color: 'green',
              size: 's',
              align: 'middle',
              duration: 130,
            })
          }

          blockCursor = { x: originX, y: originY + cardH + 56 }
          finalizePaperAction()
          continue
        }

        if (preset === 'axes_vectors') {
          const cardW = 540
          const cardH = 400
          await createCardFrame(cardW, cardH, 'Vector Diagram')

          const vectors = action.vectors || []
          const xs = [0, ...vectors.flatMap((v) => [v.from[0], v.to[0]])]
          const ys = [0, ...vectors.flatMap((v) => [v.from[1], v.to[1]])]
          const minX = Math.min(...xs)
          const maxX = Math.max(...xs, 1)
          const minY = Math.min(...ys)
          const maxY = Math.max(...ys, 1)
          const padLeft = 75
          const padTop = 75
          const plotW = cardW - 150
          const plotH = cardH - 135
          const spanX = Math.max(1, maxX - minX)
          const spanY = Math.max(1, maxY - minY)
          const scale = Math.min(plotW / spanX, plotH / spanY)

          const toCanvas = (vx: number, vy: number) => ({
            x: originX + padLeft + (vx - minX) * scale,
            y: originY + padTop + plotH - (vy - minY) * scale,
          })

          const originPt = toCanvas(0, 0)
          await createAnimatedSeg(
            originX + padLeft - 15,
            originPt.y,
            originX + padLeft + plotW + 20,
            originPt.y,
            { color: 'grey', size: 's', arrowEnd: true, duration: 170 }
          )
          await createAnimatedSeg(
            originPt.x,
            originY + padTop + plotH + 15,
            originPt.x,
            originY + padTop - 15,
            { color: 'grey', size: 's', arrowEnd: true, duration: 170 }
          )
          await createAnimatedLabel(
            originX + padLeft + plotW + 24,
            originPt.y - 12,
            40,
            action.xLabel || 'x',
            { color: 'grey', size: 's', duration: 90 }
          )
          await createAnimatedLabel(
            originPt.x - 16,
            originY + padTop - 36,
            40,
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
              await createAnimatedLabel(midX + 8, midY - 24, 140, vec.label, {
                color: col,
                size: 's',
                duration: 120,
              })
            }
          }

          blockCursor = { x: originX, y: originY + cardH + 56 }
          finalizePaperAction()
          continue
        }

        const cardW = 540
        const cardH = 380
        await createCardFrame(cardW, cardH, 'Geometry Diagram')

        const ptsMap = new Map<string, { x: number; y: number; label?: string }>()
        const innerX = originX + 70
        const innerY = originY + 75
        const innerW = cardW - 140
        const innerH = cardH - 135

        for (const p of action.points || []) {
          const cx = innerX + (p.x / 100) * innerW
          const cy = innerY + ((100 - p.y) / 100) * innerH
          ptsMap.set(p.id, { x: cx, y: cy, label: p.label })
          if (p.label) {
            await createAnimatedLabel(cx - 18, cy - 26, 40, p.label, {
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

        blockCursor = { x: originX, y: originY + cardH + 56 }
        finalizePaperAction()
        continue
      }

      if (action.type === 'plot_graph') {
        const cardW = isPaperMode ? Math.min(580, PAPER_MAX_W) : 580
        const cardH = 440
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
          },
        })
        createdIds.push(bgId)
        await animatePopBox(editor, bgId, { x: originX, y: originY, w: cardW, h: cardH }, 220)

        const cleanTitle = cleanCanvasMath(action.title?.trim() || 'Function Graph')
        const titleId = createShapeId()
        editor.createShape({
          id: titleId,
          type: 'text',
          x: originX + 24,
          y: originY + 18,
          opacity: 0.3,
          meta,
          props: {
            richText: toRichText(cleanTitle.slice(0, 1)),
            color: baseColor,
            size: 'm',
            font: 'draw',
            autoSize: false,
            w: cardW - 48,
            textAlign: 'start',
          },
        })
        createdIds.push(titleId)
        await animateWriteText(editor, titleId, cleanTitle, 170)

        const xMin = action.xRange?.[0] ?? -6
        const xMax = action.xRange?.[1] !== undefined && action.xRange[1] > xMin ? action.xRange[1] : xMin + 12
        const yMin = action.yRange?.[0] ?? -6
        const yMax = action.yRange?.[1] !== undefined && action.yRange[1] > yMin ? action.yRange[1] : yMin + 12

        const plotX = originX + 66
        const plotY = originY + 70
        const plotW = cardW - 104
        const plotH = cardH - 124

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
        await drawLine(plotX - 8, axisY, plotX + plotW + 12, axisY, {
          color: 'black',
          size: 's',
          dash: 'draw',
          arrowEnd: true,
          animate: true,
        })
        await drawLine(axisX, plotY + plotH + 8, axisX, plotY - 12, {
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
              w: 48,
              textAlign: align,
            },
          })
          createdIds.push(tid)
        }
        addTickLabel(plotX - 24, axisY + 6, String(Number(xMin.toFixed(1))), 'middle')
        addTickLabel(plotX + plotW - 24, axisY + 6, String(Number(xMax.toFixed(1))), 'middle')
        addTickLabel(axisX - 54, plotY - 10, String(Number(yMax.toFixed(1))), 'end')
        addTickLabel(axisX - 54, plotY + plotH - 12, String(Number(yMin.toFixed(1))), 'end')

        // Plot each mathematical curve
        const curves = action.curves || []
        let legendY = originY + 58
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
              x: originX + cardW - 220,
              y: legendY + 10,
              opacity: 0.05,
              meta,
              props: {
                richText: rich(curve.label),
                color: col,
                size: 's',
                font: 'draw',
                autoSize: false,
                w: 196,
                textAlign: 'end',
              },
            })
            createdIds.push(legId)
            await animateSlideFade(editor, legId, 'text', legendY, 130, 10)
            legendY += 24
          }
        }

        // Plot highlighted points (roots, vertices, intersections)
        for (const pt of action.plotPoints || []) {
          if (pt.x < xMin || pt.x > xMax || pt.y < yMin || pt.y > yMax) continue
          const cx = mapX(pt.x)
          const cy = mapY(pt.y)
          const col = validColor(pt.color || 'red')

          const dotId = createShapeId()
          editor.createShape({
            id: dotId,
            type: 'geo',
            x: cx - 6,
            y: cy - 6,
            opacity: 0.05,
            meta,
            props: {
              geo: 'ellipse',
              w: 12,
              h: 12,
              color: col,
              fill: 'solid',
              size: 's',
            },
          })
          createdIds.push(dotId)
          await animatePopBox(editor, dotId, { x: cx - 6, y: cy - 6, w: 12, h: 12 }, 150)

          if (pt.label) {
            const lblY = cy - 28
            const lblId = createShapeId()
            editor.createShape({
              id: lblId,
              type: 'text',
              x: cx + 10,
              y: lblY + 10,
              opacity: 0.05,
              meta,
              props: {
                richText: rich(pt.label),
                color: col,
                size: 's',
                font: 'draw',
                autoSize: false,
                w: 160,
                textAlign: 'start',
              },
            })
            createdIds.push(lblId)
            await animateSlideFade(editor, lblId, 'text', lblY, 130, 10)
          }
        }

        blockCursor = { x: originX, y: originY + cardH + 56 }
        finalizePaperAction()
        continue
      }

      if (action.type === 'callout_note' && (action.text || action.title)) {
        const fullText = [action.title, action.text].filter(Boolean).join('\n\n')
        const targetY = blockCursor.y
        focusBounds(
          editor,
          { x: blockCursor.x, y: targetY, w: 220, h: 220 },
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
            richText: rich(fullText),
          },
        })
        createdIds.push(noteId)
        await animateSlideFade(editor, noteId, 'note', targetY, 210, 16)
        blockCursor = {
          x: blockCursor.x,
          y: getActualBottom(editor, noteId, targetY + 220) + 48,
        }
        finalizePaperAction()
      }
    } catch (err) {
      console.warn('[OmniBoard] Failed to draw action:', action.type, err)
    }
  }

  if (createdIds.length > 0 && getPaperFrames(editor).length > 0) {
    reparentShapesIntoPaperPages(editor, createdIds)
  }

  if (createdIds.length > 0 && drawnActionsCount > 1) {
    focusShapes(editor, createdIds)
  }

  return { createdIds, drawnActionsCount }
}
