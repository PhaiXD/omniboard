import {
  Activity,
  Compass,
  Eye,
  EyeOff,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BaseBoxShapeUtil,
  HTMLContainer,
  T,
  useIsDarkMode,
  type TLBaseShape,
  type TLShapePartial,
} from 'tldraw'
import { compileParametricExpr } from '../lib/mathEval'
import { cleanCanvasMath } from '../lib/mathSymbols'
import type {
  GraphCurve,
  InteractiveMetric,
  InteractiveRevealCard,
  InteractiveSlider,
  InteractiveWidgetKind,
} from '../types/protocol'

export interface InteractiveWidgetConfig {
  widget: InteractiveWidgetKind
  title: string
  color?: string
  xRange?: [number, number]
  yRange?: [number, number]
  curves?: GraphCurve[]
  sliders?: InteractiveSlider[]
  metrics?: InteractiveMetric[]
  cards?: InteractiveRevealCard[]
  simKind?: 'projectile' | 'wave'
  initialAngle?: number
  initialHypotenuse?: number
  initialSpeed?: number
  initialGravity?: number
  initialAmplitude?: number
  initialFrequency?: number
  initialWavelength?: number
}

export type InteractiveWidgetShape = TLBaseShape<
  'interactive_widget',
  {
    w: number
    h: number
    configJson: string
  }
>

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    interactive_widget: {
      w: number
      h: number
      configJson: string
    }
  }
}

const ACCENT_HEX: Record<string, string> = {
  black: '#334155',
  grey: '#64748b',
  'light-violet': '#a855f7',
  violet: '#7c3aed',
  blue: '#2563eb',
  'light-blue': '#0284c7',
  yellow: '#ca8a04',
  orange: '#ea580c',
  green: '#059669',
  'light-green': '#16a34a',
  'light-red': '#f43f5e',
  red: '#dc2626',
}

function getAccentHex(color?: string): string {
  return (color && ACCENT_HEX[color]) || '#4f46e5'
}

function parseConfig(raw: string): InteractiveWidgetConfig {
  try {
    const parsed = JSON.parse(raw) as Partial<InteractiveWidgetConfig>
    if (parsed && typeof parsed === 'object') {
      return {
        widget: parsed.widget || 'function_explorer',
        title: parsed.title || 'Interactive Lab',
        ...parsed,
      }
    }
  } catch {
    // fallback below
  }
  return {
    widget: 'function_explorer',
    title: 'Interactive Lab',
  }
}

function fmtNum(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '—'
  const rounded = Number(val.toFixed(decimals))
  return String(rounded)
}

export class InteractiveWidgetShapeUtil extends BaseBoxShapeUtil<InteractiveWidgetShape> {
  static override type = 'interactive_widget' as const

  static override props = {
    w: T.number,
    h: T.number,
    configJson: T.string,
  }

  override getDefaultProps(): InteractiveWidgetShape['props'] {
    return {
      w: 560,
      h: 450,
      configJson: JSON.stringify({
        widget: 'function_explorer',
        title: 'Interactive Function Explorer',
      }),
    }
  }

  override canResize() {
    return true
  }

  override indicator(shape: InteractiveWidgetShape) {
    return (
      <rect width={shape.props.w} height={shape.props.h} rx={14} ry={14} />
    )
  }

  override toSvg(shape: InteractiveWidgetShape) {
    const cfg = parseConfig(shape.props.configJson)
    const accent = getAccentHex(cfg.color)
    const w = Math.max(200, shape.props.w)
    const h = Math.max(160, shape.props.h)
    return (
      <g>
        <rect
          width={w}
          height={h}
          rx={14}
          ry={14}
          fill="#ffffff"
          stroke={accent}
          strokeWidth={2}
        />
        <rect
          width={w}
          height={38}
          rx={14}
          ry={14}
          fill={accent}
          fillOpacity={0.12}
        />
        <text
          x={16}
          y={24}
          fontSize={14}
          fontWeight="600"
          fill="#0f172a"
        >
          {cleanCanvasMath(cfg.title || 'Interactive Lab')}
        </text>
        <text x={16} y={64} fontSize={12} fill="#475569">
          Interactive {cfg.widget.replace('_', ' ')} widget
        </text>
      </g>
    )
  }

  override component(shape: InteractiveWidgetShape) {
    const cfg = useMemo(
      () => parseConfig(shape.props.configJson),
      [shape.props.configJson]
    )
    return (
      <HTMLContainer
        id={shape.id}
        style={{
          width: shape.props.w,
          height: shape.props.h,
          pointerEvents: 'all',
        }}
      >
        <InteractiveWidgetCard config={cfg} />
      </HTMLContainer>
    )
  }
}

