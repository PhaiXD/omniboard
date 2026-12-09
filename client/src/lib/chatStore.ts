import type { ChatSession } from '../types/protocol'

const CHATS_KEY = 'omniboard_chats_v1'
const ACTIVE_CHAT_KEY = 'omniboard_active_chat_v1'

export function createChatSession(title = 'New Chat'): ChatSession {
  const now = Date.now()
  return {
    id: `chat-${crypto.randomUUID().slice(0, 8)}`,
    title,
    messages: [],
    createdAt: now,
    updatedAt: now,
  }
}

export function deriveChatTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return 'New Chat'
  return clean.length > 34 ? `${clean.slice(0, 34)}…` : clean
}

export function loadChatState(): {
  chats: ChatSession[]
  activeChatId: string
} {
  try {
    const raw = localStorage.getItem(CHATS_KEY)
    const parsed = raw ? (JSON.parse(raw) as ChatSession[]) : null
    const chats =
      Array.isArray(parsed) && parsed.length > 0
        ? parsed
        : [createChatSession('Tutor Chat 1')]

    const savedActive = localStorage.getItem(ACTIVE_CHAT_KEY)
    const activeChatId =
      savedActive && chats.some((c) => c.id === savedActive)
        ? savedActive
        : chats[0].id

    return { chats, activeChatId }
  } catch {
    const starter = createChatSession('Tutor Chat 1')
    return { chats: [starter], activeChatId: starter.id }
  }
}

export function saveChatState(chats: ChatSession[], activeChatId: string): void {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, 30)))
    localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId)
  } catch {
    // ignore storage quota errors
  }
}
