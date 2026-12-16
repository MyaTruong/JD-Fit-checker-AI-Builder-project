import { useCallback, useEffect, useRef, useState } from 'react'
import InputPanel from './components/InputPanel'
import ResultsSection from './components/ResultsSection'
import { analyzeJDFit } from './lib/claudeApi'
import { MAX_TOTAL_IMAGE_BYTES } from './lib/fileToBase64'
import { track } from './lib/analytics'
import { ANALYSIS_ERRORS, isBlocking } from './lib/errorCatalog'
import { fieldPayload, fieldReady, imageBytes, useInputField } from './lib/useInputField'
import './App.css'

const TOAST_MS = 5000

let appOpenedSent = false

// F17: a long analysis should never look frozen.
const LOADING_STEPS = [
  { after: 0, text: 'Đang đọc JD và CV…' },
  { after: 5000, text: 'Đang so khớp yêu cầu của JD với kinh nghiệm của bạn…' },
  { after: 15000, text: 'Đang viết kết quả. JD dài có thể mất tới 1 phút.' },
]

function useLoadingText(loading) {
  const [text, setText] = useState(LOADING_STEPS[0].text)
  useEffect(() => {
    if (!loading) return undefined
    setText(LOADING_STEPS[0].text)
    const timers = LOADING_STEPS.slice(1).map((s) => setTimeout(() => setText(s.text), s.after))
    return () => timers.forEach(clearTimeout)
  }, [loading])
  return text
}

