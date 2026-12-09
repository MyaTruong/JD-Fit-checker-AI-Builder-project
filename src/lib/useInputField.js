import { useCallback, useRef, useState } from 'react'
import { track } from './analytics'
import { detectFileType, extensionOf, fileTypeLabel, isImageKind, MAX_FILE_BYTES } from './detectFile'
import { ExtractError, extractDocxText, extractPdfText, MIN_EXTRACTED_CHARS } from './fileExtract'
import { compressImageToBase64 } from './fileToBase64'

// One input field (JD or CV) under direction B: a single box that takes
// pasted text, one PDF/DOCX file, or a set of images. One source at a time:
// new content replaces old content, with Undo (toast, 5s).
//
// source: 'empty' | 'paste' | 'file' | 'image'

export const EMPTY_FIELD = {
  source: 'empty',
  text: '',
  images: [],
  file: null, // { name, kind, size, pages, chars }
  reading: null, // { name, done, total }
  error: null, // { type, data }
  scanned: false,
  previewOpen: false,
  showImages: true,
}

function hasContent(state) {
  return state.source !== 'empty'
}

const sizeKb = (bytes) => Math.round((bytes || 0) / 1024)

export function imageBytes(state) {
  // base64 length ≈ bytes on the wire, which is what the 3.5MB limit is about.
  return state.images.reduce((sum, img) => sum + (img.data?.length || 0), 0)
}

