// Event tracking for the MVP user test.
//
// Event names and properties follow the event taxonomy in the problem brief
// (section 9): snake_case, past tense, every event carries `session_id`.
// Field-level events also carry `field` ('jd' | 'cv').
//
// Where events go:
// - Always: the browser console (`[analytics] event {...}`), for local checks.
// - If VITE_POSTHOG_KEY is set at build time: PostHog's HTTP capture API
//   (no SDK, so nothing extra is loaded). VITE_POSTHOG_HOST defaults to the
//   US cloud.
// - Always: POST /api/track, which writes one JSON line per event to the
//   Vercel function log (searchable by "[track]").
//
// Tracking must never break or slow down the app, so every send is
// fire-and-forget and wrapped in try/catch.

const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com'

function newId() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID()
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function getSessionId() {
  try {
    const existing = sessionStorage.getItem('fitcheck_session_id')
    if (existing) return existing
    const id = newId()
    sessionStorage.setItem('fitcheck_session_id', id)
    return id
  } catch {
    return (getSessionId.fallback ||= newId())
  }
}

// Page context, so PostHog can split traffic by source (e.g. one UTM per
// Facebook group). We send the URL without its query string and only keep the
// utm_* values. UTM values are saved for the session, so later events in the
// same visit still carry the source after the user navigates.
function getContext() {
  const ctx = {}
  try {
    ctx.$current_url = location.origin + location.pathname
    if (document.referrer) ctx.$referrer = document.referrer.split('?')[0].slice(0, 200)
    const params = new URLSearchParams(location.search)
    let utm = {}
    try {
      utm = JSON.parse(sessionStorage.getItem('fitcheck_utm') || '{}')
    } catch {
      // ignore
    }
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const v = params.get(k)
      if (v) utm[k] = v.slice(0, 100)
    }
    try {
      sessionStorage.setItem('fitcheck_utm', JSON.stringify(utm))
    } catch {
      // ignore
    }
    Object.assign(ctx, utm)
  } catch {
    // ignore
  }
  return ctx
}

function send(url, body) {
  try {
    const json = JSON.stringify(body)
    if (navigator.sendBeacon) {
      const ok = navigator.sendBeacon(url, new Blob([json], { type: 'application/json' }))
      if (ok) return
    }
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, keepalive: true }).catch(
      () => {}
    )
  } catch {
    // Analytics must never break the app.
  }
}

export function track(event, props = {}) {
  try {
    const session_id = getSessionId()
    const payload = { ...getContext(), ...props, session_id }
    const timestamp = new Date().toISOString()

    console.log(`[analytics] ${event}`, payload)

    send('/api/track', { event, timestamp, properties: payload })

    if (POSTHOG_KEY) {
      send(`${POSTHOG_HOST}/capture/`, {
        api_key: POSTHOG_KEY,
        event,
        distinct_id: session_id,
        timestamp,
        properties: { ...payload, $session_id: session_id },
      })
    }
  } catch {
    // Analytics must never break the app.
  }
}
