import type {
  ChatSession,
  WorkspaceDocument,
  WorkspaceFolder,
} from '../types/protocol'

const CLIENT_ID_STORAGE_KEY = 'omniboard_google_client_id_v1'
const AUTO_SYNC_STORAGE_KEY = 'omniboard_gdrive_autosync_v1'
const SESSION_STORAGE_KEY = 'omniboard_gdrive_session_v1'
const WORKSPACE_FILE_NAME = 'omniboard-workspace.json'
const DRIVE_FOLDER_NAME = 'OmniBoard'

const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ')

export interface GoogleDriveUser {
  name: string
  email: string
  picture?: string
}

export interface GoogleDriveSession {
  accessToken: string
  expiresAt: number
  user: GoogleDriveUser
}

export interface DriveSyncFileInfo {
  id: string
  name: string
  modifiedTime: string
  size?: string
}

export interface CloudWorkspaceBackup {
  version: 1
  syncedAt: number
  folders: WorkspaceFolder[]
  documents: WorkspaceDocument[]
  activeDocId: string
  chats: ChatSession[]
  activeChatId: string | null
}

interface GisTokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

interface GisTokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (res: GisTokenResponse) => void
            error_callback?: (err: { type?: string; message?: string }) => void
          }) => GisTokenClient
          revoke: (token: string, done?: () => void) => void
        }
      }
    }
  }
}

export class GoogleDriveAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GoogleDriveAuthError'
  }
}

export function loadGoogleClientId(serverFallback?: string): string {
  try {
    const saved = localStorage.getItem(CLIENT_ID_STORAGE_KEY)?.trim()
    if (saved) return saved
  } catch {
    // ignore storage errors
  }
  const viteEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_GOOGLE_CLIENT_ID?.trim()
  return viteEnv || serverFallback?.trim() || ''
}

export function saveGoogleClientId(clientId: string): void {
  try {
    const trimmed = clientId.trim()
    if (trimmed) {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed)
    } else {
      localStorage.removeItem(CLIENT_ID_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export function loadAutoCloudSync(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveAutoCloudSync(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_STORAGE_KEY, enabled ? 'true' : 'false')
  } catch {
    // ignore storage errors
  }
}

export function loadGoogleDriveSession(): GoogleDriveSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GoogleDriveSession>
    if (
      !parsed.accessToken ||
      !parsed.expiresAt ||
      !parsed.user?.email ||
      parsed.expiresAt <= Date.now() + 60_000
    ) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY)
      return null
    }
    return parsed as GoogleDriveSession
  } catch {
    return null
  }
}

export function saveGoogleDriveSession(session: GoogleDriveSession): void {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch {
    // ignore storage errors
  }
}

export function clearGoogleDriveSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

let gisLoadPromise: Promise<void> | null = null

export function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve()
  }
  if (gisLoadPromise) return gisLoadPromise

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-omniboard-gis="true"]'
    )
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null
          reject(new Error('Could not load Google Sign-In script.'))
        },
        { once: true }
      )
      return
    }

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.dataset.omniboardGis = 'true'
    script.onload = () => resolve()
    script.onerror = () => {
      gisLoadPromise = null
      reject(
        new Error(
          'Could not load Google Identity Services. Check your internet connection.'
        )
      )
    }
    document.head.appendChild(script)
  })

  return gisLoadPromise
}

export async function signInWithGoogleDrive(
  clientId: string
): Promise<GoogleDriveSession> {
  const trimmedId = clientId.trim()
  if (!trimmedId) {
    throw new GoogleDriveAuthError(
      'Please enter your Google OAuth Web Client ID before signing in.'
    )
  }

  await loadGoogleIdentityScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) {
    throw new GoogleDriveAuthError('Google OAuth client failed to initialize.')
  }

  const tokenRes = await new Promise<{ accessToken: string; expiresIn: number }>(
    (resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: trimmedId,
        scope: OAUTH_SCOPES,
        callback: (res) => {
          if (res.error || !res.access_token) {
            reject(
              new GoogleDriveAuthError(
                res.error_description ||
                  res.error ||
                  'Google Drive sign-in was cancelled.'
              )
            )
            return
          }
          resolve({
            accessToken: res.access_token,
            expiresIn: Number(res.expires_in) || 3600,
          })
        },
        error_callback: (err) => {
          reject(
            new GoogleDriveAuthError(
              err?.message || 'Google Sign-In popup was closed or blocked.'
            )
          )
        },
      })
      client.requestAccessToken({ prompt: 'consent' })
    }
  )

  const profileResp = await fetch(
    'https://www.googleapis.com/oauth2/v3/userinfo',
    {
      headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
    }
  )

  let user: GoogleDriveUser = {
    name: 'Google Drive User',
    email: 'Signed in',
  }
  if (profileResp.ok) {
    const profile = (await profileResp.json()) as {
      name?: string
      email?: string
      picture?: string
    }
    user = {
      name: profile.name || profile.email || 'Google Drive User',
      email: profile.email || 'Connected',
      picture: profile.picture,
    }
  }

  const session: GoogleDriveSession = {
    accessToken: tokenRes.accessToken,
    expiresAt: Date.now() + tokenRes.expiresIn * 1000,
    user,
  }
  saveGoogleDriveSession(session)
  return session
}

