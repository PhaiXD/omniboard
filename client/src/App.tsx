import { FilePlus2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Tldraw, type Editor, type TLShapeId } from 'tldraw'
import { ApiKeyModal } from './components/ApiKeyModal'
import { DockableTutorPanel } from './components/DockableTutorPanel'
import { FileLibraryView } from './components/FileLibraryView'
import { SelectionQuickBar } from './components/SelectionQuickBar'
import { TopBar } from './components/TopBar'
import { TutorSidebar } from './components/TutorSidebar'
import { ApiError, fetchHealth, sendTutorMessage } from './lib/api'
import {
  captureBoardForAI,
  getCapturePreviewLabel,
} from './lib/captureBoard'
import {
  createChatSession,
  deriveChatTitle,
  loadChatState,
  saveChatState,
} from './lib/chatStore'
import type { DemoScenario } from './lib/demoScenarios'
import {
  clearAIDrawings,
  executeDrawActions,
  focusShapes,
  getAIShapeIds,
} from './lib/drawEngine'
import { insertImageFileOntoBoard } from './lib/insertImage'
import { addNextPaperPage, ensurePaperPages } from './lib/paperMode'
import { loadAISettings, saveAISettings } from './lib/settings'
import {
  createDocumentRecord,
  createFolderRecord,
  localWorkspaceStorage,
} from './lib/storage'
import type {
  AISettings,
  CapturePreference,
  ChatMessage,
  ChatSession,
  DocumentFormat,
  HealthStatus,
  PaperStyle,
  WorkspaceDocument,
  WorkspaceFolder,
} from './types/protocol'