function InteractiveWidgetCard({
  config,
}: {
  config: InteractiveWidgetConfig
}) {
  const isDarkMode = useIsDarkMode()
  const [resetNonce, setResetNonce] = useState(0)
  const accent = getAccentHex(config.color)

  const badgeIcon =
    config.widget === 'trig_triangle' ? (
      <Compass className="h-3.5 w-3.5" style={{ color: accent }} />
    ) : config.widget === 'physics_sim' ? (
      <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
    ) : config.widget === 'step_reveal' ? (
      <Sparkles className="h-3.5 w-3.5" style={{ color: accent }} />
    ) : (
      <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: accent }} />
    )

  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden rounded-2xl border shadow-md select-none ${
        isDarkMode
          ? 'border-slate-700 bg-slate-900 text-slate-100'
          : 'border-slate-200 bg-white text-slate-900'
      }`}
    >
      {/* Draggable header bar (pointer events pass to Tldraw so user can move the card) */}
      <div
        className={`flex shrink-0 cursor-grab items-center justify-between gap-2 border-b px-3 py-2 active:cursor-grabbing ${
          isDarkMode
            ? 'border-slate-800 bg-slate-800/80'
            : 'border-slate-200/90 bg-slate-50/90'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${accent}1f` }}
          >
            {badgeIcon}
          </span>
          <span className="truncate text-xs font-semibold">
            {cleanCanvasMath(config.title || 'Interactive Lab')}
          </span>
          <span
            className={`hidden shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium sm:inline-block ${
              isDarkMode
                ? 'bg-slate-700/80 text-slate-300'
                : 'bg-slate-200/70 text-slate-600'
            }`}
          >
            Interactive
          </span>
        </div>

        <button
          type="button"
          data-paper-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setResetNonce((n) => n + 1)}
          title="Reset interactive values"
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
            isDarkMode
              ? 'text-slate-300 hover:bg-slate-700'
              : 'text-slate-600 hover:bg-slate-200/70'
          }`}
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      {/* Interactive body stops propagation so sliders/probes never pan or drag the card */}
      <div
        data-paper-ui="true"
        onPointerDown={(e) => e.stopPropagation()}
        className="min-h-0 flex-1 overflow-y-auto p-3"
      >
        {config.widget === 'function_explorer' && (
          <FunctionExplorerView
            key={resetNonce}
            config={config}
            isDarkMode={isDarkMode}
            accent={accent}
          />
        )}
        {config.widget === 'trig_triangle' && (
          <TrigTriangleView
            key={resetNonce}
            config={config}
            isDarkMode={isDarkMode}
            accent={accent}
          />
        )}
        {config.widget === 'physics_sim' && (
          <PhysicsSimView
            key={resetNonce}
            config={config}
            isDarkMode={isDarkMode}
            accent={accent}
          />
        )}
        {config.widget === 'step_reveal' && (
          <StepRevealView
            key={resetNonce}
            config={config}
            isDarkMode={isDarkMode}
            accent={accent}
          />
        )}
      </div>
    </div>
  )
}

