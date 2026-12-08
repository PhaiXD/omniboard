import { Type, type Schema } from '@google/genai'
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

export const TldrawColorSchema = z.enum(TLDRAW_COLORS)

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
})

export const HistoryMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string(),
})

export const TutorRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty'),
  mode: z.enum(['tutor', 'explain']).default('tutor'),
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
  shape: z.enum(['rectangle', 'ellipse', 'diamond']).optional(),
  color: TldrawColorSchema.optional(),
})

export const FlowchartEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
})

export const DrawActionSchema = z.object({
  type: z.enum([
    'highlight_shape',
    'annotate_shape',
    'step_card',
    'flowchart',
    'callout_note',
  ]),
  targetShapeId: z.string().optional(),
  placement: z.enum(['right', 'left', 'top', 'bottom']).optional(),
  label: z.string().optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  color: TldrawColorSchema.optional(),
  direction: z.enum(['TB', 'LR']).optional(),
  steps: z.array(StepItemSchema).optional(),
  nodes: z.array(FlowchartNodeSchema).optional(),
  edges: z.array(FlowchartEdgeSchema).optional(),
})

export const TutorResponseSchema = z.object({
  reply: z.string(),
  subject: z.string().optional(),
  actions: z.array(DrawActionSchema).default([]),
  modelUsed: z.string().optional(),
})

export type TutorRequest = z.infer<typeof TutorRequestSchema>
export type DrawAction = z.infer<typeof DrawActionSchema>
export type TutorResponse = z.infer<typeof TutorResponseSchema>

const COLOR_SCHEMA: Schema = {
  type: Type.STRING,
  enum: [...TLDRAW_COLORS],
  description: 'Valid tldraw color name.',
}

export const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Conversational response for the chat sidebar. Supports markdown and LaTeX ($...$ inline, $$...$$ block).',
    },
    subject: {
      type: Type.STRING,
      description: 'Detected subject/topic (e.g., Algebra, Biology, Algorithms).',
    },
    actions: {
      type: Type.ARRAY,
      description:
        '0 to 3 structured visual drawing actions to render on the whiteboard.',
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [
              'highlight_shape',
              'annotate_shape',
              'step_card',
              'flowchart',
              'callout_note',
            ],
            description: 'The drawing primitive type to execute.',
          },
          targetShapeId: {
            type: Type.STRING,
            description:
              'Required for highlight_shape and annotate_shape. Must be an exact shape id from the provided board metadata.',
          },
          placement: {
            type: Type.STRING,
            enum: ['right', 'left', 'top', 'bottom'],
            description: 'For annotate_shape: where to place the annotation box relative to targetShapeId.',
          },
          label: {
            type: Type.STRING,
            description: 'For highlight_shape: optional short badge label above the highlight box.',
          },
          title: {
            type: Type.STRING,
            description: 'Title for step_card, flowchart, or optional title for callout_note.',
          },
          text: {
            type: Type.STRING,
            description: 'Body text for annotate_shape or callout_note.',
          },
          color: COLOR_SCHEMA,
          direction: {
            type: Type.STRING,
            enum: ['TB', 'LR'],
            description: 'For flowchart: TB (top-to-bottom) or LR (left-to-right).',
          },
          steps: {
            type: Type.ARRAY,
            description: 'For step_card: ordered list of steps.',
            items: {
              type: Type.OBJECT,
              properties: {
                heading: { type: Type.STRING },
                content: { type: Type.STRING },
                highlight: { type: Type.BOOLEAN },
              },
              required: ['heading', 'content'],
            },
          },
          nodes: {
            type: Type.ARRAY,
            description: 'For flowchart: nodes to lay out automatically.',
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                label: { type: Type.STRING },
                shape: {
                  type: Type.STRING,
                  enum: ['rectangle', 'ellipse', 'diamond'],
                },
                color: COLOR_SCHEMA,
              },
              required: ['id', 'label'],
            },
          },
          edges: {
            type: Type.ARRAY,
            description: 'For flowchart: directed connections between node ids.',
            items: {
              type: Type.OBJECT,
              properties: {
                from: { type: Type.STRING },
                to: { type: Type.STRING },
                label: { type: Type.STRING },
              },
              required: ['from', 'to'],
            },
          },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'actions'],
}
