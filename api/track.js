// Receives tracking events from the browser (src/lib/analytics.js) and
// writes each one as a single JSON line to the function log, so test-session
// events can be found in Vercel logs by searching "[track]".
//
// Only a small allow-listed shape is logged: event name, timestamp and a flat
// properties object with primitive values. File contents and user text are
// never sent by the client, and anything unexpected is dropped here.

const MAX_PROPS = 30
const MAX_STRING = 300

function clean(properties) {
  const out = {}
  if (!properties || typeof properties !== 'object') return out
  for (const [key, value] of Object.entries(properties).slice(0, MAX_PROPS)) {
    if (!/^[a-z0-9_$]{1,40}$/i.test(key)) continue
    if (typeof value === 'string') out[key] = value.slice(0, MAX_STRING)
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) out[key] = value
  }
  return out
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  try {
    let body = req.body
    if (typeof body === 'string') body = JSON.parse(body)
    const event = typeof body?.event === 'string' ? body.event.slice(0, 60) : ''
    if (!/^[a-z_]+$/.test(event)) {
      res.status(400).json({ error: 'Invalid event' })
      return
    }
    console.log(
      `[track] ${JSON.stringify({
        event,
        timestamp: typeof body.timestamp === 'string' ? body.timestamp.slice(0, 40) : new Date().toISOString(),
        properties: clean(body.properties),
      })}`
    )
    res.status(204).end()
  } catch {
    res.status(400).json({ error: 'Invalid body' })
  }
}