export default function App() {
  const editorRef = useRef<Editor | null>(null)
  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings())
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)

  // Workspace Folders & Documents (Whiteboard or Paper)
  const [folders, setFolders] = useState<WorkspaceFolder[]>(() =>
    localWorkspaceStorage.loadFolders()
  )
  const [documents, setDocuments] = useState<WorkspaceDocument[]>(() =>
    localWorkspaceStorage.loadDocuments()
  )
  const [activeDocId, setActiveDocId] = useState<string>(() => {
    const docs = localWorkspaceStorage.loadDocuments()
    const saved = localWorkspaceStorage.loadActiveDocId()
    return saved && docs.some((d) => d.id === saved) ? saved : docs[0].id
  })

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) || documents[0],
    [activeDocId, documents]
  )

  // Independent Multi-Chat State (does NOT reset when switching files!)
  const [initialChat] = useState(() => loadChatState())
  const [chats, setChats] = useState<ChatSession[]>(initialChat.chats)
  const [activeChatId, setActiveChatId] = useState<string>(
    initialChat.activeChatId
  )
  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || chats[0],
    [activeChatId, chats]
  )

  const [capturePref, setCapturePref] = useState<CapturePreference>('auto')
  const [captureLabel, setCaptureLabel] = useState('Empty board')
  const [webSearch, setWebSearch] = useState(true)
  const [hasAIShapes, setHasAIShapes] = useState(false)
  const [selectedCount, setSelectedCount] = useState(0)
  const [isGridMode, setIsGridMode] = useState(false)
  const [lastAIShapeIds, setLastAIShapeIds] = useState<TLShapeId[]>([])
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    localWorkspaceStorage.saveFolders(folders)
  }, [folders])

  useEffect(() => {
    localWorkspaceStorage.saveDocuments(documents)
  }, [documents])

  useEffect(() => {
    localWorkspaceStorage.saveActiveDocId(activeDocId)
  }, [activeDocId])

  useEffect(() => {
    saveChatState(chats, activeChatId)
  }, [chats, activeChatId])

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
    const selected = editor
      .getSelectedShapeIds()
      .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
    setSelectedCount(selected.length)
    setIsGridMode(Boolean(editor.getInstanceState().isGridMode))
  }, [capturePref])

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth({ ok: false, hasApiKey: false, model: 'unknown' }))
  }, [])

  useEffect(() => {
    syncBoardStatus()
  }, [capturePref, editorReady, activeDoc.id, syncBoardStatus])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !editorReady) return

    const unsubDoc = editor.store.listen(
      () => {
        syncBoardStatus()
      },
      { scope: 'document' }
    )
    const unsubSession = editor.store.listen(
      () => {
        syncBoardStatus()
      },
      { scope: 'session' }
    )
    const interval = window.setInterval(syncBoardStatus, 600)
    return () => {
      unsubDoc()
      unsubSession()
      window.clearInterval(interval)
    }
  }, [editorReady, syncBoardStatus])

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor
      setEditorReady(true)

      if (activeDoc.format === 'paper') {
        ensurePaperPages(
          editor,
          activeDoc.pageCount || 1,
          activeDoc.paperStyle || 'ruled'
        )
      }
      syncBoardStatus()
    },
    [activeDoc.format, activeDoc.pageCount, activeDoc.paperStyle, syncBoardStatus]
  )

  const handleSaveSettings = useCallback((next: AISettings) => {
    setAiSettings(next)
    saveAISettings(next)
  }, [])

  const appendMessageToActiveChat = useCallback(
    (msg: ChatMessage, updateTitleFromUserText?: string) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== activeChat.id) return chat
          const isFirstUser =
            Boolean(updateTitleFromUserText) &&
            !chat.messages.some((m) => m.role === 'user')
          return {
            ...chat,
            title: isFirstUser
              ? deriveChatTitle(updateTitleFromUserText!)
              : chat.title,
            messages: [...chat.messages, msg],
            updatedAt: Date.now(),
          }
        })
      )
    },
    [activeChat.id]
  )

  const handleSend = useCallback(
    async (text: string) => {
      const editor = editorRef.current
      if (!editor || isLoading) return

      setIsLoading(true)
      setSidebarOpen(true)
      try {
        const snapshot = await captureBoardForAI(editor, capturePref)
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text,
          captureMode: snapshot.captureMode,
        }

        const historyPayload = activeChat.messages.slice(-12).map((m) => ({
          role: m.role,
          text: m.text,
        }))

        appendMessageToActiveChat(userMsg, text)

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
          checkpoint: response.checkpoint,
          searchQuery: response.searchQuery,
          sources: response.sources,
        }
        appendMessageToActiveChat(aiMsg)
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === activeDoc.id ? { ...d, updatedAt: Date.now() } : d
          )
        )
        syncBoardStatus()
      } catch (err) {
        let errorText = 'Something went wrong while contacting the AI tutor.'
        if (err instanceof ApiError && err.code === 'MISSING_API_KEY') {
          errorText =
            'API key is not configured yet. Click the **API Key** button in the top bar to enter your **Gemini** or **OpenAI** key — or try one of the **Demo** buttons below!'
        } else if (err instanceof Error) {
          errorText = `Error: ${err.message}`
        }

        appendMessageToActiveChat({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: errorText,
          error: true,
        })
      } finally {
        setIsLoading(false)
      }
    },
    [
      activeChat.messages,
      activeDoc.id,
      aiSettings,
      appendMessageToActiveChat,
      capturePref,
      isLoading,
      syncBoardStatus,
      webSearch,
    ]
  )

  const handleUploadImage = useCallback(
    async (file: File) => {
      const editor = editorRef.current
      if (!editor || isLoading) return
      try {
        await insertImageFileOntoBoard(editor, file)
        syncBoardStatus()
        await handleSend(
          'I just uploaded this problem image onto the board. Look at it and guide me through solving it step-by-step!'
        )
      } catch (err) {
        appendMessageToActiveChat({
          id: crypto.randomUUID(),
          role: 'assistant',
          text:
            err instanceof Error
              ? `Could not load image: ${err.message}`
              : 'Could not load image.',
          error: true,
        })
      }
    },
    [appendMessageToActiveChat, handleSend, isLoading, syncBoardStatus]
  )

  const handleSelectCheckpoint = useCallback(
    (messageId: string, optionIdx: number) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== activeChat.id) return chat
          return {
            ...chat,
            messages: chat.messages.map((m) =>
              m.id === messageId ? { ...m, selectedCheckpointIndex: optionIdx } : m
            ),
            updatedAt: Date.now(),
          }
        })
      )
    },
    [activeChat.id]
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
        appendMessageToActiveChat(userMsg, scenario.prompt)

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

        appendMessageToActiveChat({
          id: turnId,
          role: 'assistant',
          text: response.reply,
          subject: response.subject,
          actionsCount: drawnActionsCount,
          createdShapeIds: createdIds,
          checkpoint: response.checkpoint,
        })
        syncBoardStatus()
      } finally {
        setIsLoading(false)
      }
    },
    [appendMessageToActiveChat, isLoading, syncBoardStatus]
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

  const handleToggleGrid = useCallback(() => {
    const editor = editorRef.current
    if (!editor) return
    const next = !editor.getInstanceState().isGridMode
    editor.updateInstanceState({ isGridMode: next })
    setIsGridMode(next)
  }, [])

  const handleAddPaperPage = useCallback(() => {
    const editor = editorRef.current
    if (!editor || activeDoc.format !== 'paper') return
    const nextCount = (activeDoc.pageCount || 1) + 1
    addNextPaperPage(editor, nextCount, activeDoc.paperStyle || 'ruled')
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === activeDoc.id
          ? { ...d, pageCount: nextCount, updatedAt: Date.now() }
          : d
      )
    )
  }, [activeDoc])

  // Library actions
  const handleSelectDocument = useCallback((docId: string) => {
    if (docId === activeDocId) return
    setEditorReady(false)
    setLastAIShapeIds([])
    setActiveDocId(docId)
  }, [activeDocId])

  const handleCreateDocument = useCallback(
    (opts: {
      title: string
      folderId: string
      format: DocumentFormat
      paperStyle?: PaperStyle
    }) => {
      const newDoc = createDocumentRecord(opts)
      setDocuments((prev) => [newDoc, ...prev])
      setEditorReady(false)
      setLastAIShapeIds([])
      setActiveDocId(newDoc.id)
      setLibraryOpen(false)
    },
    []
  )

  const handleRenameDocument = useCallback((docId: string, title: string) => {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === docId ? { ...d, title, updatedAt: Date.now() } : d
      )
    )
  }, [])

  const handleMoveDocument = useCallback((docId: string, folderId: string) => {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === docId ? { ...d, folderId, updatedAt: Date.now() } : d
      )
    )
  }, [])

  const handleDeleteDocument = useCallback(
    (docId: string) => {
      setDocuments((prev) => {
        if (prev.length <= 1) return prev
        const remaining = prev.filter((d) => d.id !== docId)
        if (activeDocId === docId && remaining.length > 0) {
          setEditorReady(false)
          setLastAIShapeIds([])
          setActiveDocId(remaining[0].id)
        }
        return remaining
      })
    },
    [activeDocId]
  )

  const handleCreateFolder = useCallback((name: string) => {
    const newFolder = createFolderRecord(name)
    setFolders((prev) => [...prev, newFolder])
  }, [])

  const handleRenameFolder = useCallback((folderId: string, name: string) => {
    setFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, name } : f))
    )
  }, [])

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      setFolders((prev) => {
        if (prev.length <= 1) return prev
        const remaining = prev.filter((f) => f.id !== folderId)
        const fallbackId = remaining[0].id
        setDocuments((docs) =>
          docs.map((d) =>
            d.folderId === folderId ? { ...d, folderId: fallbackId } : d
          )
        )
        return remaining
      })
    },
    []
  )

  // Chat thread actions
  const handleNewChat = useCallback(() => {
    const next = createChatSession(`Chat ${chats.length + 1}`)
    setChats((prev) => [next, ...prev])
    setActiveChatId(next.id)
  }, [chats.length])

  const handleDeleteChat = useCallback(
    (chatId: string) => {
      setChats((prev) => {
        if (prev.length <= 1) return prev
        const remaining = prev.filter((c) => c.id !== chatId)
        if (activeChatId === chatId && remaining.length > 0) {
          setActiveChatId(remaining[0].id)
        }
        return remaining
      })
    },
    [activeChatId]
  )

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100">
      <TopBar
        health={health}
        aiSettings={aiSettings}
        hasActiveKey={hasActiveKey}
        activeDoc={activeDoc}
        isGridMode={isGridMode}
        sidebarOpen={sidebarOpen}
        onOpenLibrary={() => setLibraryOpen(true)}
        onToggleGrid={handleToggleGrid}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onFocusAI={handleFocusAI}
        onClearAI={handleClearAI}
        onOpenApiKey={() => setApiKeyModalOpen(true)}
        hasAIShapes={hasAIShapes}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative h-full min-w-0 flex-1">
          <Tldraw
            key={activeDoc.id}
            onMount={handleMount}
            persistenceKey={`omniboard-doc-${activeDoc.id}`}
          />

          <SelectionQuickBar
            selectedCount={selectedCount}
            isLoading={isLoading}
            onQuickAction={handleSend}
          />

          {activeDoc.format === 'paper' && (
            <button
              type="button"
              onClick={handleAddPaperPage}
              className="absolute bottom-14 left-3 z-30 inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-indigo-700 shadow-md backdrop-blur-xs transition hover:bg-indigo-50"
              title="Add another A4 paper page below"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Add Page ({activeDoc.pageCount || 1})
            </button>
          )}
        </div>

        <DockableTutorPanel
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        >
          <TutorSidebar
            chats={chats}
            activeChat={activeChat}
            onSelectChat={setActiveChatId}
            onNewChat={handleNewChat}
            onDeleteChat={handleDeleteChat}
            capturePref={capturePref}
            onCapturePrefChange={setCapturePref}
            captureLabel={captureLabel}
            webSearch={webSearch}
            onWebSearchChange={setWebSearch}
            isLoading={isLoading}
            hasActiveKey={hasActiveKey}
            onSend={handleSend}
            onUploadImage={handleUploadImage}
            onSelectCheckpoint={handleSelectCheckpoint}
            onRunDemo={handleRunDemo}
            onJumpToShapes={handleJumpToShapes}
          />
        </DockableTutorPanel>
      </main>

      <FileLibraryView
        open={libraryOpen}
        folders={folders}
        documents={documents}
        activeDocId={activeDoc.id}
        onClose={() => setLibraryOpen(false)}
        onSelectDocument={handleSelectDocument}
        onCreateDocument={handleCreateDocument}
        onRenameDocument={handleRenameDocument}
        onMoveDocument={handleMoveDocument}
        onDeleteDocument={handleDeleteDocument}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
      />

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
