import {
  Check,
  Cloud,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Infinity as InfinityIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useState } from 'react'
import type {
  DocumentFormat,
  PaperStyle,
  WorkspaceDocument,
  WorkspaceFolder,
} from '../types/protocol'

interface FileLibraryViewProps {
  open: boolean
  folders: WorkspaceFolder[]
  documents: WorkspaceDocument[]
  activeDocId: string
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
  onCreateFolder: (name: string) => void
  onRenameFolder: (folderId: string, name: string) => void
  onDeleteFolder: (folderId: string) => void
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
  folders,
  documents,
  activeDocId,
  onClose,
  onSelectDocument,
  onCreateDocument,
  onRenameDocument,
  onMoveDocument,
  onDeleteDocument,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
}: FileLibraryViewProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [storageTab, setStorageTab] = useState<'local' | 'cloud'>('local')

  // New folder state
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renameFolderText, setRenameFolderText] = useState('')

  // New document modal/bar state
  const [newDocFormat, setNewDocFormat] = useState<DocumentFormat | null>(null)
  const [newDocTitle, setNewDocTitle] = useState('')
  const [newDocFolderId, setNewDocFolderId] = useState<string>(
    folders[0]?.id || 'folder-general'
  )
  const [newDocPaperStyle, setNewDocPaperStyle] = useState<PaperStyle>('ruled')

  // Rename document state
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null)
  const [renameDocText, setRenameDocText] = useState('')

  if (!open) return null

  const filteredDocs = documents
    .filter((doc) => {
      if (selectedFolderId !== 'all' && doc.folderId !== selectedFolderId) {
        return false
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
      selectedFolderId !== 'all'
        ? selectedFolderId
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

  const submitNewFolder = () => {
    if (!newFolderName.trim()) return
    onCreateFolder(newFolderName.trim())
    setNewFolderName('')
    setCreatingFolder(false)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[84vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Sidebar: Storage + Folders */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/90">
          <div className="border-b border-slate-200 px-4 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              OmniBoard Library
            </h2>
            <p className="text-[11px] text-slate-500">
              Folders, whiteboards &amp; notebooks
            </p>
          </div>

          {/* Storage Provider Selector */}
          <div className="border-b border-slate-200 p-3">
            <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Storage
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setStorageTab('local')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  storageTab === 'local'
                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <HardDrive className="h-3.5 w-3.5" />
                  Local Device
                </span>
                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  Active
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStorageTab('cloud')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  storageTab === 'cloud'
                    ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Cloud className="h-3.5 w-3.5" />
                  Google Drive
                </span>
                <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  Soon
                </span>
              </button>
            </div>
          </div>

          {/* Folder List */}
          <div className="flex-1 overflow-y-auto p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                Folders
              </span>
              <button
                type="button"
                onClick={() => setCreatingFolder(true)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New
              </button>
            </div>

            {creatingFolder && (
              <div className="mb-2 flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitNewFolder()
                    if (e.key === 'Escape') setCreatingFolder(false)
                  }}
                  placeholder="Folder name..."
                  className="w-full rounded-lg border border-indigo-300 bg-white px-2 py-1 text-xs focus:outline-none"
                />
                <button
                  type="button"
                  onClick={submitNewFolder}
                  className="rounded-lg bg-indigo-600 p-1 text-white"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setStorageTab('local')
                  setSelectedFolderId('all')
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                  selectedFolderId === 'all' && storageTab === 'local'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Folder className="h-3.5 w-3.5 text-slate-400" />
                  All Files
                </span>
                <span className="text-[11px] text-slate-400">
                  {documents.length}
                </span>
              </button>

              {folders.map((folder) => {
                const count = documents.filter(
                  (d) => d.folderId === folder.id
                ).length
                const isSelected =
                  selectedFolderId === folder.id && storageTab === 'local'
                const isRenaming = renamingFolderId === folder.id

                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                      isSelected
                        ? 'bg-white font-semibold text-slate-900 shadow-xs ring-1 ring-slate-200'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isRenaming ? (
                      <div className="flex flex-1 items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={renameFolderText}
                          onChange={(e) => setRenameFolderText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && renameFolderText.trim()) {
                              onRenameFolder(folder.id, renameFolderText.trim())
                              setRenamingFolderId(null)
                            }
                            if (e.key === 'Escape') setRenamingFolderId(null)
                          }}
                          className="w-full rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-xs focus:outline-none"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setStorageTab('local')
                          setSelectedFolderId(folder.id)
                        }}
                        className="flex flex-1 items-center gap-2 truncate text-left"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: folder.color }}
                        />
                        <span className="truncate">{folder.name}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-400 group-hover:hidden">
                        {count}
                      </span>
                      {folders.length > 1 && !isRenaming && (
                        <div className="hidden items-center gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingFolderId(folder.id)
                              setRenameFolderText(folder.name)
                            }}
                            className="rounded p-0.5 text-slate-400 hover:text-indigo-600"
                            title="Rename folder"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedFolderId === folder.id) {
                                setSelectedFolderId('all')
                              }
                              onDeleteFolder(folder.id)
                            }}
                            className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                            title="Delete folder"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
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
        <div className="flex flex-1 flex-col overflow-hidden bg-white">
          {/* Top Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notebooks & whiteboards..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openNewDocCreator('whiteboard')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New Whiteboard
              </button>
              <button
                type="button"
                onClick={() => openNewDocCreator('paper')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <FileText className="h-3.5 w-3.5" />
                New Paper
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Close library"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Inline Create Document Drawer */}
          {newDocFormat && (
            <div className="border-b border-indigo-100 bg-indigo-50/60 px-5 py-3.5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[180px]">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {newDocFormat === 'paper'
                      ? 'New Paper Notebook Title'
                      : 'New Whiteboard Title'}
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
                        ? 'e.g. Calculus Notes'
                        : 'e.g. Physics Brainstorm'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-indigo-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Folder
                  </label>
                  <select
                    value={newDocFolderId}
                    onChange={(e) => setNewDocFolderId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-400 focus:outline-none"
                  >
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>

                {newDocFormat === 'paper' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Paper Style
                    </label>
                    <div className="flex rounded-xl border border-slate-200 bg-white p-0.5">
                      {(['ruled', 'grid', 'blank'] as PaperStyle[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setNewDocPaperStyle(st)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                            newDocPaperStyle === st
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={submitNewDoc}
                    className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewDocFormat(null)}
                    className="rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Content Grid */}
          <div className="flex-1 overflow-y-auto p-5">
            {storageTab === 'cloud' ? (
              <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-sky-200 bg-sky-50/40 p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-600">
                  <Cloud className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-bold text-slate-900">
                  Google Drive Cloud Sync (Planned)
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                  OmniBoard uses a modular storage adapter so you&apos;ll be able
                  to sign in with Google and sync your folders, whiteboards, and
                  multi-page notebooks directly to Google Drive. Right now, all
                  files save automatically on your local device.
                </p>
                <button
                  type="button"
                  onClick={() => setStorageTab('local')}
                  className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Back to Local Device Files
                </button>
              </div>
            ) : filteredDocs.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 text-center">
                <p className="text-sm font-semibold text-slate-700">
                  No files match this filter
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Create a new Whiteboard or Paper notebook above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredDocs.map((doc) => {
                  const isActive = doc.id === activeDocId
                  const folder = folders.find((f) => f.id === doc.folderId)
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
                          ? 'border-indigo-400 bg-indigo-50/30 ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md'
                      }`}
                    >
                      {/* Thumbnail Preview */}
                      <div
                        className={`relative flex h-28 items-center justify-center border-b border-slate-100 ${
                          isPaper ? 'bg-slate-100/80' : 'bg-slate-50'
                        }`}
                      >
                        {isPaper ? (
                          <div className="flex h-20 w-16 flex-col justify-between rounded-md border border-slate-300 bg-white p-2 shadow-xs">
                            <div className="space-y-1.5">
                              <div className="h-1 w-8 rounded bg-indigo-300" />
                              <div className="h-0.5 w-full bg-sky-100" />
                              <div className="h-0.5 w-full bg-sky-100" />
                              <div className="h-0.5 w-full bg-sky-100" />
                              <div className="h-0.5 w-full bg-sky-100" />
                            </div>
                            <span className="text-[8px] font-semibold text-slate-400">
                              {doc.pageCount || 1}p · {doc.paperStyle || 'ruled'}
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-slate-400">
                            <InfinityIcon className="h-7 w-7 text-indigo-400" />
                            <span className="text-[10px] font-medium">
                              Infinite Canvas
                            </span>
                          </div>
                        )}

                        <span
                          className={`absolute top-2.5 left-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isPaper
                              ? 'bg-sky-100 text-sky-700'
                              : 'bg-indigo-100 text-indigo-700'
                          }`}
                        >
                          {isPaper ? 'Paper' : 'Whiteboard'}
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
                                onChange={(e) => setRenameDocText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && renameDocText.trim()) {
                                    onRenameDocument(doc.id, renameDocText.trim())
                                    setRenamingDocId(null)
                                  }
                                  if (e.key === 'Escape') setRenamingDocId(null)
                                }}
                                className="w-full rounded-lg border border-indigo-300 px-2 py-1 text-xs focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (renameDocText.trim()) {
                                    onRenameDocument(doc.id, renameDocText.trim())
                                  }
                                  setRenamingDocId(null)
                                }}
                                className="rounded-lg bg-indigo-600 p-1 text-white"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <h3 className="truncate text-sm font-semibold text-slate-900">
                              {doc.title}
                            </h3>
                          )}

                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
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
                          className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            value={doc.folderId}
                            onChange={(e) => onMoveDocument(doc.id, e.target.value)}
                            className="max-w-[120px] rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600 focus:outline-none"
                            title="Move to folder"
                          >
                            {folders.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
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
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                              title="Rename file"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {documents.length > 1 && (
                              <button
                                type="button"
                                onClick={() => onDeleteDocument(doc.id)}
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
          </div>
        </div>
      </div>
    </div>
  )
}
