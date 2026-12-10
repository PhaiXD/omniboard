import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Tldraw, type Editor, type TLShapeId } from 'tldraw'
import { ApiKeyModal } from './components/ApiKeyModal'
import { DockableTutorPanel } from './components/DockableTutorPanel'
import { FileLibraryView } from './components/FileLibraryView'
import {
  PaperPageControlsOverlay,
  type PaperPageControlsOverlayProps,
} from './components/PaperPageControlsOverlay'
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
import {
  applyImportedStudyPayload,
  parseStudyFile,
  type ImportedStudyPayload,
} from './lib/importStudyFile'
import { insertImageFileOntoBoard } from './lib/insertImage'
import {
  addNextPaperPage,
  deletePaperPage,
  ensurePaperPages,
  insertPaperPageAfter,
  installPaperModeGuards,
  isPointInsidePaper,
  movePaperPage,
} from './lib/paperMode'
import { loadAISettings, saveAISettings } from './lib/settings'
import {
  createDocumentRecord,
  createFolderRecord,
  localWorkspaceStorage,
} from './lib/storage'
import type {
  AISettings,
  AppTheme,
  CapturePreference,
  ChatMessage,
  ChatSession,
  DocumentFormat,
  HealthStatus,
  PaperStyle,
  WorkspaceDocument,
  WorkspaceFolder,
} from './types/protocol'

const THEME_STORAGE_KEY = 'omniboard_theme_v1'
const NON_CREATION_TOOLS = new Set([
  'select',
  'hand',
  'zoom',
  'eraser',
  'laser',
])

const PaperOverlayContext = createContext<PaperPageControlsOverlayProps>({
  enabled: false,
  onInsertPageAfter: () => {},
  onDeletePage: () => {},
  onMovePage: () => {},
  onAddPageAtEnd: () => {},
})

function PaperOverlayHost() {
  const ctx = useContext(PaperOverlayContext)
  return <PaperPageControlsOverlay {...ctx} />
}

const TLDRAW_COMPONENTS = {
  PageMenu: null,
  InFrontOfTheCanvas: PaperOverlayHost,
}

