import type { Editor, TLFrameShape, TLShape } from 'tldraw'
import { PAPER_PAGE_H, PAPER_PAGE_W } from './paperMode'

export const INK_GRID_CELL = 16
const SAMPLES_PER_CELL = 4
export const INK_LUM_THRESHOLD = 190
export const INK_SAT_THRESHOLD = 42

export interface PageInkGrid {
  cellSize: number
  cols: number
  rows: number
  occupied: Uint8Array
}

const inkGridCache = new Map<string, PageInkGrid>()

function loadImageFromSrc(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      resolve(null)
    }, 1500)

    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(ok ? img : null)
    }

    img.onload = () => finish(true)
    img.onerror = () => finish(false)
    img.src = src
    if (img.complete && img.naturalWidth > 0) {
      finish(true)
    }
  })
}

function markLocalRectOccupied(
  grid: Uint8Array,
  cols: number,
  rows: number,
  cellSize: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  padCells = 1
): void {
  const c0 = Math.max(0, Math.floor(rx / cellSize) - padCells)
  const r0 = Math.max(0, Math.floor(ry / cellSize) - padCells)
  const c1 = Math.min(cols - 1, Math.floor((rx + rw) / cellSize) + padCells)
  const r1 = Math.min(rows - 1, Math.floor((ry + rh) / cellSize) + padCells)
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      grid[r * cols + c] = 1
    }
  }
}

export async function getFrameInkGrid(
  editor: Editor,
  frame: TLFrameShape
): Promise<PageInkGrid | null> {
  const childIds = editor.getSortedChildIdsForParent(frame.id)
  const importedShapes: TLShape[] = []
  for (const cid of childIds) {
    const s = editor.getShape(cid)
    if (s?.meta?.isImportedPage) {
      importedShapes.push(s)
    }
  }
  if (importedShapes.length === 0) return null

  const frameW = frame.props.w || PAPER_PAGE_W
  const frameH = frame.props.h || PAPER_PAGE_H
  const cols = Math.ceil(frameW / INK_GRID_CELL)
  const rows = Math.ceil(frameH / INK_GRID_CELL)

  const imageShape = importedShapes.find((s) => s.type === 'image')
  const importedTextShapes = importedShapes.filter((s) => s.type === 'text')

  if (imageShape) {
    const props = imageShape.props as {
      assetId?: string
      w?: number
      h?: number
    }
    const asset = props.assetId
      ? editor.getAsset(props.assetId as Parameters<Editor['getAsset']>[0])
      : undefined
    const assetProps = asset?.props as { src?: unknown } | undefined
    const src = typeof assetProps?.src === 'string' ? assetProps.src : null

    if (src) {
      const cacheKey = `${asset!.id}:${frameW}x${frameH}:${Math.round(imageShape.x)},${Math.round(imageShape.y)}`
      const cached = inkGridCache.get(cacheKey)
      if (cached) return cached

      const img = await loadImageFromSrc(src)
      if (img) {
        const sampleW = cols * SAMPLES_PER_CELL
        const sampleH = rows * SAMPLES_PER_CELL
        const canvas = document.createElement('canvas')
        canvas.width = sampleW
        canvas.height = sampleH
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, sampleW, sampleH)

          const scaleX = sampleW / frameW
          const scaleY = sampleH / frameH
          const drawW = (props.w || frameW) * scaleX
          const drawH = (props.h || frameH) * scaleY
          ctx.drawImage(
            img,
            imageShape.x * scaleX,
            imageShape.y * scaleY,
            drawW,
            drawH
          )

          const imgData = ctx.getImageData(0, 0, sampleW, sampleH).data
          const raw = new Uint8Array(cols * rows)

          for (let r = 0; r < rows; r++) {
            const pyStart = r * SAMPLES_PER_CELL
            for (let c = 0; c < cols; c++) {
              const pxStart = c * SAMPLES_PER_CELL
              let hit = false
              for (let dy = 0; dy < SAMPLES_PER_CELL && !hit; dy++) {
                const rowOffset = (pyStart + dy) * sampleW
                for (let dx = 0; dx < SAMPLES_PER_CELL; dx++) {
                  const pIdx = (rowOffset + pxStart + dx) * 4
                  const red = imgData[pIdx]
                  const green = imgData[pIdx + 1]
                  const blue = imgData[pIdx + 2]
                  const lum = 0.2126 * red + 0.7152 * green + 0.0722 * blue
                  const sat =
                    Math.max(red, green, blue) - Math.min(red, green, blue)
                  if (lum < INK_LUM_THRESHOLD || sat > INK_SAT_THRESHOLD) {
                    hit = true
                    break
                  }
                }
              }
              if (hit) {
                raw[r * cols + c] = 1
              }
            }
          }

          const occupied = new Uint8Array(cols * rows)
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (raw[r * cols + c] === 0) continue
              for (let dr = -1; dr <= 1; dr++) {
                const rr = r + dr
                if (rr < 0 || rr >= rows) continue
                for (let dc = -1; dc <= 1; dc++) {
                  const cc = c + dc
                  if (cc < 0 || cc >= cols) continue
                  occupied[rr * cols + cc] = 1
                }
              }
            }
          }

          for (const ts of importedTextShapes) {
            const b = editor.getShapePageBounds(ts.id)
            if (b) {
              markLocalRectOccupied(
                occupied,
                cols,
                rows,
                INK_GRID_CELL,
                b.x - frame.x,
                b.y - frame.y,
                b.w,
                b.h,
                1
              )
            }
          }

          const result: PageInkGrid = {
            cellSize: INK_GRID_CELL,
            cols,
            rows,
            occupied,
          }
          if (inkGridCache.size > 60) {
            inkGridCache.clear()
          }
          inkGridCache.set(cacheKey, result)
          return result
        }
      }
    }
  }

  if (importedTextShapes.length > 0) {
    const occupied = new Uint8Array(cols * rows)
    for (const ts of importedTextShapes) {
      const b = editor.getShapePageBounds(ts.id)
      if (b) {
        markLocalRectOccupied(
          occupied,
          cols,
          rows,
          INK_GRID_CELL,
          b.x - frame.x,
          b.y - frame.y,
          b.w,
          b.h,
          1
        )
      }
    }
    return {
      cellSize: INK_GRID_CELL,
      cols,
      rows,
      occupied,
    }
  }

  return null
}

