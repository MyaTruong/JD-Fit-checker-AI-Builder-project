import { useEffect, useRef, useState } from 'react'
import { track } from '../lib/analytics'
import { ACCEPT_ALL, ACCEPT_IMAGES } from '../lib/detectFile'
import { ERRORS } from '../lib/errorCatalog'
import { MAX_TOTAL_IMAGE_BYTES } from '../lib/fileToBase64'
import InlineMessage from './InlineMessage'

const fmtMb = (bytes) => (bytes / 1024 / 1024).toFixed(1)
const fmtKb = (bytes) => (bytes >= 1024 * 1024 ? `${fmtMb(bytes)} MB` : bytes === 0 ? "0 KB" : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function FileIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  )
}

function ClipIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.5 12.5 21a5 5 0 0 1-7-7L14 5.5a3.3 3.3 0 0 1 4.7 4.7L10.2 18.7a1.7 1.7 0 0 1-2.4-2.4L15.5 8.6" />
    </svg>
  )
}

function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 15V3M7 8l5-5 5 5" />
      <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  )
}

// Fires error_shown / error_resolved as the visible message changes.
function useErrorTracking(field, error, lastActionRef) {
  const shownRef = useRef(null) // { type, at }
  const type = error?.type || null
  const raw = error?.data?.raw
  useEffect(() => {
    const shown = shownRef.current
    if (shown?.type === type) return
    if (shown) {
      track('error_resolved', {
        field,
        error_type: shown.type,
        resolved_by: lastActionRef.current || 'other',
        time_to_resolve_ms: Date.now() - shown.at,
      })
    }
    lastActionRef.current = null
    if (type) {
      const def = ERRORS[type]
      track('error_shown', {
        field,
        error_type: type,
        stage: def?.stage || 'read',
        kind: def?.kind,
        raw_code: type.startsWith('unknown_') ? raw || 'unknown' : undefined,
      })
      shownRef.current = { type, at: Date.now() }
    } else {
      shownRef.current = null
    }
  }, [field, type, raw, lastActionRef])
}

