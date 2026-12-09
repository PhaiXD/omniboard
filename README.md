# OmniBoard

**OmniBoard** is a real-time interactive AI whiteboard tutor built with **React**, **Tldraw**, **Express**, and **Google Gemini / OpenAI**.

Students can draw, sketch diagrams, or write equations on the Tldraw canvas, chat with the AI, and watch the AI inspect the board via 3-tier smart capture and draw animated hand-drawn highlights, arrows/annotations, vertically aligned equations, geometry diagrams, step-by-step cards, and Dagre flowcharts directly onto the shared board.

## Prerequisites
- **Node.js LTS** (v20+ or v22+ / v26+)
- Either a **Google Gemini API key** or an **OpenAI API key** (you can enter it right in the app via the **API Key** button—no `.env` edit required!)

## Setup
1. Install dependencies across root, `server/`, and `client/`:
   ```bash
   npm run install:all
   ```
2. Start both backend (`:3001`) and frontend (`:5173`):
   ```bash
   npm run dev
   ```
3. Open `http://localhost:5173` in your browser and click **API Key** in the top bar to paste your **Gemini** or **OpenAI** key (or optionally create a `.env` file from `.env.example`):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3-flash-preview
   # Optional OpenAI:
   # OPENAI_API_KEY=your_openai_api_key_here
   # OPENAI_MODEL=gpt-4o-mini
   PORT=3001
   ```

> **No API key yet?** You can still test the interactive drawing engine immediately using the **Demo** buttons in the Tutor sidebar!

## Architecture
- `server/`: Express + Zod + `@google/genai` multimodal endpoint (`POST /api/tutor`, `GET /api/health`) with structured JSON outputs.
- `client/src/lib/captureBoard.ts`: 3-tier smart capture (`Selection` → `Whole Board` → `Viewport`) using `editor.toImage()` + shape metadata (`id`, `type`, `bounds`, `text`) so zoom level never breaks AI vision.
- `client/src/lib/drawEngine.ts`: Animated Tldraw drawing primitives (`highlight_shape`, `annotate_shape`, `step_card`, `flowchart` via Dagre, `callout_note`) + smooth camera `zoomToBounds`.
