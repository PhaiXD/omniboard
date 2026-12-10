import type { Editor } from 'tldraw'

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
