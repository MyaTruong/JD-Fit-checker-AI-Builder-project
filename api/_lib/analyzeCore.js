import Anthropic from '@anthropic-ai/sdk'

const MODEL = 'claude-sonnet-4-6'

const SYSTEM_PROMPT = `Bạn là một chuyên gia tuyển dụng, chuyên phân tích mức độ phù hợp giữa Job Description (JD) và hồ sơ (profile) của ứng viên.

Nhiệm vụ của bạn, dựa trên JD và profile được cung cấp:
1. Liệt kê từng yêu cầu chính trong JD, đánh giá mức độ đáp ứng của profile với từng yêu cầu bằng một trong 3 ký hiệu: "✅" (đáp ứng đầy đủ), "⚠️" (đáp ứng một phần), "❌" (chưa đáp ứng). Kèm ghi chú ngắn gọn giải thích lý do. Gắn "priority" cho từng yêu cầu: "must" nếu JD coi là bắt buộc/yêu cầu chính, "nice" nếu JD ghi là nice-to-have, preferred, bonus, plus, "là lợi thế", "ưu tiên".
2. "fit_score" và "decision": app sẽ TỰ TÍNH từ bảng requirements (✅ = 1 điểm, ⚠️ = 0.5, ❌ = 0; yêu cầu "must" tính gấp 3 lần "nice"; thiếu hẳn 1 yêu cầu "must" (❌) thì tối đa 69; Apply >= 70, Consider 50–69, Skip < 50). Bạn chỉ cần trả fit_score = 0 và decision = "". Vì vậy hãy đánh giá từng yêu cầu thật cẩn thận và nhất quán: cùng một bằng chứng thì luôn cho cùng một ký hiệu, bất kể profile được trình bày thế nào (in đậm, xuống dòng, thứ tự).
3. Nếu đã có "DANH SÁCH YÊU CẦU CỐ ĐỊNH" bên dưới: trả "requirements" theo ĐÚNG danh sách đó, cùng thứ tự, cùng số dòng, giữ nguyên "item" và "priority", chỉ điền "fit" và "note". Nếu không có: danh sách requirements bám sát phần yêu cầu ứng viên (Qualifications/Requirements) trong JD, mỗi yêu cầu một dòng, không lặp lại cùng một ý (ví dụ không tách "mentoring" thành 2 dòng từ phần trách nhiệm và phần yêu cầu), không tự thêm yêu cầu JD không nêu.
4. Viết "score_reasoning": 1 đoạn 2-4 câu giải thích LOGIC — không lặp lại bảng requirements, mà tổng hợp thành lý do có tính thuyết phục (điểm mạnh nào kéo điểm lên, gap nào kéo điểm xuống). KHÔNG ghi con số điểm hay quyết định Apply/Consider/Skip.
5. Mô tả ngắn gọn (2-3 câu) "chân dung ứng viên lý tưởng" cho vị trí này theo JD.
6. Liệt kê 2-3 "strengths_to_highlight" — điểm mạnh của ứng viên nên được nhấn mạnh khi apply/phỏng vấn. Mỗi điểm mạnh phải: (a) match với 1 yêu cầu KHÓ/quan trọng trong JD, không phải yêu cầu chung chung, và (b) phần "why_it_matters" nêu rõ vì sao đây là lợi thế NGÁCH so với các ứng viên khác cùng apply — không chỉ liệt kê lại kinh nghiệm.
7. Liệt kê 2-3 "gaps" (khoảng cách) chính giữa profile và JD, mỗi gap kèm 1 "quick_action" — gợi ý hành động ngắn gọn trong 1 câu, cụ thể và có thể làm được ngay (KHÔNG viết roadmap dài hạn, không mốc thời gian, không kế hoạch học tập).

Ngôn ngữ: viết toàn bộ nội dung chữ trong JSON bằng CÙNG ngôn ngữ với JD (JD tiếng Anh → tiếng Anh, JD tiếng Việt → tiếng Việt).

Nếu ảnh JD hoặc ảnh CV/profile khó đọc, mờ, bị cắt, hoặc thiếu thông tin: VẪN PHẢI trả về đúng cấu trúc JSON đầy đủ như bên dưới — dùng trường "note" (trong requirements) hoặc "gaps" để ghi chú rằng nội dung không rõ ràng/không đọc được. TUYỆT ĐỐI KHÔNG được từ chối phân tích, không hỏi lại người dùng, không viết câu giải thích thay vì JSON — hãy phân tích hết mức có thể với thông tin đọc được và nêu rõ phần không chắc chắn trong nội dung JSON.

QUAN TRỌNG: Câu trả lời của bạn phải bắt đầu bằng ký tự "{" và kết thúc bằng ký tự "}". Chỉ trả về DUY NHẤT một JSON object hợp lệ. TUYỆT ĐỐI KHÔNG thêm lời chào, lời dẫn, giải thích, ghi chú, hay markdown code fence (dấu \`\`\`) trước hoặc sau JSON. JSON phải đúng cấu trúc sau:

{
  "requirements": [{"item": "string", "priority": "must|nice", "fit": "✅|⚠️|❌", "note": "string"}],
  "fit_score": number,
  "decision": "Apply|Consider|Skip",
  "score_reasoning": "string",
  "ideal_candidate": "string",
  "strengths_to_highlight": [{"strength": "string", "why_it_matters": "string"}],
  "gaps": [{"gap": "string", "quick_action": "string"}]
}`

