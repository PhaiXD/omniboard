import { AssetRecordType, createShapeId, type Editor, type TLShapeId } from 'tldraw'
import { focusBounds } from './drawEngine'
import {
  PAPER_PAGE_H,
  PAPER_PAGE_W,
  getPaperFrames,
  reparentShapesIntoPaperPages,
} from './paperMode'

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read image file'))
    reader.readAsDataURL(file)
  })
}

function measureImage(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () =>
      resolve({
        w: Math.max(1, img.naturalWidth || 400),
        h: Math.max(1, img.naturalHeight || 300),
      })
    img.onerror = () => reject(new Error('Invalid image format'))
    img.src = src
  })
}

export async function insertImageFileOntoBoard(
  editor: Editor,
  file: File
): Promise<{ shapeId: TLShapeId }> {
  const dataUrl = await readFileAsDataUrl(file)
  const nat = await measureImage(dataUrl)

  const paperFrames = getPaperFrames(editor)
  const vp = editor.getViewportPageBounds()

  let w: number
  let h: number
  let x: number
  let y: number

  if (paperFrames.length > 0) {
    const vpCenterY = vp.y + vp.h / 2
    const targetFrame = paperFrames.reduce((best, cand) => {
      const bestDist = Math.abs(vpCenterY - (best.y + best.props.h / 2))
      const candDist = Math.abs(vpCenterY - (cand.y + cand.props.h / 2))
      return candDist < bestDist ? cand : best
    }, paperFrames[0])

    const fitScale = Math.min(
      1,
      (PAPER_PAGE_W - 80) / nat.w,
      (PAPER_PAGE_H - 120) / nat.h
    )
    w = Math.round(nat.w * fitScale)
    h = Math.round(nat.h * fitScale)
    x = Math.round(targetFrame.x + (PAPER_PAGE_W - w) / 2)
    y = Math.round(targetFrame.y + Math.max(48, (PAPER_PAGE_H - h) / 2))
  } else {
    const maxSide = 520
    const scale = Math.min(1, maxSide / Math.max(nat.w, nat.h))
    w = Math.round(nat.w * scale)
    h = Math.round(nat.h * scale)
    x = Math.round(vp.x + vp.w / 2 - w / 2)
    y = Math.round(vp.y + vp.h / 2 - h / 2)
  }

  const assetId = AssetRecordType.createId()
  editor.createAssets([
    {
      id: assetId,
      type: 'image',
      typeName: 'asset',
      props: {
        name: file.name || 'homework.png',
        src: dataUrl,
        w: nat.w,
        h: nat.h,
        mimeType: file.type || 'image/png',
        isAnimated: false,
      },
      meta: {},
    },
  ])

  const shapeId = createShapeId()
  editor.createShape({
    id: shapeId,
    type: 'image',
    x,
    y,
    props: {
      assetId,
      w,
      h,
    },
  })

  if (paperFrames.length > 0) {
    reparentShapesIntoPaperPages(editor, [shapeId])
  }

  editor.select(shapeId)
  focusBounds(editor, { x, y, w, h }, 350)

  return { shapeId }
}
