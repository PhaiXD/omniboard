import { useCallback, useEffect, useRef, useState } from 'react'
import { Tldraw, type Editor, type TLShapeId } from 'tldraw'
import { TopBar } from './components/TopBar'
import { TutorSidebar } from './components/TutorSidebar'
import { ApiError, fetchHealth, sendTutorMessage } from './lib/api'
import {
  captureBoardForAI,
  getCapturePreviewLabel,
} from './lib/captureBoard'
import type { DemoScenario } from './lib/demoScenarios'
import {
  clearAIDrawings,
  executeDrawActions,
  focusShapes,
  getAIShapeIds,
} from './lib/drawEngine'
import type {
  CapturePreference,
  ChatMessage,
  HealthStatus,
} from './types/protocol'

export default function App() {
  const editorRef = useRef<Editor | null>(null)
  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [capturePref, setCapturePref] = useState<CapturePreference>('auto')
  const [webSearch, setWebSearch] = useState(true)
  const [captureLabel, setCaptureLabel] = useState('Empty board')
  const [hasAIShapes, setHasAIShapes] = useState(false)
  const [lastAIShapeIds, setLastAIShapeIds] = useState<TLShapeId[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const syncBoardStatus = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    setCaptureLabel(getCapturePreviewLabel(editor, capturePref))
    setHasAIShapes(getAIShapeIds(editor).length > 0)
  }, [capturePref])

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth({ ok: false, hasApiKey: false, model: 'unknown' }))
  }, [])

  useEffect(() => {
    syncBoardStatus()
  }, [capturePref, editorReady, syncBoardStatus])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !editorReady) return

    const unsub = editor.store.listen(
      () => {
        syncBoardStatus()
      },
      { scope: 'document' }
    )
    const interval = window.setInterval(syncBoardStatus, 600)
    return () => {
      unsub()
      window.clearInterval(interval)
    }
  }, [editorReady, syncBoardStatus])

  const handleMount = useCallback((editor: Editor) => {
    editorRef.current = editor
    setEditorReady(true)
  }, [])

  const handleSend = useCallback(
    async (text: string) => {
      const editor = editorRef.current
      if (!editor || isLoading) return

      setIsLoading(true)
      try {
        const snapshot = await captureBoardForAI(editor, capturePref)
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text,
          captureMode: snapshot.captureMode,
        }

        const historyPayload = messages.slice(-12).map((m) => ({
          role: m.role,
          text: m.text,
        }))

        setMessages((prev) => [...prev, userMsg])

        const response = await sendTutorMessage({
          message: text,
          webSearch,
          history: historyPayload,
          board: snapshot,
        })

        const turnId = crypto.randomUUID()
        const { createdIds, drawnActionsCount } = await executeDrawActions(
          editor,
          response.actions || [],
          turnId
        )

        if (createdIds.length > 0) {
          setLastAIShapeIds(createdIds)
        }

        const aiMsg: ChatMessage = {
          id: turnId,
          role: 'assistant',
          text: response.reply,
          subject: response.subject,
          actionsCount: drawnActionsCount,
          createdShapeIds: createdIds,
          searchQuery: response.searchQuery,
          sources: response.sources,
        }
        setMessages((prev) => [...prev, aiMsg])
        syncBoardStatus()
      } catch (err) {
        let errorText = 'Something went wrong while contacting the AI tutor.'
        if (err instanceof ApiError && err.code === 'MISSING_API_KEY') {
          errorText =
            'Gemini API key is not configured yet. Add `GEMINI_API_KEY` to `.env` in the project root and restart `npm run dev` — or try one of the **Demo** buttons below!'
        } else if (err instanceof Error) {
          errorText = `Error: ${err.message}`
        }

        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: errorText,
            error: true,
          },
        ])
      } finally {
        setIsLoading(false)
      }
    },
    [capturePref, isLoading, messages, syncBoardStatus, webSearch]
  )

  const handleRunDemo = useCallback(
    async (scenario: DemoScenario) => {
      const editor = editorRef.current
      if (!editor || isLoading) return

      setIsLoading(true)
      try {
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text: scenario.prompt,
          captureMode: 'demo',
        }
        setMessages((prev) => [...prev, userMsg])

        const response = scenario.buildResponse(editor)
        const turnId = crypto.randomUUID()
        const { createdIds, drawnActionsCount } = await executeDrawActions(
          editor,
          response.actions,
          turnId
        )
        if (createdIds.length > 0) {
          setLastAIShapeIds(createdIds)
        }

        setMessages((prev) => [
          ...prev,
          {
            id: turnId,
            role: 'assistant',
            text: response.reply,
            subject: response.subject,
            actionsCount: drawnActionsCount,
            createdShapeIds: createdIds,
          },
        ])
        syncBoardStatus()
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading, syncBoardStatus]
  )

  const handleFocusAI = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const ids =
      lastAIShapeIds.length > 0
        ? lastAIShapeIds.filter((id) => Boolean(editor.getShape(id)))
        : getAIShapeIds(editor)
    if (ids.length > 0) {
      focusShapes(editor, ids)
    }
  }, [lastAIShapeIds])

  const handleClearAI = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    clearAIDrawings(editor)
    setLastAIShapeIds([])
    syncBoardStatus()
  }, [syncBoardStatus])

  const handleJumpToShapes = useCallback((shapeIds: string[]) => {
    const editor = editorRef.current
    if (!editor) return
    const valid = (shapeIds as TLShapeId[]).filter((id) =>
      Boolean(editor.getShape(id))
    )
    if (valid.length > 0) {
      focusShapes(editor, valid)
    }
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100">
      <TopBar
        health={health}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onFocusAI={handleFocusAI}
        onClearAI={handleClearAI}
        hasAIShapes={hasAIShapes}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative h-full min-w-0 flex-1">
          <Tldraw onMount={handleMount} persistenceKey="omniboard-canvas" />
        </div>

        {sidebarOpen && (
          <TutorSidebar
            messages={messages}
            capturePref={capturePref}
            onCapturePrefChange={setCapturePref}
            captureLabel={captureLabel}
            webSearch={webSearch}
            onWebSearchChange={setWebSearch}
            isLoading={isLoading}
            health={health}
            onSend={handleSend}
            onRunDemo={handleRunDemo}
            onJumpToShapes={handleJumpToShapes}
          />
        )}
      </main>
    </div>
  )
}
