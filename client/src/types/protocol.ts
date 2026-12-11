export type AIProvider = 'gemini' | 'openai'

export type AppTheme = 'light' | 'dark'

export type TutorMode = 'auto' | 'tutor' | 'explain'

export interface AISettings {
  provider: AIProvider
  geminiApiKey: string
  geminiModel: string
  openaiApiKey: string
  openaiModel: string
  webSearch: boolean
}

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
  preferChatExplanation?: boolean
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

export interface GeometryCallout {
  target?: string
  text: string
  color?: TldrawColor
  x?: number
  y?: number
}

export interface GeometryPoint {
  id: string
  x: number
  y: number
  label?: string
}

export interface GeometrySegment {
  from: string
  to: string
  label?: string
  color?: TldrawColor
  dashed?: boolean
  arrow?: boolean
}

export interface GeometryVector {
  from: [number, number]
  to: [number, number]
  label?: string
  color?: TldrawColor
}

export interface GraphCurve {
  expr: string
  label?: string
  color?: TldrawColor
  dashed?: boolean
}

export interface GraphPoint {
  x: number
  y: number
  label?: string
  color?: TldrawColor
}

export interface CheckpointOption {
  label: string
  isCorrect?: boolean
  feedback?: string
}

export interface Checkpoint {
  question: string
  options: CheckpointOption[]
}

export type InteractiveWidgetKind =
  | 'function_explorer'
  | 'trig_triangle'
  | 'physics_sim'
  | 'step_reveal'

export interface InteractiveSlider {
  name: string
  label?: string
  min: number
  max: number
  step?: number
  default: number
  unit?: string
}

export interface InteractiveMetric {
  label: string
  expr: string
  unit?: string
}

export interface InteractiveRevealCard {
  prompt: string
  reveal: string
  hint?: string
}

export interface DrawAction {
  type:
    | 'highlight_shape'
    | 'annotate_shape'
    | 'step_card'
    | 'equation_steps'
    | 'geometry_diagram'
    | 'plot_graph'
    | 'flowchart'
    | 'callout_note'
    | 'interactive_widget'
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
  preset?: 'right_triangle' | 'circle' | 'axes_vectors' | 'polygon'
  oppositeLabel?: string
  adjacentLabel?: string
  hypotenuseLabel?: string
  angleLabel?: string
  rightAngleLabel?: string
  radiusLabel?: string
  diameterLabel?: string
  centerLabel?: string
  xLabel?: string
  yLabel?: string
  callouts?: GeometryCallout[]
  points?: GeometryPoint[]
  segments?: GeometrySegment[]
  vectors?: GeometryVector[]
  xRange?: [number, number]
  yRange?: [number, number]
  curves?: GraphCurve[]
  plotPoints?: GraphPoint[]
  widget?: InteractiveWidgetKind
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

export interface SearchSource {
  title: string
  url: string
  snippet: string
}

export interface TutorResponse {
  reply: string
  subject?: string
  actions: DrawAction[]
  checkpoint?: Checkpoint
  modelUsed?: string
  searchQuery?: string
  sources?: SearchSource[]
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  subject?: string
  actionsCount?: number
  createdShapeIds?: string[]
  captureMode?: string
  checkpoint?: Checkpoint
  selectedCheckpointIndex?: number
  searchQuery?: string
  sources?: SearchSource[]
  error?: boolean
}

export type DocumentFormat = 'whiteboard' | 'paper'
export type PaperStyle = 'blank' | 'ruled' | 'grid'

export interface WorkspaceFolder {
  id: string
  name: string
  color: string
  parentId: string | null
  createdAt: number
}

export interface WorkspaceDocument {
  id: string
  title: string
  folderId: string
  format: DocumentFormat
  paperStyle?: PaperStyle
  pageCount?: number
  sourceType?: 'pdf' | 'image' | 'text'
  createdAt: number
  updatedAt: number
}

export interface ChatSession {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
}

export type PanelDockMode = 'dock-right' | 'dock-left' | 'floating'

export interface PanelLayout {
  dock: PanelDockMode
  dockWidth: number
  x: number
  y: number
  w: number
  h: number
}

export interface ProviderHealthInfo {
  hasEnvKey: boolean
  defaultModel: string
}

export interface HealthStatus {
  ok: boolean
  hasApiKey: boolean
  model: string
  providers?: {
    gemini: ProviderHealthInfo
    openai: ProviderHealthInfo
  }
  googleDriveClientId?: string
}
