import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  AssetRecordType,
  createShapeId,
  toRichText,
  type Editor,
  type TLFrameShape,
} from 'tldraw'
import type { PaperStyle } from '../types/protocol'
import { focusBounds } from './drawEngine'
import {
  PAPER_PAGE_H,
  PAPER_PAGE_W,
  ensurePaperPages,
  getPaperFrames,
  runPaperSystemMutation,
} from './paperMode'

const MAX_IMPORT_PAGES = 15

export interface ImportedPageItem {
  dataUrl?: string
  width: number
  height: number
  text?: string
}

export interface ImportedStudyPayload {
  title: string
  sourceType: 'pdf' | 'image' | 'text'
  paperStyle: PaperStyle
  pages: ImportedPageItem[]
  totalOriginalPages?: number
  truncated?: boolean
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read file'))
    reader.readAsDataURL(file)
  })
}

function measureImage(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () =>
      resolve({
        w: Math.max(1, img.naturalWidth || 800),
        h: Math.max(1, img.naturalHeight || 600),
      })
    img.onerror = () => reject(new Error('Invalid image file'))
    img.src = src
  })
}

function splitTextIntoPages(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim()
  if (!normalized) return ['(Empty text file)']

  const maxChars = 2400
  const maxLines = 36
  const paragraphs = normalized.split('\n')
  const pages: string[] = []
  let current: string[] = []
  let charCount = 0

  for (const line of paragraphs) {
    if (
      current.length >= maxLines ||
      (charCount > 0 && charCount + line.length + 1 > maxChars)
    ) {
      pages.push(current.join('\n'))
      current = []
      charCount = 0
      if (pages.length >= MAX_IMPORT_PAGES) break
    }
    current.push(line)
    charCount += line.length + 1
  }

  if (current.length > 0 && pages.length < MAX_IMPORT_PAGES) {
    pages.push(current.join('\n'))
  }

  return pages.length > 0 ? pages : ['(Empty text file)']
}

export async function parseStudyFile(
  file: File,
  onProgress?: (label: string) => void
): Promise<ImportedStudyPayload> {
  const lowerName = file.name.toLowerCase()
  const baseTitle = file.name.replace(/\.[^/.]+$/, '').trim() || 'Study Material'

  if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
    onProgress?.('Opening PDF...')
    const pdfjsLib = await import('pdfjs-dist')
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl
    const buffer = await file.arrayBuffer()
    const loadingTask = pdfjsLib.getDocument({ data: buffer })
    const pdf = await loadingTask.promise
    const totalPages = pdf.numPages
    const pageCount = Math.min(totalPages, MAX_IMPORT_PAGES)
    const pages: ImportedPageItem[] = []

    for (let i = 1; i <= pageCount; i++) {
      onProgress?.(`Rendering PDF page ${i}/${pageCount}...`)
      const page = await pdf.getPage(i)
      const baseViewport = page.getViewport({ scale: 1 })
      const scale = Math.min(
        2,
        Math.max(0.75, 1100 / Math.max(baseViewport.width, baseViewport.height))
      )
      const viewport = page.getViewport({ scale })

      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        throw new Error('Could not initialize canvas for PDF rendering')
      }

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      }).promise

      let extractedText = ''
      try {
        const textContent = await page.getTextContent()
        extractedText = textContent.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .trim()
      } catch {
        // Optional text extraction; canvas render still succeeds
      }

      pages.push({
        dataUrl: canvas.toDataURL('image/jpeg', 0.85),
        width: canvas.width,
        height: canvas.height,
        text: extractedText || undefined,
      })
    }

    return {
      title: baseTitle,
      sourceType: 'pdf',
      paperStyle: 'blank',
      pages,
      totalOriginalPages: totalPages,
      truncated: totalPages > MAX_IMPORT_PAGES,
    }
  }

  if (file.type.startsWith('image/')) {
    onProgress?.('Loading image...')
    const dataUrl = await readFileAsDataUrl(file)
    const nat = await measureImage(dataUrl)
    return {
      title: baseTitle,
      sourceType: 'image',
      paperStyle: 'blank',
      pages: [{ dataUrl, width: nat.w, height: nat.h }],
    }
  }

  if (
    file.type.startsWith('text/') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md')
  ) {
    onProgress?.('Reading notes...')
    const text = await file.text()
    const chunks = splitTextIntoPages(text)
    return {
      title: baseTitle,
      sourceType: 'text',
      paperStyle: 'ruled',
      pages: chunks.map((chunk) => ({
        width: PAPER_PAGE_W,
        height: PAPER_PAGE_H,
        text: chunk,
      })),
    }
  }

  throw new Error(
    'Unsupported file format. Please choose a PDF, image, .txt, or .md file.'
  )
}

