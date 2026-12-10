import { useEffect, useState } from 'react'

export type DeviceType = 'desktop' | 'ipad' | 'phone'

export function detectDeviceType(): DeviceType {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop'
  }

  const ua = navigator.userAgent || ''
  const platform = navigator.platform || ''
  const maxTouchPoints = navigator.maxTouchPoints || 0
  const hasCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches

  const shortSide = Math.min(window.innerWidth, window.innerHeight)

  // iPadOS Safari identifies as MacIntel with maxTouchPoints > 1
  const isIPadUA =
    /iPad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)
  if (isIPadUA) return 'ipad'

  const isMobileUA = /Android|iPhone|iPod|Mobile/i.test(ua)
  if (isMobileUA || hasCoarsePointer) {
    return shortSide >= 600 ? 'ipad' : 'phone'
  }

  return 'desktop'
}

export function useDeviceType(): DeviceType {
  const [device, setDevice] = useState<DeviceType>(() => detectDeviceType())

  useEffect(() => {
    const update = () => setDevice(detectDeviceType())
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  return device
}

export function safeUUID(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID()
  }
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    c.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 10)}`
}
