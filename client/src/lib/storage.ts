import type {
  DocumentFormat,
  PaperStyle,
  WorkspaceDocument,
  WorkspaceFolder,
} from '../types/protocol'

export interface WorkspaceStorageAdapter {
  readonly storageType: 'local' | 'google-drive'
  loadFolders(): WorkspaceFolder[]
  saveFolders(folders: WorkspaceFolder[]): void
  loadDocuments(): WorkspaceDocument[]
  saveDocuments(docs: WorkspaceDocument[]): void
  loadActiveDocId(): string | null
  saveActiveDocId(id: string): void
}

const FOLDERS_KEY = 'omniboard_folders_v1'
const DOCS_KEY = 'omniboard_documents_v1'
const ACTIVE_DOC_KEY = 'omniboard_active_doc_v1'

export const FOLDER_COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
]

function createStarterFolders(): WorkspaceFolder[] {
  const now = Date.now()
  return [
    { id: 'folder-general', name: 'General', color: '#6366f1', createdAt: now },
    { id: 'folder-math', name: 'Math', color: '#0ea5e9', createdAt: now },
    { id: 'folder-science', name: 'Science', color: '#10b981', createdAt: now },
  ]
}

function createStarterDocuments(): WorkspaceDocument[] {
  const now = Date.now()
  return [
    {
      id: 'welcome-board',
      title: 'Welcome Board',
      folderId: 'folder-general',
      format: 'whiteboard',
      createdAt: now,
      updatedAt: now,
    },
  ]
}

export const localWorkspaceStorage: WorkspaceStorageAdapter = {
  storageType: 'local',

  loadFolders() {
    try {
      const raw = localStorage.getItem(FOLDERS_KEY)
      if (!raw) {
        const starter = createStarterFolders()
        localStorage.setItem(FOLDERS_KEY, JSON.stringify(starter))
        return starter
      }
      const parsed = JSON.parse(raw) as WorkspaceFolder[]
      return Array.isArray(parsed) && parsed.length > 0
        ? parsed
        : createStarterFolders()
    } catch {
      return createStarterFolders()
    }
  },

  saveFolders(folders) {
    try {
      localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders))
    } catch {
      // ignore storage errors
    }
  },

  loadDocuments() {
    try {
      const raw = localStorage.getItem(DOCS_KEY)
      if (!raw) {
        const starter = createStarterDocuments()
        localStorage.setItem(DOCS_KEY, JSON.stringify(starter))
        return starter
      }
      const parsed = JSON.parse(raw) as WorkspaceDocument[]
      return Array.isArray(parsed) && parsed.length > 0
        ? parsed
        : createStarterDocuments()
    } catch {
      return createStarterDocuments()
    }
  },

  saveDocuments(docs) {
    try {
      localStorage.setItem(DOCS_KEY, JSON.stringify(docs))
    } catch {
      // ignore storage errors
    }
  },

  loadActiveDocId() {
    try {
      return localStorage.getItem(ACTIVE_DOC_KEY)
    } catch {
      return null
    }
  },

  saveActiveDocId(id) {
    try {
      localStorage.setItem(ACTIVE_DOC_KEY, id)
    } catch {
      // ignore storage errors
    }
  },
}

export function createFolderRecord(name: string, color?: string): WorkspaceFolder {
  return {
    id: `folder-${crypto.randomUUID().slice(0, 8)}`,
    name: name.trim() || 'Untitled Folder',
    color: color || FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)],
    createdAt: Date.now(),
  }
}

export function createDocumentRecord(opts: {
  title: string
  folderId: string
  format: DocumentFormat
  paperStyle?: PaperStyle
}): WorkspaceDocument {
  const now = Date.now()
  return {
    id: `doc-${crypto.randomUUID().slice(0, 8)}`,
    title: opts.title.trim() || (opts.format === 'paper' ? 'Untitled Notebook' : 'Untitled Whiteboard'),
    folderId: opts.folderId,
    format: opts.format,
    ...(opts.format === 'paper'
      ? {
          paperStyle: opts.paperStyle || 'ruled',
          pageCount: 1,
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  }
}
