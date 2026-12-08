import {
  Compass,
  ExternalLink,
  Eye,
  Globe,
  GraduationCap,
  Loader2,
  MapPin,
  Send,
  Sparkles,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DEMO_SCENARIOS, type DemoScenario } from '../lib/demoScenarios'
import type {
  CapturePreference,
  ChatMessage,
  HealthStatus,
} from '../types/protocol'
import { MathMarkdown } from './MathMarkdown'

interface TutorSidebarProps {
  messages: ChatMessage[]
  capturePref: CapturePreference
  onCapturePrefChange: (pref: CapturePreference) => void
  captureLabel: string
  webSearch: boolean
  onWebSearchChange: (enabled: boolean) => void
  isLoading: boolean
  health: HealthStatus | null
  onSend: (text: string) => void
  onRunDemo: (scenario: DemoScenario) => void
  onJumpToShapes: (shapeIds: string[]) => void
}

const STARTER_PROMPTS = [
  'Check my work on the board and give me a hint.',
  'Draw a flowchart of photosynthesis.',
  'Walk me through solving 2x + 5 = 17.',
  'Explain how binary search works visually.',
]

const CAPTURE_OPTIONS: Array<{ value: CapturePreference; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'all', label: 'Whole Board' },
  { value: 'selection', label: 'Selection' },
  { value: 'viewport', label: 'View' },
]

export function TutorSidebar({
  messages,
  capturePref,
  onCapturePrefChange,
  captureLabel,
  webSearch,
  onWebSearchChange,
  isLoading,
  health,
  onSend,
  onRunDemo,
  onJumpToShapes,
}: TutorSidebarProps) {
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading])

  const submit = () => {
    const trimmed = input.trim()
    if (!trimmed || isLoading) return
    setInput('')
    onSend(trimmed)
  }

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-slate-50/70 sm:w-[390px] lg:w-[420px]">
      {/* Adaptive Tutor Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <GraduationCap className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold text-slate-900">
            AI Tutor
          </span>
        </div>
        <button
          type="button"
          onClick={() => onWebSearchChange(!webSearch)}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
            webSearch
              ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100'
              : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
          }`}
          title={
            webSearch
              ? 'Web Search is ON — AI can look up current facts online'
              : 'Web Search is OFF — AI answers from built-in knowledge only'
          }
        >
          <Globe className="h-3 w-3" />
          {webSearch ? 'Web Search On' : 'Web Search Off'}
        </button>
      </div>

      {/* Message List */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-2">
            <div className="rounded-2xl border border-indigo-100 bg-white p-4 shadow-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                Welcome to OmniBoard!
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Draw or write a problem on the whiteboard, then ask a question
                below. I can see your canvas regardless of zoom level and draw
                step-by-step explanations, highlights, and flowcharts right back
                onto the board.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <Compass className="h-3.5 w-3.5" />
                Try Asking
              </div>
              <div className="flex flex-col gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSend(prompt)}
                    disabled={isLoading}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-900 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-3">
              <div className="text-[11px] font-semibold text-slate-700">
                {health?.hasApiKey
                  ? 'Quick Offline Board Demos'
                  : 'No API Key Yet? Try Interactive Board Demos'}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Test animated Tldraw step cards, Dagre flowcharts, and shape
                highlights without calling Gemini.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DEMO_SCENARIOS.map((scenario) => (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => onRunDemo(scenario)}
                    disabled={isLoading}
                    className="rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {scenario.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user'
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isUser ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                    isUser
                      ? 'bg-indigo-600 text-white'
                      : msg.error
                        ? 'border border-rose-200 bg-rose-50 text-rose-900'
                        : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {!isUser && msg.subject && (
                    <span className="mb-1 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                      {msg.subject}
                    </span>
                  )}

                  {isUser ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">
                      {msg.text}
                    </p>
                  ) : (
                    <MathMarkdown content={msg.text} />
                  )}

                  {isUser && msg.captureMode && (
                    <div className="mt-1.5 flex items-center gap-1 text-[10px] text-indigo-100/90">
                      <Eye className="h-3 w-3" />
                      Sent: {msg.captureMode}
                    </div>
                  )}

                  {!isUser &&
                    msg.actionsCount !== undefined &&
                    msg.actionsCount > 0 && (
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <span className="text-[11px] font-medium text-emerald-700">
                          Drew {msg.actionsCount}{' '}
                          {msg.actionsCount === 1 ? 'item' : 'items'} on board
                        </span>
                        {msg.createdShapeIds &&
                          msg.createdShapeIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onJumpToShapes(msg.createdShapeIds!)
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700"
                            >
                              <MapPin className="h-3 w-3" />
                              Jump to drawing
                            </button>
                          )}
                      </div>
                    )}

                  {!isUser && msg.searchQuery && (
                    <div className="mt-2 border-t border-slate-100 pt-2">
                      <div className="flex items-center gap-1 text-[11px] font-medium text-sky-700">
                        <Globe className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          Searched: &ldquo;{msg.searchQuery}&rdquo;
                        </span>
                      </div>
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {msg.sources.map((src, idx) => (
                            <a
                              key={src.url + idx}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1 rounded-md bg-sky-50/80 px-2 py-0.5 text-[10px] font-medium text-sky-800 ring-1 ring-sky-200/80 transition hover:bg-sky-100"
                              title={src.snippet}
                            >
                              <span className="truncate max-w-[180px]">
                                {src.title}
                              </span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}

        {isLoading && (
          <div className="flex items-start">
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-600 shadow-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              Looking at board &amp; drawing...
            </div>
          </div>
        )}
      </div>

      {/* Capture Context & Input Composer */}
      <div className="border-t border-slate-200 bg-white p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
            {CAPTURE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onCapturePrefChange(opt.value)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  capturePref === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span
            className="truncate text-[11px] font-medium text-slate-500"
            title={captureLabel}
          >
            {captureLabel}
          </span>
        </div>

        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            rows={2}
            placeholder="Ask about your drawing or ask me to explain a topic..."
            className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!input.trim() || isLoading}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            title="Send message (Enter)"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        {messages.length > 0 && !health?.hasApiKey && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Demo:</span>
            {DEMO_SCENARIOS.map((scenario) => (
              <button
                key={scenario.id}
                type="button"
                onClick={() => onRunDemo(scenario)}
                disabled={isLoading}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
              >
                {scenario.label.replace('Demo: ', '')}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
