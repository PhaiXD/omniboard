import type { Editor } from 'tldraw'
import type { TutorResponse } from '../types/protocol'

export interface DemoScenario {
  id: string
  label: string
  prompt: string
  buildResponse: (editor: Editor) => TutorResponse
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'quadratic',
    label: 'Demo: Quadratic Tutor',
    prompt: 'Walk me through solving x^2 - 5x + 6 = 0 step-by-step.',
    buildResponse: () => ({
      subject: 'Algebra',
      reply:
        "Let's solve $$x^2 - 5x + 6 = 0$$ by **factoring**!\n\nWe want two numbers that **multiply** to $6$ and **add** to $-5$. I've placed a step card on the board—try checking which pair of factors works before reading Step 3!",
      actions: [
        {
          type: 'step_card',
          title: 'Factoring: x² - 5x + 6 = 0',
          color: 'blue',
          steps: [
            {
              heading: 'Step 1 — Identify b and c',
              content: 'We need two numbers p and q where p × q = 6 and p + q = -5.',
            },
            {
              heading: 'Step 2 — Test factor pairs of 6',
              content: '(-2) × (-3) = 6, and (-2) + (-3) = -5 ✓',
              highlight: true,
            },
            {
              heading: 'Step 3 — Write factored form',
              content: '(x - 2)(x - 3) = 0  →  x = 2 or x = 3',
            },
          ],
        },
        {
          type: 'callout_note',
          title: 'Quick Check',
          text: 'Plug x = 2 back into x² - 5x + 6:\n4 - 10 + 6 = 0 ✓',
          color: 'yellow',
        },
      ],
    }),
  },
  {
    id: 'photosynthesis',
    label: 'Demo: Photosynthesis Flowchart',
    prompt: 'Draw a flowchart of photosynthesis (and annotate my board if anything is drawn).',
    buildResponse: (editor) => {
      const existingIds = [...editor.getCurrentPageShapeIds()]
      const firstUserShapeId = existingIds.find((id) => {
        const shape = editor.getShape(id)
        return shape && shape.meta?.createdBy !== 'omniboard-ai'
      })

      const actions: TutorResponse['actions'] = [
        {
          type: 'flowchart',
          title: 'Photosynthesis Overview',
          direction: 'TB',
          nodes: [
            { id: 'inputs', label: 'Sunlight + H₂O + CO₂', shape: 'ellipse', color: 'light-blue' },
            { id: 'chloro', label: 'Chloroplast\n(Chlorophyll)', shape: 'rectangle', color: 'green' },
            { id: 'light_rxn', label: 'Light Reactions\n(ATP + NADPH)', shape: 'rectangle', color: 'yellow' },
            { id: 'calvin', label: 'Calvin Cycle\n(Fix CO₂)', shape: 'diamond', color: 'violet' },
            { id: 'outputs', label: 'Glucose + O₂', shape: 'ellipse', color: 'light-green' },
          ],
          edges: [
            { from: 'inputs', to: 'chloro', label: 'absorbed by' },
            { from: 'chloro', to: 'light_rxn' },
            { from: 'light_rxn', to: 'calvin', label: 'powers' },
            { from: 'calvin', to: 'outputs', label: 'produces' },
          ],
        },
      ]

      if (firstUserShapeId) {
        actions.unshift({
          type: 'highlight_shape',
          targetShapeId: firstUserShapeId,
          color: 'orange',
          label: 'Your work',
        })
        actions.push({
          type: 'annotate_shape',
          targetShapeId: firstUserShapeId,
          placement: 'right',
          text: 'Nice start! Compare your sketch with the Photosynthesis flowchart on the board.',
          color: 'green',
        })
      }

      return {
        subject: 'Biology',
        reply: firstUserShapeId
          ? "I highlighted your work on the board and laid out the **Photosynthesis** cycle next to it (`Light Reactions` → `Calvin Cycle`). Which stage produces the oxygen gas $O_2$?"
          : "I drew a **Photosynthesis** flowchart on the board showing how sunlight, water, and $CO_2$ flow through the **Light Reactions** and **Calvin Cycle** to produce glucose and $O_2$.",
        actions,
      }
    },
  },
]
