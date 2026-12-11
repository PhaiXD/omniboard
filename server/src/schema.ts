import { z } from 'zod'

export const TLDRAW_COLORS = [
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
] as const

const COLOR_ALIASES: Record<string, (typeof TLDRAW_COLORS)[number]> = {
  purple: 'violet',
  lavender: 'light-violet',
  gray: 'grey',
  pink: 'light-red',
  rose: 'light-red',
  cyan: 'light-blue',
  teal: 'light-blue',
  lime: 'light-green',
  amber: 'orange',
  gold: 'yellow',
  white: 'grey',
}

export const TldrawColorSchema = z.enum(TLDRAW_COLORS)

export const SafeColorSchema = z
  .preprocess((val) => {
    if (typeof val !== 'string') return 'blue'
    const normalized = val.trim().toLowerCase()
    if ((TLDRAW_COLORS as readonly string[]).includes(normalized)) {
      return normalized
    }
    return COLOR_ALIASES[normalized] ?? 'blue'
  }, TldrawColorSchema)
  .catch('blue')

export const ShapeSummarySchema = z.object({
  id: z.string(),
  type: z.string(),
  text: z.string().optional(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  createdBy: z.string().optional(),
})

export const BoardSnapshotSchema = z.object({
  imageBase64: z.string().nullable(),
  mimeType: z.string().default('image/png'),
  captureMode: z.string(),
  shapeCount: z.number(),
  shapes: z.array(ShapeSummarySchema).max(150),
  preferChatExplanation: z.boolean().optional(),
})

export const HistoryMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string(),
})

export const TutorRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty'),
  provider: z.enum(['gemini', 'openai']).default('gemini'),
  model: z.string().trim().min(1).optional(),
  mode: z.enum(['auto', 'tutor', 'explain']).default('auto'),
  webSearch: z.boolean().default(true),
  history: z.array(HistoryMessageSchema).max(20).default([]),
  board: BoardSnapshotSchema.optional(),
})

export const StepItemSchema = z.object({
  heading: z.string(),
  content: z.string(),
  highlight: z.boolean().optional(),
})

export const FlowchartNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  shape: z.enum(['rectangle', 'ellipse', 'diamond']).catch('rectangle').optional(),
  color: SafeColorSchema.optional(),
})

export const FlowchartEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
})

export const EquationLineSchema = z.object({
  lhs: z.string().default(''),
  op: z.string().default('='),
  rhs: z.string().default(''),
  note: z.string().optional(),
  operation: z.boolean().optional(),
  highlight: z.boolean().optional(),
})

export const GeometryCalloutSchema = z.object({
  target: z.string().optional(),
  text: z.string(),
  color: SafeColorSchema.optional(),
  x: z.number().optional(),
  y: z.number().optional(),
})

export const GeometryPointSchema = z.object({
  id: z.string(),
  x: z.number(),
  y: z.number(),
  label: z.string().optional(),
})

export const GeometrySegmentSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  color: SafeColorSchema.optional(),
  dashed: z.boolean().optional(),
  arrow: z.boolean().optional(),
})

export const GeometryVectorSchema = z.object({
  from: z.tuple([z.number(), z.number()]),
  to: z.tuple([z.number(), z.number()]),
  label: z.string().optional(),
  color: SafeColorSchema.optional(),
})

export const GraphCurveSchema = z.object({
  expr: z.string(),
  label: z.string().optional(),
  color: SafeColorSchema.optional(),
  dashed: z.boolean().optional(),
})

export const GraphPointSchema = z.object({
  x: z.number(),
  y: z.number(),
  label: z.string().optional(),
  color: SafeColorSchema.optional(),
})

export const InteractiveSliderSchema = z.object({
  name: z.string(),
  label: z.string().optional(),
  min: z.number(),
  max: z.number(),
  step: z.number().optional(),
  default: z.number(),
  unit: z.string().optional(),
})

export const InteractiveMetricSchema = z.object({
  label: z.string(),
  expr: z.string(),
  unit: z.string().optional(),
})

export const InteractiveRevealCardSchema = z.object({
  prompt: z.string(),
  reveal: z.string(),
  hint: z.string().optional(),
})

export const DrawActionSchema = z.object({
  type: z.enum([
    'highlight_shape',
    'annotate_shape',
    'step_card',
    'equation_steps',
    'geometry_diagram',
    'plot_graph',
    'flowchart',
    'callout_note',
    'interactive_widget',
  ]),
  targetShapeId: z.string().optional(),
  placement: z.enum(['right', 'left', 'top', 'bottom']).catch('right').optional(),
  label: z.string().optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  color: SafeColorSchema.optional(),
  direction: z.enum(['TB', 'LR']).catch('TB').optional(),
  steps: z.array(StepItemSchema).optional(),
  lines: z.array(EquationLineSchema).optional(),
  nodes: z.array(FlowchartNodeSchema).optional(),
  edges: z.array(FlowchartEdgeSchema).optional(),
  preset: z
    .enum(['right_triangle', 'circle', 'axes_vectors', 'polygon'])
    .catch('right_triangle')
    .optional(),
  oppositeLabel: z.string().optional(),
  adjacentLabel: z.string().optional(),
  hypotenuseLabel: z.string().optional(),
  angleLabel: z.string().optional(),
  rightAngleLabel: z.string().optional(),
  radiusLabel: z.string().optional(),
  diameterLabel: z.string().optional(),
  centerLabel: z.string().optional(),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  callouts: z.array(GeometryCalloutSchema).optional(),
  points: z.array(GeometryPointSchema).optional(),
  segments: z.array(GeometrySegmentSchema).optional(),
  vectors: z.array(GeometryVectorSchema).optional(),
  xRange: z.tuple([z.number(), z.number()]).optional(),
  yRange: z.tuple([z.number(), z.number()]).optional(),
  curves: z.array(GraphCurveSchema).optional(),
  plotPoints: z.array(GraphPointSchema).optional(),
  widget: z
    .enum(['function_explorer', 'trig_triangle', 'physics_sim', 'step_reveal'])
    .catch('function_explorer')
    .optional(),
  sliders: z.array(InteractiveSliderSchema).max(6).optional(),
  metrics: z.array(InteractiveMetricSchema).max(6).optional(),
  cards: z.array(InteractiveRevealCardSchema).max(8).optional(),
  simKind: z.enum(['projectile', 'wave']).catch('projectile').optional(),
  initialAngle: z.number().optional(),
  initialHypotenuse: z.number().optional(),
  initialSpeed: z.number().optional(),
  initialGravity: z.number().optional(),
  initialAmplitude: z.number().optional(),
  initialFrequency: z.number().optional(),
  initialWavelength: z.number().optional(),
})

export const CheckpointOptionSchema = z.object({
  label: z.string(),
  isCorrect: z.boolean().optional(),
  feedback: z.string().optional(),
})

export const CheckpointSchema = z.object({
  question: z.string(),
  options: z.array(CheckpointOptionSchema).min(2).max(4),
})

export const SearchSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
})

export const TutorResponseSchema = z.object({
  reply: z.string(),
  subject: z.string().optional(),
  actions: z.array(DrawActionSchema).default([]),
  checkpoint: CheckpointSchema.optional(),
  modelUsed: z.string().optional(),
  searchQuery: z.string().optional(),
  sources: z.array(SearchSourceSchema).optional(),
})

export type TutorRequest = z.infer<typeof TutorRequestSchema>
export type DrawAction = z.infer<typeof DrawActionSchema>
export type TutorResponse = z.infer<typeof TutorResponseSchema>
