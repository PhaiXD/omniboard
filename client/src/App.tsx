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
  type SelectedRegionBox,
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
  computeCombinedBounds,
  executeDrawActions,
  focusShapes,
  getAIShapeIds,
} from './lib/drawEngine'
import {
  appendImportedStudyPayload,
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
  selectedRegion: null,
  importingLabel: null,
  onInsertPageAfter: () => {},
  onDeletePage: () => {},
  onMovePage: () => {},
  onAddPageAtEnd: () => {},
  onImportFileAtEnd: () => {},
  onClearRegion: () => {},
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
  const lastBrushRef = useRef<SelectedRegionBox | null>(null)

  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings())
  const [theme, setTheme] = useState<AppTheme>(() => loadInitialTheme())
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [paperToast, setPaperToast] = useState<string | null>(null)
  const [paperImportLabel, setPaperImportLabel] = useState<string | null>(null)
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegionBox | null>(
    null
  )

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

  // Independent Multi-Chat State (lazy-created on first message!)
  const [initialChat] = useState(() => loadChatState())
  const [chats, setChats] = useState<ChatSession[]>(initialChat.chats)
  const [activeChatId, setActiveChatId] = useState<string | null>(
    initialChat.activeChatId
  )
  const activeChat = useMemo(
    () => (activeChatId ? chats.find((c) => c.id === activeChatId) || null : null),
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
    setCaptureLabel(getCapturePreviewLabel(editor, capturePref, selectedRegion))
    setHasAIShapes(getAIShapeIds(editor).length > 0)
    const selected = editor
      .getSelectedShapeIds()
      .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
    setSelectedCount(selected.length)
    setIsGridMode(Boolean(editor.getInstanceState().isGridMode))
  }, [capturePref, selectedRegion])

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
        const brush = editor.getInstanceState().brush
        if (brush && brush.w >= 20 && brush.h >= 20) {
          lastBrushRef.current = {
            x: brush.x,
            y: brush.y,
            w: brush.w,
            h: brush.h,
          }
        } else if (!brush && lastBrushRef.current) {
          const finishedRegion = lastBrushRef.current
          lastBrushRef.current = null
          const selected = editor
            .getSelectedShapeIds()
            .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
          if (selected.length === 0) {
            setSelectedRegion(finishedRegion)
          } else {
            setSelectedRegion(null)
          }
        } else {
          const selected = editor
            .getSelectedShapeIds()
            .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
          if (selected.length > 0) {
            setSelectedRegion(null)
          }
        }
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

  useEffect(() => {
    if (!selectedRegion) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRegion(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedRegion])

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

  const handleCanvasPointerDownCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      const isCanvasHit =
        Boolean(target.closest('.tl-canvas')) &&
        !target.closest(
          '.tlui-layout, [data-paper-ui="true"], button, input, [role="menu"], [role="toolbar"]'
        )
      if (!isCanvasHit) return

      if (selectedRegion) {
        setSelectedRegion(null)
      }

      if (activeDoc.format !== 'paper') return
      const editor = editorRef.current
      if (!editor || e.button !== 0) return

      const currentTool = editor.getCurrentToolId()
      if (NON_CREATION_TOOLS.has(currentTool)) return

      const pt = editor.screenToPage({ x: e.clientX, y: e.clientY })
      if (!isPointInsidePaper(editor, pt)) {
        e.stopPropagation()
        e.preventDefault()
        showPaperNotice('Write or draw inside a paper page.')
      }
    },
    [activeDoc.format, selectedRegion, showPaperNotice]
  )

  const handleSaveSettings = useCallback((next: AISettings) => {
    setAiSettings(next)
    saveAISettings(next)
  }, [])

  const appendMessageToChat = useCallback(
    (
      targetChatId: string | null,
      msg: ChatMessage,
      updateTitleFromUserText?: string
    ): string => {
      const existing = targetChatId
        ? chats.find((c) => c.id === targetChatId)
        : undefined
      if (!existing) {
        const created = createChatSession(
          deriveChatTitle(updateTitleFromUserText || 'New Chat')
        )
        const populated: ChatSession = {
          ...created,
          messages: [msg],
        }
        setChats((prev) => [populated, ...prev])
        setActiveChatId(populated.id)
        return populated.id
      }

      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== existing.id) return chat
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
      return existing.id
    },
    [chats]
  )

  const handleSend = useCallback(
    async (text: string) => {
      const editor = editorRef.current
      if (!editor || isLoading) return

      const regionForCapture = selectedRegion
      const selectedShapeIds = editor
        .getSelectedShapeIds()
        .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
      const anchorBounds =
        regionForCapture ||
        (selectedShapeIds.length > 0
          ? computeCombinedBounds(editor, selectedShapeIds)
          : null)

      setIsLoading(true)
      setSidebarOpen(true)
      let resolvedChatId: string | null = activeChat?.id ?? null

      try {
        const snapshot = await captureBoardForAI(
          editor,
          capturePref,
          regionForCapture
        )
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text,
          captureMode: snapshot.captureMode,
        }

        const historyPayload = (activeChat?.messages ?? [])
          .slice(-12)
          .map((m) => ({
            role: m.role,
            text: m.text,
          }))

        resolvedChatId = appendMessageToChat(resolvedChatId, userMsg, text)
        setSelectedRegion(null)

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
          {
            anchorBounds,
            paperStyle: activeDoc.paperStyle || 'ruled',
            onEnsurePaperPages: handleEnsurePaperPageCount,
          }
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
        appendMessageToChat(resolvedChatId, aiMsg)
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

        appendMessageToChat(resolvedChatId, {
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
      activeChat,
      activeDoc.id,
      activeDoc.paperStyle,
      aiSettings,
      appendMessageToChat,
      capturePref,
      handleEnsurePaperPageCount,
      isLoading,
      selectedRegion,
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
        appendMessageToChat(activeChat?.id ?? null, {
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
    [activeChat?.id, appendMessageToChat, handleSend, isLoading, syncBoardStatus]
  )

  const handleSelectCheckpoint = useCallback(
    (messageId: string, optionIdx: number) => {
      if (isLoading || !activeChat) return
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
    [activeChat, handleSend, isLoading]
  )

  const handleRunDemo = useCallback(
    async (scenario: DemoScenario) => {
      const editor = editorRef.current
      if (!editor || isLoading) return

      setIsLoading(true)
      let resolvedChatId: string | null = activeChat?.id ?? null
      try {
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          text: scenario.prompt,
          captureMode: 'demo',
        }
        resolvedChatId = appendMessageToChat(
          resolvedChatId,
          userMsg,
          scenario.prompt
        )

        const response = scenario.buildResponse(editor)
        const turnId = crypto.randomUUID()
        const { createdIds, drawnActionsCount } = await executeDrawActions(
          editor,
          response.actions,
          turnId,
          {
            paperStyle: activeDoc.paperStyle || 'ruled',
            onEnsurePaperPages: handleEnsurePaperPageCount,
          }
        )
        if (createdIds.length > 0) {
          setLastAIShapeIds(createdIds)
        }

        appendMessageToChat(resolvedChatId, {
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
      activeChat?.id,
      activeDoc.paperStyle,
      appendMessageToChat,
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

  const handleAppendImportedFileToPaper = useCallback(
    async (file: File) => {
      const editor = editorRef.current
      if (!editor || activeDoc.format !== 'paper') return

      setPaperImportLabel('Importing...')
      try {
        const payload = await parseStudyFile(file, setPaperImportLabel)
        const nextCount = appendImportedStudyPayload(editor, payload)
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === activeDoc.id
              ? { ...d, pageCount: nextCount, updatedAt: Date.now() }
              : d
          )
        )
        syncBoardStatus()
        showPaperNotice(
          `Added ${payload.pages.length} ${payload.pages.length === 1 ? 'page' : 'pages'} from ${file.name}.`
        )
      } catch (err) {
        showPaperNotice(
          err instanceof Error ? err.message : 'Could not import file.'
        )
      } finally {
        setPaperImportLabel(null)
      }
    },
    [activeDoc.format, activeDoc.id, showPaperNotice, syncBoardStatus]
  )

  const paperOverlayValue = useMemo<PaperPageControlsOverlayProps>(
    () => ({
      enabled: editorReady && activeDoc.format === 'paper',
      selectedRegion,
      importingLabel: paperImportLabel,
      onInsertPageAfter: handleInsertPaperPageAfter,
      onDeletePage: handleDeletePaperPage,
      onMovePage: handleMovePaperPage,
      onAddPageAtEnd: handleAddPaperPage,
      onImportFileAtEnd: handleAppendImportedFileToPaper,
      onClearRegion: () => setSelectedRegion(null),
    }),
    [
      editorReady,
      activeDoc.format,
      selectedRegion,
      paperImportLabel,
      handleInsertPaperPageAfter,
      handleDeletePaperPage,
      handleMovePaperPage,
      handleAddPaperPage,
      handleAppendImportedFileToPaper,
    ]
  )

  // Library actions
  const handleSelectDocument = useCallback(
    (docId: string) => {
      if (docId === activeDocId) return
      setEditorReady(false)
      setSelectedRegion(null)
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
      setSelectedRegion(null)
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
      setSelectedRegion(null)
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

  // Chat thread actions (lazy creation on first message; any chat can be deleted or renamed)
  const handleNewChat = useCallback(() => {
    setActiveChatId(null)
  }, [])

  const handleRenameChat = useCallback((chatId: string, title: string) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId ? { ...c, title, updatedAt: Date.now() } : c
      )
    )
  }, [])

  const handleDeleteChat = useCallback(
    (chatId: string) => {
      setChats((prev) => {
        const remaining = prev.filter((c) => c.id !== chatId)
        if (activeChatId === chatId) {
          setActiveChatId(remaining[0]?.id ?? null)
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
          onPointerDownCapture={handleCanvasPointerDownCapture}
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
            hasRegionSelection={Boolean(selectedRegion)}
            isLoading={isLoading}
            onQuickAction={handleSend}
            onClearRegion={() => setSelectedRegion(null)}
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
            onRenameChat={handleRenameChat}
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
