import {
  Check,
  CheckCircle2,
  Compass,
  ExternalLink,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  PanelLeft,
  Pencil,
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
import { InlineMathText, MathMarkdown } from './MathMarkdown'

interface TutorSidebarProps {
  chats: ChatSession[]
  activeChat: ChatSession | null
  onSelectChat: (chatId: string) => void
  onNewChat: () => void
  onRenameChat: (chatId: string, title: string) => void
  onDeleteChat: (chatId: string) => void
  capturePref: CapturePreference
  onCapturePrefChange: (pref: CapturePreference) => void
  captureLabel: string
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
  onRenameChat,
  onDeleteChat,
  capturePref,
  onCapturePrefChange,
  captureLabel,
  isLoading,
  hasActiveKey,
  onSend,
  onUploadImage,
  onSelectCheckpoint,
  onRunDemo,
  onJumpToShapes,
}: TutorSidebarProps) {
  const [input, setInput] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [isWidePanel, setIsWidePanel] = useState(false)
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null)
  const [renameChatText, setRenameChatText] = useState('')
  const asideRef = useRef<HTMLElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const messages: ChatMessage[] = activeChat?.messages ?? []

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading])

  useEffect(() => {
    const el = asideRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? el.clientWidth
      setIsWidePanel(width >= 540)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const submit = () => {
    const trimmed = input.trim()
    if (!trimmed || isLoading) return
    setInput('')
    onSend(trimmed)
  }

  const commitRenameChat = (chatId: string) => {
    const trimmed = renameChatText.trim()
    setRenamingChatId(null)
    if (trimmed) {
      onRenameChat(chatId, trimmed)
    }
  }

  const chatListContent = (
    <div className="flex h-full w-52 flex-col bg-slate-50 dark:bg-slate-900/95">
      <div className="border-b border-slate-200 p-2.5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            onNewChat()
            if (!isWidePanel) setHistoryOpen(false)
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </button>
      </div>

      <div className="px-3 pt-2.5 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
        Chats ({chats.length})
      </div>

      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {chats.length === 0 ? (
          <div className="px-2 py-6 text-center text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
            Ask a question below to start your first chat.
          </div>
        ) : (
          chats.map((c) => {
            const isCurrent = c.id === activeChat?.id
            const isRenaming = renamingChatId === c.id
            return (
              <div
                key={c.id}
                className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                  isCurrent
                    ? 'bg-indigo-50 font-semibold text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-300 dark:ring-indigo-700/60'
                    : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {isRenaming ? (
                  <div className="flex flex-1 items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={renameChatText}
                      onChange={(e) => setRenameChatText(e.target.value)}
                      onBlur={() => setRenamingChatId(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          commitRenameChat(c.id)
                        }
                        if (e.key === 'Escape') {
                          setRenamingChatId(null)
                        }
                      }}
                      className="w-full rounded-md border border-indigo-300 bg-white px-1.5 py-0.5 text-xs font-normal text-slate-900 focus:outline-none dark:border-indigo-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commitRenameChat(c.id)}
                      className="rounded bg-indigo-600 p-0.5 text-white hover:bg-indigo-700"
                      title="Save chat name"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChat(c.id)
                        if (!isWidePanel) setHistoryOpen(false)
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <MessageSquare
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isCurrent
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate">{c.title}</span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <span className="text-[10px] font-normal text-slate-400 group-hover:hidden dark:text-slate-500">
                        {c.messages.length}
                      </span>
                      <div className="hidden items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setRenamingChatId(c.id)
                            setRenameChatText(c.title)
                          }}
                          className="rounded p-0.5 text-slate-400 transition hover:text-indigo-600 dark:hover:text-indigo-400"
                          title="Rename chat"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteChat(c.id)
                          }}
                          className="rounded p-0.5 text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                          title="Delete chat"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )

  return (
    <aside
      ref={asideRef}
      className="flex h-full w-full flex-col bg-slate-50/70 dark:bg-slate-950"
    >
      {/* Top Chat Bar with Side-Tab Toggle */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
              historyOpen
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-600'
            }`}
            title={historyOpen ? 'Collapse chats side tab' : 'Open chats side tab'}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>

          <div className="flex min-w-0 items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
              {activeChat ? activeChat.title : 'New Chat'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
          title="Start a new independent chat"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">New</span>
        </button>
      </div>

      {/* Main Split Body: Side Chat Rail + Active Conversation */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {isWidePanel ? (
          <nav
            aria-label="Chat history"
            className={`h-full shrink-0 overflow-hidden border-slate-200 transition-all duration-200 ease-out dark:border-slate-800 ${
              historyOpen ? 'w-52 border-r opacity-100' : 'w-0 border-r-0 opacity-0'
            }`}
          >
            {chatListContent}
          </nav>
        ) : (
          <>
            {historyOpen && (
              <div
                className="absolute inset-0 z-20 bg-slate-900/25 backdrop-blur-[1px] transition-opacity dark:bg-black/50"
                onClick={() => setHistoryOpen(false)}
              />
            )}
            <nav
              aria-label="Chat history"
              className={`absolute top-0 bottom-0 left-0 z-30 border-r border-slate-200 shadow-xl transition-transform duration-200 ease-out dark:border-slate-800 ${
                historyOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
              }`}
            >
              {chatListContent}
            </nav>
          </>
        )}

        {/* Active Chat Thread */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {messages.length === 0 ? (
              <div className="space-y-4 py-1">
                <div className="rounded-2xl border border-indigo-100 bg-white p-3.5 shadow-xs dark:border-indigo-900/60 dark:bg-slate-900">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    Welcome to OmniBoard!
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Draw, upload a homework photo, or ask a question below.
                    Chats stay independent from your open files, and you can
                    drag or resize this panel smoothly.
                  </p>
                </div>

                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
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
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-900 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-200"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-3 dark:border-slate-700 dark:bg-slate-900/70">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {hasActiveKey
                      ? 'Quick Offline Board Demos'
                      : 'No API Key Yet? Try Interactive Board Demos'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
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
                        className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/70"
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
                            ? 'border border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/60 dark:text-rose-200'
                            : 'border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {!isUser && msg.subject && (
                        <span className="mb-1 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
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
                      {!isUser &&
                        msg.checkpoint &&
                        msg.checkpoint.question.trim().length > 0 &&
                        msg.checkpoint.options.length >= 2 && (
                        <div className="mt-2.5 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/40">
                          <div className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                            <InlineMathText content={msg.checkpoint.question} />
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {msg.checkpoint.options.map((opt, idx) => {
                              const isSelected = chosenIdx === idx
                              const style =
                                chosenIdx === undefined
                                  ? 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/60'
                                  : isSelected
                                    ? opt.isCorrect
                                      ? 'border-emerald-400 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300 dark:border-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-700'
                                      : 'border-amber-400 bg-amber-50 text-amber-900 ring-1 ring-amber-300 dark:border-amber-600 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-700'
                                    : 'border-slate-200 bg-white/60 text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500'

                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={chosenIdx !== undefined || isLoading}
                                  onClick={() => onSelectCheckpoint(msg.id, idx)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:cursor-default ${style}`}
                                >
                                  {isSelected && opt.isCorrect && (
                                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                  )}
                                  <InlineMathText content={opt.label} />
                                </button>
                              )
                            })}
                          </div>

                          {chosenOption?.feedback && (
                            <p
                              className={`mt-2 text-[11px] leading-snug font-medium ${
                                chosenOption.isCorrect
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-800 dark:text-amber-400'
                              }`}
                            >
                              <InlineMathText content={chosenOption.feedback} />
                            </p>
                          )}
                        </div>
                      )}

                      {!isUser &&
                        msg.actionsCount !== undefined &&
                        msg.actionsCount > 0 && (
                          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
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
                                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                                >
                                  <MapPin className="h-3 w-3" />
                                  Jump to drawing
                                </button>
                              )}
                          </div>
                        )}

                      {!isUser && msg.searchQuery && (
                        <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <div className="flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-400">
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
                                  className="inline-flex max-w-full items-center gap-1 rounded-md bg-sky-50/80 px-2 py-0.5 text-[10px] font-medium text-sky-800 ring-1 ring-sky-200/80 transition hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/80 dark:hover:bg-sky-900/70"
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
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-600 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                  Looking at board &amp; drawing...
                </div>
              </div>
            )}
          </div>

          {/* Capture Context & Input Composer */}
          <div className="border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                {CAPTURE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onCapturePrefChange(opt.value)}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium transition ${
                      capturePref === opt.value
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span
                className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400"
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
                className="flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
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
                className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500 dark:focus:bg-slate-900"
              />

              <button
                type="button"
                onClick={submit}
                disabled={!input.trim() || isLoading}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 dark:disabled:bg-slate-700"
                title="Send message (Enter)"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>

            {messages.length > 0 && !hasActiveKey && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Demo:</span>
                {DEMO_SCENARIOS.map((scenario) => (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => onRunDemo(scenario)}
                    disabled={isLoading}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                  >
                    {scenario.label.replace('Demo: ', '')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