// Every error thrown to the client carries `code` (which banner to show) and
// `raw` (short technical detail for tracking, never shown as the reason).
function appError(code, message, statusCode, raw) {
  const err = new Error(message)
  err.code = code
  err.statusCode = statusCode
  err.raw = String(raw || code).slice(0, 120)
  return err
}

// Maps an Anthropic SDK error to one of the analysis error codes, so the user
// sees the real reason (out of credit, busy, overloaded, timeout…) instead of
// a generic "Chưa phân tích được".
export function classifyApiError(apiError, stage) {
  const status = apiError?.status
  const type = apiError?.error?.error?.type || apiError?.error?.type || ''
  const msg = String(apiError?.message || '')
  const raw = `${stage}_${status || apiError?.name || 'error'}${type ? '_' + type : ''}`
  if (/credit balance|billing|quota/i.test(msg)) return appError('out_of_credit', 'Tài khoản API hết credit.', 503, raw)
  if (status === 401 || status === 403 || type === 'authentication_error' || type === 'permission_error')
    return appError('config_error', 'API key không hợp lệ.', 500, raw)
  if (status === 429 || type === 'rate_limit_error') return appError('rate_limited', 'Quá nhiều yêu cầu cùng lúc.', 429, raw)
  if (status === 529 || type === 'overloaded_error') return appError('overloaded', 'Máy chủ Claude đang quá tải.', 503, raw)
  if (apiError instanceof Anthropic.APIConnectionTimeoutError || /timed? ?out/i.test(msg))
    return appError('timeout', 'Gọi Claude quá thời gian.', 504, raw)
  if (apiError instanceof Anthropic.APIConnectionError) return appError('network_error', 'Server không kết nối được tới Claude.', 502, raw)
  if (/image|media_type/i.test(msg)) return appError('unreadable_input', 'Định dạng ảnh không được hỗ trợ.', 422, raw)
  if (status === 413 || /too large|too long|prompt is too long/i.test(msg)) return appError('too_large', 'Nội dung gửi lên quá lớn.', 413, raw)
  if (status >= 500) return appError('overloaded', 'Máy chủ Claude đang lỗi tạm thời.', 503, raw)
  return appError('unknown_analysis', `Lỗi từ Claude API: ${msg || 'không rõ'}`, status || 502, raw)
}

function getClient() {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw appError('config_error', 'ANTHROPIC_API_KEY chưa được cấu hình.', 500, 'missing_api_key')
  }
  return new Anthropic({ apiKey })
}

function imageBlock(image) {
  return {
    type: 'image',
    source: {
      type: 'base64',
      media_type: image.mediaType,
      data: image.data,
    },
  }
}

function buildUserContent({ jdMode, jdText, jdImages, profileMode, profileText, profileImages }, fixedRequirements) {
  const content = []

  if (jdMode === 'image') {
    content.push({
      type: 'text',
      text: `Đây là ${jdImages.length} ảnh chụp Job Description (theo đúng thứ tự trang), hãy đọc toàn bộ nội dung trước khi phân tích:`,
    })
    for (const image of jdImages) {
      content.push(imageBlock(image))
    }
  } else {
    content.push({ type: 'text', text: `Job Description:\n${jdText}` })
  }

  if (profileMode === 'image') {
    content.push({
      type: 'text',
      text: `Đây là ${profileImages.length} ảnh chụp CV/profile của ứng viên (theo đúng thứ tự trang), hãy đọc toàn bộ nội dung trước khi phân tích:`,
    })
    for (const image of profileImages) {
      content.push(imageBlock(image))
    }
  } else {
    content.push({ type: 'text', text: `Profile của ứng viên:\n${profileText}` })
  }

  if (fixedRequirements?.length) {
    const list = fixedRequirements.map((r, i) => `${i + 1}. [${r.priority}] ${r.item}`).join('\n')
    content.push({ type: 'text', text: `DANH SÁCH YÊU CẦU CỐ ĐỊNH (${fixedRequirements.length} dòng):\n${list}` })
  }

  return content
}

