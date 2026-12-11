import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Tldraw,
  getSnapshot,
  loadSnapshot,
  type Editor,
  type TLShapeId,
} from 'tldraw'
import { ApiKeyModal } from './components/ApiKeyModal'
import { DockableTutorPanel } from './components/DockableTutorPanel'
import { DraggableStylePanel } from './components/DraggableStylePanel'
import { FileLibraryView } from './components/FileLibraryView'
import {
  PaperPageControlsOverlay,
  type PaperPageControlsOverlayProps,
  type Point2D,
  type SelectedRegionBox,
} from './components/PaperPageControlsOverlay'
import { SelectionQuickBar } from './components/SelectionQuickBar'
import { TopBar } from './components/TopBar'
import { TutorSidebar } from './components/TutorSidebar'
import { ApiError, fetchHealth, sendTutorMessage } from './lib/api'
import { installBrushSizeHandler } from './lib/brushSize'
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
import {
  initCustomColorSystem,
  syncTldrawColorPalette,
} from './lib/customColors'
import type { DemoScenario } from './lib/demoScenarios'
import { safeUUID, useDeviceType } from './lib/device'
import {
  clearAIDrawings,
  computeCombinedBounds,
  executeDrawActions,
  focusShapes,
  getAIShapeIds,
} from './lib/drawEngine'
import {
  GoogleDriveAuthError,
  downloadDocumentSnapshotFromDrive,
  ensureOmniBoardFolder,
  listOmniBoardDriveFiles,
  loadAutoCloudSync,
  loadGoogleClientId,
  loadGoogleDriveSession,
  pullWorkspaceFromGoogleDrive,
  saveAutoCloudSync,
  saveGoogleClientId,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  syncWorkspaceToGoogleDrive,
  type DriveSyncFileInfo,
  type GoogleDriveSession,
} from './lib/googleDrive'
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
import { InteractiveWidgetShapeUtil } from './shapes/InteractiveWidgetShapeUtil'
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
initCustomColorSystem()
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
  lassoPoints: [],
  selectedLassoPath: null,
  importingLabel: null,
  onInsertPageAfter: () => {},
  onDeletePage: () => {},
  onMovePage: () => {},
  onAddPageAtEnd: () => {},
  onImportFileAtEnd: () => {},
  onClearRegion: () => {},
})

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function PaperOverlayHost() {
  const ctx = useContext(PaperOverlayContext)
  return <PaperPageControlsOverlay {...ctx} />
}

const TLDRAW_COMPONENTS = {
  PageMenu: null,
  InFrontOfTheCanvas: PaperOverlayHost,
  StylePanel: DraggableStylePanel,
}
const CUSTOM_SHAPE_UTILS = [InteractiveWidgetShapeUtil]

