# Unified input (direction B): states, errors, tracking

Each field (JD, CV) is one box that takes pasted text, one PDF/DOCX file, or a set of images.
One source at a time: new content replaces old content, with a 5-second Undo toast.
The Analyze button stays disabled until both fields are ready (no `missing_field` message).

## Errors (`src/lib/errorCatalog.js`)

| error_type | kind | primary action | secondary (under "Cách khác ▾") |
|---|---|---|---|
| password_protected | error | paste_text | replace_file, capture_pages |
| too_short | warning | add_content | replace_file, paste_text |
| empty_file | warning | replace_file | paste_text |
| unsupported_format | error | replace_file | paste_text, capture_pages |
| file_too_large | error | replace_file | paste_text, capture_pages |
| images_total_too_large | error | replace_images | replace_file, paste_text |
| scanned_pdf | info (not blocking) | none | view_images, paste_text |
| unknown_read / unknown_image | error (fallback) | replace_file / replace_images | paste_text (+ capture_pages) |
| network_error, out_of_credit, config_error, rate_limited, overloaded, timeout, too_large, unreadable_input, bad_output, invalid_input, unknown_analysis | page banner (title = reason, body = action) | retry | none |

Unknown errors always send `raw_code` in `error_shown` and `extract_failed`. Analysis errors always send `raw_code` in `error_shown` and `analysis_failed` (the server classifies Claude API errors in `classifyApiError`, e.g. `analyze_429_rate_limit_error`). One property name everywhere; there is no `raw_error`.

## Tracking (`src/lib/analytics.js`)

Every event carries `session_id`; field events carry `field` (jd | cv).

- Input: `input_added`, `input_replaced`, `undo_clicked`, `upload_started`, `extract_success`, `extract_failed`, `extracted_text_edited`, `image_removed`, `image_reordered`
- Errors: `error_shown`, `error_more_opened`, `error_action_clicked`, `error_resolved`
- Analyze: `analyze_clicked`, `analysis_completed`, `analysis_failed`
- Page view: `app_opened` (viewport). Every event also carries `$current_url` (no query), `$referrer`, and `utm_*` (kept for the session).
- Next step: `optimize_copy_clicked` (decision, fit_score, jd_mode, cv_mode, copy_success)

Where events go:
1. Browser console (`[analytics]`), for local checks.
2. `POST /api/track`, which logs `[track] {...}` to Vercel function logs.
3. PostHog, when `VITE_POSTHOG_KEY` (and optionally `VITE_POSTHOG_HOST`) is set in Vercel env.