// Cleans up common ways Claude's response deviates from pure JSON:
// markdown code fences, and any stray prose before/after the object.
function cleanJsonCandidate(responseText) {
  let text = responseText.trim()

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
  if (fenced) {
    text = fenced[1].trim()
  }

  const firstBrace = text.indexOf('{')
  const lastBrace = text.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1)
  }

  return text
}

function extractJson(responseText) {
  const candidate = cleanJsonCandidate(responseText)

  let parsed
  try {
    parsed = JSON.parse(candidate)
  } catch (parseError) {
    // This is a distinct failure mode from a failed API call: the request to
    // Claude succeeded, but the text it returned isn't valid JSON even after
    // stripping code fences/prose. Log the full raw text (not just the
    // cleaned candidate) so intermittent cases can be diagnosed from Vercel
    // function logs.
    console.error(
      '[analyzeCore] JSON.parse failed after cleaning:',
      parseError.message,
      '\nCleaned candidate:',
      candidate,
      '\nOriginal raw response:',
      responseText
    )
    throw appError('bad_output', 'Claude không trả về đúng định dạng JSON.', 502, 'invalid_json')
  }

  const requiredKeys = [
    'requirements',
    'fit_score',
    'decision',
    'score_reasoning',
    'ideal_candidate',
    'strengths_to_highlight',
    'gaps',
  ]
  const missing = requiredKeys.filter((key) => !(key in parsed))
  if (missing.length > 0) {
    console.error(
      '[analyzeCore] Parsed JSON is missing required fields:',
      missing,
      '\nParsed object:',
      JSON.stringify(parsed)
    )
    throw appError('bad_output', `Kết quả thiếu trường: ${missing.join(', ')}.`, 502, `missing_${missing.join('_')}`)
  }

  return parsed
}

export function validateAnalyzeInput(body) {
  const { jdMode, jdText, jdImages, profileMode, profileText, profileImages } = body || {}

  if (profileMode === 'image') {
    if (!profileImages || profileImages.length === 0) {
      const err = new Error('Vui lòng upload ít nhất 1 ảnh CV/profile trước khi phân tích.')
      err.statusCode = 400
      throw err
    }
  } else if (!profileText || !profileText.trim()) {
    const err = new Error('Vui lòng nhập profile của bạn trước khi phân tích.')
    err.statusCode = 400
    throw err
  }

  if (jdMode === 'image') {
    if (!jdImages || jdImages.length === 0) {
      const err = new Error('Vui lòng upload ít nhất 1 ảnh Job Description trước khi phân tích.')
      err.statusCode = 400
      throw err
    }
  } else if (!jdText || !jdText.trim()) {
    const err = new Error('Vui lòng nhập nội dung Job Description trước khi phân tích.')
    err.statusCode = 400
    throw err
  }
}

// Images are scored more strictly than the same content as text (measured
// 2026-12-03: same CV scored 74 as PDF text, 62–63 as images). So images are
// first transcribed to text, then analysed exactly like pasted text, which
// keeps scores consistent across input formats (72 vs 74 in the same test).
const TRANSCRIBE_PROMPT = {
  jd: 'Đây là các ảnh chụp một Job Description, theo đúng thứ tự trang.',
  profile: 'Đây là các ảnh chụp CV/profile của ứng viên, theo đúng thứ tự trang.',
}