function loadInitialTheme(): AppTheme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export default function App() {
  const deviceType = useDeviceType()
  const isTouchDevice = deviceType !== 'desktop'
  const editorRef = useRef<Editor | null>(null)
  const pendingImportRef = useRef<Map<string, ImportedStudyPayload>>(new Map())
  const pendingCloudSnapshotRef = useRef<Map<string, unknown>>(new Map())
  const toastTimerRef = useRef<number | null>(null)
  const syncTimerRef = useRef<number | null>(null)
  const lastBrushRef = useRef<SelectedRegionBox | null>(null)
  const prevBrushActiveRef = useRef(false)
  const prevSelectedKeyRef = useRef('')
  const prevGridModeRef = useRef(false)
  const activeTouchPointersRef = useRef<Map<number, Point2D>>(new Map())
  const singleTouchPanRef = useRef<{
    pointerId: number
    lastX: number
    lastY: number
  } | null>(null)
  const pinchStateRef = useRef<{
    p1Id: number
    p2Id: number
    prevMid: Point2D
    prevDist: number
  } | null>(null)
  const lassoDrawingRef = useRef<{
    pointerId: number
    pts: Point2D[]
  } | null>(null)

  const [editorReady, setEditorReady] = useState(false)
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings())
  const [theme, setTheme] = useState<AppTheme>(() => loadInitialTheme())
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [libraryInitialTab, setLibraryInitialTab] = useState<'local' | 'cloud'>(
    'local'
  )
  const [driveSession, setDriveSession] = useState<GoogleDriveSession | null>(
    () => loadGoogleDriveSession()
  )
  const [driveClientId, setDriveClientId] = useState<string>(() =>
    loadGoogleClientId()
  )
  const [driveSyncing, setDriveSyncing] = useState(false)
  const [driveStatusText, setDriveStatusText] = useState<string | null>(null)
  const [driveError, setDriveError] = useState<string | null>(null)
  const [driveLastSyncedAt, setDriveLastSyncedAt] = useState<number | null>(
    null
  )
  const [autoCloudSync, setAutoCloudSync] = useState<boolean>(() =>
    loadAutoCloudSync()
  )
  const [driveFiles, setDriveFiles] = useState<DriveSyncFileInfo[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 768
  )
  const [paperToast, setPaperToast] = useState<string | null>(null)
  const [paperImportLabel, setPaperImportLabel] = useState<string | null>(null)
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegionBox | null>(
    null
  )
  const [lassoPoints, setLassoPoints] = useState<Point2D[]>([])
  const [selectedLassoPath, setSelectedLassoPath] = useState<Point2D[] | null>(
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
  syncTldrawColorPalette(activeDoc.format === 'paper')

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

  // Keep iPad/phone Safari viewport height synced with visualViewport (prevents keyboard/address-bar clipping)
  useEffect(() => {
    const syncViewportHeight = () => {
      const h = window.visualViewport?.height ?? window.innerHeight
      document.documentElement.style.setProperty('--app-height', `${h}px`)
    }
    syncViewportHeight()
    window.addEventListener('resize', syncViewportHeight)
    window.visualViewport?.addEventListener('resize', syncViewportHeight)
    window.visualViewport?.addEventListener('scroll', syncViewportHeight)
    // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

  return () => {
      window.removeEventListener('resize', syncViewportHeight)
      window.visualViewport?.removeEventListener('resize', syncViewportHeight)
      window.visualViewport?.removeEventListener('scroll', syncViewportHeight)
    }
  }, [])

  // Clear tracked touch pointers if a touch ends or cancels outside the canvas container
  useEffect(() => {
    const clearTouchPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      activeTouchPointersRef.current.delete(e.pointerId)
      if (singleTouchPanRef.current?.pointerId === e.pointerId) {
        singleTouchPanRef.current = null
      }
      if (
        pinchStateRef.current &&
        (pinchStateRef.current.p1Id === e.pointerId ||
          pinchStateRef.current.p2Id === e.pointerId)
      ) {
        pinchStateRef.current = null
      }
    }
    window.addEventListener('pointerup', clearTouchPointer)
    window.addEventListener('pointercancel', clearTouchPointer)
    // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

  return () => {
      window.removeEventListener('pointerup', clearTouchPointer)
      window.removeEventListener('pointercancel', clearTouchPointer)
    }
  }, [])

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
    // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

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

  const scheduleSyncBoardStatus = useCallback(() => {
    if (syncTimerRef.current !== null) return
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null
      const editor = editorRef.current
      if (!editor) return
      if (editor.inputs.isPointing || editor.inputs.isDragging) {
        scheduleSyncBoardStatus()
        return
      }
      syncBoardStatus()
    }, 250)
  }, [syncBoardStatus])

  useEffect(() => {
    fetchHealth()
      .then((h) => {
        setHealth(h)
        if (h.googleDriveClientId) {
          setDriveClientId((cur) => cur || h.googleDriveClientId || '')
        }
      })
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
        scheduleSyncBoardStatus()
      },
      { scope: 'document' }
    )
    const unsubSession = editor.store.listen(
      () => {
        const inst = editor.getInstanceState()
        const brush = inst.brush
        const hasBrush = Boolean(brush && brush.w >= 20 && brush.h >= 20)
        if (hasBrush && brush) {
          lastBrushRef.current = {
            x: brush.x,
            y: brush.y,
            w: brush.w,
            h: brush.h,
          }
          prevBrushActiveRef.current = true
          return
        }

        const selectedIds = editor
          .getSelectedShapeIds()
          .filter((id) => !editor.getShape(id)?.meta?.isPaperTemplate)
        const selectedKey = selectedIds.join(',')
        const gridNow = Boolean(inst.isGridMode)

        const brushJustEnded = prevBrushActiveRef.current && !brush
        const selectionChanged = selectedKey !== prevSelectedKeyRef.current
        const gridChanged = gridNow !== prevGridModeRef.current

        if (!brushJustEnded && !selectionChanged && !gridChanged) {
          return
        }

        prevBrushActiveRef.current = false
        prevSelectedKeyRef.current = selectedKey
        prevGridModeRef.current = gridNow

        if (brushJustEnded && lastBrushRef.current) {
          const finishedRegion = lastBrushRef.current
          lastBrushRef.current = null
          if (selectedIds.length === 0) {
            setSelectedRegion(finishedRegion)
            setSelectedLassoPath(null)
          } else {
            setSelectedRegion(null)
            setSelectedLassoPath(null)
          }
        } else if (selectedIds.length > 0) {
          setSelectedRegion(null)
          setSelectedLassoPath(null)
        }

        scheduleSyncBoardStatus()
      },
      { scope: 'session' }
    )
    // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

  return () => {
      unsubDoc()
      unsubSession()
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
    }
  }, [editorReady, scheduleSyncBoardStatus])

  // Apply custom continuous brush size (px) to user draw & highlight strokes
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !editorReady) return
    return installBrushSizeHandler(editor)
  }, [editorReady, activeDoc.id])

  useEffect(() => {
    if (!selectedRegion && !selectedLassoPath) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedRegion(null)
        setSelectedLassoPath(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

  return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedRegion, selectedLassoPath])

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

      const pendingCloudSnapshot = pendingCloudSnapshotRef.current.get(
        activeDoc.id
      )
      const pendingPayload = pendingImportRef.current.get(activeDoc.id)
      if (pendingCloudSnapshot) {
        pendingCloudSnapshotRef.current.delete(activeDoc.id)
        try {
          loadSnapshot(
            editor.store,
            pendingCloudSnapshot as Parameters<typeof loadSnapshot>[1]
          )
        } catch (err) {
          console.warn('[OmniBoard] Failed to apply cloud snapshot:', err)
        }
      } else if (pendingPayload) {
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

      const editor = editorRef.current
      if (!editor) return
      const currentTool = editor.getCurrentToolId()
      const shouldUseOneFingerPan = isTouchDevice && currentTool !== 'select'

      if (e.pointerType === 'touch') {
        activeTouchPointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
        })
      }

      if (selectedRegion || selectedLassoPath) {
        setSelectedRegion(null)
        setSelectedLassoPath(null)
      }

      // 2+ fingers -> cancel 1-finger pan or lasso; handle pinch-zoom ourselves when intercepting touch, else let Tldraw handle it
      if (e.pointerType === 'touch' && activeTouchPointersRef.current.size >= 2) {
        singleTouchPanRef.current = null
        lassoDrawingRef.current = null
        setLassoPoints([])
        if (shouldUseOneFingerPan || pinchStateRef.current) {
          const entries = Array.from(activeTouchPointersRef.current.entries())
          const [id1, pt1] = entries[0]
          const [id2, pt2] = entries[1]
          pinchStateRef.current = {
            p1Id: id1,
            p2Id: id2,
            prevMid: { x: (pt1.x + pt2.x) / 2, y: (pt1.y + pt2.y) / 2 },
            prevDist: Math.hypot(pt2.x - pt1.x, pt2.y - pt1.y),
          }
          e.stopPropagation()
          e.preventDefault()
        }
        return
      }

      // Auto-detect Pen vs Finger/Mouse on Select tool:
      // Apple Pencil / stylus -> Freehand Lasso; Finger or Mouse -> Tldraw normal select
      if (currentTool === 'select' && e.pointerType === 'pen') {
        const pt = editor.screenToPage({ x: e.clientX, y: e.clientY })
        const isEditingText = Boolean(editor.getEditingShapeId())
        const isSelectionUiHit = Boolean(
          target.closest(
            '.tl-selection__fg, .tl-corner-handle, .tl-edge-handle, .tl-rotate-handle, .tl-handle'
          )
        )
        const selBounds = editor.getSelectionPageBounds()
        const pad = 12 / Math.max(0.25, editor.getZoomLevel())
        const isInsideSelection =
          Boolean(selBounds) &&
          pt.x >= selBounds!.x - pad &&
          pt.x <= selBounds!.x + selBounds!.w + pad &&
          pt.y >= selBounds!.y - pad &&
          pt.y <= selBounds!.y + selBounds!.h + pad

        if (!isEditingText && !isSelectionUiHit && !isInsideSelection) {
          e.stopPropagation()
          e.preventDefault()
          lassoDrawingRef.current = { pointerId: e.pointerId, pts: [pt] }
          setLassoPoints([pt])
          return
        }
      }

      // iPad/Phone 1-finger canvas pan while using drawing/creation tools (Pen still draws!)
      if (shouldUseOneFingerPan && e.pointerType === 'touch') {
        e.stopPropagation()
        e.preventDefault()
        singleTouchPanRef.current = {
          pointerId: e.pointerId,
          lastX: e.clientX,
          lastY: e.clientY,
        }
        return
      }

      if (activeDoc.format !== 'paper' || e.button !== 0) return

      if (NON_CREATION_TOOLS.has(currentTool)) return

      const pt = editor.screenToPage({ x: e.clientX, y: e.clientY })
      if (!isPointInsidePaper(editor, pt)) {
        e.stopPropagation()
        e.preventDefault()
        showPaperNotice('Write or draw inside a paper page.')
      }
    },
    [
      activeDoc.format,
      isTouchDevice,
      selectedLassoPath,
      selectedRegion,
      showPaperNotice,
    ]
  )

  const handleCanvasPointerMoveCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const editor = editorRef.current
      if (!editor) return

      if (e.pointerType === 'touch') {
        if (activeTouchPointersRef.current.has(e.pointerId)) {
          activeTouchPointersRef.current.set(e.pointerId, {
            x: e.clientX,
            y: e.clientY,
          })
        }
        if (pinchStateRef.current) {
          const pinch = pinchStateRef.current
          const pt1 = activeTouchPointersRef.current.get(pinch.p1Id)
          const pt2 = activeTouchPointersRef.current.get(pinch.p2Id)
          if (pt1 && pt2) {
            const currMid: Point2D = {
              x: (pt1.x + pt2.x) / 2,
              y: (pt1.y + pt2.y) / 2,
            }
            const currDist = Math.hypot(pt2.x - pt1.x, pt2.y - pt1.y)
            const scaleFactor =
              pinch.prevDist > 10 && currDist > 10
                ? currDist / pinch.prevDist
                : 1
            const cam = editor.getCamera()
            const vp = editor.getViewportScreenBounds()
            const nextZ = Math.min(8, Math.max(0.1, cam.z * scaleFactor))
            const pageX = (pinch.prevMid.x - vp.x) / cam.z - cam.x
            const pageY = (pinch.prevMid.y - vp.y) / cam.z - cam.y
            const nextX = (currMid.x - vp.x) / nextZ - pageX
            const nextY = (currMid.y - vp.y) / nextZ - pageY
            editor.setCamera({ x: nextX, y: nextY, z: nextZ })
            pinch.prevMid = currMid
            pinch.prevDist = currDist
          }
          e.stopPropagation()
          e.preventDefault()
          return
        }
        if (activeTouchPointersRef.current.size >= 2) {
          singleTouchPanRef.current = null
          if (lassoDrawingRef.current) {
            lassoDrawingRef.current = null
            setLassoPoints([])
          }
          return
        }
      }

      if (
        lassoDrawingRef.current &&
        lassoDrawingRef.current.pointerId === e.pointerId
      ) {
        e.stopPropagation()
        e.preventDefault()
        const pt = editor.screenToPage({ x: e.clientX, y: e.clientY })
        const pts = lassoDrawingRef.current.pts
        const last = pts[pts.length - 1]
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 4) {
          pts.push(pt)
          setLassoPoints([...pts])
        }
        return
      }

      if (
        singleTouchPanRef.current &&
        singleTouchPanRef.current.pointerId === e.pointerId
      ) {
        e.stopPropagation()
        e.preventDefault()
        const dx = e.clientX - singleTouchPanRef.current.lastX
        const dy = e.clientY - singleTouchPanRef.current.lastY
        singleTouchPanRef.current.lastX = e.clientX
        singleTouchPanRef.current.lastY = e.clientY
        const cam = editor.getCamera()
        editor.setCamera({
          x: cam.x + dx / cam.z,
          y: cam.y + dy / cam.z,
          z: cam.z,
        })
      }
    },
    []
  )

  const finishCanvasPointerCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const editor = editorRef.current
      if (e.pointerType === 'touch') {
        activeTouchPointersRef.current.delete(e.pointerId)
      }

      if (
        pinchStateRef.current &&
        (e.pointerId === pinchStateRef.current.p1Id ||
          e.pointerId === pinchStateRef.current.p2Id)
      ) {
        pinchStateRef.current = null
        if (activeTouchPointersRef.current.size >= 2) {
          const entries = Array.from(activeTouchPointersRef.current.entries())
          const [id1, pt1] = entries[0]
          const [id2, pt2] = entries[1]
          pinchStateRef.current = {
            p1Id: id1,
            p2Id: id2,
            prevMid: { x: (pt1.x + pt2.x) / 2, y: (pt1.y + pt2.y) / 2 },
            prevDist: Math.hypot(pt2.x - pt1.x, pt2.y - pt1.y),
          }
        } else if (
          activeTouchPointersRef.current.size === 1 &&
          isTouchDevice &&
          editor &&
          editor.getCurrentToolId() !== 'select'
        ) {
          const [remainingId, remainingPt] = Array.from(
            activeTouchPointersRef.current.entries()
          )[0]
          singleTouchPanRef.current = {
            pointerId: remainingId,
            lastX: remainingPt.x,
            lastY: remainingPt.y,
          }
        }
        e.stopPropagation()
        e.preventDefault()
        return
      }

      if (
        singleTouchPanRef.current &&
        singleTouchPanRef.current.pointerId === e.pointerId
      ) {
        singleTouchPanRef.current = null
        e.stopPropagation()
        e.preventDefault()
        return
      }

      if (
        lassoDrawingRef.current &&
        lassoDrawingRef.current.pointerId === e.pointerId
      ) {
        const pts = lassoDrawingRef.current.pts
        lassoDrawingRef.current = null
        setLassoPoints([])
        e.stopPropagation()
        e.preventDefault()

        if (!editor || pts.length === 0) return

        const xs = pts.map((p) => p.x)
        const ys = pts.map((p) => p.y)
        const minX = Math.min(...xs)
        const maxX = Math.max(...xs)
        const minY = Math.min(...ys)
        const maxY = Math.max(...ys)
        const w = maxX - minX
        const h = maxY - minY
        if (pts.length < 3 || (w < 18 && h < 18)) {
          const hit = editor.getShapeAtPoint(pts[0], {
            hitInside: true,
            hitLocked: false,
            filter: (s) => !s.meta?.isPaperTemplate && !s.meta?.isImportedPage,
          })
          if (hit) {
            editor.select(hit.id)
          } else {
            editor.selectNone()
          }
          return
        }

        // Find user/AI editable shapes inside the lasso loop
        const matchedIds: TLShapeId[] = []
        for (const id of editor.getCurrentPageShapeIds()) {
          const s = editor.getShape(id)
          if (!s || s.meta?.isPaperTemplate || s.meta?.isImportedPage) continue
          const b = editor.getShapePageBounds(id)
          if (!b) continue
          const testPts: Point2D[] = [
            { x: b.x + b.w / 2, y: b.y + b.h / 2 },
            { x: b.x, y: b.y },
            { x: b.x + b.w, y: b.y },
            { x: b.x, y: b.y + b.h },
            { x: b.x + b.w, y: b.y + b.h },
          ]
          if (testPts.some((tp) => pointInPolygon(tp, pts))) {
            matchedIds.push(id)
          }
        }

        if (matchedIds.length > 0) {
          editor.select(...matchedIds)
          setSelectedRegion(null)
          setSelectedLassoPath(null)
        } else {
          editor.selectNone()
          setSelectedRegion({ x: minX, y: minY, w, h })
          setSelectedLassoPath(pts)
        }
      }
    },
    [isTouchDevice]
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
          id: safeUUID(),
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
        setSelectedLassoPath(null)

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

        const turnId = safeUUID()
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
          id: safeUUID(),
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
          id: safeUUID(),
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
          id: safeUUID(),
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
        const turnId = safeUUID()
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
      lassoPoints,
      selectedLassoPath,
      importingLabel: paperImportLabel,
      onInsertPageAfter: handleInsertPaperPageAfter,
      onDeletePage: handleDeletePaperPage,
      onMovePage: handleMovePaperPage,
      onAddPageAtEnd: handleAddPaperPage,
      onImportFileAtEnd: handleAppendImportedFileToPaper,
      onClearRegion: () => {
        setSelectedRegion(null)
        setSelectedLassoPath(null)
      },
    }),
    [
      editorReady,
      activeDoc.format,
      selectedRegion,
      lassoPoints,
      selectedLassoPath,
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

  // Google Drive Cloud Sync handlers
  const handleSaveDriveClientId = useCallback((id: string) => {
    setDriveClientId(id)
    saveGoogleClientId(id)
    setDriveError(null)
  }, [])

  const handleSignInGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const effectiveId = (clientIdOverride ?? driveClientId).trim()
      if (!effectiveId) {
        setDriveError(
          'Please enter your Google OAuth Web Client ID below before signing in.'
        )
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      setDriveStatusText(null)
      try {
        const session = await signInWithGoogleDrive(effectiveId)
        setDriveSession(session)
        const folderId = await ensureOmniBoardFolder(session.accessToken)
        const files = await listOmniBoardDriveFiles(session.accessToken, folderId)
        setDriveFiles(files)
        setDriveStatusText(
          `Signed in to Google Drive as ${session.user.email}.`
        )
        showPaperNotice(`Signed in as ${session.user.email}`)
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [driveClientId, showPaperNotice]
  )

  const handleSignOutGoogleDrive = useCallback(() => {
    signOutGoogleDrive(driveSession?.accessToken)
    setDriveSession(null)
    setDriveFiles([])
    setDriveStatusText(null)
    setDriveError(null)
  }, [driveSession?.accessToken])

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled)
    saveAutoCloudSync(enabled)
  }, [])

  const handleSyncToDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveStatusText(null)
      setDriveError(
        'Please sign in to Google Drive before syncing with the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    if (driveSyncing) return

    setDriveSyncing(true)
    setDriveError(null)
    try {
      const editor = editorRef.current
      const activeSnapshot = editor ? getSnapshot(editor.store) : undefined
      const res = await syncWorkspaceToGoogleDrive(
        driveSession.accessToken,
        {
          version: 1,
          syncedAt: Date.now(),
          folders,
          documents,
          activeDocId: activeDoc.id,
          chats,
          activeChatId,
        },
        activeSnapshot
      )
      setDriveLastSyncedAt(res.syncedAt)
      setDriveFiles(res.files)
      setDriveStatusText(
        `Synced "${activeDoc.title}" and ${documents.length} workspace files to Google Drive.`
      )
      showPaperNotice('Synced to Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
        setLibraryInitialTab('cloud')
        setLibraryOpen(true)
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Failed to sync workspace to Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [
    activeChatId,
    activeDoc.id,
    activeDoc.title,
    chats,
    documents,
    driveSession,
    driveSyncing,
    folders,
    showPaperNotice,
  ])

  const handlePullFromDrive = useCallback(async () => {
    if (!driveSession) {
      setDriveError(
        'Please sign in to Google Drive first to pull cloud files.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    setDriveSyncing(true)
    setDriveError(null)
    try {
      const { backup, files } = await pullWorkspaceFromGoogleDrive(
        driveSession.accessToken
      )
      setDriveFiles(files)
      if (!backup) {
        setDriveStatusText(
          'No OmniBoard workspace backup found on Google Drive yet.'
        )
        return
      }
      if (Array.isArray(backup.folders) && backup.folders.length > 0) {
        setFolders(backup.folders)
      }
      if (Array.isArray(backup.documents) && backup.documents.length > 0) {
        setDocuments(backup.documents)
      }
      if (Array.isArray(backup.chats)) {
        setChats(backup.chats)
        setActiveChatId(backup.activeChatId ?? backup.chats[0]?.id ?? null)
      }

      const targetDocId =
        backup.activeDocId &&
        backup.documents?.some((d) => d.id === backup.activeDocId)
          ? backup.activeDocId
          : backup.documents?.[0]?.id

      if (targetDocId) {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          targetDocId
        )
        if (snap) {
          if (targetDocId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(targetDocId, snap)
            setEditorReady(false)
            setActiveDocId(targetDocId)
          }
        }
      }
      setDriveLastSyncedAt(backup.syncedAt || Date.now())
      setDriveStatusText('Restored workspace and latest board from Google Drive.')
      showPaperNotice('Restored from Google Drive')
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setDriveSession(null)
      }
      setDriveError(
        err instanceof Error ? err.message : 'Failed to pull from Google Drive.'
      )
    } finally {
      setDriveSyncing(false)
    }
  }, [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus])

  const handleOpenCloudDocument = useCallback(
    async (docId: string) => {
      if (!driveSession) {
        setDriveError('Please sign in to Google Drive first.')
        return
      }
      setDriveSyncing(true)
      setDriveError(null)
      try {
        const snap = await downloadDocumentSnapshotFromDrive(
          driveSession.accessToken,
          docId
        )
        if (snap) {
          if (docId === activeDoc.id && editorRef.current) {
            loadSnapshot(
              editorRef.current.store,
              snap as Parameters<typeof loadSnapshot>[1]
            )
            syncBoardStatus()
          } else {
            pendingCloudSnapshotRef.current.set(docId, snap)
            setEditorReady(false)
            setActiveDocId(docId)
          }
          setLibraryOpen(false)
          showPaperNotice('Loaded board from Google Drive')
        } else {
          setDriveError('That file snapshot was not found on Google Drive.')
        }
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setDriveSession(null)
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to load document from Google Drive.'
        )
      } finally {
        setDriveSyncing(false)
      }
    },
    [activeDoc.id, driveSession, showPaperNotice, syncBoardStatus]
  )

  const handleCloudButtonClick = useCallback(() => {
    if (!driveSession) {
      setDriveError(null)
      setDriveStatusText(
        'Sign in with Google Drive to sync your boards and notebooks to the cloud.'
      )
      setLibraryInitialTab('cloud')
      setLibraryOpen(true)
      return
    }
    void handleSyncToDrive()
  }, [driveSession, handleSyncToDrive])

  // Load existing Drive file list on mount when session is already active
  useEffect(() => {
    if (!driveSession) return
    let cancelled = false
    ensureOmniBoardFolder(driveSession.accessToken)
      .then((folderId) =>
        listOmniBoardDriveFiles(driveSession.accessToken, folderId)
      )
      .then((files) => {
        if (!cancelled) setDriveFiles(files)
      })
      .catch(() => {
        // ignore initial background listing errors
      })
    return () => {
      cancelled = true
    }
  }, [driveSession])

  // Debounced background auto-sync when enabled (8s idle debounce)
  useEffect(() => {
    if (!autoCloudSync || !driveSession || !editorReady) return
    const timer = window.setTimeout(() => {
      void handleSyncToDrive()
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [
    autoCloudSync,
    driveSession,
    editorReady,
    folders,
    documents,
    chats,
    activeDoc.updatedAt,
    handleSyncToDrive,
  ])

  return (
    <div className="flex h-full w-screen flex-col overflow-hidden bg-slate-100 dark:bg-slate-950">
      <TopBar
        health={health}
        aiSettings={aiSettings}
        hasActiveKey={hasActiveKey}
        activeDoc={activeDoc}
        theme={theme}
        isGridMode={isGridMode}
        sidebarOpen={sidebarOpen}
        onOpenLibrary={() => {
          setLibraryInitialTab('local')
          setLibraryOpen(true)
        }}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onToggleGrid={handleToggleGrid}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onFocusAI={handleFocusAI}
        onClearAI={handleClearAI}
        onOpenApiKey={() => setApiKeyModalOpen(true)}
        hasAIShapes={hasAIShapes}
        driveConnected={Boolean(driveSession)}
        driveSyncing={driveSyncing}
        driveUserEmail={driveSession?.user.email}
        onCloudSyncClick={handleCloudButtonClick}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          onPointerDownCapture={handleCanvasPointerDownCapture}
          onPointerMoveCapture={handleCanvasPointerMoveCapture}
          onPointerUpCapture={finishCanvasPointerCapture}
          onPointerCancelCapture={finishCanvasPointerCapture}
          className={`relative isolate z-0 h-full min-w-0 flex-1 ${
            activeDoc.format === 'paper'
              ? `omniboard-paper-mode omniboard-paper-${activeDoc.paperStyle || 'ruled'}`
              : ''
          }`}
        >
          <PaperOverlayContext.Provider value={paperOverlayValue}>
            <Tldraw
              key={activeDoc.id}
              onMount={handleMount}
              persistenceKey={`omniboard-doc-${activeDoc.id}`}
              components={TLDRAW_COMPONENTS}
              shapeUtils={CUSTOM_SHAPE_UTILS}
            />
          </PaperOverlayContext.Provider>

          <SelectionQuickBar
            selectedCount={selectedCount}
            hasRegionSelection={Boolean(selectedRegion)}
            isLoading={isLoading}
            onQuickAction={handleSend}
            onClearRegion={() => {
              setSelectedRegion(null)
              setSelectedLassoPath(null)
            }}
          />

          {paperToast && (
            <div className="pointer-events-none absolute top-14 left-1/2 z-40 -translate-x-1/2 rounded-full border border-indigo-200 bg-slate-900/95 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg dark:border-indigo-700 dark:bg-slate-800/95">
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
        initialStorageTab={libraryInitialTab}
        folders={folders}
        documents={documents}
        activeDocId={activeDoc.id}
        driveSession={driveSession}
        driveClientId={driveClientId}
        driveSyncing={driveSyncing}
        driveStatusText={driveStatusText}
        driveError={driveError}
        driveLastSyncedAt={driveLastSyncedAt}
        autoCloudSync={autoCloudSync}
        driveFiles={driveFiles}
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
        onSaveDriveClientId={handleSaveDriveClientId}
        onSignInGoogleDrive={handleSignInGoogleDrive}
        onSignOutGoogleDrive={handleSignOutGoogleDrive}
        onSyncToDrive={handleSyncToDrive}
        onPullFromDrive={handlePullFromDrive}
        onToggleAutoCloudSync={handleToggleAutoCloudSync}
        onOpenCloudDocument={handleOpenCloudDocument}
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
