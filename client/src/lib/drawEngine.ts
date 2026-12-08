import dagre from '@dagrejs/dagre'
import {
  createShapeId,
  toRichText,
  type Box,
  type Editor,
  type TLShapeId,
} from 'tldraw'
import type { DrawAction, TldrawColor } from '../types/protocol'

const AI_META_TAG = 'omniboard-ai'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

function estimateTextHeight(text: string, charsPerLine: number, minH: number): number {
  const rawLines = text.split('\n')
  let wrappedLines = 0
  for (const line of rawLines) {
    wrappedLines += Math.max(1, Math.ceil(line.length / charsPerLine))
  }
  return Math.max(minH, wrappedLines * 24 + 28)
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

function getTurnAnchor(editor: Editor): { x: number; y: number } {
  const pageBounds = editor.getCurrentPageBounds()
  if (!pageBounds) {
    const vp = editor.getViewportPageBounds()
    return { x: vp.x + 80, y: vp.y + 80 }
  }
  if (pageBounds.w > 2200) {
    return { x: pageBounds.x, y: pageBounds.y + pageBounds.h + 100 }
  }
  return { x: pageBounds.x + pageBounds.w + 100, y: pageBounds.y }
}

function computeCombinedBounds(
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

export function focusShapes(editor: Editor, ids: TLShapeId[]): void {
  const bounds = computeCombinedBounds(editor, ids)
  if (!bounds) return

  // Enforce a minimum viewport target and cap zoom at 100% so small notes don't over-zoom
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
      animation: { duration: 450 },
    }
  )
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
  turnId: string
): Promise<{ createdIds: TLShapeId[]; drawnActionsCount: number }> {
  const createdIds: TLShapeId[] = []
  let drawnActionsCount = 0
  const meta = { createdBy: AI_META_TAG, turnId }

  let blockCursor = getTurnAnchor(editor)

  for (const action of actions) {
    const beforeCount = createdIds.length
    try {
      if (action.type === 'highlight_shape' && action.targetShapeId) {
        const targetBounds = editor.getShapePageBounds(
          action.targetShapeId as TLShapeId
        )
        if (!targetBounds) continue

        const pad = 16
        const color = validColor(action.color || 'red')
        const boxId = createShapeId()
        editor.createShape({
          id: boxId,
          type: 'geo',
          x: targetBounds.x - pad,
          y: targetBounds.y - pad,
          meta,
          props: {
            geo: 'rectangle',
            w: Math.max(48, targetBounds.w + pad * 2),
            h: Math.max(48, targetBounds.h + pad * 2),
            color,
            fill: 'none',
            dash: 'dashed',
            size: 'm',
          },
        })
        createdIds.push(boxId)

        if (action.label) {
          const labelId = createShapeId()
          editor.createShape({
            id: labelId,
            type: 'text',
            x: targetBounds.x - pad,
            y: targetBounds.y - pad - 30,
            meta,
            props: {
              richText: toRichText(action.label),
              color,
              size: 's',
              font: 'sans',
            },
          })
          createdIds.push(labelId)
        }

        if (createdIds.length > beforeCount) drawnActionsCount++
        await sleep(160)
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
        const boxW = 240
        const boxH = estimateTextHeight(noteText, 24, 80)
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

        const boxId = createShapeId()
        editor.createShape({
          id: boxId,
          type: 'geo',
          x: boxX,
          y: boxY,
          meta,
          props: {
            geo: 'rectangle',
            w: boxW,
            h: boxH,
            color,
            fill: 'semi',
            size: 's',
            font: 'sans',
            align: 'start',
            verticalAlign: 'middle',
            richText: toRichText(noteText),
          },
        })
        createdIds.push(boxId)

        const boxRect = { x: boxX, y: boxY, w: boxW, h: boxH }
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

        const arrowId = createShapeId()
        editor.createShape({
          id: arrowId,
          type: 'arrow',
          x: startPt.x,
          y: startPt.y,
          meta,
          props: {
            color,
            size: 'm',
            start: { x: 0, y: 0 },
            end: { x: endPt.x - startPt.x, y: endPt.y - startPt.y },
            arrowheadEnd: 'arrow',
          },
        })
        createdIds.push(arrowId)

        if (createdIds.length > beforeCount) drawnActionsCount++
        await sleep(180)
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

        const cardW = 400
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        let currentY = blockCursor.y

        const headerTitle = action.title?.trim() || 'Step-by-Step Guide'
        const headerH = 54
        const headerId = createShapeId()
        editor.createShape({
          id: headerId,
          type: 'geo',
          x: originX,
          y: currentY,
          meta,
          props: {
            geo: 'rectangle',
            w: cardW,
            h: headerH,
            color: baseColor,
            fill: 'solid',
            size: 'm',
            font: 'sans',
            align: 'start',
            verticalAlign: 'middle',
            richText: toRichText(headerTitle),
          },
        })
        createdIds.push(headerId)
        currentY += headerH + 12

        for (const step of steps) {
          const body = `${step.heading}\n${step.content}`
          const stepH = estimateTextHeight(body, 38, 72)
          const stepId = createShapeId()
          editor.createShape({
            id: stepId,
            type: 'geo',
            x: originX,
            y: currentY,
            meta,
            props: {
              geo: 'rectangle',
              w: cardW,
              h: stepH,
              color: step.highlight ? 'orange' : baseColor,
              fill: step.highlight ? 'solid' : 'semi',
              size: 's',
              font: 'sans',
              align: 'start',
              verticalAlign: 'middle',
              richText: toRichText(body),
            },
          })
          createdIds.push(stepId)
          currentY += stepH + 10
          await sleep(220)
        }

        blockCursor = { x: originX, y: currentY + 56 }
        if (createdIds.length > beforeCount) drawnActionsCount++
        continue
      }

      if (action.type === 'flowchart' && action.nodes && action.nodes.length > 0) {
        const g = new dagre.graphlib.Graph()
        g.setGraph({
          rankdir: action.direction || 'TB',
          nodesep: 55,
          ranksep: 75,
          marginx: 20,
          marginy: 20,
        })
        g.setDefaultEdgeLabel(() => ({}))

        const nodeDims = new Map<string, { w: number; h: number }>()
        for (const node of action.nodes) {
          const w = Math.min(260, Math.max(170, node.label.length * 8 + 48))
          const h = estimateTextHeight(node.label, 20, 68)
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

        if (action.title) {
          const titleId = createShapeId()
          editor.createShape({
            id: titleId,
            type: 'text',
            x: originX,
            y: contentTopY,
            meta,
            props: {
              richText: toRichText(action.title),
              color: validColor(action.color || 'black'),
              size: 'l',
              font: 'sans',
            },
          })
          createdIds.push(titleId)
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
            meta,
            props: {
              geo: node.shape || 'rectangle',
              w: dim.w,
              h: dim.h,
              color: validColor(node.color || action.color || 'blue'),
              fill: 'semi',
              size: 's',
              font: 'sans',
              align: 'middle',
              verticalAlign: 'middle',
              richText: toRichText(node.label),
            },
          })
          createdIds.push(nodeId)
          await sleep(140)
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

          const edgeId = createShapeId()
          editor.createShape({
            id: edgeId,
            type: 'arrow',
            x: startPt.x,
            y: startPt.y,
            meta,
            props: {
              color: 'black',
              size: 's',
              start: { x: 0, y: 0 },
              end: { x: endPt.x - startPt.x, y: endPt.y - startPt.y },
              text: edge.label || '',
              arrowheadEnd: 'arrow',
            },
          })
          createdIds.push(edgeId)
          await sleep(90)
        }

        blockCursor = { x: originX, y: maxBottomY + 64 }
        if (createdIds.length > beforeCount) drawnActionsCount++
        continue
      }

      if (action.type === 'equation_steps' && action.lines && action.lines.length > 0) {
        const lines = action.lines
        const baseColor = validColor(action.color || 'blue')
        const originX = blockCursor.x
        const originY = blockCursor.y

        const maxLhsLen = Math.max(4, ...lines.map((l) => (l.lhs || '').length))
        const maxRhsLen = Math.max(4, ...lines.map((l) => (l.rhs || '').length))
        const lhsW = Math.max(110, Math.min(280, maxLhsLen * 13 + 24))
        const opW = 40
        const rhsW = Math.max(110, Math.min(280, maxRhsLen * 13 + 24))
        const hasNotes = lines.some((l) => Boolean(l.note?.trim()))
        const noteW = hasNotes ? 215 : 0
        const noteGap = hasNotes ? 22 : 0
        const padX = 28
        const padY = 22
        const headerH = 44

        const rowHeights = lines.map((line) => {
          const lhsWrapped = Math.max(1, Math.ceil((line.lhs || '').length / 22))
          const rhsWrapped = Math.max(1, Math.ceil((line.rhs || '').length / 22))
          const noteWrapped = line.note
            ? Math.max(1, Math.ceil(line.note.length / 26))
            : 1
          const maxLines = Math.max(lhsWrapped, rhsWrapped, noteWrapped)
          return Math.max(40, maxLines * 26 + 12)
        })

        const cardW = padX * 2 + lhsW + opW + rhsW + noteGap + noteW
        const bodyH = rowHeights.reduce((sum, h) => sum + h, 0)
        const totalH = padY + headerH + bodyH + padY

        // Background whiteboard card
        const bgId = createShapeId()
        editor.createShape({
          id: bgId,
          type: 'geo',
          x: originX,
          y: originY,
          meta,
          props: {
            geo: 'rectangle',
            w: cardW,
            h: totalH,
            color: baseColor,
            fill: 'semi',
            size: 's',
          },
        })
        createdIds.push(bgId)

        // Header title
        const titleId = createShapeId()
        editor.createShape({
          id: titleId,
          type: 'text',
          x: originX + padX,
          y: originY + padY - 2,
          meta,
          props: {
            richText: toRichText(action.title?.trim() || 'Step-by-Step Solution'),
            color: baseColor,
            size: 'm',
            font: 'sans',
            autoSize: false,
            w: cardW - padX * 2,
            textAlign: 'start',
          },
        })
        createdIds.push(titleId)

        const lhsX = originX + padX
        const opX = lhsX + lhsW
        const rhsX = opX + opW
        const noteX = rhsX + rhsW + noteGap
        let rowY = originY + padY + headerH

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          const rowH = rowHeights[i]

          if (line.highlight) {
            const hlId = createShapeId()
            editor.createShape({
              id: hlId,
              type: 'geo',
              x: lhsX - 10,
              y: rowY - 4,
              meta,
              props: {
                geo: 'rectangle',
                w: lhsW + opW + rhsW + 20,
                h: rowH - 2,
                color: 'light-green',
                fill: 'solid',
                size: 's',
              },
            })
            createdIds.push(hlId)
          }

          const eqColor: TldrawColor = line.operation ? 'blue' : 'black'

          if (line.lhs) {
            const lhsId = createShapeId()
            editor.createShape({
              id: lhsId,
              type: 'text',
              x: lhsX,
              y: rowY,
              meta,
              props: {
                richText: toRichText(line.lhs),
                color: eqColor,
                size: 'm',
                font: 'sans',
                autoSize: false,
                w: lhsW,
                textAlign: 'end',
              },
            })
            createdIds.push(lhsId)
          }

          if (line.op ?? '=') {
            const opId = createShapeId()
            editor.createShape({
              id: opId,
              type: 'text',
              x: opX,
              y: rowY,
              meta,
              props: {
                richText: toRichText(line.op ?? '='),
                color: eqColor,
                size: 'm',
                font: 'sans',
                autoSize: false,
                w: opW,
                textAlign: 'middle',
              },
            })
            createdIds.push(opId)
          }

          if (line.rhs) {
            const rhsId = createShapeId()
            editor.createShape({
              id: rhsId,
              type: 'text',
              x: rhsX,
              y: rowY,
              meta,
              props: {
                richText: toRichText(line.rhs),
                color: eqColor,
                size: 'm',
                font: 'sans',
                autoSize: false,
                w: rhsW,
                textAlign: 'start',
              },
            })
            createdIds.push(rhsId)
          }

          if (line.note?.trim()) {
            const noteId = createShapeId()
            editor.createShape({
              id: noteId,
              type: 'text',
              x: noteX,
              y: rowY + 3,
              meta,
              props: {
                richText: toRichText(`(${line.note.trim()})`),
                color: line.operation ? 'blue' : 'grey',
                size: 's',
                font: 'sans',
                autoSize: false,
                w: noteW,
                textAlign: 'start',
              },
            })
            createdIds.push(noteId)
          }

          rowY += rowH
          await sleep(200)
        }

        blockCursor = { x: originX, y: originY + totalH + 56 }
        if (createdIds.length > beforeCount) drawnActionsCount++
        continue
      }

      if (action.type === 'callout_note' && (action.text || action.title)) {
        const fullText = [action.title, action.text].filter(Boolean).join('\n\n')
        const noteId = createShapeId()
        editor.createShape({
          id: noteId,
          type: 'note',
          x: blockCursor.x,
          y: blockCursor.y,
          meta,
          props: {
            color: validColor(action.color || 'yellow'),
            size: 's',
            font: 'sans',
            align: 'start',
            verticalAlign: 'middle',
            richText: toRichText(fullText),
          },
        })
        createdIds.push(noteId)
        blockCursor = { x: blockCursor.x, y: blockCursor.y + 240 }
        if (createdIds.length > beforeCount) drawnActionsCount++
        await sleep(160)
      }
    } catch (err) {
      console.warn('[OmniBoard] Failed to draw action:', action.type, err)
    }
  }

  if (createdIds.length > 0) {
    focusShapes(editor, createdIds)
  }

  return { createdIds, drawnActionsCount }
}
