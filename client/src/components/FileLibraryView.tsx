import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Infinity as InfinityIcon,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  DriveSyncFileInfo,
  GoogleDriveSession,
} from '../lib/googleDrive'
import type {
  DocumentFormat,
  PaperStyle,
  WorkspaceDocument,
  WorkspaceFolder,
} from '../types/protocol'

interface FileLibraryViewProps {
  open: boolean
  initialStorageTab?: 'local' | 'cloud'
  folders: WorkspaceFolder[]
  documents: WorkspaceDocument[]
  activeDocId: string
  driveSession: GoogleDriveSession | null
  driveClientId: string
  driveSyncing: boolean
  driveStatusText: string | null
  driveError: string | null
  driveLastSyncedAt: number | null
  autoCloudSync: boolean
  driveFiles: DriveSyncFileInfo[]
  onClose: () => void
  onSelectDocument: (docId: string) => void
  onCreateDocument: (opts: {
    title: string
    folderId: string
    format: DocumentFormat
    paperStyle?: PaperStyle
  }) => void
  onRenameDocument: (docId: string, title: string) => void
  onMoveDocument: (docId: string, folderId: string) => void
  onDeleteDocument: (docId: string) => void
  onCreateFolder: (name: string, parentId?: string | null) => void
  onRenameFolder: (folderId: string, name: string) => void
  onDeleteFolder: (folderId: string) => void
  onImportStudyFile: (
    file: File,
    folderId: string,
    onProgress?: (label: string) => void
  ) => Promise<void>
  onSaveDriveClientId: (clientId: string) => void
  onSignInGoogleDrive: (clientId?: string) => Promise<void>
  onSignOutGoogleDrive: () => void
  onSyncToDrive: () => Promise<void>
  onPullFromDrive: () => Promise<void>
  onToggleAutoCloudSync: (enabled: boolean) => void
  onOpenCloudDocument: (docId: string) => Promise<void>
}

interface FlatTreeItem {
  folder: WorkspaceFolder
  depth: number
  hasChildren: boolean
  parentName?: string
}

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return 'Just now'
  const min = Math.floor(diffSec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  return new Date(ts).toLocaleDateString()
}