function App() {
  // ---------- undo toast ----------
  const [toast, setToast] = useState(null) // { id, message, onUndo }
  const toastTimer = useRef(null)
  const showToast = useCallback(({ message, onUndo }) => {
    clearTimeout(toastTimer.current)
    const id = Date.now()
    setToast({ id, message, onUndo })
    toastTimer.current = setTimeout(() => setToast((t) => (t?.id === id ? null : t)), TOAST_MS)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  // Top of the funnel: one event per page load (guard against StrictMode double run).
  useEffect(() => {
    if (appOpenedSent) return
    appOpenedSent = true
    track('app_opened', { viewport: window.innerWidth < 640 ? 'mobile' : 'desktop' })
  }, [])

  const jd = useInputField('jd', { showToast })
  const cv = useInputField('cv', { showToast })

  // ---------- F13: total image size across both fields ----------
  const jdBytes = imageBytes(jd.state)
  const cvBytes = imageBytes(cv.state)
  const totalBytes = jdBytes + cvBytes
  const overLimit = totalBytes > MAX_TOTAL_IMAGE_BYTES
  const sizeErr = overLimit
    ? { type: 'images_total_too_large', data: { total: totalBytes, over: totalBytes - MAX_TOTAL_IMAGE_BYTES } }
    : null
  // Show it once, on the field holding the most image data.
  const jdSizeError = sizeErr && jdBytes >= cvBytes && !jd.state.error ? sizeErr : null
  const cvSizeError = sizeErr && cvBytes > jdBytes && !cv.state.error ? sizeErr : null

  const jdBlocking = isBlocking(jd.state.error?.type) || !!jdSizeError
  const cvBlocking = isBlocking(cv.state.error?.type) || !!cvSizeError
  const ready = fieldReady(jd.state, jdBlocking) && fieldReady(cv.state, cvBlocking) && !overLimit

  // ---------- analyze ----------
  const [loading, setLoading] = useState(false)
  const [analysisError, setAnalysisError] = useState(null) // { code, message }
  const [result, setResult] = useState(null)
  const [lastPayload, setLastPayload] = useState(null)
  const loadingText = useLoadingText(loading)
  const bannerShownAt = useRef(null)

  async function runAnalysis(payload, { isRetry }) {
    const startedAt = Date.now()
    setLoading(true)
    setResult(null)
    try {
      const data = await analyzeJDFit(payload.request)
      setResult(data)
      if (analysisError) {
        track('error_resolved', {
          error_type: analysisError.code,
          resolved_by: isRetry ? 'retry' : 'other',
          time_to_resolve_ms: Date.now() - (bannerShownAt.current || startedAt),
        })
      }
      setAnalysisError(null)
      track('analysis_completed', {
        jd_source: payload.jdSource,
        cv_source: payload.cvSource,
        duration_ms: Date.now() - startedAt,
      })
    } catch (err) {
      const code = ANALYSIS_ERRORS[err?.code] ? err.code : 'unknown_analysis'
      const raw = err?.raw || String(err?.message || 'unknown').slice(0, 120)
      track('analysis_failed', { reason: code, raw_code: raw })
      track('error_shown', { error_type: code, stage: 'analyze', raw_code: raw })
      bannerShownAt.current = Date.now()
      setAnalysisError({ code, message: err?.message || '' })
    } finally {
      setLoading(false)
    }
  }

  function handleAnalyze() {
    if (!ready || loading) return
    const j = fieldPayload(jd.state)
    const c = fieldPayload(cv.state)
    const payload = {
      jdSource: jd.state.source,
      cvSource: cv.state.source,
      request: {
        jdMode: j.mode,
        jdText: j.text,
        jdImages: j.images,
        profileMode: c.mode,
        profileText: c.text,
        profileImages: c.images,
      },
    }
    track('analyze_clicked', { jd_source: payload.jdSource, cv_source: payload.cvSource })
    setLastPayload(payload)
    runAnalysis(payload, { isRetry: false })
  }

  function handleRetry() {
    if (!lastPayload || loading) return
    track('error_action_clicked', { error_type: analysisError?.code, action: 'retry', placement: 'primary' })
    runAnalysis(lastPayload, { isRetry: true })
  }

  const bannerDef = analysisError ? ANALYSIS_ERRORS[analysisError.code] : null

  return (
    <div className="app">
      <header className="app-header">
        <img className="app-logo" src="/fitcheck-logo.svg" alt="Fitcheck" width="206" height="40" />
        <p className="app-tagline">Đưa JD và CV vào, app cho biết bạn có nên ứng tuyển.</p>
      </header>

      {bannerDef && (
        <div className="banner banner-error" role="alert">
          <span className="inline-message-icon" aria-hidden="true">
            !
          </span>
          <div className="banner-content">
            <p className="inline-message-title">{bannerDef.title}</p>
            <p className="inline-message-body">{bannerDef.body}</p>
          </div>
          <button type="button" className="button-primary button-small" onClick={handleRetry} disabled={loading}>
            Thử lại
          </button>
        </div>
      )}

      <main className="app-main">
        <div className="inputs-row">
          <InputPanel
            field="jd"
            title="Job Description"
            placeholder="Dán nội dung JD vào đây, hoặc kéo thả file / ảnh vào ô này"
            input={jd}
            sizeError={jdSizeError}
            totalImageBytes={totalBytes}
            otherFieldHasImages={cvBytes > 0}
          />
          <InputPanel
            field="cv"
            title="CV / Profile của bạn"
            placeholder="Dán nội dung CV vào đây, hoặc kéo thả file / ảnh vào ô này"
            input={cv}
            sizeError={cvSizeError}
            totalImageBytes={totalBytes}
            otherFieldHasImages={jdBytes > 0}
          />
        </div>

        <div className="analyze-row">
          {loading && (
            <p className="loading-text" aria-live="polite">
              <span className="spinner" aria-hidden="true" /> {loadingText}
            </p>
          )}
          <button type="button" className="analyze-button" onClick={handleAnalyze} disabled={!ready || loading}>
            {loading ? 'Đang phân tích…' : 'Phân tích độ phù hợp'}
          </button>
        </div>

        <ResultsSection
          loading={loading}
          error=""
          result={result}
          jdMode={fieldPayload(jd.state).mode}
          jdText={jd.state.text}
          profileMode={fieldPayload(cv.state).mode}
          profileText={cv.state.text}
        />
      </main>

      <footer className="app-footer">
        Fitcheck ghi nhận số liệu sử dụng ẩn danh (ví dụ: bước bạn đã làm, loại file). JD và CV của bạn chỉ được gửi tới AI để
        phân tích, không gửi vào công cụ thống kê.
      </footer>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-undo"
            onClick={() => {
              toast.onUndo()
              setToast(null)
            }}
          >
            Hoàn tác
          </button>
        </div>
      )}
    </div>
  )
}

export default App