export function isRectBlankInInkGrid(
  grid: PageInkGrid,
  frame: { x: number; y: number },
  rect: { x: number; y: number; w: number; h: number }
): boolean {
  const lx = rect.x - frame.x
  const ly = rect.y - frame.y
  const c0 = Math.max(0, Math.floor(lx / grid.cellSize))
  const r0 = Math.max(0, Math.floor(ly / grid.cellSize))
  const c1 = Math.min(grid.cols - 1, Math.floor((lx + rect.w) / grid.cellSize))
  const r1 = Math.min(grid.rows - 1, Math.floor((ly + rect.h) / grid.cellSize))
  if (c1 < c0 || r1 < r0) return false

  let totalCells = 0
  let occupiedCells = 0
  for (let r = r0; r <= r1; r++) {
    const rowOff = r * grid.cols
    for (let c = c0; c <= c1; c++) {
      totalCells++
      if (grid.occupied[rowOff + c]) {
        occupiedCells++
      }
    }
  }

  const maxAllowed = Math.min(2, Math.floor(totalCells * 0.01))
  return occupiedCells <= maxAllowed
}

export function hasBlankRectOfSize(
  grid: PageInkGrid,
  minW: number,
  minH: number,
  marginCellsX = 2,
  marginCellsY = 3
): boolean {
  const minCols = Math.max(1, Math.ceil(minW / grid.cellSize))
  const minRows = Math.max(1, Math.ceil(minH / grid.cellSize))
  const startC = marginCellsX
  const endC = grid.cols - marginCellsX
  const startR = marginCellsY
  const endR = grid.rows - marginCellsY
  if (endC - startC < minCols || endR - startR < minRows) {
    return false
  }

  const stride = grid.cols + 1
  const prefix = new Int32Array((grid.rows + 1) * stride)
  for (let r = 0; r < grid.rows; r++) {
    let rowSum = 0
    for (let c = 0; c < grid.cols; c++) {
      rowSum += grid.occupied[r * grid.cols + c] ? 1 : 0
      prefix[(r + 1) * stride + (c + 1)] = prefix[r * stride + (c + 1)] + rowSum
    }
  }

  const maxAllowed = Math.min(2, Math.floor(minCols * minRows * 0.01))
  for (let r = startR; r <= endR - minRows; r++) {
    for (let c = startC; c <= endC - minCols; c++) {
      const r2 = r + minRows
      const c2 = c + minCols
      const sum =
        prefix[r2 * stride + c2] -
        prefix[r * stride + c2] -
        prefix[r2 * stride + c] +
        prefix[r * stride + c]
      if (sum <= maxAllowed) {
        return true
      }
    }
  }

  return false
}

export async function hasClearBlankSpaceInFrame(
  editor: Editor,
  frame: TLFrameShape,
  extraObstacles: Array<{ x: number; y: number; w: number; h: number }> = [],
  minW = 300,
  minH = 180
): Promise<boolean> {
  const frameW = frame.props.w || PAPER_PAGE_W
  const frameH = frame.props.h || PAPER_PAGE_H
  const cols = Math.ceil(frameW / INK_GRID_CELL)
  const rows = Math.ceil(frameH / INK_GRID_CELL)

  const baseGrid = await getFrameInkGrid(editor, frame)
  const occupied = baseGrid
    ? new Uint8Array(baseGrid.occupied)
    : new Uint8Array(cols * rows)

  const fb = editor.getShapePageBounds(frame.id) ?? {
    x: frame.x,
    y: frame.y,
    w: frameW,
    h: frameH,
  }

  for (const cid of editor.getSortedChildIdsForParent(frame.id)) {
    const s = editor.getShape(cid)
    if (!s || s.meta?.isPaperTemplate || s.meta?.isImportedPage) continue
    const b = editor.getShapePageBounds(cid)
    if (b) {
      markLocalRectOccupied(
        occupied,
        cols,
        rows,
        INK_GRID_CELL,
        b.x - fb.x,
        b.y - fb.y,
        b.w,
        b.h,
        1
      )
    }
  }

  for (const ob of extraObstacles) {
    markLocalRectOccupied(
      occupied,
      cols,
      rows,
      INK_GRID_CELL,
      ob.x - fb.x,
      ob.y - fb.y,
      ob.w,
      ob.h,
      1
    )
  }

  return hasBlankRectOfSize(
    {
      cellSize: INK_GRID_CELL,
      cols,
      rows,
      occupied,
    },
    minW,
    minH
  )
}
