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
          type: 'equation_steps',
          title: 'Factoring: x² - 5x + 6 = 0',
          color: 'blue',
          lines: [
            { lhs: 'x² - 5x + 6', op: '=', rhs: '0' },
            {
              lhs: '(x - 2)(x - 3)',
              op: '=',
              rhs: '0',
              note: '(-2)×(-3)=6, (-2)+(-3)=-5',
              operation: true,
            },
            {
              lhs: 'x',
              op: '=',
              rhs: '2  or  3',
              note: 'Set each factor to 0',
              highlight: true,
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
    prompt:
      'Draw a flowchart of photosynthesis (and annotate my board if anything is drawn).',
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
            {
              id: 'inputs',
              label: 'Sunlight + H₂O + CO₂',
              shape: 'ellipse',
              color: 'light-blue',
            },
            {
              id: 'chloro',
              label: 'Chloroplast\n(Chlorophyll)',
              shape: 'rectangle',
              color: 'green',
            },
            {
              id: 'light_rxn',
              label: 'Light Reactions\n(ATP + NADPH)',
              shape: 'rectangle',
              color: 'yellow',
            },
            {
              id: 'calvin',
              label: 'Calvin Cycle\n(Fix CO₂)',
              shape: 'diamond',
              color: 'violet',
            },
            {
              id: 'outputs',
              label: 'Glucose + O₂',
              shape: 'ellipse',
              color: 'light-green',
            },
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
          : 'I drew a **Photosynthesis** flowchart on the board showing how sunlight, water, and $CO_2$ flow through the **Light Reactions** and **Calvin Cycle** to produce glucose and $O_2$.',
        actions,
      }
    },
  },
  {
    id: 'trigonometry',
    label: 'Demo: Trigonometry Triangle',
    prompt: 'Teach me trigonometry (SOH CAH TOA) with a right triangle diagram.',
    buildResponse: () => ({
      subject: 'Trigonometry',
      reply:
        "Trigonometry connects the **angles** and **sides** of a right triangle! Take a look at the labeled triangle on the board:\n\n- **Hypotenuse** is always the longest side (across from the $90^\\circ$ angle).\n- **Opposite** is directly across from angle $\\theta$.\n- **Adjacent** sits right next to angle $\\theta$.\n\nUsing **SOH CAH TOA**:\n$$\\sin(\\theta) = \\frac{\\text{Opposite}}{\\text{Hypotenuse}}, \\quad \\cos(\\theta) = \\frac{\\text{Adjacent}}{\\text{Hypotenuse}}, \\quad \\tan(\\theta) = \\frac{\\text{Opposite}}{\\text{Adjacent}}$$",
      actions: [
        {
          type: 'geometry_diagram',
          preset: 'right_triangle',
          title: 'Right Triangle & Reference Angle θ',
          color: 'blue',
          hypotenuseLabel: 'Hypotenuse (longest side)',
          oppositeLabel: 'Opposite (across from θ)',
          adjacentLabel: 'Adjacent (next to θ)',
          angleLabel: 'θ',
          rightAngleLabel: '90°',
        },
        {
          type: 'equation_steps',
          title: 'SOH CAH TOA Ratios',
          color: 'violet',
          lines: [
            { lhs: 'sin(θ)', op: '=', rhs: 'Opposite / Hypotenuse', note: 'SOH' },
            { lhs: 'cos(θ)', op: '=', rhs: 'Adjacent / Hypotenuse', note: 'CAH' },
            {
              lhs: 'tan(θ)',
              op: '=',
              rhs: 'Opposite / Adjacent',
              note: 'TOA',
              highlight: true,
            },
          ],
        },
      ],
    }),
  },
  {
    id: 'parabola',
    label: 'Demo: Parabola Graph',
    prompt: 'Plot the parabola y = x^2 - 4x + 3 and quiz me on its vertex.',
    buildResponse: () => ({
      subject: 'Algebra · Graphing',
      reply:
        "I've plotted $$y = x^2 - 4x + 3$$ on the coordinate grid along with its roots $(1, 0)$ and $(3, 0)$.\n\nNotice the symmetry halfway between the roots! Try the quick check below before revealing the vertex.",
      actions: [
        {
          type: 'plot_graph',
          title: 'Parabola: y = x² - 4x + 3',
          color: 'blue',
          xRange: [-1, 5],
          yRange: [-2, 6],
          curves: [
            {
              expr: 'x^2 - 4*x + 3',
              label: 'y = x² - 4x + 3',
              color: 'blue',
            },
          ],
          plotPoints: [
            { x: 1, y: 0, label: 'Root (1, 0)', color: 'green' },
            { x: 3, y: 0, label: 'Root (3, 0)', color: 'green' },
            { x: 2, y: -1, label: 'Vertex (2, -1)', color: 'red' },
          ],
        },
      ],
      checkpoint: {
        question:
          'Based on symmetry between roots x = 1 and x = 3, where is the vertex?',
        options: [
          {
            label: '(2, -1)',
            isCorrect: true,
            feedback:
              'Spot on! Midpoint x = (1 + 3)/2 = 2, and y = 2² - 4(2) + 3 = -1.',
          },
          {
            label: '(0, 3)',
            isCorrect: false,
            feedback:
              '(0, 3) is the y-intercept, not the lowest turning point.',
          },
          {
            label: '(2, 0)',
            isCorrect: false,
            feedback: 'x = 2 is right, now plug x = 2 into x² - 4x + 3!',
          },
        ],
      },
    }),
  },
  {
    id: 'interactive-parabola',
    label: 'Demo: Interactive Parabola',
    prompt:
      'Give me an interactive parabola explorer with sliders so I can see how a, h, and k change the graph.',
    buildResponse: () => ({
      subject: 'Algebra · Interactive Lab',
      reply:
        'I added an **Interactive Parabola Lab** onto your board! Drag the `a`, `h`, and `k` sliders (or hit Play) to bend and shift $$y = a(x - h)^2 + k$$ in real time, and touch the graph to probe any $(x, y)$ point.',
      actions: [
        {
          type: 'interactive_widget',
          widget: 'function_explorer',
          title: 'Parabola Explorer: y = a(x − h)² + k',
          color: 'blue',
          xRange: [-6, 6],
          yRange: [-5, 9],
          curves: [
            {
              expr: 'a*(x - h)^2 + k',
              label: 'y = a(x − h)² + k',
              color: 'blue',
            },
          ],
          sliders: [
            {
              name: 'a',
              label: 'a (stretch)',
              min: -3,
              max: 3,
              step: 0.25,
              default: 1,
            },
            {
              name: 'h',
              label: 'h (shift x)',
              min: -4,
              max: 4,
              step: 0.5,
              default: 2,
            },
            {
              name: 'k',
              label: 'k (shift y)',
              min: -4,
              max: 4,
              step: 0.5,
              default: -1,
            },
          ],
          metrics: [
            { label: 'Vertex y', expr: 'k' },
            { label: 'y-intercept', expr: 'a*h^2 + k' },
          ],
        },
      ],
    }),
  },
  {
    id: 'interactive-trig',
    label: 'Demo: Interactive Trig',
    prompt:
      'Give me an interactive right triangle so I can play with angle θ and see SOH CAH TOA update live.',
    buildResponse: () => ({
      subject: 'Trigonometry · Interactive Lab',
      reply:
        'Try dragging the **Angle `θ`** and **Hypotenuse** sliders on the triangle card (or tap `30°`, `45°`, `60°`) to watch `sin(θ)`, `cos(θ)`, and `tan(θ)` update live!',
      actions: [
        {
          type: 'interactive_widget',
          widget: 'trig_triangle',
          title: 'Interactive SOH CAH TOA Explorer',
          color: 'violet',
          initialAngle: 35,
          initialHypotenuse: 10,
        },
      ],
    }),
  },
]