export function FileLibraryView({
  open,
  initialStorageTab = 'local',
  folders,
  documents,
  activeDocId,
  driveSession,
  driveClientId,
  driveSyncing,
  driveStatusText,
  driveError,
  driveLastSyncedAt,
  autoCloudSync,
  driveFiles,
  onClose,
  onSelectDocument,
  onCreateDocument,
  onRenameDocument,
  onMoveDocument,
  onDeleteDocument,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onImportStudyFile,
  onSaveDriveClientId,
  onSignInGoogleDrive,
  onSignOutGoogleDrive,
  onSyncToDrive,
  onPullFromDrive,
  onToggleAutoCloudSync,
  onOpenCloudDocument,
}: FileLibraryViewProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all')
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set()
  )
  const [search, setSearch] = useState('')
  const [storageTab, setStorageTab] = useState<'local' | 'cloud'>(initialStorageTab)
  const [clientIdDraft, setClientIdDraft] = useState(driveClientId)
  const [showDriveSetup, setShowDriveSetup] = useState(!driveClientId)

  useEffect(() => {
    if (open) {
      setStorageTab(initialStorageTab)
    }
  }, [open, initialStorageTab])

  useEffect(() => {
    setClientIdDraft(driveClientId)
    if (!driveClientId) {
      setShowDriveSetup(true)
    }
  }, [driveClientId])

  // New folder / subfolder inline creator
  const [creatingFolderParentId, setCreatingFolderParentId] = useState<
    string | null | undefined
  >(undefined)
  const [newFolderName, setNewFolderName] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renameFolderText, setRenameFolderText] = useState('')

  // Centered smooth New Document modal
  const [newDocFormat, setNewDocFormat] = useState<DocumentFormat | null>(null)
  const [newDocTitle, setNewDocTitle] = useState('')
  const [newDocFolderId, setNewDocFolderId] = useState<string>(
    folders[0]?.id || 'folder-general'
  )
  const [newDocPaperStyle, setNewDocPaperStyle] = useState<PaperStyle>('ruled')

  // Rename document state
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null)
  const [renameDocText, setRenameDocText] = useState('')

  // Import PDF / study file state
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [importProgress, setImportProgress] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)

  const folderMap = useMemo(() => {
    const map = new Map<string, WorkspaceFolder>()
    for (const f of folders) map.set(f.id, f)
    return map
  }, [folders])

  const childrenByParent = useMemo(() => {
    const map = new Map<string, WorkspaceFolder[]>()
    for (const f of folders) {
      const key = f.parentId && folderMap.has(f.parentId) ? f.parentId : '__root__'
      const list = map.get(key) || []
      list.push(f)
      map.set(key, list)
    }
    return map
  }, [folders, folderMap])

  const folderPathOptions = useMemo(() => {
    const getPath = (folder: WorkspaceFolder): string => {
      const parts: string[] = [folder.name]
      const seen = new Set<string>([folder.id])
      let cur = folder
      while (cur.parentId && folderMap.has(cur.parentId) && !seen.has(cur.parentId)) {
        cur = folderMap.get(cur.parentId)!
        seen.add(cur.id)
        parts.unshift(cur.name)
      }
      return parts.join(' / ')
    }
    return folders.map((f) => ({ id: f.id, label: getPath(f) }))
  }, [folders, folderMap])

  const getDescendantIds = (rootId: string): Set<string> => {
    const result = new Set<string>([rootId])
    const queue = [rootId]
    while (queue.length > 0) {
      const id = queue.shift()!
      for (const child of childrenByParent.get(id) || []) {
        if (!result.has(child.id)) {
          result.add(child.id)
          queue.push(child.id)
        }
      }
    }
    return result
  }

  // Flat vertical dropdown list (no diagonal right-shifting!)
  const visibleTreeItems = useMemo(() => {
    const out: FlatTreeItem[] = []
    const walk = (parentKey: string, depth: number, parentName?: string) => {
      const items = childrenByParent.get(parentKey) || []
      for (const folder of items) {
        const children = childrenByParent.get(folder.id) || []
        const hasChildren = children.length > 0
        out.push({ folder, depth, hasChildren, parentName })
        if (hasChildren && expandedFolderIds.has(folder.id)) {
          walk(folder.id, depth + 1, folder.name)
        }
      }
    }
    walk('__root__', 0)
    return out
  }, [childrenByParent, expandedFolderIds])

  const breadcrumbs = useMemo(() => {
    if (selectedFolderId === 'all') return []
    const trail: WorkspaceFolder[] = []
    const seen = new Set<string>()
    let cur = folderMap.get(selectedFolderId)
    while (cur && !seen.has(cur.id)) {
      trail.unshift(cur)
      seen.add(cur.id)
      cur = cur.parentId ? folderMap.get(cur.parentId) : undefined
    }
    return trail
  }, [selectedFolderId, folderMap])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (newDocFormat) {
          setNewDocFormat(null)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, newDocFormat, onClose])

  if (!open) return null

  const activeFolderExists =
    selectedFolderId === 'all' || folderMap.has(selectedFolderId)
  const effectiveSelectedFolderId = activeFolderExists ? selectedFolderId : 'all'

  const toggleExpandFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev)
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      return next
    })
  }

  const navigateToFolder = (folderId: string) => {
    setStorageTab('local')
    setSelectedFolderId(folderId)
    if (folderId !== 'all') {
      // Expand ancestors so sidebar stays synced
      setExpandedFolderIds((prev) => {
        const next = new Set(prev)
        let cur = folderMap.get(folderId)
        while (cur) {
          next.add(cur.id)
          cur = cur.parentId ? folderMap.get(cur.parentId) : undefined
        }
        return next
      })
    }
  }

  const startCreateFolder = (parentId: string | null) => {
    setCreatingFolderParentId(parentId)
    setNewFolderName('')
    if (parentId) {
      setExpandedFolderIds((prev) => new Set(prev).add(parentId))
    }
  }

  const submitNewFolder = () => {
    const trimmed = newFolderName.trim()
    const parentId =
      creatingFolderParentId === undefined ? null : creatingFolderParentId
    setCreatingFolderParentId(undefined)
    setNewFolderName('')
    if (!trimmed) return
    onCreateFolder(trimmed, parentId)
  }

  const cancelNewFolder = () => {
    setCreatingFolderParentId(undefined)
    setNewFolderName('')
  }

  const commitRenameFolder = (folderId: string) => {
    const trimmed = renameFolderText.trim()
    setRenamingFolderId(null)
    if (trimmed) {
      onRenameFolder(folderId, trimmed)
    }
  }

  const commitRenameDoc = (docId: string) => {
    const trimmed = renameDocText.trim()
    setRenamingDocId(null)
    if (trimmed) {
      onRenameDocument(docId, trimmed)
    }
  }

  const displayedSubfolders = search.trim()
    ? []
    : childrenByParent.get(
        effectiveSelectedFolderId === 'all' ? '__root__' : effectiveSelectedFolderId
      ) || []

  const filteredDocs = documents
    .filter((doc) => {
      if (effectiveSelectedFolderId !== 'all') {
        if (search.trim()) {
          const allowed = getDescendantIds(effectiveSelectedFolderId)
          if (!allowed.has(doc.folderId)) return false
        } else if (doc.folderId !== effectiveSelectedFolderId) {
          return false
        }
      }
      if (search.trim()) {
        return doc.title.toLowerCase().includes(search.trim().toLowerCase())
      }
      return true
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const openNewDocCreator = (format: DocumentFormat) => {
    setNewDocFormat(format)
    setNewDocTitle('')
    setNewDocFolderId(
      effectiveSelectedFolderId !== 'all'
        ? effectiveSelectedFolderId
        : folders[0]?.id || 'folder-general'
    )
    setNewDocPaperStyle('ruled')
  }

  const submitNewDoc = () => {
    if (!newDocFormat) return
    onCreateDocument({
      title:
        newDocTitle.trim() ||
        (newDocFormat === 'paper' ? 'New Paper Notebook' : 'New Whiteboard'),
      folderId: newDocFolderId,
      format: newDocFormat,
      paperStyle: newDocFormat === 'paper' ? newDocPaperStyle : undefined,
    })
    setNewDocFormat(null)
    setNewDocTitle('')
  }

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setImportError(null)
    setImportProgress('Importing file...')
    const targetFolderId =
      effectiveSelectedFolderId !== 'all'
        ? effectiveSelectedFolderId
        : folders[0]?.id || 'folder-general'

    try {
      await onImportStudyFile(file, targetFolderId, (msg) =>
        setImportProgress(msg)
      )
      setImportProgress(null)
    } catch (err) {
      setImportProgress(null)
      setImportError(
        err instanceof Error ? err.message : 'Failed to import file.'
      )
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex h-[84vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Sidebar: Storage + Vertical-Only Folder Dropdown */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-950/80">
          <div className="border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              OmniBoard Library
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Folders, whiteboards, notebooks &amp; PDFs
            </p>
          </div>

          {/* Storage Provider Selector */}
          <div className="border-b border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              Storage
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setStorageTab('local')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  storageTab === 'local'
                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-300 dark:ring-indigo-800'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <HardDrive className="h-3.5 w-3.5" />
                  Local Device
                </span>
                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400">
                  Active
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStorageTab('cloud')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  storageTab === 'cloud'
                    ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-800'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Cloud className="h-3.5 w-3.5" />
                  Google Drive
                </span>
                {driveSession ? (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400">
                    Connected
                  </span>
                ) : (
                  <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-950/80 dark:text-sky-300">
                    Sign in
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Vertical-Only Nested Folder Dropdown */}
          <div className="flex-1 overflow-y-auto p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                Folders
              </span>
              <button
                type="button"
                onClick={() => startCreateFolder(null)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New
              </button>
            </div>

            {creatingFolderParentId !== undefined && (
              <div className="mb-2 rounded-xl border border-indigo-200 bg-white p-1.5 shadow-xs dark:border-indigo-800 dark:bg-slate-900">
                {creatingFolderParentId && (
                  <div className="mb-1 truncate px-1 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                    Inside: {folderMap.get(creatingFolderParentId)?.name}
                  </div>
                )}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onBlur={cancelNewFolder}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        submitNewFolder()
                      }
                      if (e.key === 'Escape') cancelNewFolder()
                    }}
                    placeholder={
                      creatingFolderParentId ? 'Subfolder name...' : 'Folder name...'
                    }
                    className="w-full rounded-lg border border-indigo-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:border-indigo-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={submitNewFolder}
                    className="rounded-lg bg-indigo-600 p-1 text-white hover:bg-indigo-700"
                    title="Create folder"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => navigateToFolder('all')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  effectiveSelectedFolderId === 'all' && storageTab === 'local'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Folder className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                  All Files
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {documents.length}
                </span>
              </button>

              {visibleTreeItems.map(({ folder, depth, hasChildren, parentName }) => {
                const count = documents.filter(
                  (d) => d.folderId === folder.id
                ).length
                const isSelected =
                  effectiveSelectedFolderId === folder.id &&
                  storageTab === 'local'
                const isRenaming = renamingFolderId === folder.id
                const isExpanded = expandedFolderIds.has(folder.id)

                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center justify-between rounded-xl py-1.5 pr-2 text-xs transition ${
                      depth > 0
                        ? 'ml-2 border-l-2 border-indigo-200/80 pl-2 dark:border-indigo-800/70'
                        : 'pl-1.5'
                    } ${
                      isSelected
                        ? 'bg-white font-semibold text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (hasChildren) toggleExpandFolder(folder.id)
                      }}
                      className={`mr-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 ${
                        hasChildren ? 'cursor-pointer' : 'pointer-events-none opacity-0'
                      }`}
                      title={isExpanded ? 'Collapse subfolders' : 'Expand subfolders'}
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </button>

                    {isRenaming ? (
                      <div className="flex flex-1 items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={renameFolderText}
                          onChange={(e) => setRenameFolderText(e.target.value)}
                          onBlur={() => setRenamingFolderId(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitRenameFolder(folder.id)
                            }
                            if (e.key === 'Escape') setRenamingFolderId(null)
                          }}
                          className="w-full rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-xs text-slate-900 focus:outline-none dark:border-indigo-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigateToFolder(folder.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: folder.color }}
                        />
                        <span className="truncate">{folder.name}</span>
                        {depth >= 2 && parentName && (
                          <span className="hidden shrink-0 rounded bg-slate-200/70 px-1 text-[9px] font-normal text-slate-500 xl:inline dark:bg-slate-700 dark:text-slate-400">
                            {parentName}
                          </span>
                        )}
                      </button>
                    )}

                    <div className="ml-1 flex shrink-0 items-center gap-0.5">
                      <span className="text-[11px] text-slate-400 group-hover:hidden dark:text-slate-500">
                        {count}
                      </span>
                      {!isRenaming && (
                        <div className="hidden items-center gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              startCreateFolder(folder.id)
                            }}
                            className="rounded p-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                            title="New subfolder inside"
                          >
                            <FolderPlus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setRenamingFolderId(folder.id)
                              setRenameFolderText(folder.name)
                            }}
                            className="rounded p-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                            title="Rename folder"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          {folders.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (effectiveSelectedFolderId === folder.id) {
                                  setSelectedFolderId(folder.parentId || 'all')
                                }
                                onDeleteFolder(folder.id)
                              }}
                              className="rounded p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                              title="Delete folder"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </aside>

        {/* Main Panel */}
        <div className="flex flex-1 flex-col overflow-hidden bg-white dark:bg-slate-900">
          {/* Top Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="relative min-w-[180px] max-w-xs flex-1">
              <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notebooks & whiteboards..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
              />
            </div>

            <input
              ref={importInputRef}
              type="file"
              accept=".pdf,image/*,.txt,.md"
              className="hidden"
              onChange={handleImportChange}
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(importProgress)}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                title="Import PDF, image, or text notes onto Paper pages to study with AI"
              >
                {importProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{importProgress || 'Import PDF / File'}</span>
              </button>

              <button
                type="button"
                onClick={() => openNewDocCreator('whiteboard')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New File
              </button>

              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                title="Close library"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Breadcrumb Bar (Google Drive style) */}
          {storageTab === 'local' && (
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-2 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => navigateToFolder('all')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    effectiveSelectedFolderId === 'all'
                      ? 'bg-white font-semibold text-slate-900 shadow-2xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                      : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  All Files
                </button>
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1
                  return (
                    <div key={crumb.id} className="flex items-center gap-1">
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      <button
                        type="button"
                        onClick={() => navigateToFolder(crumb.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium transition ${
                          isLast
                            ? 'bg-white font-semibold text-slate-900 shadow-2xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                            : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: crumb.color }}
                        />
                        {crumb.name}
                      </button>
                    </div>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  startCreateFolder(
                    effectiveSelectedFolderId === 'all'
                      ? null
                      : effectiveSelectedFolderId
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                {effectiveSelectedFolderId === 'all' ? 'New Folder' : 'New Subfolder'}
              </button>
            </div>
          )}

          {importError && (
            <div className="mx-5 mt-3 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              <span>{importError}</span>
              <button
                type="button"
                onClick={() => setImportError(null)}
                className="rounded p-0.5 hover:bg-rose-100 dark:hover:bg-rose-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Content Grid */}
          <div className="flex-1 overflow-y-auto p-5">
            {storageTab === 'cloud' ? (
              <div className="mx-auto max-w-2xl space-y-4">
                {driveError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                    {driveError}
                  </div>
                )}

                {driveStatusText && !driveError && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                    {driveStatusText}
                  </div>
                )}

                {!driveSession ? (
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-6 text-center dark:border-sky-900/70 dark:bg-sky-950/25">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-400">
                      <Cloud className="h-6 w-6" />
                    </div>
                    <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                      Sign in to Google Drive to Sync with Cloud
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Sign in with your Google account to save and restore your
                      OmniBoard folders, whiteboards, paper notebooks, and AI tutor
                      chats inside a private <strong>OmniBoard</strong> folder on
                      Google Drive.
                    </p>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        disabled={driveSyncing}
                        onClick={() => {
                          if (!clientIdDraft.trim()) {
                            setShowDriveSetup(true)
                          }
                          onSaveDriveClientId(clientIdDraft.trim())
                          void onSignInGoogleDrive(clientIdDraft.trim())
                        }}
                        className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-60"
                      >
                        {driveSyncing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Cloud className="h-4 w-4" />
                        )}
                        Sign in with Google Drive
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowDriveSetup((v) => !v)}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {showDriveSetup ? 'Hide OAuth Setup' : 'OAuth Client ID'}
                      </button>
                    </div>

                    {showDriveSetup && (
                      <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4 text-left dark:border-slate-700 dark:bg-slate-900">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Google OAuth Web Client ID
                        </label>
                        <div className="mt-1.5 flex gap-2">
                          <input
                            type="text"
                            value={clientIdDraft}
                            onChange={(e) => setClientIdDraft(e.target.value)}
                            placeholder="1234567890-abc....apps.googleusercontent.com"
                            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => onSaveDriveClientId(clientIdDraft.trim())}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                          >
                            Save
                          </button>
                        </div>
                        <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          1. In Google Cloud Console, enable <strong>Google Drive API</strong>.
                          <br />
                          2. Create a <strong>Web application</strong> OAuth Client ID and add{' '}
                          <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px] dark:bg-slate-800">
                            {typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com'}
                          </code>{' '}
                          under Authorized JavaScript origins.
                          <br />
                          3. Paste the Client ID above (or set <code>GOOGLE_CLIENT_ID</code> in <code>.env</code>).
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Connected User Card */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-4 dark:border-sky-900/70 dark:bg-sky-950/30">
                      <div className="flex items-center gap-3">
                        {driveSession.user.picture ? (
                          <img
                            src={driveSession.user.picture}
                            alt={driveSession.user.name}
                            className="h-10 w-10 rounded-full ring-2 ring-white dark:ring-slate-800"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-600 text-sm font-bold text-white">
                            {driveSession.user.name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {driveSession.user.name}
                            </span>
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                              Connected
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {driveSession.user.email}
                            {driveLastSyncedAt
                              ? ` · Last synced ${formatTimeAgo(driveLastSyncedAt)}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={autoCloudSync}
                            onChange={(e) => onToggleAutoCloudSync(e.target.checked)}
                            className="rounded accent-sky-600"
                          />
                          Auto-Sync
                        </label>
                        <button
                          type="button"
                          onClick={onSignOutGoogleDrive}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          Sign out
                        </button>
                      </div>
                    </div>

                    {/* Sync Actions */}
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={driveSyncing}
                        onClick={() => void onSyncToDrive()}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-60"
                      >
                        {driveSyncing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                        Sync Now to Google Drive
                      </button>

                      <button
                        type="button"
                        disabled={driveSyncing}
                        onClick={() => void onPullFromDrive()}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/70 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/40"
                      >
                        <Download className="h-4 w-4" />
                        Restore / Pull from Drive
                      </button>
                    </div>

                    {/* Synced Board Files List */}
                    <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                      <div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200">
                        Files in Google Drive / OmniBoard ({driveFiles.length})
                      </div>
                      {driveFiles.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No files synced to Google Drive yet. Click{' '}
                          <strong>Sync Now to Google Drive</strong> above to back up
                          your workspace.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {driveFiles.map((file) => {
                            const docMatch = /^doc-(.+)\.omniboard\.json$/.exec(
                              file.name
                            )
                            const matchedDocId = docMatch?.[1]
                            const matchedDoc = matchedDocId
                              ? documents.find((d) => d.id === matchedDocId)
                              : undefined
                            return (
                              <div
                                key={file.id}
                                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                    {matchedDoc ? matchedDoc.title : file.name}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {file.modifiedTime
                                      ? `Updated ${new Date(file.modifiedTime).toLocaleString()}`
                                      : file.name}
                                  </div>
                                </div>
                                {matchedDocId && (
                                  <button
                                    type="button"
                                    disabled={driveSyncing}
                                    onClick={() => void onOpenCloudDocument(matchedDocId)}
                                    className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                                  >
                                    Load
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Folder Cards Section */}
                {displayedSubfolders.length > 0 && (
                  <section>
                    <h3 className="mb-2.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                      Folders
                    </h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {displayedSubfolders.map((folder) => {
                        const directCount = documents.filter(
                          (d) => d.folderId === folder.id
                        ).length
                        const subCount = (childrenByParent.get(folder.id) || [])
                          .length
                        return (
                          <div
                            key={folder.id}
                            onClick={() => navigateToFolder(folder.id)}
                            className="group flex cursor-pointer items-center justify-between rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 transition hover:border-indigo-300 hover:bg-indigo-50/40 hover:shadow-xs dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                                style={{ backgroundColor: folder.color }}
                              >
                                <FolderOpen className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {folder.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {directCount}{' '}
                                  {directCount === 1 ? 'file' : 'files'}
                                  {subCount > 0
                                    ? ` · ${subCount} ${subCount === 1 ? 'folder' : 'folders'}`
                                    : ''}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )}

                {/* Files Grid Section */}
                <section>
                  {displayedSubfolders.length > 0 && (
                    <h3 className="mb-2.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                      Files
                    </h3>
                  )}

                  {filteredDocs.length === 0 ? (
                    <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 text-center dark:border-slate-800">
                      <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                        {search.trim()
                          ? 'No files match this search'
                          : 'No files in this folder yet'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Create a new Whiteboard, Paper notebook, or import a PDF above.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredDocs.map((doc) => {
                        const isActive = doc.id === activeDocId
                        const folder = folderMap.get(doc.folderId)
                        const isPaper = doc.format === 'paper'
                        const isRenaming = renamingDocId === doc.id

                        return (
                          <div
                            key={doc.id}
                            onClick={() => {
                              if (!isRenaming) {
                                onSelectDocument(doc.id)
                                onClose()
                              }
                            }}
                            className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border transition ${
                              isActive
                                ? 'border-indigo-400 bg-indigo-50/30 ring-2 ring-indigo-100 dark:border-indigo-600 dark:bg-indigo-950/30 dark:ring-indigo-900/60'
                                : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-indigo-700'
                            }`}
                          >
                            {/* Thumbnail Preview */}
                            <div
                              className={`relative flex h-28 items-center justify-center border-b border-slate-100 dark:border-slate-800 ${
                                isPaper
                                  ? 'bg-slate-100/80 dark:bg-slate-900/80'
                                  : 'bg-slate-50 dark:bg-slate-900/50'
                              }`}
                            >
                              {isPaper ? (
                                <div className="flex h-20 w-16 flex-col justify-between rounded-md border border-slate-300 bg-white p-2 shadow-xs dark:border-slate-600 dark:bg-slate-800">
                                  <div className="space-y-1.5">
                                    <div className="h-1 w-8 rounded bg-indigo-300 dark:bg-indigo-500" />
                                    <div className="h-0.5 w-full bg-sky-100 dark:bg-slate-700" />
                                    <div className="h-0.5 w-full bg-sky-100 dark:bg-slate-700" />
                                    <div className="h-0.5 w-full bg-sky-100 dark:bg-slate-700" />
                                    <div className="h-0.5 w-full bg-sky-100 dark:bg-slate-700" />
                                  </div>
                                  <span className="text-[8px] font-semibold text-slate-400 dark:text-slate-400">
                                    {doc.pageCount || 1}p ·{' '}
                                    {doc.sourceType === 'pdf'
                                      ? 'PDF'
                                      : doc.paperStyle || 'ruled'}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-col items-center gap-1 text-slate-400 dark:text-slate-500">
                                  <InfinityIcon className="h-7 w-7 text-indigo-400" />
                                  <span className="text-[10px] font-medium">
                                    Infinite Canvas
                                  </span>
                                </div>
                              )}

                              <span
                                className={`absolute top-2.5 left-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  doc.sourceType === 'pdf'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300'
                                    : isPaper
                                      ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/80 dark:text-sky-300'
                                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300'
                                }`}
                              >
                                {doc.sourceType === 'pdf'
                                  ? 'PDF Paper'
                                  : isPaper
                                    ? 'Paper'
                                    : 'Whiteboard'}
                              </span>

                              {isActive && (
                                <span className="absolute top-2.5 right-2.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                                  Open
                                </span>
                              )}
                            </div>

                            {/* Card Details */}
                            <div className="flex flex-1 flex-col justify-between p-3.5">
                              <div>
                                {isRenaming ? (
                                  <div
                                    className="flex items-center gap-1"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <input
                                      type="text"
                                      autoFocus
                                      value={renameDocText}
                                      onChange={(e) =>
                                        setRenameDocText(e.target.value)
                                      }
                                      onBlur={() => setRenamingDocId(null)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault()
                                          commitRenameDoc(doc.id)
                                        }
                                        if (e.key === 'Escape') {
                                          setRenamingDocId(null)
                                        }
                                      }}
                                      className="w-full rounded-lg border border-indigo-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:border-indigo-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => commitRenameDoc(doc.id)}
                                      className="rounded-lg bg-indigo-600 p-1 text-white"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {doc.title}
                                  </h3>
                                )}

                                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="inline-flex items-center gap-1.5">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{
                                        backgroundColor: folder?.color || '#94a3b8',
                                      }}
                                    />
                                    {folder?.name || 'General'}
                                  </span>
                                  <span>{formatTimeAgo(doc.updatedAt)}</span>
                                </div>
                              </div>

                              {/* Card Actions */}
                              <div
                                className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-700/70"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <select
                                  value={doc.folderId}
                                  onChange={(e) =>
                                    onMoveDocument(doc.id, e.target.value)
                                  }
                                  className="max-w-[130px] rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                  title="Move to folder"
                                >
                                  {folderPathOptions.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenamingDocId(doc.id)
                                      setRenameDocText(doc.title)
                                    }}
                                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700 dark:hover:text-indigo-400"
                                    title="Rename file"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {documents.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteDocument(doc.id)}
                                      className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                      title="Delete file"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Smooth Centered Create Document Modal */}
      {newDocFormat && (
        <div
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
          onClick={(e) => {
            e.stopPropagation()
            setNewDocFormat(null)
          }}
        >
          <div
            className="animate-modal-in w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {newDocFormat === 'paper'
                    ? 'Create Paper Notebook'
                    : 'Create Infinite Whiteboard'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {newDocFormat === 'paper'
                    ? 'Fixed A4 pages — write & draw strictly inside each sheet'
                    : 'Unlimited space for diagrams, math & brainstorming'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewDocFormat(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Format Tabs */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setNewDocFormat('whiteboard')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    newDocFormat === 'whiteboard'
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <InfinityIcon className="h-3.5 w-3.5" />
                  Whiteboard
                </button>
                <button
                  type="button"
                  onClick={() => setNewDocFormat('paper')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    newDocFormat === 'paper'
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Paper Notebook
                </button>
              </div>

              {/* Title */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Title
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitNewDoc()
                    if (e.key === 'Escape') setNewDocFormat(null)
                  }}
                  placeholder={
                    newDocFormat === 'paper'
                      ? 'e.g. Calculus Homework Ch. 3'
                      : 'e.g. Physics Forces Board'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
                />
              </div>

              {/* Folder Picker */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Folder
                </label>
                <select
                  value={newDocFolderId}
                  onChange={(e) => setNewDocFolderId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
                >
                  {folderPathOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Paper Style */}
              {newDocFormat === 'paper' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Paper Style
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['ruled', 'grid', 'blank'] as PaperStyle[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setNewDocPaperStyle(st)}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition ${
                          newDocPaperStyle === st
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-300 dark:border-indigo-500 dark:bg-indigo-950/70 dark:text-indigo-300 dark:ring-indigo-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setNewDocFormat(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitNewDoc}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                Create {newDocFormat === 'paper' ? 'Paper' : 'Whiteboard'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
