import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  ExternalLink,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DEMO_SCENARIOS, type DemoScenario } from '../lib/demoScenarios'
import type {
  CapturePreference,
  ChatMessage,
  ChatSession,
} from '../types/protocol'
import { MathMarkdown } from './MathMarkdown'

interface TutorSidebarProps {
  chats: ChatSession[]
  activeChat: ChatSession
  onSelectChat: (chatId: string) => void
  onNewChat: () => void
  onDeleteChat: (chatId: string) => void
  capturePref: CapturePreference
  onCapturePrefChange: (pref: CapturePreference) => void
  captureLabel: string
  webSearch: boolean
  onWebSearchChange: (enabled: boolean) => void
  isLoading: boolean
  hasActiveKey: boolean
  onSend: (text: string) => void
  onUploadImage: (file: File) => void
  onSelectCheckpoint: (messageId: string, optionIdx: number) => void
  onRunDemo: (scenario: DemoScenario) => void
  onJumpToShapes: (shapeIds: string[]) => void
}

const STARTER_PROMPTS = [
  'Check my work on the board and give me a hint.',
  'Plot the parabola y = x^2 - 4x + 3 and show its vertex.',
  'Teach me trigonometry (SOH CAH TOA).',
  'Draw a flowchart of photosynthesis.',
]

const CAPTURE_OPTIONS: Array<{ value: CapturePreference; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'all', label: 'Whole Board' },
  { value: 'selection', label: 'Selection' },
  { value: 'viewport', label: 'View' },
]

export function TutorSidebar({
  chats,
  activeChat,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  capturePref,
  onCapturePrefChange,
  captureLabel,
  webSearch,
  onWebSearchChange,
  isLoading,
  hasActiveKey,
  onSend,
  onUploadImage,
  onSelectCheckpoint,
  onRunDemo,
  onJumpToShapes,
}: TutorSidebarProps) {
  const [input, setInput] = useState('')
  const [chatMenuOpen, setChatMenuOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const chatMenuRef = useRef<HTMLDivElement | null>(null)

  const messages: ChatMessage[] = activeChat.messages

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading])

  useEffect(() => {
    if (!chatMenuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (
        chatMenuRef.current &&
        !chatMenuRef.current.contains(e.target as Node)
      ) {
        setChatMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [chatMenuOpen])

  const submit = () => {
    const trimmed = input.trim()
    if (!trimmed || isLoading) return
    setInput('')
    onSend(trimmed)
  }

  return (
    <aside className="flex h-full w-full flex-col bg-slate-50/70">
      {/* Independent Chat Switcher + Web Search */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <div ref={chatMenuRef} className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setChatMenuOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50/40"
            title="Switch independent AI chat thread"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate">{activeChat.title}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>

          {chatMenuOpen && (
            <div className="absolute top-full left-0 z-50 mt-1 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                <span className="text-[11px] font-semibold text-slate-500 uppercase">
                  Independent Chats
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onNewChat()
                    setChatMenuOpen(false)
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3 w-3" />
                  New Chat
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto p-1">
                {chats.map((c) => {
                  const isCurrent = c.id === activeChat.id
                  return (
                    <div
                      key={c.id}
                      className={`group flex items-center justify-between rounded-lg px-2 py-1.5 text-xs ${
                        isCurrent
                          ? 'bg-indigo-50 font-semibold text-indigo-700'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectChat(c.id)
                          setChatMenuOpen(false)
                        }}
                        className="flex flex-1 items-center gap-1.5 truncate text-left"
                      >
                        <span className="truncate">{c.title}</span>
                        <span className="text-[10px] font-normal text-slate-400">
                          ({c.messages.length})
                        </span>
                      </button>
                      {chats.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteChat(c.id)
                          }}
                          className="rounded p-0.5 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:text-rose-600"
                          title="Delete chat"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
          title="Start a new independent chat"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onWebSearchChange(!webSearch)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition ${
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
          <span className="hidden sm:inline">{webSearch ? 'Search On' : 'Search Off'}</span>
        </button>
      </div>

      {/* Message List */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.length === 0 ? (
          <div className="space-y-4 py-1">
            <div className="rounded-2xl border border-indigo-100 bg-white p-3.5 shadow-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                Welcome to OmniBoard!
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Draw, upload a homework photo, or ask a question below. Chats
                stay independent from your open files, and you can drag this
                panel to float or dock anywhere.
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
                {hasActiveKey
                  ? 'Quick Offline Board Demos'
                  : 'No API Key Yet? Try Interactive Board Demos'}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Test animated graphs, triangles, step cards, and checkpoints
                without calling the AI API.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DEMO_SCENARIOS.map((scenario) => (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => onRunDemo(scenario)}
                    disabled={isLoading}
                    className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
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
            const chosenIdx = msg.selectedCheckpointIndex
            const chosenOption =
              chosenIdx !== undefined && msg.checkpoint
                ? msg.checkpoint.options[chosenIdx]
                : undefined

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isUser ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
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

                  {/* Interactive Checkpoint ("Your Turn!") */}
                  {!isUser && msg.checkpoint && (
                    <div className="mt-2.5 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5">
                      <div className="text-xs font-semibold text-indigo-950">
                        {msg.checkpoint.question}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.checkpoint.options.map((opt, idx) => {
                          const isSelected = chosenIdx === idx
                          const style =
                            chosenIdx === undefined
                              ? 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50'
                              : isSelected
                                ? opt.isCorrect
                                  ? 'border-emerald-400 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300'
                                  : 'border-amber-400 bg-amber-50 text-amber-900 ring-1 ring-amber-300'
                                : 'border-slate-200 bg-white/60 text-slate-400'

                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => onSelectCheckpoint(msg.id, idx)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${style}`}
                            >
                              {isSelected && opt.isCorrect && (
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              )}
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>

                      {chosenOption && (
                        <div className="mt-2 space-y-1.5">
                          {chosenOption.feedback && (
                            <p
                              className={`text-[11px] leading-snug font-medium ${
                                chosenOption.isCorrect
                                  ? 'text-emerald-700'
                                  : 'text-amber-800'
                              }`}
                            >
                              {chosenOption.feedback}
                            </p>
                          )}
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() =>
                              onSend(
                                `For the checkpoint "${msg.checkpoint!.question}", I chose: "${chosenOption.label}". Continue guiding me from here!`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                          >
                            Continue with AI
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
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
                              <span className="max-w-[180px] truncate">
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
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            {CAPTURE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onCapturePrefChange(opt.value)}
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium transition ${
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

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) {
              onUploadImage(file)
              e.target.value = ''
            }
          }}
        />

        <div className="flex items-end gap-1.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
            title="Snap & Solve: Upload a homework photo onto the board"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              const items = e.clipboardData?.items
              if (!items) return
              for (const item of items) {
                if (item.type.startsWith('image/')) {
                  const file = item.getAsFile()
                  if (file) {
                    e.preventDefault()
                    onUploadImage(file)
                    return
                  }
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            rows={2}
            placeholder="Ask, paste screenshot, or upload photo..."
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

        {messages.length > 0 && !hasActiveKey && (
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
