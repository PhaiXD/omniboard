export type TutorMode = 'tutor' | 'explain'

export type CapturePreference = 'auto' | 'all' | 'selection' | 'viewport'

export type TldrawColor =
  | 'black'
  | 'grey'
  | 'light-violet'
  | 'violet'
  | 'blue'
  | 'light-blue'
  | 'yellow'
  | 'orange'
  | 'green'
  | 'light-green'
  | 'light-red'
  | 'red'

export interface ShapeSummary {
  id: string
  type: string
  text?: string
  x: number
  y: number
  w: number
  h: number
  createdBy?: string
}

export interface BoardSnapshot {
  imageBase64: string | null
  mimeType: string
  captureMode: string
  shapeCount: number
  shapes: ShapeSummary[]
}

export interface StepItem {
  heading: string
  content: string
  highlight?: boolean
}

export interface FlowchartNode {
  id: string
  label: string
  shape?: 'rectangle' | 'ellipse' | 'diamond'
  color?: TldrawColor
}

export interface FlowchartEdge {
  from: string
  to: string
  label?: string
}

export interface EquationLine {
  lhs: string
  op?: string
  rhs: string
  note?: string
  operation?: boolean
  highlight?: boolean
}

export interface DrawAction {
  type:
    | 'highlight_shape'
    | 'annotate_shape'
    | 'step_card'
    | 'equation_steps'
    | 'flowchart'
    | 'callout_note'
  targetShapeId?: string
  placement?: 'right' | 'left' | 'top' | 'bottom'
  label?: string
  title?: string
  text?: string
  color?: TldrawColor
  direction?: 'TB' | 'LR'
  steps?: StepItem[]
  lines?: EquationLine[]
  nodes?: FlowchartNode[]
  edges?: FlowchartEdge[]
}

export interface TutorResponse {
  reply: string
  subject?: string
  actions: DrawAction[]
  modelUsed?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  subject?: string
  actionsCount?: number
  createdShapeIds?: string[]
  captureMode?: string
  error?: boolean
}

export interface HealthStatus {
  ok: boolean
  hasApiKey: boolean
  model: string
}