function FunctionExplorerView({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const sliders: InteractiveSlider[] = useMemo(() => {
    if (config.sliders && config.sliders.length > 0) return config.sliders
    return [
      { name: 'a', label: 'a', min: -3, max: 3, step: 0.25, default: 1 },
      { name: 'b', label: 'b', min: -5, max: 5, step: 0.5, default: 0 },
    ]
  }, [config.sliders])

  const curves: GraphCurve[] = useMemo(() => {
    if (config.curves && config.curves.length > 0) return config.curves
    return [{ expr: 'a*x^2 + b*x', label: 'y = ax² + bx', color: 'blue' }]
  }, [config.curves])

  const paramNames = useMemo(() => sliders.map((s) => s.name), [sliders])

  const [values, setValues] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {}
    for (const s of sliders) {
      init[s.name] = s.default
    }
    return init
  })

  const [playingParam, setPlayingParam] = useState<string | null>(null)
  const animDirRef = useRef<1 | -1>(1)
  const [probeX, setProbeX] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    if (!playingParam) return
    const slider = sliders.find((s) => s.name === playingParam)
    if (!slider) return

    let rafId = 0
    let lastTs = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000)
      lastTs = now
      const span = Math.max(0.01, slider.max - slider.min)
      const speed = span * 0.35

      setValues((prev) => {
        const cur = prev[slider.name] ?? slider.default
        let next = cur + animDirRef.current * speed * dt
        if (next >= slider.max) {
          next = slider.max
          animDirRef.current = -1
        } else if (next <= slider.min) {
          next = slider.min
          animDirRef.current = 1
        }
        const step = slider.step || (span >= 10 ? 0.5 : 0.1)
        const snapped = Number((Math.round(next / step) * step).toFixed(4))
        return { ...prev, [slider.name]: snapped }
      })

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [playingParam, sliders])

  const compiledCurves = useMemo(
    () =>
      curves.map((c) => ({
        curve: c,
        fn: compileParametricExpr(c.expr, paramNames),
      })),
    [curves, paramNames]
  )

  const compiledMetrics = useMemo(
    () =>
      (config.metrics || []).map((m) => ({
        metric: m,
        fn: compileParametricExpr(m.expr, paramNames),
      })),
    [config.metrics, paramNames]
  )

  const [xMin, xMax] = config.xRange || [-6, 6]
  const [yMin, yMax] = config.yRange || [-6, 8]
  const safeXSpan = Math.max(0.1, xMax - xMin)
  const safeYSpan = Math.max(0.1, yMax - yMin)

  const svgW = 500
  const svgH = 215
  const padL = 34
  const padR = 14
  const padT = 14
  const padB = 22
  const plotW = svgW - padL - padR
  const plotH = svgH - padT - padB

  const mapX = (x: number) => padL + ((x - xMin) / safeXSpan) * plotW
  const mapY = (y: number) => padT + ((yMax - y) / safeYSpan) * plotH

  const axisX = mapX(Math.min(xMax, Math.max(xMin, 0)))
  const axisY = mapY(Math.min(yMax, Math.max(yMin, 0)))

  const curvePaths = useMemo(() => {
    const samples = 96
    return compiledCurves.map(({ curve, fn }) => {
      if (!fn) return { curve, paths: [] as string[] }
      const segments: string[] = []
      let current: string[] = []
      let prevScreenY: number | null = null

      for (let i = 0; i <= samples; i++) {
        const xv = xMin + (i / samples) * safeXSpan
        let yv = NaN
        try {
          yv = fn({ ...values, x: xv })
        } catch {
          yv = NaN
        }

        const margin = safeYSpan * 0.15
        if (
          !Number.isFinite(yv) ||
          yv < yMin - margin ||
          yv > yMax + margin
        ) {
          if (current.length > 1) segments.push(current.join(' '))
          current = []
          prevScreenY = null
          continue
        }

        const sx = padL + ((xv - xMin) / safeXSpan) * plotW
        const sy = padT + ((yMax - yv) / safeYSpan) * plotH
        if (prevScreenY !== null && Math.abs(sy - prevScreenY) > plotH * 0.72) {
          if (current.length > 1) segments.push(current.join(' '))
          current = []
        }
        current.push(`${current.length === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`)
        prevScreenY = sy
      }
      if (current.length > 1) segments.push(current.join(' '))
      return { curve, paths: segments }
    })
  }, [compiledCurves, padL, padT, plotH, plotW, safeXSpan, safeYSpan, values, xMin, yMax, yMin])

  const updateProbeFromPointer = useCallback(
    (clientX: number) => {
      const svgEl = svgRef.current
      if (!svgEl) return
      const rect = svgEl.getBoundingClientRect()
      if (rect.width <= 0) return
      const localX = ((clientX - rect.left) / rect.width) * svgW
      const ratio = (localX - padL) / plotW
      if (ratio < 0 || ratio > 1) {
        setProbeX(null)
        return
      }
      const nextX = xMin + ratio * safeXSpan
      setProbeX(Number(nextX.toFixed(2)))
    },
    [padL, plotW, safeXSpan, xMin]
  )

  const primaryFn = compiledCurves[0]?.fn
  const probeY = useMemo(() => {
    if (probeX === null || !primaryFn) return null
    try {
      const y = primaryFn({ ...values, x: probeX })
      return Number.isFinite(y) ? y : null
    } catch {
      return null
    }
  }, [primaryFn, probeX, values])

  return (
    <div className="flex flex-col gap-2.5">
      {/* Live interactive coordinate graph */}
      <div
        className={`relative rounded-xl border p-1.5 ${
          isDarkMode
            ? 'border-slate-800 bg-slate-950/70'
            : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="h-44 w-full touch-none select-none"
          onPointerDown={(e) => {
            e.stopPropagation()
            updateProbeFromPointer(e.clientX)
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pointerType === 'mouse') {
              updateProbeFromPointer(e.clientX)
            }
          }}
          onPointerLeave={() => setProbeX(null)}
        >
          {/* Grid lines */}
          {[0.2, 0.4, 0.6, 0.8].map((t) => {
            const gx = padL + t * plotW
            const gy = padT + t * plotH
            return (
              <g key={t}>
                <line
                  x1={gx}
                  y1={padT}
                  x2={gx}
                  y2={padT + plotH}
                  stroke={isDarkMode ? '#1e293b' : '#e2e8f0'}
                  strokeWidth={1}
                />
                <line
                  x1={padL}
                  y1={gy}
                  x2={padL + plotW}
                  y2={gy}
                  stroke={isDarkMode ? '#1e293b' : '#e2e8f0'}
                  strokeWidth={1}
                />
              </g>
            )
          })}

          {/* Axes */}
          <line
            x1={padL}
            y1={axisY}
            x2={padL + plotW}
            y2={axisY}
            stroke={isDarkMode ? '#64748b' : '#475569'}
            strokeWidth={1.4}
          />
          <line
            x1={axisX}
            y1={padT}
            x2={axisX}
            y2={padT + plotH}
            stroke={isDarkMode ? '#64748b' : '#475569'}
            strokeWidth={1.4}
          />

          {/* Range labels */}
          <text
            x={padL}
            y={svgH - 5}
            fontSize={10}
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
          >
            {fmtNum(xMin, 1)}
          </text>
          <text
            x={padL + plotW}
            y={svgH - 5}
            textAnchor="end"
            fontSize={10}
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
          >
            {fmtNum(xMax, 1)}
          </text>
          <text
            x={padL - 4}
            y={padT + 9}
            textAnchor="end"
            fontSize={10}
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
          >
            {fmtNum(yMax, 1)}
          </text>
          <text
            x={padL - 4}
            y={padT + plotH}
            textAnchor="end"
            fontSize={10}
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
          >
            {fmtNum(yMin, 1)}
          </text>

          {/* Curves */}
          {curvePaths.map(({ curve, paths }, idx) => {
            const stroke = getAccentHex(curve.color || config.color)
            return paths.map((d, pIdx) => (
              <path
                key={`${idx}-${pIdx}`}
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={2.5}
                strokeDasharray={curve.dashed ? '6 4' : undefined}
                strokeLinecap="round"
              />
            ))
          })}

          {/* Pointer probe */}
          {probeX !== null && (
            <g>
              <line
                x1={mapX(probeX)}
                y1={padT}
                x2={mapX(probeX)}
                y2={padT + plotH}
                stroke={accent}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {probeY !== null && probeY >= yMin && probeY <= yMax && (
                <circle
                  cx={mapX(probeX)}
                  cy={mapY(probeY)}
                  r={4.5}
                  fill={accent}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              )}
            </g>
          )}
        </svg>

        {probeX !== null && probeY !== null && (
          <div
            className={`pointer-events-none absolute top-2 right-2 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold shadow-xs ${
              isDarkMode
                ? 'bg-slate-900/95 text-slate-100 ring-1 ring-slate-700'
                : 'bg-white/95 text-slate-800 ring-1 ring-slate-200'
            }`}
          >
            ({fmtNum(probeX, 2)}, {fmtNum(probeY, 2)})
          </div>
        )}
      </div>

      {/* Curve formulas & live metrics */}
      {(curves.some((c) => c.label) || compiledMetrics.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {curves.map((c, idx) =>
            c.label ? (
              <span
                key={idx}
                className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: `${getAccentHex(c.color)}18`,
                  color: getAccentHex(c.color),
                }}
              >
                {cleanCanvasMath(c.label)}
              </span>
            ) : null
          )}
          {compiledMetrics.map(({ metric, fn }, idx) => {
            let val = NaN
            if (fn) {
              try {
                val = fn({ ...values, x: probeX ?? 0 })
              } catch {
                val = NaN
              }
            }
            return (
              <span
                key={idx}
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                  isDarkMode
                    ? 'bg-slate-800 text-slate-200'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {cleanCanvasMath(metric.label)}: {fmtNum(val, 2)}
                {metric.unit ? ` ${metric.unit}` : ''}
              </span>
            )
          })}
        </div>
      )}

      {/* Sliders */}
      <div className="space-y-2">
        {sliders.map((slider) => {
          const curVal = values[slider.name] ?? slider.default
          const isPlaying = playingParam === slider.name
          const step = slider.step || (slider.max - slider.min >= 10 ? 0.5 : 0.1)
          return (
            <div key={slider.name} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPlayingParam((cur) =>
                    cur === slider.name ? null : slider.name
                  )
                }
                title={isPlaying ? 'Pause animation' : 'Animate parameter'}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                  isPlaying
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : isDarkMode
                      ? 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {isPlaying ? (
                  <Pause className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
              </button>
              <span className="w-24 shrink-0 truncate text-xs font-medium">
                {cleanCanvasMath(slider.label || slider.name)}
              </span>
              <input
                type="range"
                min={slider.min}
                max={slider.max}
                step={step}
                value={curVal}
                onChange={(e) => {
                  setPlayingParam(null)
                  setValues((prev) => ({
                    ...prev,
                    [slider.name]: Number(e.target.value),
                  }))
                }}
                className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
              />
              <span className="w-16 shrink-0 text-right font-mono text-xs font-semibold">
                {fmtNum(curVal, 2)}
                {slider.unit ? slider.unit : ''}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TrigTriangleView({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const [angleDeg, setAngleDeg] = useState(
    () => Math.min(85, Math.max(5, config.initialAngle ?? 35))
  )
  const [hyp, setHyp] = useState(
    () => Math.min(20, Math.max(1, config.initialHypotenuse ?? 10))
  )

  const rad = (angleDeg * Math.PI) / 180
  const adj = hyp * Math.cos(rad)
  const opp = hyp * Math.sin(rad)

  // Scale triangle cleanly inside 460x185 SVG
  const baseScale = 195 / Math.max(1, Math.max(adj, opp * 1.35))
  const drawW = Math.max(40, Math.min(310, adj * baseScale))
  const drawH = Math.max(30, Math.min(138, opp * baseScale))
  const Ax = 72
  const Ay = 160
  const Cx = Ax + drawW
  const Cy = Ay
  const Bx = Cx
  const By = Ay - drawH

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={`relative rounded-xl border p-2 ${
          isDarkMode
            ? 'border-slate-800 bg-slate-950/70'
            : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <div className="mb-1 flex items-center justify-end gap-1">
          {[30, 45, 60].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAngleDeg(preset)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                Math.round(angleDeg) === preset
                  ? 'bg-indigo-600 text-white'
                  : isDarkMode
                    ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
              }`}
            >
              {preset}°
            </button>
          ))}
        </div>

        <svg viewBox="0 0 460 180" className="h-40 w-full select-none">
          <polygon
            points={`${Ax},${Ay} ${Cx},${Cy} ${Bx},${By}`}
            fill={`${accent}16`}
            stroke={accent}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          {/* Highlighted opposite & adjacent sides */}
          <line
            x1={Ax}
            y1={Ay}
            x2={Cx}
            y2={Cy}
            stroke="#059669"
            strokeWidth={3}
          />
          <line
            x1={Cx}
            y1={Cy}
            x2={Bx}
            y2={By}
            stroke="#dc2626"
            strokeWidth={3}
          />
          {/* Right angle square at C */}
          <polyline
            points={`${Cx - 12},${Cy} ${Cx - 12},${Cy - 12} ${Cx},${Cy - 12}`}
            fill="none"
            stroke={isDarkMode ? '#94a3b8' : '#475569'}
            strokeWidth={1.5}
          />
          {/* Angle arc at A */}
          <path
            d={`M ${Ax + 28} ${Ay} A 28 28 0 0 0 ${
              Ax + 28 * Math.cos(rad)
            } ${Ay - 28 * Math.sin(rad)}`}
            fill="none"
            stroke="#d97706"
            strokeWidth={2}
          />
          <text
            x={Ax + 36}
            y={Ay - 8}
            fontSize={12}
            fontWeight="700"
            fill="#d97706"
          >
            θ = {fmtNum(angleDeg, 0)}°
          </text>

          {/* Side labels */}
          <text
            x={(Ax + Cx) / 2}
            y={Ay + 15}
            textAnchor="middle"
            fontSize={11.5}
            fontWeight="600"
            fill="#059669"
          >
            Adjacent = {fmtNum(adj, 2)}
          </text>
          <text
            x={Cx + 8}
            y={(Cy + By) / 2}
            fontSize={11.5}
            fontWeight="600"
            fill="#dc2626"
          >
            Opp = {fmtNum(opp, 2)}
          </text>
          <text
            x={(Ax + Bx) / 2 - 12}
            y={(Ay + By) / 2 - 6}
            textAnchor="end"
            fontSize={11.5}
            fontWeight="600"
            fill={accent}
          >
            Hyp = {fmtNum(hyp, 1)}
          </text>
        </svg>
      </div>

      {/* Live SOH CAH TOA readouts */}
      <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[11px]">
        <div
          className={`rounded-lg px-2 py-1.5 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-rose-500">sin(θ) = Opp/Hyp</div>
          <div className="font-bold">{fmtNum(Math.sin(rad), 3)}</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1.5 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-emerald-500">cos(θ) = Adj/Hyp</div>
          <div className="font-bold">{fmtNum(Math.cos(rad), 3)}</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1.5 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-indigo-500">tan(θ) = Opp/Adj</div>
          <div className="font-bold">{fmtNum(Math.tan(rad), 3)}</div>
        </div>
      </div>

      {/* Sliders */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="w-28 shrink-0 text-xs font-medium">Angle (θ)</span>
          <input
            type="range"
            min={5}
            max={85}
            step={1}
            value={angleDeg}
            onChange={(e) => setAngleDeg(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs font-semibold">
            {fmtNum(angleDeg, 0)}°
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-28 shrink-0 text-xs font-medium">
            Hypotenuse (c)
          </span>
          <input
            type="range"
            min={1}
            max={20}
            step={0.5}
            value={hyp}
            onChange={(e) => setHyp(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs font-semibold">
            {fmtNum(hyp, 1)}
          </span>
        </div>
      </div>
    </div>
  )
}

function PhysicsSimView({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const isWave = config.simKind === 'wave'
  if (isWave) {
    return (
      <WaveSimInner config={config} isDarkMode={isDarkMode} accent={accent} />
    )
  }
  return (
    <ProjectileSimInner
      config={config}
      isDarkMode={isDarkMode}
      accent={accent}
    />
  )
}

function ProjectileSimInner({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const [speed, setSpeed] = useState(
    () => Math.min(40, Math.max(5, config.initialSpeed ?? 20))
  )
  const [angleDeg, setAngleDeg] = useState(
    () => Math.min(85, Math.max(10, config.initialAngle ?? 45))
  )
  const [gravity, setGravity] = useState(
    () => Math.min(26, Math.max(1, config.initialGravity ?? 9.8))
  )
  const [playing, setPlaying] = useState(true)
  const [simTime, setSimTime] = useState(0)

  const rad = (angleDeg * Math.PI) / 180
  const vx = speed * Math.cos(rad)
  const vy0 = speed * Math.sin(rad)
  const totalTime = Math.max(0.1, (2 * vy0) / gravity)
  const maxHeight = (vy0 * vy0) / (2 * gravity)
  const range = vx * totalTime

  useEffect(() => {
    if (!playing) return
    let rafId = 0
    let lastTs = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000)
      lastTs = now
      setSimTime((prev) => {
        const next = prev + dt
        return next > totalTime ? 0 : next
      })
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [playing, totalTime])

  const clampedT = Math.min(simTime, totalTime)
  const curX = vx * clampedT
  const curY = Math.max(0, vy0 * clampedT - 0.5 * gravity * clampedT * clampedT)

  const svgW = 480
  const svgH = 180
  const padL = 28
  const padR = 20
  const padT = 18
  const padB = 22
  const plotW = svgW - padL - padR
  const plotH = svgH - padT - padB
  const worldMaxX = Math.max(20, range * 1.08)
  const worldMaxY = Math.max(8, maxHeight * 1.18)

  const toSvgX = (x: number) => padL + (x / worldMaxX) * plotW
  const toSvgY = (y: number) => padT + plotH - (y / worldMaxY) * plotH

  const arcPath = useMemo(() => {
    const pts: string[] = []
    const steps = 48
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * totalTime
      const px = toSvgX(vx * t)
      const py = toSvgY(Math.max(0, vy0 * t - 0.5 * gravity * t * t))
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`)
    }
    return pts.join(' ')
  }, [gravity, totalTime, vx, vy0, worldMaxX, worldMaxY])

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={`relative rounded-xl border p-2 ${
          isDarkMode
            ? 'border-slate-800 bg-slate-950/70'
            : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {[
              { label: 'Moon 1.6', g: 1.6 },
              { label: 'Earth 9.8', g: 9.8 },
              { label: 'Jupiter 24.8', g: 24.8 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setGravity(preset.g)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  Math.abs(gravity - preset.g) < 0.2
                    ? 'bg-indigo-600 text-white'
                    : isDarkMode
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
          >
            {playing ? (
              <>
                <Pause className="h-3 w-3" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3 w-3" /> Play
              </>
            )}
          </button>
        </div>

        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-40 w-full select-none">
          {/* Ground */}
          <line
            x1={padL}
            y1={padT + plotH}
            x2={padL + plotW}
            y2={padT + plotH}
            stroke={isDarkMode ? '#475569' : '#64748b'}
            strokeWidth={2}
          />
          <path
            d={arcPath}
            fill="none"
            stroke={accent}
            strokeWidth={2}
            strokeDasharray="5 4"
            opacity={0.75}
          />
          <circle
            cx={toSvgX(curX)}
            cy={toSvgY(curY)}
            r={6}
            fill={accent}
            stroke="#ffffff"
            strokeWidth={1.8}
          />
          <text
            x={padL + plotW}
            y={padT + plotH + 15}
            textAnchor="end"
            fontSize={10}
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
          >
            Range: {fmtNum(range, 1)} m
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[11px]">
        <div
          className={`rounded-lg px-2 py-1 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-slate-400">Max Height</div>
          <div className="font-bold">{fmtNum(maxHeight, 1)} m</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-slate-400">Range</div>
          <div className="font-bold">{fmtNum(range, 1)} m</div>
        </div>
        <div
          className={`rounded-lg px-2 py-1 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <div className="text-[10px] text-slate-400">Flight Time</div>
          <div className="font-bold">{fmtNum(totalTime, 2)} s</div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-medium">Speed v₀</span>
          <input
            type="range"
            min={5}
            max={40}
            step={1}
            value={speed}
            onChange={(e) => {
              setSpeed(Number(e.target.value))
              setSimTime(0)
            }}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 shrink-0 text-right font-mono text-xs font-semibold">
            {speed} m/s
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-medium">Angle θ</span>
          <input
            type="range"
            min={10}
            max={85}
            step={1}
            value={angleDeg}
            onChange={(e) => {
              setAngleDeg(Number(e.target.value))
              setSimTime(0)
            }}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-16 shrink-0 text-right font-mono text-xs font-semibold">
            {angleDeg}°
          </span>
        </div>
      </div>
    </div>
  )
}

function WaveSimInner({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const [amp, setAmp] = useState(
    () => Math.min(3, Math.max(0.2, config.initialAmplitude ?? 1.5))
  )
  const [freq, setFreq] = useState(
    () => Math.min(5, Math.max(0.2, config.initialFrequency ?? 1.2))
  )
  const [lambda, setLambda] = useState(
    () => Math.min(6, Math.max(0.5, config.initialWavelength ?? 2.5))
  )
  const [playing, setPlaying] = useState(true)
  const [phaseT, setPhaseT] = useState(0)

  useEffect(() => {
    if (!playing) return
    let rafId = 0
    let lastTs = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000)
      lastTs = now
      setPhaseT((t) => t + dt)
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [playing])

  const svgW = 480
  const svgH = 165
  const midY = svgH / 2
  const wavePath = useMemo(() => {
    const pts: string[] = []
    const steps = 90
    const worldXMax = 8
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * worldXMax
      const y =
        amp * Math.sin(2 * Math.PI * (x / lambda - freq * phaseT))
      const sx = 20 + (i / steps) * (svgW - 40)
      const sy = midY - y * 22
      pts.push(`${i === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`)
    }
    return pts.join(' ')
  }, [amp, freq, lambda, midY, phaseT])

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={`relative rounded-xl border p-2 ${
          isDarkMode
            ? 'border-slate-800 bg-slate-950/70'
            : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <div className="mb-1 flex justify-end">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
          >
            {playing ? (
              <>
                <Pause className="h-3 w-3" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3 w-3" /> Play
              </>
            )}
          </button>
        </div>

        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-36 w-full select-none">
          <line
            x1={20}
            y1={midY}
            x2={svgW - 20}
            y2={midY}
            stroke={isDarkMode ? '#475569' : '#94a3b8'}
            strokeWidth={1.2}
          />
          <path d={wavePath} fill="none" stroke={accent} strokeWidth={2.6} />
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-1.5 text-center font-mono text-[11px]">
        <div
          className={`rounded-lg px-2 py-1 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <span className="text-slate-400">Wave Speed (v = f·λ): </span>
          <span className="font-bold">{fmtNum(freq * lambda, 2)} m/s</span>
        </div>
        <div
          className={`rounded-lg px-2 py-1 ${
            isDarkMode ? 'bg-slate-800/90' : 'bg-slate-100'
          }`}
        >
          <span className="text-slate-400">Period (T = 1/f): </span>
          <span className="font-bold">{fmtNum(1 / freq, 2)} s</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-medium">Amplitude A</span>
          <input
            type="range"
            min={0.2}
            max={3}
            step={0.1}
            value={amp}
            onChange={(e) => setAmp(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs font-semibold">
            {fmtNum(amp, 1)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-medium">Frequency f</span>
          <input
            type="range"
            min={0.2}
            max={5}
            step={0.1}
            value={freq}
            onChange={(e) => setFreq(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs font-semibold">
            {fmtNum(freq, 1)} Hz
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs font-medium">Wavelength λ</span>
          <input
            type="range"
            min={0.5}
            max={6}
            step={0.25}
            value={lambda}
            onChange={(e) => setLambda(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 touch-none cursor-pointer accent-indigo-600"
          />
          <span className="w-14 shrink-0 text-right font-mono text-xs font-semibold">
            {fmtNum(lambda, 2)} m
          </span>
        </div>
      </div>
    </div>
  )
}

function StepRevealView({
  config,
  isDarkMode,
  accent,
}: {
  config: InteractiveWidgetConfig
  isDarkMode: boolean
  accent: string
}) {
  const cards: InteractiveRevealCard[] = useMemo(() => {
    if (config.cards && config.cards.length > 0) return config.cards
    return [
      {
        prompt: 'Tap a card to check your understanding.',
        reveal: 'Answer reveals here!',
      },
    ]
  }, [config.cards])

  const [revealed, setRevealed] = useState<Set<number>>(() => new Set())
  const [hintsOpen, setHintsOpen] = useState<Set<number>>(() => new Set())

  const toggleReveal = (idx: number) => {
    setRevealed((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  const toggleHint = (idx: number) => {
    setHintsOpen((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  const allRevealed = revealed.size >= cards.length

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-500 dark:text-slate-400">
          {revealed.size} / {cards.length} revealed
        </span>
        <button
          type="button"
          onClick={() =>
            setRevealed(
              allRevealed ? new Set() : new Set(cards.map((_, idx) => idx))
            )
          }
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
        >
          {allRevealed ? (
            <>
              <EyeOff className="h-3 w-3" /> Hide All
            </>
          ) : (
            <>
              <Eye className="h-3 w-3" /> Reveal All
            </>
          )}
        </button>
      </div>

      <div className="space-y-2">
        {cards.map((card, idx) => {
          const isOpen = revealed.has(idx)
          const showHint = hintsOpen.has(idx)
          return (
            <div
              key={idx}
              className={`rounded-xl border p-2.5 transition ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-800/70'
                  : 'border-slate-200 bg-slate-50/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleReveal(idx)}
                  className="flex-1 text-left text-xs font-semibold leading-snug"
                >
                  {idx + 1}. {cleanCanvasMath(card.prompt)}
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  {card.hint && (
                    <button
                      type="button"
                      onClick={() => toggleHint(idx)}
                      title="Show hint"
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition ${
                        showHint
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                          : isDarkMode
                            ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <HelpCircle className="inline h-3 w-3" /> Hint
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleReveal(idx)}
                    className="rounded-md px-2 py-0.5 text-[10px] font-semibold text-white transition"
                    style={{ backgroundColor: accent }}
                  >
                    {isOpen ? 'Hide' : 'Reveal'}
                  </button>
                </div>
              </div>

              {showHint && card.hint && (
                <div
                  className={`mt-1.5 rounded-lg px-2 py-1 text-[11px] ${
                    isDarkMode
                      ? 'bg-amber-950/50 text-amber-200'
                      : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  Hint: {cleanCanvasMath(card.hint)}
                </div>
              )}

              {isOpen && (
                <div
                  className={`mt-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    isDarkMode
                      ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  {cleanCanvasMath(card.reveal)}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function createInteractiveWidgetShape(
  opts: {
    id: InteractiveWidgetShape['id']
    x: number
    y: number
    w: number
    h: number
    meta: Record<string, string | number | boolean>
    config: InteractiveWidgetConfig
  }
): TLShapePartial<InteractiveWidgetShape> {
  return {
    id: opts.id,
    type: 'interactive_widget',
    x: opts.x,
    y: opts.y,
    meta: opts.meta,
    props: {
      w: opts.w,
      h: opts.h,
      configJson: JSON.stringify(opts.config),
    },
  }
}
