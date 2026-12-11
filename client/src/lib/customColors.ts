import {
  DefaultColorStyle,
  DefaultColorThemePalette,
  geoShapeProps,
  type StyleProp,
  type TLDefaultColorStyle,
  type TLDefaultColorTheme,
  type TLDefaultColorThemeColor,
} from 'tldraw'

export const CUSTOM_COLORS_STORAGE_KEY = 'omniboard_custom_colors_v1'
export const PALETTE_STORAGE_KEY = 'omniboard_color_palette_v2'

export interface PaletteSwatch {
  id: string
  hex: string | null
}

const STYLE_PANEL_DEFAULT_KEYS: TLDefaultColorStyle[] = [
  'black',
  'grey',
  'light-violet',
  'violet',
  'blue',
  'light-blue',
  'yellow',
  'orange',
  'green',
  'light-green',
  'light-red',
  'red',
]

export const DEFAULT_PALETTE_SWATCHES: PaletteSwatch[] =
  STYLE_PANEL_DEFAULT_KEYS.map((id) => ({ id, hex: null }))

const BUILTIN_COLOR_KEYS: TLDefaultColorStyle[] = [
  ...STYLE_PANEL_DEFAULT_KEYS,
  'white',
]

const CUSTOM_COLOR_ID_RE = /^custom-([0-9a-f]{6})$/

let initialized = false
let currentIsPaperMode = false
let lastSyncedIsPaperMode: boolean | null = null
let originalLightPalette: TLDefaultColorTheme | null = null
let originalDarkPalette: TLDefaultColorTheme | null = null
const registeredCustomHexes = new Set<string>()

export function normalizeHex(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(cleaned)) {
    return `#${cleaned}`
  }
  if (/^[0-9a-f]{3}$/.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`
  }
  return null
}

export function hexToCustomColorId(hex: string): string {
  const norm = normalizeHex(hex) || '#000000'
  return `custom-${norm.slice(1)}`
}

export function customColorIdToHex(id: string): string | null {
  const m = CUSTOM_COLOR_ID_RE.exec(id)
  return m ? `#${m[1]}` : null
}

function parseHexRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) || '#000000'
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ]
}

function toHexRgb(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA)
  const [r2, g2, b2] = parseHexRgb(hexB)
  const t = Math.min(1, Math.max(0, ratioB))
  return toHexRgb(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t)
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function buildThemeColorEntry(
  hex: string,
  useDarkSurface: boolean
): TLDefaultColorThemeColor {
  const lum = relativeLuminance(hex)
  const noteText = lum > 0.42 ? '#000000' : '#ffffff'
  if (useDarkSurface) {
    return {
      solid: hex,
      fill: hex,
      semi: mixHex(hex, '#18181b', 0.72),
      pattern: mixHex(hex, '#27272a', 0.35),
      frame: {
        headingStroke: mixHex(hex, '#a1a1aa', 0.25),
        headingFill: mixHex(hex, '#18181b', 0.78),
        stroke: mixHex(hex, '#a1a1aa', 0.25),
        fill: mixHex(hex, '#09090b', 0.85),
        text: '#f8fafc',
      },
      note: {
        fill: mixHex(hex, '#18181b', 0.28),
        text: relativeLuminance(mixHex(hex, '#18181b', 0.28)) > 0.42 ? '#000000' : '#f8fafc',
      },
      highlight: {
        srgb: mixHex(hex, '#ffffff', 0.12),
        p3: mixHex(hex, '#ffffff', 0.12),
      },
    }
  }

  return {
    solid: hex,
    fill: hex,
    semi: mixHex(hex, '#ffffff', 0.8),
    pattern: mixHex(hex, '#ffffff', 0.28),
    frame: {
      headingStroke: hex,
      headingFill: mixHex(hex, '#ffffff', 0.92),
      stroke: hex,
      fill: mixHex(hex, '#ffffff', 0.94),
      text: '#000000',
    },
    note: {
      fill: mixHex(hex, '#ffffff', 0.38),
      text: noteText,
    },
    highlight: {
      srgb: mixHex(hex, '#ffffff', 0.25),
      p3: mixHex(hex, '#ffffff', 0.25),
    },
  }
}

export function loadCustomColors(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_COLORS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: string[] = []
    for (const item of parsed) {
      if (typeof item !== 'string') continue
      const norm = normalizeHex(item)
      if (norm && !seen.has(norm)) {
        seen.add(norm)
        result.push(norm)
      }
    }
    return result
  } catch {
    return []
  }
}

export function saveCustomColors(colors: string[]): void {
  try {
    localStorage.setItem(CUSTOM_COLORS_STORAGE_KEY, JSON.stringify(colors))
  } catch {
    // ignore storage quota errors
  }
}

export function registerCustomColorInPalette(colorId: string, hex: string): void {
  const norm = normalizeHex(hex)
  if (!norm) return
  registeredCustomHexes.add(norm)

  const lightPalette = DefaultColorThemePalette.lightMode as unknown as Record<
    string,
    TLDefaultColorThemeColor
  >
  const darkPalette = DefaultColorThemePalette.darkMode as unknown as Record<
    string,
    TLDefaultColorThemeColor
  >
  lightPalette[colorId] = buildThemeColorEntry(norm, false)
  darkPalette[colorId] = buildThemeColorEntry(norm, !currentIsPaperMode)
}

