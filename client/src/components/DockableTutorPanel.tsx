import {
  GripHorizontal,
  Move,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PanelDockMode, PanelLayout } from '../types/protocol'

const LAYOUT_KEY = 'omniboard_panel_layout_v1'

const DEFAULT_LAYOUT: PanelLayout = {
  dock: 'dock-right',
  x: 60,
  y: 68,
  w: 400,
  h: 580,
}

export function loadPanelLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return DEFAULT_LAYOUT
    const parsed = JSON.parse(raw) as Partial<PanelLayout>
    const dock: PanelDockMode =
      parsed.dock === 'dock-left' || parsed.dock === 'floating'
        ? parsed.dock
        : 'dock-right'
    return {
      dock,
      x: typeof parsed.x === 'number' ? parsed.x : DEFAULT_LAYOUT.x,
      y: typeof parsed.y === 'number' ? parsed.y : DEFAULT_LAYOUT.y,
      w: typeof parsed.w === 'number' ? Math.max(340, parsed.w) : DEFAULT_LAYOUT.w,
      h: typeof parsed.h === 'number' ? Math.max(420, parsed.h) : DEFAULT_LAYOUT.h,
    }
  } catch {
    return DEFAULT_LAYOUT
  }
}

interface DockableTutorPanelProps {
  open: boolean
  onClose: () => void
  children: ReactNode
}

export function DockableTutorPanel({
  open,
  onClose,
  children,
}: DockableTutorPanelProps) {
  const [layout, setLayout] = useState<PanelLayout>(() => loadPanelLayout())
  const [snapPreview, setSnapPreview] = useState<'left' | 'right' | null>(null)
  const dragStateRef = useRef<{
    mode: 'move' | 'resize'
    startMouseX: number
    startMouseY: number
    startX: number
    startY: number
    startW: number
    startH: number
    undockedFromDock: boolean
  } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout))
    } catch {
      // ignore storage errors
    }
  }, [layout])

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const ds = dragStateRef.current
      if (!ds) return

      const vw = window.innerWidth
      const vh = window.innerHeight

      if (ds.mode === 'resize') {
        const nextW = Math.min(vw - 40, Math.max(340, ds.startW + (e.clientX - ds.startMouseX)))
        const nextH = Math.min(vh - 70, Math.max(420, ds.startH + (e.clientY - ds.startMouseY)))
        setLayout((prev) => ({ ...prev, w: nextW, h: nextH }))
        return
      }

      const dx = e.clientX - ds.startMouseX
      const dy = e.clientY - ds.startMouseY

      // Require slight drag threshold before undocking so clicks work cleanly
      if (ds.undockedFromDock && Math.hypot(dx, dy) < 8) {
        return
      }

      const nextX = Math.max(12, Math.min(vw - ds.startW - 12, ds.startX + dx))
      const nextY = Math.max(54, Math.min(vh - 120, ds.startY + dy))

      if (e.clientX < 64) {
        setSnapPreview('left')
      } else if (e.clientX > vw - 64) {
        setSnapPreview('right')
      } else {
        setSnapPreview(null)
      }

      setLayout((prev) => ({
        ...prev,
        dock: 'floating',
        x: nextX,
        y: nextY,
        w: ds.startW,
        h: ds.startH,
      }))
    }

    const onMouseUp = (e: MouseEvent) => {
      const ds = dragStateRef.current
      if (!ds) return
      dragStateRef.current = null

      if (ds.mode === 'move') {
        const vw = window.innerWidth
        if (e.clientX < 64) {
          setLayout((prev) => ({ ...prev, dock: 'dock-left' }))
        } else if (e.clientX > vw - 64) {
          setLayout((prev) => ({ ...prev, dock: 'dock-right' }))
        }
      }
      setSnapPreview(null)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  if (!open) return null

  const startDragMove = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()

    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = Math.min(410, vw - 40)
    const h = Math.min(600, vh - 96)

    const isDocked = layout.dock !== 'floating'
    const startX =
      layout.dock === 'dock-right'
        ? Math.max(16, e.clientX - w / 2)
        : layout.dock === 'dock-left'
          ? Math.max(16, e.clientX - w / 2)
          : layout.x
    const startY = isDocked ? Math.max(58, e.clientY - 14) : layout.y

    dragStateRef.current = {
      mode: 'move',
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX,
      startY,
      startW: layout.dock === 'floating' ? layout.w : w,
      startH: layout.dock === 'floating' ? layout.h : h,
      undockedFromDock: isDocked,
    }
  }

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragStateRef.current = {
      mode: 'resize',
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX: layout.x,
      startY: layout.y,
      startW: layout.w,
      startH: layout.h,
      undockedFromDock: false,
    }
  }

  const floatNow = () => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = Math.min(410, vw - 32)
    const h = Math.min(600, vh - 90)
    setLayout({
      dock: 'floating',
      x: Math.max(20, vw - w - 24),
      y: 66,
      w,
      h,
    })
  }

  const headerControls = (
    <div
      onMouseDown={startDragMove}
      className="flex h-8 shrink-0 cursor-grab items-center justify-between border-b border-slate-200 bg-slate-100/90 px-2.5 select-none active:cursor-grabbing"
      title="Drag to float or snap to left/right edge"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
        <span>Tutor Panel</span>
      </div>

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => setLayout((prev) => ({ ...prev, dock: 'dock-left' }))}
          className={`rounded p-1 transition ${
            layout.dock === 'dock-left'
              ? 'bg-indigo-100 text-indigo-700'
              : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
          }`}
          title="Dock to left side"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={floatNow}
          className={`rounded p-1 transition ${
            layout.dock === 'floating'
              ? 'bg-indigo-100 text-indigo-700'
              : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
          }`}
          title="Float freely on screen"
        >
          <Move className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setLayout((prev) => ({ ...prev, dock: 'dock-right' }))}
          className={`rounded p-1 transition ${
            layout.dock === 'dock-right'
              ? 'bg-indigo-100 text-indigo-700'
              : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
          }`}
          title="Dock to right side"
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="ml-0.5 rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
          title="Hide Tutor panel"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )

  const snapIndicator = snapPreview && (
    <div
      className={`pointer-events-none fixed top-14 bottom-2 z-40 w-16 rounded-2xl border-2 border-dashed border-indigo-500 bg-indigo-500/15 transition-all ${
        snapPreview === 'left' ? 'left-2' : 'right-2'
      }`}
    />
  )

  if (layout.dock === 'floating') {
    const safeW = Math.min(layout.w, window.innerWidth - 20)
    const safeH = Math.min(layout.h, window.innerHeight - 64)
    const safeX = Math.max(8, Math.min(window.innerWidth - safeW - 8, layout.x))
    const safeY = Math.max(52, Math.min(window.innerHeight - safeH - 8, layout.y))

    return (
      <>
        {snapIndicator}
        <div
          style={{
            left: safeX,
            top: safeY,
            width: safeW,
            height: safeH,
          }}
          className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl ring-1 ring-slate-900/5"
        >
          {headerControls}
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
          <div
            onMouseDown={startResize}
            className="absolute right-0 bottom-0 h-4 w-4 cursor-nwse-resize"
            title="Drag to resize"
          >
            <div className="absolute right-1 bottom-1 h-2 w-2 border-r-2 border-b-2 border-slate-400" />
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      {snapIndicator}
      <div
        className={`flex h-full w-full shrink-0 flex-col bg-white sm:w-[390px] lg:w-[415px] ${
          layout.dock === 'dock-left'
            ? 'order-first border-r border-slate-200'
            : 'order-last border-l border-slate-200'
        }`}
      >
        {headerControls}
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
    </>
  )
}