async function transcribeImages(client, images, kind) {
  const content = [
    {
      type: 'text',
      text: `${TRANSCRIBE_PROMPT[kind]} Chép lại nguyên văn toàn bộ chữ trong ảnh theo đúng thứ tự, giữ tiêu đề và gạch đầu dòng. Nếu các ảnh chồng lấn nhau, phần trùng chỉ chép một lần. Phần nào không đọc được thì ghi [không đọc được]. Chỉ trả về nội dung, không bình luận, không dịch.`,
    },
    ...images.map(imageBlock),
  ]
  let response
  try {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 8192,
      temperature: 0,
      messages: [{ role: 'user', content }],
    })
  } catch (apiError) {
    console.error(`[analyzeCore] Transcription (${kind}) failed:`, apiError)
    throw classifyApiError(apiError, `transcribe_${kind}`)
  }
  const text = response.content.find((b) => b.type === 'text')?.text?.trim() || ''
  console.log(`[analyzeCore] Transcribed ${kind} images: ${images.length} → ${text.length} chars`)
  if (!text) {
    throw appError('unreadable_input', 'Không đọc được chữ nào trong ảnh.', 422, `transcribe_${kind}_empty`)
  }
  return text
}

// Step 1 of scoring: read the JD alone and list its requirements. The list
// does not depend on the CV, so the same JD always gives the same list and
// the same CV always gets the same score, whatever its format (2026-12-04:
// when the list was picked during scoring, the same CV got 71 as PDF and 68
// as images because one list counted "mentoring" twice). Cached per JD text
// while the serverless instance stays warm.
const EXTRACT_PROMPT = `Đọc Job Description dưới đây và liệt kê các YÊU CẦU ỨNG VIÊN dùng để chấm điểm.
Quy tắc:
- Lấy từ phần yêu cầu/qualifications/requirements. Chỉ lấy từ phần trách nhiệm nếu JD không có phần yêu cầu.
- Mỗi ý một dòng, không lặp lại cùng một ý, không gộp nhiều ý khác nhau, không tự thêm ý JD không nêu.
- "priority": "nice" nếu JD ghi nice-to-have, preferred, bonus, plus, "là lợi thế", "ưu tiên"; còn lại "must".
- Giữ ngôn ngữ của JD, viết "item" ngắn gọn sát chữ trong JD.
Chỉ trả về JSON: {"requirements": [{"item": "string", "priority": "must|nice"}]}`

const requirementCache = new Map()

async function extractRequirements(client, jdText) {
  const key = String(jdText || '').trim()
  if (requirementCache.has(key)) return requirementCache.get(key)
  let response
  try {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      temperature: 0,
      messages: [{ role: 'user', content: `${EXTRACT_PROMPT}\n\nJob Description:\n${key}` }],
    })
  } catch (apiError) {
    console.error('[analyzeCore] Requirement extraction failed:', apiError)
    throw classifyApiError(apiError, 'extract')
  }
  const text = response.content.find((b) => b.type === 'text')?.text || ''
  let list = []
  try {
    const parsed = JSON.parse(cleanJsonCandidate(text))
    list = (Array.isArray(parsed?.requirements) ? parsed.requirements : [])
      .filter((r) => r && String(r.item || '').trim())
      .map((r) => ({ item: String(r.item).trim(), priority: requirementPriority(r) }))
  } catch {
    console.error('[analyzeCore] Requirement extraction returned invalid JSON:', text)
  }
  console.log(`[analyzeCore] Extracted ${list.length} requirements from JD`)
  // An empty list just falls back to letting the scoring call pick the list.
  if (list.length) {
    if (requirementCache.size > 200) requirementCache.clear()
    requirementCache.set(key, list)
  }
  return list
}

// Keeps the scoring call's rows on the fixed list: item and priority come
// from the list, fit and note from the model, matched by position.
export function alignToRequirements(result, fixed) {
  if (!fixed?.length) return result
  const rows = Array.isArray(result?.requirements) ? result.requirements : []
  if (rows.length !== fixed.length) {
    console.warn(`[analyzeCore] Scoring returned ${rows.length} rows for ${fixed.length} fixed requirements`)
  }
  const requirements = fixed.map((f, i) => {
    const row = rows[i] || {}
    return { ...row, item: f.item, priority: f.priority, fit: row.fit || '❌', note: row.note || 'Không thấy bằng chứng trong profile.' }
  })
  return { ...result, requirements }
}