function patchColorStyleValidator(
  styleProp: StyleProp<TLDefaultColorStyle>
): void {
  const validator = styleProp.type as unknown as {
    validationFn: (value: unknown) => unknown
    validateUsingKnownGoodVersionFn?: (prev: unknown, next: unknown) => unknown
  }
  const baseValidate = validator.validationFn.bind(validator)

  const validateColor = (value: unknown) => {
    if (typeof value === 'string') {
      const customHex = customColorIdToHex(value)
      if (customHex) {
        registerCustomColorInPalette(value, customHex)
        return value
      }
    }
    return baseValidate(value)
  }

  validator.validationFn = validateColor
  validator.validateUsingKnownGoodVersionFn = (_prev: unknown, next: unknown) =>
    validateColor(next)
}

function clonePalette(palette: TLDefaultColorTheme): TLDefaultColorTheme {
  return JSON.parse(JSON.stringify(palette)) as TLDefaultColorTheme
}

export function initCustomColorSystem(): void {
  if (initialized) return
  initialized = true

  originalLightPalette = clonePalette(DefaultColorThemePalette.lightMode)
  originalDarkPalette = clonePalette(DefaultColorThemePalette.darkMode)

  patchColorStyleValidator(DefaultColorStyle)
  const labelColorStyle = geoShapeProps.labelColor as
    | StyleProp<TLDefaultColorStyle>
    | undefined
  if (labelColorStyle) {
    patchColorStyleValidator(labelColorStyle)
  }

  for (const hex of loadCustomColors()) {
    registerCustomColorInPalette(hexToCustomColorId(hex), hex)
  }
  for (const swatch of loadColorPalette()) {
    if (swatch.hex) {
      registerCustomColorInPalette(swatch.id, swatch.hex)
    }
  }
}

export function loadColorPalette(): PaletteSwatch[] {
  const builtinSet = new Set<string>(BUILTIN_COLOR_KEYS)
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const seen = new Set<string>()
        const result: PaletteSwatch[] = []
        for (const entry of parsed) {
          if (!entry || typeof entry !== 'object') continue
          const rec = entry as { id?: unknown; hex?: unknown }
          if (typeof rec.id !== 'string') continue
          if (builtinSet.has(rec.id) && rec.hex === null) {
            if (!seen.has(rec.id)) {
              seen.add(rec.id)
              result.push({ id: rec.id, hex: null })
            }
          } else if (typeof rec.hex === 'string') {
            const norm = normalizeHex(rec.hex)
            if (norm) {
              const cid = hexToCustomColorId(norm)
              if (!seen.has(cid)) {
                seen.add(cid)
                result.push({ id: cid, hex: norm })
              }
            }
          }
        }
        if (result.length > 0) return result
      }
    }
  } catch {
    // ignore storage read errors
  }

  // Migrate legacy v1 custom colors on top of default palette
  const base = DEFAULT_PALETTE_SWATCHES.map((s) => ({ ...s }))
  for (const hex of loadCustomColors()) {
    const cid = hexToCustomColorId(hex)
    if (!base.some((s) => s.id === cid)) {
      base.push({ id: cid, hex })
    }
  }
  return base
}

export function saveColorPalette(swatches: PaletteSwatch[]): void {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(swatches))
  } catch {
    // ignore storage quota errors
  }
}

export function resetColorPalette(): PaletteSwatch[] {
  const fresh = DEFAULT_PALETTE_SWATCHES.map((s) => ({ ...s }))
  saveColorPalette(fresh)
  return fresh
}

export function resolveSwatchHex(
  swatch: PaletteSwatch,
  isDarkMode: boolean
): string {
  if (swatch.hex) return swatch.hex
  const palette = DefaultColorThemePalette[
    isDarkMode ? 'darkMode' : 'lightMode'
  ] as unknown as Record<string, TLDefaultColorThemeColor | undefined>
  return palette[swatch.id]?.solid || palette.black?.solid || '#1d1d1d'
}

export function syncTldrawColorPalette(isPaperMode: boolean): void {
  initCustomColorSystem()
  if (lastSyncedIsPaperMode === isPaperMode) return
  lastSyncedIsPaperMode = isPaperMode
  currentIsPaperMode = isPaperMode

  if (!originalLightPalette || !originalDarkPalette) return

  const darkPalette = DefaultColorThemePalette.darkMode
  const sourcePalette = isPaperMode ? originalLightPalette : originalDarkPalette

  // Keep Paper ink & shapes true-to-paper (e.g. black stays black) even in dark UI mode
  darkPalette.text = sourcePalette.text
  darkPalette.solid = sourcePalette.solid
  darkPalette.background = isPaperMode ? '#0b1120' : originalDarkPalette.background

  const sourceSnapshot = clonePalette(sourcePalette)
  for (const key of BUILTIN_COLOR_KEYS) {
    darkPalette[key] = sourceSnapshot[key]
  }

  // Re-register all custom colors so both light and dark themes match current mode
  for (const hex of registeredCustomHexes) {
    registerCustomColorInPalette(hexToCustomColorId(hex), hex)
  }
}
