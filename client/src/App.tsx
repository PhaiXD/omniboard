import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Tldraw, type Editor, type TLShapeId } from 'tldraw'
import { ApiKeyModal } from './components/ApiKeyModal'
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
import { loadAISettings, saveAISettings } from './lib/settings'
import type {
  AISettings,
  CapturePreference,
  ChatMessage,
  HealthStatus,
} from './types/protocol'

export default function App() {
  const editorRef = useRef<Editor | null>(null)
  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings())
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [capturePref, setCapturePref] = useState<CapturePreference>('auto')
  const [captureLabel, setCaptureLabel] = useState('Empty board')
  const [webSearch, setWebSearch] = useState(true)
  const [hasAIShapes, setHasAIShapes] = useState(false)
  const [lastAIShapeIds, setLastAIShapeIds] = useState<TLShapeId[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const hasActiveKey = useMemo(() => {
    if (aiSettings.provider === 'openai') {
      return Boolean(
        aiSettings.openaiApiKey.trim() || health?.providers?.openai?.hasEnvKey
      )
    }
    return Boolean(
      aiSettings.geminiApiKey.trim() ||
        health?.providers?.gemini?.hasEnvKey ||
        health?.hasApiKey
    )
  }, [aiSettings, health])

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

  const handleSaveSettings = useCallback((next: AISettings) => {
    setAiSettings(next)
    saveAISettings(next)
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

        const isOpenAI = aiSettings.provider === 'openai'
        const response = await sendTutorMessage({
          message: text,
          provider: aiSettings.provider,
          model: isOpenAI ? aiSettings.openaiModel : aiSettings.geminiModel,
          apiKey: isOpenAI ? aiSettings.openaiApiKey : aiSettings.geminiApiKey,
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
            'API key is not configured yet. Click the **API Key** button in the top bar to enter your **Gemini** or **OpenAI** key — or try one of the **Demo** buttons below!'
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
    [aiSettings, capturePref, isLoading, messages, syncBoardStatus, webSearch]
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
        aiSettings={aiSettings}
        hasActiveKey={hasActiveKey}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onFocusAI={handleFocusAI}
        onClearAI={handleClearAI}
        onOpenApiKey={() => setApiKeyModalOpen(true)}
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
            hasActiveKey={hasActiveKey}
            onSend={handleSend}
            onRunDemo={handleRunDemo}
            onJumpToShapes={handleJumpToShapes}
          />
        )}
      </main>

      <ApiKeyModal
        open={apiKeyModalOpen}
        settings={aiSettings}
        health={health}
        onClose={() => setApiKeyModalOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  )
}
