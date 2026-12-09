import { AssetRecordType, createShapeId, type Editor, type TLShapeId } from 'tldraw'
import { focusBounds } from './drawEngine'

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

  const maxSide = 520
  const scale = Math.min(1, maxSide / Math.max(nat.w, nat.h))
  const w = Math.round(nat.w * scale)
  const h = Math.round(nat.h * scale)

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

  const vp = editor.getViewportPageBounds()
  const x = Math.round(vp.x + vp.w / 2 - w / 2)
  const y = Math.round(vp.y + vp.h / 2 - h / 2)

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

  editor.select(shapeId)
  focusBounds(editor, { x, y, w, h }, 350)

  return { shapeId }
}
