import type { ChatSession } from '../types/protocol'
import { safeUUID } from './device'

const CHATS_KEY = 'omniboard_chats_v1'
const ACTIVE_CHAT_KEY = 'omniboard_active_chat_v1'

export function createChatSession(title = 'New Chat'): ChatSession {
  const now = Date.now()
  return {
    id: `chat-${safeUUID().slice(0, 8)}`,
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
  activeChatId: string | null
} {
  try {
    const raw = localStorage.getItem(CHATS_KEY)
    const parsed = raw ? (JSON.parse(raw) as ChatSession[]) : null
    const chats = Array.isArray(parsed)
      ? parsed.filter((c) => c && Array.isArray(c.messages) && c.messages.length > 0)
      : []

    const savedActive = localStorage.getItem(ACTIVE_CHAT_KEY)
    const activeChatId =
      savedActive && chats.some((c) => c.id === savedActive)
        ? savedActive
        : (chats[0]?.id ?? null)

    return { chats, activeChatId }
  } catch {
    return { chats: [], activeChatId: null }
  }
}

export function saveChatState(
  chats: ChatSession[],
  activeChatId: string | null
): void {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, 30)))
    if (activeChatId) {
      localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId)
    } else {
      localStorage.removeItem(ACTIVE_CHAT_KEY)
    }
  } catch {
    // ignore storage quota errors
  }
}