export async function runAnalysis(body) {
  validateAnalyzeInput(body)
  const client = getClient()

  // Image inputs are transcribed to text first. The JD's requirement list is
  // extracted as soon as the JD text is ready, in parallel with the CV.
  const jdTextReady = body.jdMode === 'image' ? transcribeImages(client, body.jdImages, 'jd') : Promise.resolve(body.jdText)
  const [jdText, fixedRequirements, profileText] = await Promise.all([
    jdTextReady,
    jdTextReady.then((text) => extractRequirements(client, text)),
    body.profileMode === 'image' ? transcribeImages(client, body.profileImages, 'profile') : body.profileText,
  ])
  const wasImage = { jd: body.jdMode === 'image', profile: body.profileMode === 'image' }
  body = { ...body, jdMode: 'text', jdText, jdImages: [], profileMode: 'text', profileText, profileImages: [] }

  console.log('[analyzeCore] Starting analysis:', {
    jdMode: body.jdMode,
    jdImageCount: body.jdImages?.length || 0,
    profileMode: body.profileMode,
    profileImageCount: body.profileImages?.length || 0,
  })

  let response
  try {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 3072,
      temperature: 0,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: buildUserContent(body, fixedRequirements),
        },
      ],
    })
  } catch (apiError) {
    console.error('[analyzeCore] Claude API call failed:', apiError)
    throw classifyApiError(apiError, 'analyze')
  }

  console.log('[analyzeCore] Claude responded, stop_reason:', response.stop_reason)

  if (response.stop_reason === 'max_tokens') {
    throw appError('bad_output', 'Kết quả phân tích bị cắt do quá dài.', 502, 'max_tokens')
  }

  if (response.stop_reason === 'refusal') {
    console.error('[analyzeCore] Claude refused the request. stop_details:', JSON.stringify(response.stop_details))
    throw appError('bad_output', 'Claude từ chối phân tích nội dung này.', 502, 'refusal')
  }

  const textBlock = response.content.find((block) => block.type === 'text')
  if (!textBlock) {
    throw appError('bad_output', 'Claude không trả về nội dung phân tích.', 502, 'no_text_block')
  }

  // Always log the raw text Claude returned, before any cleaning/parsing —
  // this is what lets an intermittent failure be diagnosed after the fact
  // from Vercel function logs, instead of only when parsing happens to fail.
  console.log(`[analyzeCore] Raw response text (length=${textBlock.text.length}):`, textBlock.text)

  const scored = scoreFromRequirements(alignToRequirements(extractJson(textBlock.text), fixedRequirements))
  // Return the transcript of image inputs so the "copy to optimize" prompt can
  // include real text instead of a placeholder.
  return {
    ...scored,
    source_texts: { jd: wasImage.jd ? jdText : '', profile: wasImage.profile ? profileText : '' },
  }
}

// The score is computed from the requirement table instead of being an
// estimate by the model, so the same evidence gives the same score whatever
// the input format (2026-12-04: one CV scored 74 / 72 / 68 from PDF text,
// plain transcript and markdown transcript, only because the model's own
// number moved). ✅ = 1, ⚠️ = 0.5, ❌ = 0, and a must-have weighs 3× a
// nice-to-have, so missing a must-have costs more than missing a bonus.
export const FIT_POINTS = { '✅': 1, '⚠️': 0.5, '⚠': 0.5, '❌': 0 }
export const PRIORITY_WEIGHT = { must: 3, nice: 1 }
export const MISSING_MUST_CAP = 69
const NICE_HINT = /nice[- ]to[- ]have|preferred|bonus|\bplus\b|lợi thế|ưu tiên/i

export function requirementPriority(r) {
  const p = String(r?.priority || '').trim().toLowerCase()
  if (p === 'must' || p === 'nice') return p
  return NICE_HINT.test(String(r?.item || '')) ? 'nice' : 'must'
}

export function scoreFromRequirements(result) {
  const reqs = Array.isArray(result?.requirements) ? result.requirements : []
  let got = 0
  let max = 0
  const requirements = reqs.map((r) => {
    const priority = requirementPriority(r)
    const points = FIT_POINTS[String(r?.fit || '').trim()]
    if (points !== undefined) {
      got += points * PRIORITY_WEIGHT[priority]
      max += PRIORITY_WEIGHT[priority]
    }
    return { ...r, priority }
  })
  if (max === 0) return result
  let fit_score = Math.round((100 * got) / max)
  // A must-have that is fully missing (❌) is the fastest reason a recruiter
  // rejects a CV, so the result can be at most Consider (Mya, 2026-12-04).
  const missingMust = requirements.some((r) => r.priority === 'must' && String(r.fit || '').trim() === '❌')
  if (missingMust) fit_score = Math.min(fit_score, MISSING_MUST_CAP)
  const decision = fit_score >= 70 ? 'Apply' : fit_score >= 50 ? 'Consider' : 'Skip'
  return { ...result, requirements, fit_score, decision }
}
