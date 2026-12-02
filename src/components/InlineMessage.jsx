import { useState } from 'react'
import { ERRORS } from '../lib/errorCatalog'

// Feedback / InlineMessage. Kinds: error, warning, info.
// 1 primary action + up to 2 secondary links hidden under "Cách khác ▾".
function InlineMessage({ errorType, data, onAction, onMoreOpened }) {
  const [open, setOpen] = useState(false)
  const def = ERRORS[errorType]
  if (!def) return null

  const role = def.kind === 'info' ? 'status' : 'alert'
  const secondary = def.secondary || []

  function toggleMore() {
    const next = !open
    setOpen(next)
    if (next) onMoreOpened?.()
  }

  return (
    <div className={`inline-message inline-message-${def.kind}`} role={role}>
      <span className="inline-message-icon" aria-hidden="true">
        {def.kind === 'info' ? 'i' : '!'}
      </span>
      <div className="inline-message-content">
        <p className="inline-message-title">{def.title(data || {})}</p>
        <p className="inline-message-body">{def.body(data || {})}</p>
        <div className="inline-message-actions">
          {def.primary && (
            <button type="button" className="button-primary button-small" onClick={() => onAction(def.primary.action, 'primary')}>
              {def.primary.label}
            </button>
          )}
          {secondary.length > 0 && (
            <button type="button" className="link-button" aria-expanded={open} onClick={toggleMore}>
              {open ? 'Cách khác ▴' : 'Cách khác ▾'}
            </button>
          )}
        </div>
        {open && secondary.length > 0 && (
          <div className="inline-message-more">
            {secondary.map((s) => (
              <button key={s.action} type="button" className="link-button" onClick={() => onAction(s.action, 'secondary')}>
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default InlineMessage