function InputPanel({ field, title, placeholder, input, sizeError, totalImageBytes, otherFieldHasImages }) {
  const { state } = input
  const [dragOver, setDragOver] = useState(false)
  const [dragIndex, setDragIndex] = useState(null)
  const anyPickerRef = useRef(null)
  const imagePickerRef = useRef(null)
  const imagePickModeRef = useRef('append_images')
  const textareaRef = useRef(null)
  const previewRef = useRef(null)
  const editStartRef = useRef(null)
  const dragDepth = useRef(0)

  const error = state.error || sizeError
  useErrorTracking(field, error, input.lastActionRef)

  // ---------- pickers ----------
  function openAnyPicker() {
    anyPickerRef.current?.click()
  }
  function openImagePicker(mode) {
    imagePickModeRef.current = mode
    imagePickerRef.current?.click()
  }

  // ---------- actions from InlineMessage ----------
  function handleAction(action, placement) {
    track('error_action_clicked', { field, error_type: error?.type, action, placement })
    input.lastActionRef.current = action
    switch (action) {
      case 'paste_text':
        input.clearToPaste()
        setTimeout(() => textareaRef.current?.focus(), 0)
        break
      case 'replace_file':
        openAnyPicker()
        break
      case 'capture_pages':
      case 'replace_images':
        openImagePicker('replace_images')
        break
      case 'add_content':
        input.setUi({ previewOpen: true })
        setTimeout(() => {
          const el = previewRef.current
          if (el) {
            el.focus()
            el.setSelectionRange(el.value.length, el.value.length)
          }
        }, 0)
        break
      case 'view_images':
        input.setUi({ showImages: !state.showImages })
        break
      default:
        break
    }
  }

  // ---------- drag & drop on the whole panel ----------
  function onDragEnter(e) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    dragDepth.current += 1
    setDragOver(true)
  }
  function onDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragOver(false)
  }
  function onDragOver(e) {
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
  }
  function onDrop(e) {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    dragDepth.current = 0
    setDragOver(false)
    input.handleFiles(e.dataTransfer.files, { mode: 'auto' })
  }

  function onPaste(e) {
    const files = e.clipboardData?.files
    if (files && files.length) {
      e.preventDefault()
      input.handleFiles(files, { mode: 'auto' })
    }
  }

  // ---------- image reorder (drag thumbnails) ----------
  function onThumbDragStart(idx) {
    setDragIndex(idx)
  }
  function onThumbDrop(e, idx) {
    e.preventDefault()
    e.stopPropagation()
    if (dragIndex !== null) input.moveImage(dragIndex, idx)
    setDragIndex(null)
  }

  const heaviestIdx =
    sizeError && state.images.length > 1
      ? state.images.reduce((best, img, i, arr) => (img.bytes > arr[best].bytes ? i : best), 0)
      : -1

  const charCount = state.text.length
  const isFile = state.source === 'file' || (state.source === 'image' && state.scanned)
  const showTextarea = state.source === 'empty' || state.source === 'paste'

  return (
    <section
      className={`panel input-panel ${dragOver ? 'input-panel-drag' : ''}`}
      aria-label={title}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className="panel-header">
        <h2>{title}</h2>
        <span className={`status-pill status-${state.reading ? 'busy' : state.source === 'empty' ? 'empty' : error && ERRORS[error.type]?.kind !== 'info' ? 'error' : 'ok'}`}>
          {state.reading ? 'Đang đọc' : state.source === 'empty' ? 'Còn trống' : error && ERRORS[error.type]?.kind !== 'info' ? 'Cần sửa' : 'Đã có'}
        </span>
      </div>

      <input
        ref={anyPickerRef}
        type="file"
        accept={ACCEPT_ALL}
        multiple
        className="file-input-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          input.handleFiles(e.target.files, { mode: 'auto' })
          e.target.value = ''
        }}
      />
      <input
        ref={imagePickerRef}
        type="file"
        accept={ACCEPT_IMAGES}
        multiple
        className="file-input-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          input.handleFiles(e.target.files, { mode: imagePickModeRef.current })
          e.target.value = ''
        }}
      />

      {dragOver && (
        <div className="drop-overlay" aria-hidden="true">
          <UploadIcon />
          <p className="drop-overlay-title">Thả file vào đây</p>
          <p className="drop-overlay-hint">PDF, DOCX, JPG, PNG, HEIC</p>
        </div>
      )}

      {showTextarea && (
        <div className="unified-box">
          <label htmlFor={`${field}-text`} className="visually-hidden">
            {title}
          </label>
          <textarea
            id={`${field}-text`}
            ref={textareaRef}
            className="unified-textarea"
            rows={8}
            placeholder={placeholder}
            value={state.text}
            onChange={(e) => input.setPastedText(e.target.value)}
            onPaste={onPaste}
          />
          <div className="unified-footer">
            <p className="unified-hint">
              {charCount > 0 ? `${charCount.toLocaleString('vi-VN')} ký tự` : 'PDF, DOCX, JPG, PNG, HEIC · tối đa 10MB'}
            </p>
            <button type="button" className="button-secondary button-small" onClick={openAnyPicker}>
              <ClipIcon />
              Chọn file
            </button>
          </div>
        </div>
      )}

      {state.reading && (
        <div className="file-chip file-chip-reading" aria-live="polite">
          <div className="file-chip-row">
            <span className="spinner" aria-hidden="true" />
            <div className="file-chip-text">
              <p className="file-chip-name">{state.reading.name}</p>
              <p className="file-chip-meta">
                {state.reading.total > 1
                  ? `Đang đọc ${state.source === 'image' ? 'ảnh' : 'trang'} ${Math.max(1, state.reading.done)}/${state.reading.total}…`
                  : 'Đang đọc…'}
              </p>
            </div>
          </div>
          <div className="progress">
            <div
              className="progress-bar"
              style={{ width: `${state.reading.total ? Math.max(8, (state.reading.done / state.reading.total) * 100) : 30}%` }}
            />
          </div>
          <p className="file-chip-note">Nút Phân tích tạm khoá cho tới khi đọc xong.</p>
        </div>
      )}

      {!state.reading && isFile && state.file && (
        <div className={`file-chip ${state.error && ERRORS[state.error.type]?.kind === 'error' ? 'file-chip-error' : ''}`}>
          <div className="file-chip-row">
            <span className="file-chip-icon">
              <FileIcon />
            </span>
            <div className="file-chip-text">
              <p className="file-chip-name">{state.file.name}</p>
              <p className={`file-chip-meta ${!state.error ? 'file-chip-meta-ok' : ''}`}>
                {state.error && state.error.type !== 'scanned_pdf' && state.error.type !== 'too_short'
                  ? fmtKb(state.file.size)
                  : [
                      state.error?.type === 'too_short' ? 'Đã đọc' : 'Đã đọc xong',
                      state.file.pages ? `${state.file.pages} trang` : null,
                      state.scanned ? `${state.images.length} ảnh` : `${(state.text.length || 0).toLocaleString('vi-VN')} ký tự`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </p>
            </div>
            <button type="button" className="icon-button" aria-label="Xoá file" onClick={input.removeFile}>
              ×
            </button>
          </div>
        </div>
      )}

      {error && (
        <InlineMessage
          key={error.type}
          errorType={error.type}
          data={error.data}
          onAction={handleAction}
          onMoreOpened={() => track('error_more_opened', { field, error_type: error.type })}
        />
      )}

      {!state.reading && state.source === 'file' && state.text && (
        <div className="extracted">
          <button
            type="button"
            className="link-button"
            aria-expanded={state.previewOpen}
            onClick={() => input.setUi({ previewOpen: !state.previewOpen })}
          >
            {state.previewOpen ? 'Ẩn nội dung app đã đọc' : 'Xem / sửa nội dung app đã đọc'}
          </button>
          {state.previewOpen && (
            <>
              <label htmlFor={`${field}-extracted`} className="visually-hidden">
                Nội dung đã đọc từ file
              </label>
              <textarea
                id={`${field}-extracted`}
                ref={previewRef}
                className="extracted-textarea"
                rows={8}
                value={state.text}
                onFocus={() => {
                  editStartRef.current = state.text.length
                }}
                onChange={(e) => input.setExtractedText(e.target.value)}
                onBlur={() => {
                  if (editStartRef.current !== null && editStartRef.current !== state.text.length) {
                    track('extracted_text_edited', { field, chars_before: editStartRef.current, chars_after: state.text.length })
                  }
                  editStartRef.current = null
                }}
              />
            </>
          )}
        </div>
      )}

      {!state.reading && state.source === 'image' && state.images.length > 0 && (!state.scanned || state.showImages) && (
        <div className="images">
          <div className="thumbnail-grid" role="list">
            {state.images.map((img, idx) => (
              <div
                role="listitem"
                key={img.previewUrl || idx}
                className={`thumbnail-item ${idx === heaviestIdx ? 'thumbnail-heaviest' : ''} ${dragIndex === idx ? 'thumbnail-dragging' : ''}`}
                draggable={!state.scanned}
                onDragStart={() => onThumbDragStart(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onThumbDrop(e, idx)}
                onDragEnd={() => setDragIndex(null)}
              >
                <img className="thumbnail-preview" src={img.previewUrl} alt={`${title} trang ${idx + 1}`} />
                <span className="thumbnail-index">{idx + 1}</span>
                <span className="thumbnail-size">{fmtKb(img.bytes || img.data.length)}</span>
                {!state.scanned && (
                  <button
                    type="button"
                    className="thumbnail-remove"
                    aria-label={`Xoá ảnh ${idx + 1}`}
                    onClick={() => input.removeImage(idx)}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {!state.scanned && (
              <button type="button" className="thumbnail-add" onClick={() => openImagePicker('append_images')}>
                + Thêm
              </button>
            )}
          </div>
          {!state.scanned && state.images.length > 1 && (
            <p className="hint-text">Kéo để đổi thứ tự trang. Bấm × trên ảnh để xoá.</p>
          )}
        </div>
      )}

      {!state.reading && state.source === 'image' && !state.scanned && state.images.length > 0 && (
        <SizeMeter total={totalImageBytes} shared={otherFieldHasImages} />
      )}

      {!state.reading && state.source === 'image' && !state.scanned && state.images.length === 0 && (
        <button type="button" className="button-secondary button-small" onClick={() => input.clearToPaste()}>
          Quay lại ô nhập
        </button>
      )}
    </section>
  )
}

// Feedback / SizeMeter: normal, almost full, over the limit.
function SizeMeter({ total, shared }) {
  const ratio = total / MAX_TOTAL_IMAGE_BYTES
  const level = ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok'
  return (
    <div className={`size-meter size-meter-${level}`}>
      <div className="size-meter-row">
        <span>Dung lượng ảnh{shared ? ' (cả JD và CV)' : ''}</span>
        <span className="size-meter-value">
          {total < 1024 * 1024 ? `${Math.max(1, Math.round(total / 1024))} KB` : `${fmtMb(total)} MB`} / 3.5 MB
        </span>
      </div>
      <div className="size-meter-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(ratio, 1) * 100)}>
        <div className="size-meter-bar" style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
      </div>
      {level === 'near' && <p className="size-meter-note">Sắp đầy. Nếu JD dài hơn, nên dùng PDF hoặc dán text.</p>}
    </div>
  )
}

export default InputPanel
