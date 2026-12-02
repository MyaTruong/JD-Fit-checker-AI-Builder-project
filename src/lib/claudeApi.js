// Errors thrown here carry `code` ('network_error' | 'unknown_analysis') and
// `raw` (short technical detail) for the error banner and analytics.
function analysisError(code, message, raw) {
  const err = new Error(message)
  err.code = code
  err.raw = String(raw || '').slice(0, 120)
  return err
}

export async function analyzeJDFit({ jdMode, jdText, jdImages, profileMode, profileText, profileImages }) {
  let response
  try {
    response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jdMode,
        jdText,
        jdImages: (jdImages || []).map(({ mediaType, data }) => ({ mediaType, data })),
        profileMode,
        profileText,
        profileImages: (profileImages || []).map(({ mediaType, data }) => ({ mediaType, data })),
      }),
    })
  } catch (err) {
    if (!navigator.onLine) {
      throw analysisError('network_error', 'Mất kết nối mạng. Vui lòng kiểm tra kết nối Internet rồi thử lại.', 'offline')
    }
    throw analysisError('network_error', 'Không thể kết nối tới server. Vui lòng thử lại sau.', err?.message || 'fetch_failed')
  }

  let data
  try {
    data = await response.json()
  } catch {
    if (response.status === 413) {
      throw analysisError('unknown_analysis', 'Ảnh gửi lên quá nặng. Vui lòng dùng ít ảnh hơn hoặc ảnh dung lượng nhỏ hơn rồi thử lại.', 'http_413')
    }
    if (response.status === 502 || response.status === 504) {
      throw analysisError('unknown_analysis', 'Server xử lý quá lâu (thường do quá nhiều ảnh). Vui lòng thử lại với ít ảnh hơn.', `http_${response.status}`)
    }
    throw analysisError(
      'unknown_analysis',
      'Server trả về dữ liệu không hợp lệ — có thể do ảnh quá lớn hoặc yêu cầu mất quá nhiều thời gian. Vui lòng thử lại với ít ảnh hơn hoặc ảnh nhỏ hơn.',
      `invalid_json_${response.status}`
    )
  }

  if (!response.ok) {
    throw analysisError(
      'unknown_analysis',
      data?.error || `Lỗi server (${response.status}). Vui lòng thử lại.`,
      `http_${response.status}`
    )
  }

  return normalizeResult(data)
}

// The server checks that every field exists, but not its type. If Claude
// returns e.g. "gaps": null or a string, rendering would crash on .map and
// leave a blank page. Coerce list fields to arrays so the result still shows.
const LIST_FIELDS = ['requirements', 'strengths_to_highlight', 'gaps']

export function normalizeResult(data) {
  const out = { ...(data || {}) }
  for (const key of LIST_FIELDS) {
    const v = out[key]
    out[key] = Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []
  }
  const score = Number(out.fit_score)
  out.fit_score = Number.isFinite(score) ? Math.round(score) : 0
  for (const key of ['decision', 'score_reasoning', 'ideal_candidate']) {
    if (typeof out[key] !== 'string') out[key] = out[key] == null ? '' : String(out[key])
  }
  return out
}
