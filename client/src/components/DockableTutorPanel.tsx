import { GripHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PanelDockMode, PanelLayout } from '../types/protocol'

const LAYOUT_KEY = 'omniboard_panel_layout_v1'

const DEFAULT_LAYOUT: PanelLayout = {
  dock: 'dock-right',
  dockWidth: 410,
  x: 60,
  y: 68,
  w: 410,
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
      dockWidth:
        typeof parsed.dockWidth === 'number'
          ? Math.max(320, Math.min(720, parsed.dockWidth))
          : DEFAULT_LAYOUT.dockWidth,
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
  const [isInteracting, setIsInteracting] = useState(false)
  const dragStateRef = useRef<{
    mode: 'move' | 'float-resize' | 'dock-resize'
    dockSide?: 'left' | 'right'
    startMouseX: number
    startMouseY: number
    startX: number
    startY: number
    startW: number
    startH: number
    startDockW: number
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

      if (ds.mode === 'dock-resize') {
        const delta =
          ds.dockSide === 'right'
            ? ds.startMouseX - e.clientX
            : e.clientX - ds.startMouseX
        const maxDockW = Math.min(720, Math.max(360, Math.floor(vw * 0.65)))
        const nextDockW = Math.round(
          Math.min(maxDockW, Math.max(320, ds.startDockW + delta))
        )
        setLayout((prev) => ({ ...prev, dockWidth: nextDockW }))
        return
      }

      if (ds.mode === 'float-resize') {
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
      setIsInteracting(false)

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
    const w = Math.min(Math.max(layout.dockWidth, 380), vw - 40)
    const h = Math.min(600, vh - 96)

    const isDocked = layout.dock !== 'floating'
    const startX = isDocked ? Math.max(16, e.clientX - w / 2) : layout.x
    const startY = isDocked ? Math.max(58, e.clientY - 14) : layout.y

    setIsInteracting(true)
    dragStateRef.current = {
      mode: 'move',
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX,
      startY,
      startW: layout.dock === 'floating' ? layout.w : w,
      startH: layout.dock === 'floating' ? layout.h : h,
      startDockW: layout.dockWidth,
      undockedFromDock: isDocked,
    }
  }

  const startFloatResize = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsInteracting(true)
    dragStateRef.current = {
      mode: 'float-resize',
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX: layout.x,
      startY: layout.y,
      startW: layout.w,
      startH: layout.h,
      startDockW: layout.dockWidth,
      undockedFromDock: false,
    }
  }

  const startDockResize = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsInteracting(true)
    dragStateRef.current = {
      mode: 'dock-resize',
      dockSide: layout.dock === 'dock-left' ? 'left' : 'right',
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX: layout.x,
      startY: layout.y,
      startW: layout.w,
      startH: layout.h,
      startDockW: layout.dockWidth,
      undockedFromDock: false,
    }
  }

  const headerControls = (
    <div
      onMouseDown={startDragMove}
      className="flex h-8 shrink-0 cursor-grab items-center justify-between border-b border-slate-200 bg-slate-100/90 px-2.5 select-none active:cursor-grabbing dark:border-slate-700/80 dark:bg-slate-800/90"
      title="Drag top bar to float or dock left/right"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-300">
        <GripHorizontal className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
        <span>Tutor Panel</span>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="rounded p-1 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/70 dark:hover:text-rose-400"
        title="Hide Tutor panel"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )

  const snapIndicator = snapPreview && (
    <div
      className={`pointer-events-none fixed top-14 bottom-2 z-[750] w-16 rounded-2xl border-2 border-dashed border-indigo-500 bg-indigo-500/15 transition-all ${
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
          className="fixed z-[800] flex flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl ring-1 ring-slate-900/5 dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10"
        >
          {headerControls}
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
          <div
            onMouseDown={startFloatResize}
            className="absolute right-0 bottom-0 h-4 w-4 cursor-nwse-resize"
            title="Drag corner to resize"
          >
            <div className="absolute right-1 bottom-1 h-2 w-2 border-r-2 border-b-2 border-slate-400 dark:border-slate-500" />
          </div>
        </div>
      </>
    )
  }

  const maxDockW = Math.min(720, Math.max(360, Math.floor(window.innerWidth * 0.65)))
  const safeDockW = Math.min(maxDockW, Math.max(320, layout.dockWidth))

  return (
    <>
      {snapIndicator}
      <div
        style={{ width: window.innerWidth < 640 ? '100%' : `${safeDockW}px` }}
        className={`relative flex h-full shrink-0 flex-col bg-white dark:bg-slate-900 ${
          isInteracting ? 'transition-none' : 'transition-[width] duration-150 ease-out'
        } ${
          layout.dock === 'dock-left'
            ? 'order-first border-r border-slate-200 dark:border-slate-700'
            : 'order-last border-l border-slate-200 dark:border-slate-700'
        }`}
      >
        {/* Smooth horizontal edge resizer */}
        <div
          onMouseDown={startDockResize}
          className={`group absolute top-0 bottom-0 z-20 hidden w-2 cursor-col-resize items-center justify-center sm:flex ${
            layout.dock === 'dock-left' ? '-right-1' : '-left-1'
          }`}
          title="Drag to resize Tutor Panel width"
        >
          <div
            className={`h-full w-0.5 transition-colors ${
              isInteracting
                ? 'bg-indigo-500'
                : 'bg-transparent group-hover:bg-indigo-400/80'
            }`}
          />
        </div>

        {headerControls}
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
    </>
  )
}
