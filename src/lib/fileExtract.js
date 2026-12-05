import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { canvasToJpegImage, MAX_TOTAL_IMAGE_BYTES } from './fileToBase64'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export const MIN_EXTRACTED_CHARS = 200
// Scanned PDFs are sent as page images. Instead of a fixed page count, pages
// are limited by size: each field may use half of the total image budget, so
// a scanned JD and a scanned CV still fit in one request together. If the
// pages don't fit at normal quality, they are re-encoded smaller before any
// page is dropped. MAX_SCANNED_PAGES is only a safety ceiling.
export const MAX_SCANNED_PAGES = 10
export const SCANNED_FIELD_BUDGET = Math.floor(MAX_TOTAL_IMAGE_BYTES / 2)
const SCAN_QUALITY_STEPS = [
  { maxDimension: 1600, quality: 0.75 },
  { maxDimension: 1400, quality: 0.65 },
  { maxDimension: 1200, quality: 0.55 },
]

// Below this average characters-per-page, a PDF is treated as scanned
// (image-only, no real text layer) rather than just a short document.
const SCANNED_CHARS_PER_PAGE_THRESHOLD = 20

// `code` is the error_type used in the UI and analytics (problem brief 9.3).
// `raw` keeps the original error for unknown cases.
export class ExtractError extends Error {
  constructor(code, raw) {
    super(code)
    this.name = 'ExtractError'
    this.code = code
    this.raw = raw ? String(raw?.name || raw?.message || raw).slice(0, 120) : ''
  }
}

async function renderPageCanvas(pdfDoc, i) {
  const page = await pdfDoc.getPage(i)
  const viewport = page.getViewport({ scale: 1.5 })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  return canvas
}

// Encodes as many pages as fit in `budget` bytes, trying smaller quality
// steps before giving up pages. Returns the images of the best attempt.
async function renderPdfPagesToImages(pdfDoc, { budget = SCANNED_FIELD_BUDGET, maxPages = MAX_SCANNED_PAGES } = {}) {
  const pageCount = Math.min(pdfDoc.numPages, maxPages)
  const canvases = []
  for (let i = 1; i <= pageCount; i++) canvases.push(await renderPageCanvas(pdfDoc, i))

  let best = []
  for (const step of SCAN_QUALITY_STEPS) {
    const images = []
    let total = 0
    for (let i = 0; i < canvases.length; i++) {
      const img = await canvasToJpegImage(canvases[i], `trang-${i + 1}.jpg`, step)
      if (total + img.data.length > budget) break
      total += img.data.length
      images.push(img)
    }
    if (images.length > best.length) best = images
    if (images.length === canvases.length) break
  }
  return best
}

// Returns { status: 'text', text, pages, chars } or
//         { status: 'image_fallback', images, pages } for scanned PDFs.
// Calls onProgress(done, total) while reading pages.
export async function extractPdfText(file, onProgress) {
  const arrayBuffer = await file.arrayBuffer()

  let pdfDoc
  try {
    pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
  } catch (err) {
    if (err?.name === 'PasswordException') throw new ExtractError('password_protected')
    throw new ExtractError('unknown_read', err)
  }

  const pageCount = pdfDoc.numPages
  let fullText = ''
  try {
    for (let i = 1; i <= pageCount; i++) {
      onProgress?.(i, pageCount)
      const page = await pdfDoc.getPage(i)
      const textContent = await page.getTextContent()
      fullText += textContent.items.map((item) => item.str).join(' ') + '\n\n'
    }
  } catch (err) {
    throw new ExtractError('unknown_read', err)
  }

  const trimmed = fullText.replace(/[ \t]+\n/g, '\n').trim()
  const avgCharsPerPage = pageCount > 0 ? trimmed.length / pageCount : 0

  if (avgCharsPerPage < SCANNED_CHARS_PER_PAGE_THRESHOLD) {
    let images
    try {
      images = await renderPdfPagesToImages(pdfDoc)
    } catch (err) {
      throw new ExtractError('unknown_read', err)
    }
    if (images.length === 0) throw new ExtractError('empty_file')
    return { status: 'image_fallback', images, pages: pageCount }
  }

  return { status: 'text', text: trimmed, pages: pageCount, chars: trimmed.length }
}

export async function extractDocxText(file, onProgress) {
  onProgress?.(1, 1)
  const arrayBuffer = await file.arrayBuffer()

  // Lazy import keeps mammoth out of the first page load.
  const mammoth = (await import('mammoth')).default

  let result
  try {
    result = await mammoth.extractRawText({ arrayBuffer })
  } catch (err) {
    throw new ExtractError('unknown_read', err)
  }

  const trimmed = (result.value || '').trim()
  return { status: 'text', text: trimmed, pages: null, chars: trimmed.length }
}