export function useInputField(field, { showToast }) {
  const [state, setStateRaw] = useState(EMPTY_FIELD)
  const stateRef = useRef(state)
  const setState = useCallback((updater) => {
    setStateRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      stateRef.current = next
      return next
    })
  }, [])

  const lastActionRef = useRef(null)
  const runIdRef = useRef(0)

  // Snapshot the current content, replace it, and offer Undo.
  const replaceWithUndo = useCallback(
    (next, { context, message, toSource }) => {
      const prev = stateRef.current
      const prevHadContent = hasContent(prev)
      setState(next)
      if (prevHadContent) {
        if (context === 'replace') {
          track('input_replaced', { field, from_source: prev.source, to_source: toSource })
        }
        showToast({
          message,
          onUndo: () => {
            track('undo_clicked', { field, context })
            runIdRef.current++ // cancel any read still running for the new content
            setState(prev)
          },
        })
      } else if (toSource && toSource !== 'empty') {
        track('input_added', { field, source: toSource, file_type: next.file?.kind ? fileTypeLabel(next.file.kind) : undefined })
      }
    },
    [field, setState, showToast]
  )

  // ---------- documents (PDF / DOCX / unsupported) ----------

  const processDocument = useCallback(
    async (file, detected) => {
      const runId = ++runIdRef.current
      const fileType = fileTypeLabel(detected.kind)
      track('upload_started', { field, file_type: fileType, size_kb: sizeKb(file.size) })

      const base = { ...EMPTY_FIELD, source: 'file', file: { name: file.name, kind: detected.kind, size: file.size } }

      // F15: a 0-byte file has no signature to sniff, so it must not fall
      // through to "unsupported format".
      if (file.size === 0) {
        track('extract_failed', { field, file_type: extensionOf(file).replace('.', '') || 'other', reason: 'empty_file' })
        replaceWithUndo(
          { ...base, error: { type: 'empty_file', data: {} } },
          { context: 'replace', message: 'Đã thay nội dung cũ', toSource: 'file' }
        )
        return
      }
      if (detected.kind === 'other') {
        const ext = detected.realExt || extensionOf(file)
        track('extract_failed', { field, file_type: ext.replace('.', '') || 'other', reason: 'unsupported_format' })
        replaceWithUndo(
          { ...base, error: { type: 'unsupported_format', data: { ext } } },
          { context: 'replace', message: 'Đã thay nội dung cũ', toSource: 'file' }
        )
        return
      }
      if (file.size > MAX_FILE_BYTES) {
        track('extract_failed', { field, file_type: fileType, reason: 'file_too_large' })
        replaceWithUndo(
          { ...base, error: { type: 'file_too_large', data: { size: file.size } } },
          { context: 'replace', message: 'Đã thay nội dung cũ', toSource: 'file' }
        )
        return
      }

      replaceWithUndo(
        { ...base, reading: { name: file.name, done: 0, total: 0 } },
        { context: 'replace', message: 'Đã thay nội dung cũ', toSource: 'file' }
      )

      const onProgress = (done, total) => {
        if (runIdRef.current !== runId) return
        setState((s) => (s.reading ? { ...s, reading: { ...s.reading, done, total } } : s))
      }

      try {
        const result = detected.kind === 'pdf' ? await extractPdfText(file, onProgress) : await extractDocxText(file, onProgress)
        if (runIdRef.current !== runId) return

        if (result.status === 'image_fallback') {
          track('extract_success', { field, file_type: fileType, pages: result.pages, chars: 0 })
          const images = result.images.map((img) => ({ ...img, bytes: img.data.length }))
          setState((s) => ({
            ...s,
            source: 'image',
            reading: null,
            images,
            scanned: true,
            showImages: false,
            file: { ...s.file, pages: result.pages },
            error: { type: 'scanned_pdf', data: { count: images.length, pages: result.pages } },
          }))
          return
        }

        if (result.chars === 0) {
          track('extract_failed', { field, file_type: fileType, reason: 'empty_file' })
          setState((s) => ({ ...s, reading: null, error: { type: 'empty_file', data: {} } }))
          return
        }

        track('extract_success', { field, file_type: fileType, pages: result.pages, chars: result.chars })
        setState((s) => ({
          ...s,
          reading: null,
          text: result.text,
          file: { ...s.file, pages: result.pages, chars: result.chars },
          error: result.chars < MIN_EXTRACTED_CHARS ? { type: 'too_short', data: { chars: result.chars } } : null,
        }))
      } catch (err) {
        if (runIdRef.current !== runId) return
        const code = err instanceof ExtractError ? err.code : 'unknown_read'
        const raw = err instanceof ExtractError ? err.raw : String(err?.name || err?.message || err).slice(0, 120)
        track('extract_failed', {
          field,
          file_type: fileType,
          reason: code === 'unknown_read' ? 'unknown' : code,
          raw_code: code === 'unknown_read' ? raw || 'unknown' : undefined,
        })
        setState((s) => ({ ...s, reading: null, error: { type: code, data: { raw } } }))
      }
    },
    [field, replaceWithUndo, setState]
  )

  // ---------- images ----------

  const processImages = useCallback(
    async (files, { append }) => {
      const runId = ++runIdRef.current
      const prev = stateRef.current
      const keep = append && prev.source === 'image' && !prev.scanned ? prev.images : []

      for (const f of files) {
        track('upload_started', { field, file_type: f.detected.kind, size_kb: sizeKb(f.file.size) })
      }

      const label = files.length === 1 ? files[0].file.name : `${files.length} ảnh`
      const readingState = {
        ...EMPTY_FIELD,
        source: 'image',
        images: keep,
        reading: { name: label, done: 0, total: files.length },
      }
      if (keep.length) setState(readingState)
      else replaceWithUndo(readingState, { context: 'replace', message: 'Đã thay nội dung cũ', toSource: 'image' })

      const added = []
      let failure = null
      for (let i = 0; i < files.length; i++) {
        const { file, detected } = files[i]
        try {
          const img = await compressImageToBase64(file)
          added.push({ ...img, fileName: file.name, bytes: img.data.length })
        } catch (err) {
          failure = { kind: detected.kind, size: file.size, raw: String(err?.message || err).slice(0, 120) }
        }
        if (runIdRef.current !== runId) return
        setState((s) => (s.reading ? { ...s, reading: { ...s.reading, done: i + 1 } } : s))
      }
      if (runIdRef.current !== runId) return

      if (failure) {
        track('extract_failed', {
          field,
          file_type: failure.kind,
          reason: 'unknown',
          raw_code: failure.raw || 'unknown',
          size_kb: sizeKb(failure.size),
        })
      }

      const images = [...keep, ...added]
      setState((s) => ({
        ...s,
        source: images.length ? 'image' : failure ? 'image' : 'empty',
        reading: null,
        images,
        error: failure ? { type: 'unknown_image', data: { raw: failure.raw } } : null,
      }))
    },
    [field, replaceWithUndo, setState]
  )

  // ---------- entry point for drop / pick / paste ----------

  const handleFiles = useCallback(
    async (fileList, { mode = 'auto' } = {}) => {
      const files = Array.from(fileList || [])
      if (files.length === 0) return
      const detected = await Promise.all(files.map(async (file) => ({ file, detected: await detectFileType(file) })))
      const images = detected.filter((d) => isImageKind(d.detected.kind))
      const docs = detected.filter((d) => !isImageKind(d.detected.kind))

      if (mode === 'replace_images' || mode === 'append_images') {
        if (images.length) return processImages(images, { append: mode === 'append_images' })
        if (docs.length) return processDocument(docs[0].file, docs[0].detected)
        return
      }
      // Auto: one document wins over images (one source per field).
      if (docs.length) return processDocument(docs[0].file, docs[0].detected)
      return processImages(images, { append: true })
    },
    [processDocument, processImages]
  )

  // ---------- text ----------

  const setPastedText = useCallback(
    (text) => {
      const prev = stateRef.current
      if (prev.source === 'empty' && text.trim()) {
        track('input_added', { field, source: 'paste' })
        setState({ ...EMPTY_FIELD, source: 'paste', text })
        return
      }
      if (prev.source === 'paste' && !text) {
        setState(EMPTY_FIELD)
        return
      }
      setState((s) => ({ ...s, source: s.source === 'empty' ? (text ? 'paste' : 'empty') : s.source, text }))
    },
    [field, setState]
  )

  // Editing the text that was read from a file.
  const setExtractedText = useCallback(
    (text) => {
      setState((s) => {
        let error = s.error
        if (error?.type === 'too_short' && text.trim().length >= MIN_EXTRACTED_CHARS) {
          lastActionRef.current = lastActionRef.current || 'add_content'
          error = null
        } else if (error?.type === 'too_short') {
          error = { ...error, data: { chars: text.trim().length } }
        }
        return { ...s, text, error, file: s.file ? { ...s.file, chars: text.length } : s.file }
      })
    },
    [setState]
  )

  // ---------- removals ----------

  const clearToPaste = useCallback(() => {
    const prev = stateRef.current
    runIdRef.current++
    if (prev.source === 'file' || prev.source === 'image') {
      replaceWithUndo(EMPTY_FIELD, { context: 'remove_file', message: prev.source === 'image' ? 'Đã xoá ảnh' : 'Đã xoá file' })
    } else {
      setState(EMPTY_FIELD)
    }
  }, [replaceWithUndo, setState])

  const removeFile = clearToPaste

  const removeImage = useCallback(
    (idx) => {
      setState((s) => {
        const images = s.images.filter((_, i) => i !== idx)
        const total = images.reduce((sum, img) => sum + (img.data?.length || 0), 0)
        track('image_removed', { field, images_left: images.length, total_kb_after: sizeKb(total) })
        if (!images.length) return EMPTY_FIELD
        return { ...s, images }
      })
    },
    [field, setState]
  )

  const moveImage = useCallback(
    (from, to) => {
      if (from === to) return
      setState((s) => {
        const images = [...s.images]
        const [item] = images.splice(from, 1)
        images.splice(to, 0, item)
        track('image_reordered', { field, images_count: images.length })
        return { ...s, images }
      })
    },
    [field, setState]
  )

  const setUi = useCallback((patch) => setState((s) => ({ ...s, ...patch })), [setState])

  const clearError = useCallback(() => setState((s) => ({ ...s, error: null })), [setState])

  return {
    state,
    handleFiles,
    setPastedText,
    setExtractedText,
    clearToPaste,
    removeFile,
    removeImage,
    moveImage,
    setUi,
    clearError,
    lastActionRef,
  }
}

// What the analyze API needs from one field.
export function fieldPayload(state) {
  if (state.source === 'image') return { mode: 'image', text: '', images: state.images }
  return { mode: 'text', text: state.text, images: [] }
}

export function fieldReady(state, blockingError) {
  if (state.reading || blockingError) return false
  if (state.source === 'image') return state.images.length > 0
  if (state.source === 'paste' || state.source === 'file') return state.text.trim().length > 0
  return false
}
