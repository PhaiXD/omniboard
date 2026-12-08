# OmniBoard

**OmniBoard** is a real-time interactive AI whiteboard tutor built with **React**, **Tldraw**, **Express**, and **Google Gemini (`@google/genai`)**.

Students can draw, sketch diagrams, or write equations on the Tldraw canvas, chat with the AI in **Tutor (Hints)** or **Explain (Full)** mode, and watch the AI inspect the board via 3-tier smart capture and draw animated highlights, arrows/annotations, step-by-step math/text cards, and Dagre auto-laid-out flowcharts directly onto the shared board.

## Prerequisites
- **Node.js LTS** (v20+ or v22+ / v26+)
- A **Google Gemini API key** (get one from Google AI Studio)

## Setup
1. Install dependencies across root, `server/`, and `client/`:
   ```bash
   npm run install:all
   ```
2. Create a `.env` file in the project root (copy `.env.example`):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3-flash-preview
   # Optional fallback models if the primary hits temporary 503 demand spikes:
   # GEMINI_FALLBACK_MODELS=gemini-3.5-flash,gemini-flash-lite-latest,gemini-3.5-flash-lite
   # Optional Tavily key for broader web search (Wikipedia + DuckDuckGo Instant Answer work free with no key):
   # TAVILY_API_KEY=your_tavily_api_key_here
   PORT=3001
   ```
3. Start both backend (`:3001`) and frontend (`:5173`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:5173` in your browser.

> **No API key yet?** You can still test the interactive drawing engine immediately using the **Demo** buttons in the Tutor sidebar!

## Architecture
- `server/`: Express + Zod + `@google/genai` multimodal endpoint (`POST /api/tutor`, `GET /api/health`) with structured JSON outputs.
- `client/src/lib/captureBoard.ts`: 3-tier smart capture (`Selection` → `Whole Board` → `Viewport`) using `editor.toImage()` + shape metadata (`id`, `type`, `bounds`, `text`) so zoom level never breaks AI vision.
- `client/src/lib/drawEngine.ts`: Animated Tldraw drawing primitives (`highlight_shape`, `annotate_shape`, `step_card`, `flowchart` via Dagre, `callout_note`) + smooth camera `zoomToBounds`.