function loadInitialTheme(): AppTheme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export default function App() {
  const editorRef = useRef<Editor | null>(null)
  const pendingImportRef = useRef<Map<string, ImportedStudyPayload>>(new Map())
  const toastTimerRef = useRef<number | null>(null)

  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings())
  const [theme, setTheme] = useState<AppTheme>(() => loadInitialTheme())
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [paperToast, setPaperToast] = useState<string | null>(null)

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
  const [hasAIShapes, setHasAIShapes] = useState(false)
  const [selectedCount, setSelectedCount] = useState(0)
  const [isGridMode, setIsGridMode] = useState(false)
  const [lastAIShapeIds, setLastAIShapeIds] = useState<TLShapeId[]>([])
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // ignore storage errors
    }
    const editor = editorRef.current
    if (editor && editorReady) {
      editor.user.updateUserPreferences({ colorScheme: theme })
    }
  }, [theme, editorReady])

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

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const showPaperNotice = useCallback((msg: string) => {
    setPaperToast(msg)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setPaperToast(null)
    }, 2200)
  }, [])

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

  // Install Paper Mode guards so user ink & shapes stay strictly inside Paper pages
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !editorReady || activeDoc.format !== 'paper') return

    return installPaperModeGuards(editor, () => {
      showPaperNotice('Please write or paste inside a paper page.')
    })
  }, [editorReady, activeDoc.id, activeDoc.format, showPaperNotice])

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor
      editor.user.updateUserPreferences({ colorScheme: theme })
      setEditorReady(true)

      const pendingPayload = pendingImportRef.current.get(activeDoc.id)
      if (pendingPayload) {
        pendingImportRef.current.delete(activeDoc.id)
        applyImportedStudyPayload(editor, pendingPayload)
      } else if (activeDoc.format === 'paper') {
        ensurePaperPages(
          editor,
          activeDoc.pageCount || 1,
          activeDoc.paperStyle || 'ruled'
        )
      }
      syncBoardStatus()
    },
    [
      activeDoc.id,
      activeDoc.format,
      activeDoc.pageCount,
      activeDoc.paperStyle,
      syncBoardStatus,
      theme,
    ]
  )

  const handleEnsurePaperPageCount = useCallback(
    (minPages: number) => {
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === activeDoc.id && (d.pageCount || 1) < minPages
            ? { ...d, pageCount: minPages, updatedAt: Date.now() }
            : d
        )
      )
    },
    [activeDoc.id]
  )

  const handlePaperPointerDownCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activeDoc.format !== 'paper') return
      const editor = editorRef.current
      if (!editor || e.button !== 0) return

      const target = e.target as HTMLElement | null
      if (!target) return
      if (
        !target.closest('.tl-canvas') ||
        target.closest(
          '.tlui-layout, [data-paper-ui="true"], button, input, [role="menu"], [role="toolbar"]'
        )
      ) {
        return
      }

      const currentTool = editor.getCurrentToolId()
      if (NON_CREATION_TOOLS.has(currentTool)) return

      const pt = editor.screenToPage({ x: e.clientX, y: e.clientY })
      if (!isPointInsidePaper(editor, pt)) {
        e.stopPropagation()
        e.preventDefault()
        showPaperNotice('Write or draw inside a paper page.')
      }
    },
    [activeDoc.format, showPaperNotice]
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
          webSearch: aiSettings.webSearch,
          history: historyPayload,
          board: snapshot,
        })

        const turnId = crypto.randomUUID()
        const { createdIds, drawnActionsCount } = await executeDrawActions(
          editor,
          response.actions || [],
          turnId,
          handleEnsurePaperPageCount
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
      handleEnsurePaperPageCount,
      isLoading,
      syncBoardStatus,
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
      if (isLoading) return
      const targetMsg = activeChat.messages.find((m) => m.id === messageId)
      if (
        !targetMsg?.checkpoint ||
        targetMsg.selectedCheckpointIndex !== undefined
      ) {
        return
      }
      const chosenOption = targetMsg.checkpoint.options[optionIdx]
      if (!chosenOption) return

      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== activeChat.id) return chat
          return {
            ...chat,
            messages: chat.messages.map((m) =>
              m.id === messageId && m.selectedCheckpointIndex === undefined
                ? { ...m, selectedCheckpointIndex: optionIdx }
                : m
            ),
            updatedAt: Date.now(),
          }
        })
      )

      void handleSend(
        `For the checkpoint "${targetMsg.checkpoint.question}", I chose: "${chosenOption.label}".`
      )
    },
    [activeChat.id, activeChat.messages, handleSend, isLoading]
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
          turnId,
          handleEnsurePaperPageCount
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
    [
      appendMessageToActiveChat,
      handleEnsurePaperPageCount,
      isLoading,
      syncBoardStatus,
    ]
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

  const handleInsertPaperPageAfter = useCallback(
    (afterPageNumber: number) => {
      const editor = editorRef.current
      if (!editor || activeDoc.format !== 'paper') return
      const nextCount = insertPaperPageAfter(
        editor,
        afterPageNumber,
        activeDoc.paperStyle || 'ruled'
      )
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === activeDoc.id
            ? { ...d, pageCount: nextCount, updatedAt: Date.now() }
            : d
        )
      )
      syncBoardStatus()
    },
    [activeDoc, syncBoardStatus]
  )

  const handleDeletePaperPage = useCallback(
    (pageNumber: number) => {
      const editor = editorRef.current
      if (!editor || activeDoc.format !== 'paper') return
      const nextCount = deletePaperPage(editor, pageNumber)
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === activeDoc.id
            ? { ...d, pageCount: nextCount, updatedAt: Date.now() }
            : d
        )
      )
      syncBoardStatus()
    },
    [activeDoc, syncBoardStatus]
  )

  const handleMovePaperPage = useCallback(
    (pageNumber: number, direction: 'up' | 'down') => {
      const editor = editorRef.current
      if (!editor || activeDoc.format !== 'paper') return
      movePaperPage(editor, pageNumber, direction)
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === activeDoc.id ? { ...d, updatedAt: Date.now() } : d
        )
      )
      syncBoardStatus()
    },
    [activeDoc.format, activeDoc.id, syncBoardStatus]
  )

  const paperOverlayValue = useMemo<PaperPageControlsOverlayProps>(
    () => ({
      enabled: editorReady && activeDoc.format === 'paper',
      onInsertPageAfter: handleInsertPaperPageAfter,
      onDeletePage: handleDeletePaperPage,
      onMovePage: handleMovePaperPage,
      onAddPageAtEnd: handleAddPaperPage,
    }),
    [
      editorReady,
      activeDoc.format,
      handleInsertPaperPageAfter,
      handleDeletePaperPage,
      handleMovePaperPage,
      handleAddPaperPage,
    ]
  )

  // Library actions
  const handleSelectDocument = useCallback(
    (docId: string) => {
      if (docId === activeDocId) return
      setEditorReady(false)
      setLastAIShapeIds([])
      setActiveDocId(docId)
    },
    [activeDocId]
  )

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

  const handleImportStudyFile = useCallback(
    async (
      file: File,
      folderId: string,
      onProgress?: (label: string) => void
    ) => {
      const payload = await parseStudyFile(file, onProgress)
      const newDoc = createDocumentRecord({
        title: payload.title,
        folderId,
        format: 'paper',
        paperStyle: payload.paperStyle,
        pageCount: payload.pages.length,
        sourceType: payload.sourceType,
      })

      pendingImportRef.current.set(newDoc.id, payload)
      setDocuments((prev) => [newDoc, ...prev])
      setEditorReady(false)
      setLastAIShapeIds([])
      setActiveDocId(newDoc.id)
      setLibraryOpen(false)

      if (payload.truncated && payload.totalOriginalPages) {
        showPaperNotice(
          `Imported first ${payload.pages.length} of ${payload.totalOriginalPages} PDF pages.`
        )
      }
    },
    [showPaperNotice]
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

  const handleCreateFolder = useCallback(
    (name: string, parentId: string | null = null) => {
      const newFolder = createFolderRecord(name, parentId)
      setFolders((prev) => [...prev, newFolder])
    },
    []
  )

  const handleRenameFolder = useCallback((folderId: string, name: string) => {
    setFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, name } : f))
    )
  }, [])

  const handleDeleteFolder = useCallback((folderId: string) => {
    setFolders((prev) => {
      // Collect target folder and all descendants
      const toRemove = new Set<string>([folderId])
      const queue = [folderId]
      while (queue.length > 0) {
        const cur = queue.shift()!
        for (const f of prev) {
          if (f.parentId === cur && !toRemove.has(f.id)) {
            toRemove.add(f.id)
            queue.push(f.id)
          }
        }
      }

      const remaining = prev.filter((f) => !toRemove.has(f.id))
      if (remaining.length === 0) return prev

      const deleted = prev.find((f) => f.id === folderId)
      const fallbackId =
        deleted?.parentId && !toRemove.has(deleted.parentId)
          ? deleted.parentId
          : remaining[0].id

      setDocuments((docs) =>
        docs.map((d) =>
          toRemove.has(d.folderId) ? { ...d, folderId: fallbackId } : d
        )
      )
      return remaining
    })
  }, [])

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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100 dark:bg-slate-950">
      <TopBar
        health={health}
        aiSettings={aiSettings}
        hasActiveKey={hasActiveKey}
        activeDoc={activeDoc}
        theme={theme}
        isGridMode={isGridMode}
        sidebarOpen={sidebarOpen}
        onOpenLibrary={() => setLibraryOpen(true)}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onToggleGrid={handleToggleGrid}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onFocusAI={handleFocusAI}
        onClearAI={handleClearAI}
        onOpenApiKey={() => setApiKeyModalOpen(true)}
        hasAIShapes={hasAIShapes}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          onPointerDownCapture={handlePaperPointerDownCapture}
          className={`relative isolate z-0 h-full min-w-0 flex-1 ${
            activeDoc.format === 'paper' ? 'omniboard-paper-mode' : ''
          }`}
        >
          <PaperOverlayContext.Provider value={paperOverlayValue}>
            <Tldraw
              key={activeDoc.id}
              onMount={handleMount}
              persistenceKey={`omniboard-doc-${activeDoc.id}`}
              components={TLDRAW_COMPONENTS}
            />
          </PaperOverlayContext.Provider>

          <SelectionQuickBar
            selectedCount={selectedCount}
            isLoading={isLoading}
            onQuickAction={handleSend}
          />

          {paperToast && (
            <div className="pointer-events-none absolute top-14 left-1/2 z-40 -translate-x-1/2 rounded-full border border-indigo-200 bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-xs dark:border-indigo-700 dark:bg-slate-800/95">
              {paperToast}
            </div>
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
        onImportStudyFile={handleImportStudyFile}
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