function populateImportedPagesIntoFrames(
  editor: Editor,
  payload: ImportedStudyPayload,
  targetFrames: TLFrameShape[],
  startPageOffset: number
): void {
  runPaperSystemMutation(editor, () => {
    for (let i = 0; i < payload.pages.length; i++) {
      const page = payload.pages[i]
      const frame = targetFrames[i]
      if (!frame) continue
      const pageNumber = startPageOffset + i + 1

      if (page.dataUrl) {
        const assetId = AssetRecordType.createId()
        const isPng = page.dataUrl.startsWith('data:image/png')
        editor.createAssets([
          {
            id: assetId,
            type: 'image',
            typeName: 'asset',
            props: {
              name: `${payload.title}-page-${pageNumber}`,
              src: page.dataUrl,
              w: page.width,
              h: page.height,
              mimeType: isPng ? 'image/png' : 'image/jpeg',
              isAnimated: false,
            },
            meta: {},
          },
        ])

        const pad = 12
        const fitScale = Math.min(
          (PAPER_PAGE_W - pad * 2) / page.width,
          (PAPER_PAGE_H - pad * 2) / page.height
        )
        const w = Math.max(10, Math.round(page.width * fitScale))
        const h = Math.max(10, Math.round(page.height * fitScale))
        const x = Math.round((PAPER_PAGE_W - w) / 2)
        const y = Math.round((PAPER_PAGE_H - h) / 2)

        const shapeId = createShapeId()
        editor.createShape({
          id: shapeId,
          type: 'image',
          parentId: frame.id,
          x,
          y,
          isLocked: true,
          meta: {
            isImportedPage: true,
            pageNumber,
          },
          props: {
            assetId,
            w,
            h,
          },
        })
        editor.sendToBack([shapeId])
      } else if (page.text) {
        const shapeId = createShapeId()
        editor.createShape({
          id: shapeId,
          type: 'text',
          parentId: frame.id,
          x: 88,
          y: 56,
          isLocked: true,
          meta: {
            isImportedPage: true,
            pageNumber,
          },
          props: {
            richText: toRichText(page.text),
            color: 'black',
            size: 's',
            font: 'sans',
            autoSize: false,
            w: PAPER_PAGE_W - 120,
            textAlign: 'start',
          },
        })
      }
    }
  })
}

export function applyImportedStudyPayload(
  editor: Editor,
  payload: ImportedStudyPayload
): void {
  const count = Math.max(1, payload.pages.length)
  ensurePaperPages(editor, count, payload.paperStyle, false)
  const frames = getPaperFrames(editor)
  populateImportedPagesIntoFrames(editor, payload, frames, 0)

  focusBounds(
    editor,
    { x: 0, y: 0, w: PAPER_PAGE_W, h: Math.min(PAPER_PAGE_H, 740) },
    300
  )
}

export function appendImportedStudyPayload(
  editor: Editor,
  payload: ImportedStudyPayload
): number {
  const existingFrames = getPaperFrames(editor)
  const startIdx = existingFrames.length
  const totalCount = startIdx + Math.max(1, payload.pages.length)

  ensurePaperPages(editor, totalCount, payload.paperStyle, false)
  const allFrames = getPaperFrames(editor)
  const addedFrames = allFrames.slice(startIdx)
  populateImportedPagesIntoFrames(editor, payload, addedFrames, startIdx)

  const firstNewFrame = addedFrames[0] || allFrames[startIdx]
  if (firstNewFrame) {
    focusBounds(
      editor,
      {
        x: 0,
        y: firstNewFrame.y,
        w: PAPER_PAGE_W,
        h: Math.min(PAPER_PAGE_H, 740),
      },
      380
    )
  }

  return allFrames.length
}