export function signOutGoogleDrive(accessToken?: string): void {
  if (accessToken && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(accessToken)
    } catch {
      // ignore revoke errors
    }
  }
  clearGoogleDriveSession()
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${accessToken}`)
  const resp = await fetch(url, { ...init, headers })

  if (resp.status === 401) {
    clearGoogleDriveSession()
    throw new GoogleDriveAuthError(
      'Your Google Drive session expired. Please sign in again.'
    )
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => resp.statusText)
    throw new Error(`Google Drive error (${resp.status}): ${errText}`)
  }
  return resp
}

export async function ensureOmniBoardFolder(
  accessToken: string
): Promise<string> {
  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'root' in parents`
  )
  const listResp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    accessToken
  )
  const listed = (await listResp.json()) as {
    files?: Array<{ id: string; name: string }>
  }
  if (listed.files && listed.files.length > 0) {
    return listed.files[0].id
  }

  const createResp = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  )
  const created = (await createResp.json()) as { id: string }
  return created.id
}

async function findDriveFileByName(
  accessToken: string,
  folderId: string,
  fileName: string
): Promise<string | null> {
  const escaped = fileName.replace(/'/g, "\\'")
  const q = encodeURIComponent(
    `name='${escaped}' and '${folderId}' in parents and trashed=false`
  )
  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    accessToken
  )
  const data = (await resp.json()) as {
    files?: Array<{ id: string; name: string }>
  }
  return data.files?.[0]?.id ?? null
}

export async function upsertDriveJsonFile(
  accessToken: string,
  folderId: string,
  fileName: string,
  data: unknown
): Promise<DriveSyncFileInfo> {
  const existingId = await findDriveFileByName(accessToken, folderId, fileName)
  const jsonText = JSON.stringify(data)

  if (existingId) {
    const resp = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media&fields=id,name,modifiedTime,size`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: jsonText,
      }
    )
    return (await resp.json()) as DriveSyncFileInfo
  }

  const boundary = `omniboard_sync_${Date.now()}`
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
    mimeType: 'application/json',
  })
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonText,
    `--${boundary}--`,
  ].join('\r\n')

  const resp = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  )
  return (await resp.json()) as DriveSyncFileInfo
}

export async function downloadDriveJsonFile<T>(
  accessToken: string,
  folderId: string,
  fileName: string
): Promise<T | null> {
  const fileId = await findDriveFileByName(accessToken, folderId, fileName)
  if (!fileId) return null

  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    accessToken
  )
  return (await resp.json()) as T
}

export async function listOmniBoardDriveFiles(
  accessToken: string,
  folderId: string
): Promise<DriveSyncFileInfo[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`)
  const resp = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)&spaces=drive`,
    accessToken
  )
  const data = (await resp.json()) as { files?: DriveSyncFileInfo[] }
  return data.files || []
}

export async function syncWorkspaceToGoogleDrive(
  accessToken: string,
  backup: CloudWorkspaceBackup,
  activeDocSnapshot?: unknown
): Promise<{ syncedAt: number; files: DriveSyncFileInfo[] }> {
  const folderId = await ensureOmniBoardFolder(accessToken)
  await upsertDriveJsonFile(
    accessToken,
    folderId,
    WORKSPACE_FILE_NAME,
    backup
  )

  if (activeDocSnapshot && backup.activeDocId) {
    await upsertDriveJsonFile(
      accessToken,
      folderId,
      `doc-${backup.activeDocId}.omniboard.json`,
      activeDocSnapshot
    )
  }

  const files = await listOmniBoardDriveFiles(accessToken, folderId)
  return { syncedAt: backup.syncedAt, files }
}

export async function pullWorkspaceFromGoogleDrive(
  accessToken: string
): Promise<{
  backup: CloudWorkspaceBackup | null
  files: DriveSyncFileInfo[]
}> {
  const folderId = await ensureOmniBoardFolder(accessToken)
  const backup = await downloadDriveJsonFile<CloudWorkspaceBackup>(
    accessToken,
    folderId,
    WORKSPACE_FILE_NAME
  )
  const files = await listOmniBoardDriveFiles(accessToken, folderId)
  return { backup, files }
}

export async function downloadDocumentSnapshotFromDrive(
  accessToken: string,
  docId: string
): Promise<unknown | null> {
  const folderId = await ensureOmniBoardFolder(accessToken)
  return downloadDriveJsonFile<unknown>(
    accessToken,
    folderId,
    `doc-${docId}.omniboard.json`
  )
}
