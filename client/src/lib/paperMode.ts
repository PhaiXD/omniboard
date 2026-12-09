import { createShapeId, toRichText, type Editor, type TLShapeId } from 'tldraw'
import type { PaperStyle } from '../types/protocol'
import { focusBounds } from './drawEngine'

export const PAPER_PAGE_W = 794
export const PAPER_PAGE_H = 1123
export const PAPER_PAGE_GAP = 64

function buildPageTemplateIds(
  editor: Editor,
  pageNumber: number,
  paperStyle: PaperStyle
): TLShapeId[] {
  const pageIdx = pageNumber - 1
  const y0 = pageIdx * (PAPER_PAGE_H + PAPER_PAGE_GAP)
  const created: TLShapeId[] = []

  const sheetId = createShapeId()
  editor.createShape({
    id: sheetId,
    type: 'geo',
    x: 0,
    y: y0,
    isLocked: true,
    meta: {
      isPaperTemplate: true,
      isPaperPage: true,
      pageNumber,
    },
    props: {
      geo: 'rectangle',
      w: PAPER_PAGE_W,
      h: PAPER_PAGE_H,
      color: 'grey',
      fill: 'solid',
      dash: 'solid',
      size: 's',
    },
  })
  created.push(sheetId)

  // Override geo solid grey look with crisp white paper + subtle edge using a clean inner white sheet?
  // Wait: in Tldraw, 'solid' uses a tinted fill; 'fill' + 'white'? Tldraw doesn't have 'white',
  // so 'none' with subtle grey border gives pure clean white paper, or 'semi' with 'grey' is soft off-white.
  // Actually 'semi' fill in Tldraw is crisp bright white/light-tinted! Let's use fill: 'semi' + color: 'grey' for crisp bright paper!
  editor.updateShape({
    id: sheetId,
    type: 'geo',
    opacity: 0.98,
    props: {
      fill: 'semi',
      color: 'grey',
    },
  })

  // Page number header in top-right corner
  const headerId = createShapeId()
  editor.createShape({
    id: headerId,
    type: 'text',
    x: PAPER_PAGE_W - 110,
    y: y0 + 14,
    isLocked: true,
    opacity: 0.55,
    meta: {
      isPaperTemplate: true,
      pageNumber,
    },
    props: {
      richText: toRichText(`Page ${pageNumber}`),
      color: 'grey',
      size: 's',
      font: 'sans',
      autoSize: false,
      w: 90,
      textAlign: 'end',
    },
  })
  created.push(headerId)

  const step = 32
  if (paperStyle === 'ruled' || paperStyle === 'grid') {
    for (let y = y0 + 64; y <= y0 + PAPER_PAGE_H - 36; y += step) {
      const lineId = createShapeId()
      editor.createShape({
        id: lineId,
        type: 'arrow',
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
      created.push(lineId)
    }
  }

  if (paperStyle === 'grid') {
    for (let x = 24; x <= PAPER_PAGE_W - 24; x += step) {
      const lineId = createShapeId()
      editor.createShape({
        id: lineId,
        type: 'arrow',
        x,
        y: y0 + 36,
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
      created.push(lineId)
    }
  }

  if (paperStyle === 'ruled') {
    const marginId = createShapeId()
    editor.createShape({
      id: marginId,
      type: 'arrow',
      x: 78,
      y: y0 + 28,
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
    created.push(marginId)
  }

  return created
}

export function ensurePaperPages(
  editor: Editor,
  pageCount: number,
  paperStyle: PaperStyle = 'ruled'
): void {
  const existingPages = new Set<number>()
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id)
    if (shape?.meta?.isPaperPage && typeof shape.meta.pageNumber === 'number') {
      existingPages.add(shape.meta.pageNumber)
    }
  }

  const createdAll: TLShapeId[] = []
  editor.run(
    () => {
      for (let p = 1; p <= Math.max(1, pageCount); p++) {
        if (!existingPages.has(p)) {
          const ids = buildPageTemplateIds(editor, p, paperStyle)
          createdAll.push(...ids)
        }
      }
      if (createdAll.length > 0) {
        editor.sendToBack(createdAll)
      }
    },
    { history: 'ignore', ignoreShapeLock: true }
  )

  if (existingPages.size === 0) {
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
  ensurePaperPages(editor, nextPageNumber, paperStyle)
  const y0 = (nextPageNumber - 1) * (PAPER_PAGE_H + PAPER_PAGE_GAP)
  focusBounds(
    editor,
    { x: 0, y: y0, w: PAPER_PAGE_W, h: Math.min(PAPER_PAGE_H, 740) },
    400
  )
}
