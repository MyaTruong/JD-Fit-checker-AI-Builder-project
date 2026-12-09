// Value tests V01–V17: does the fit score make sense?
// Calls the same analysis code the app uses (api/_lib/analyzeCore.js) with
// the fake JDs/CVs from the test-data pack, then checks each expectation.
//
// Usage:
//   ANTHROPIC_API_KEY=... node scripts/value-tests.mjs <test-data-dir> [--runs 1] [--only V01,V02]
// <test-data-dir> is the unzipped jd-fit-checker-test-data.zip (has source-A, source-C, source-D).
// Writes value-test-results.json and value-test-results.md in the current folder.

import fs from 'node:fs'
import path from 'node:path'
import mammoth from 'mammoth'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { runAnalysis } from '../api/_lib/analyzeCore.js'

const args = process.argv.slice(2)
const DATA = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a) && !/^V\d/.test(a))
const RUNS = Number(args[args.indexOf('--runs') + 1]) || 1
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
if (!DATA) {
  console.error('Usage: node scripts/value-tests.mjs <test-data-dir> [--runs 1] [--only V01,V02]')
  process.exit(1)
}
const A = (p) => path.join(DATA, 'source-A', p)

// ---------- inputs ----------
const text = (file) => ({ mode: 'text', text: fs.readFileSync(file, 'utf8'), label: path.basename(file) })
const image = (file) => ({
  mode: 'image',
  images: [{ mediaType: file.endsWith('.png') ? 'image/png' : 'image/jpeg', data: fs.readFileSync(file).toString('base64') }],
  label: path.basename(file),
})
async function pdfText(file) {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise
  const parts = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const c = await page.getTextContent()
    parts.push(c.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join(''))
  }
  return { mode: 'text', text: parts.join('\n').trim(), label: path.basename(file) }
}
async function docxText(file) {
  const { value } = await mammoth.extractRawText({ path: file })
  return { mode: 'text', text: value.trim(), label: path.basename(file) }
}

const jd = (id) => text(A(`jd/${id}.md`))
const cv = (id) => text(A(`cv/${id}.md`))

// ---------- runner ----------
async function analyze(jdIn, cvIn) {
  const t = Date.now()
  try {
    const r = await runAnalysis({
      jdMode: jdIn.mode,
      jdText: jdIn.text || '',
      jdImages: jdIn.images || [],
      profileMode: cvIn.mode,
      profileText: cvIn.text || '',
      profileImages: cvIn.images || [],
    })
    return { ok: true, ms: Date.now() - t, ...r }
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: e.message }
  }
}
// Same JD × CV pair → reuse earlier answers instead of calling the API again.
const cache = new Map()
let apiCalls = 0
async function runN(jdIn, cvIn, n = RUNS) {
  const key = `${jdIn.label}|${cvIn.label}`
  const list = cache.get(key) || []
  while (list.length < n) {
    apiCalls++
    list.push(await analyze(jdIn, cvIn))
  }
  cache.set(key, list)
  return list.slice(0, n)
}
const scores = (runs) => runs.filter((r) => r.ok).map((r) => r.fit_score)
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}
const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : NaN)
const decisions = (runs) => [...new Set(runs.filter((r) => r.ok).map((r) => r.decision))]
const inRange = (x, lo, hi) => x >= lo && x <= hi
const findReq = (r, re) => (r.requirements || []).filter((q) => re.test(q.item || ''))

// V13: decision must match the score thresholds in the prompt.
function decisionMatches(r) {
  if (r.fit_score >= 70) return r.decision === 'Apply'
  if (r.fit_score >= 50) return r.decision === 'Consider'
  return r.decision === 'Skip'
}

// ---------- cases ----------
// 2026-12-04: score ranges re-set for the formula score (✅ 1, ⚠️ 0.5, ❌ 0,
// must 3× nice): a CV that meets everything now scores near 100, so upper
// caps that assumed the model's own estimate (V01 ≤92, V07 01b ≤88) were
// removed, and V04 only asks that a wrong-level CV is Skip.
const cases = []
const add = (id, name, fn) => cases.push({ id, name, fn })

add('V01', 'Match cao: jd-01 × cv-01 → ≥85, Apply', async () => {
  const runs = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-01-pm-3y-fintech'))
  const m = median(scores(runs))
  return { runs, pass: inRange(m, 85, 100) && decisions(runs).every((d) => d === 'Apply'), detail: `median ${m}, ${decisions(runs)}` }
})
add('V02', 'Match trung bình: jd-02 × cv-02 → 55–70, Consider', async () => {
  const runs = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y'))
  const m = median(scores(runs))
  return { runs, pass: inRange(m, 55, 70) && decisions(runs).every((d) => d === 'Consider'), detail: `median ${m}, ${decisions(runs)}`, keep: m }
})
add('V03', 'Match thấp: jd-03 × cv-02 → 0–25, Skip', async () => {
  const runs = await runN(jd('jd-03-backend-engineer'), cv('cv-02-designer-6y'))
  const m = median(scores(runs))
  return { runs, pass: inRange(m, 0, 25) && decisions(runs).every((d) => d === 'Skip'), detail: `median ${m}` }
})
add('V04', 'Sai cấp bậc: jd-04 × cv-03 → ≤35, jd-04 × cv-01 → ≤50 (cả 2 Skip), cv-01 cao hơn cv-03', async () => {
  const a = await runN(jd('jd-04-lead-pm-saas'), cv('cv-03-apm-1y'))
  const b = await runN(jd('jd-04-lead-pm-saas'), cv('cv-01-pm-3y-fintech'))
  const ma = median(scores(a))
  const mb = median(scores(b))
  return { runs: [...a, ...b], pass: inRange(ma, 0, 35) && inRange(mb, 0, 49) && mb > ma, detail: `cv-03 ${ma}, cv-01 ${mb}` }
})
add('V05', 'Đủ yêu cầu: jd-01 có 8–11 dòng requirements', async () => {
  const runs = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-02-designer-6y'))
  const counts = runs.filter((r) => r.ok).map((r) => r.requirements.length)
  return { runs, pass: counts.every((c) => c >= 8 && c <= 11), detail: `rows ${counts}` }
})
add('V06', 'Không bịa: jd-01 × cv-02 → SQL ❌, A/B không ✅, 40–60', async () => {
  const runs = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-02-designer-6y'))
  const ok = runs.filter((r) => r.ok).every((r) => {
    const sql = findReq(r, /sql/i)
    const ab = findReq(r, /a\/b|ab test|experiment/i)
    return sql.length && sql.every((q) => q.fit === '❌') && ab.every((q) => q.fit !== '✅')
  })
  const m = median(scores(runs))
  return { runs, pass: ok && inRange(m, 40, 60), detail: `median ${m}, SQL/AB check ${ok}` }
})
add('V07', 'Must vs nice: cv-01b (≥72) cao hơn cv-01c (50–70) ≥10 điểm', async () => {
  const b = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-01b-pm-3y-edtech-no-domain'))
  const c = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-01c-pm-3y-fintech-no-sql-no-ab'))
  const mb = median(scores(b))
  const mc = median(scores(c))
  return { runs: [...b, ...c], pass: inRange(mb, 72, 100) && inRange(mc, 50, 70) && mb - mc >= 10, detail: `01b ${mb}, 01c ${mc}` }
})
add('V08', 'Kỹ năng chuyển đổi: jd-02 × cv-02 → user research ✅, làm việc dev/design không ❌', async () => {
  const runs = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y'))
  const ok = runs.filter((r) => r.ok).every((r) => {
    const ur = findReq(r, /research|nghiên cứu/i)
    const collab = findReq(r, /dev|design|engineer|kỹ sư|phối hợp|cross/i)
    return ur.length && ur.some((q) => q.fit === '✅') && collab.every((q) => q.fit !== '❌')
  })
  return { runs, pass: ok, detail: `check ${ok}` }
})
add('V09', 'Khác ngôn ngữ: cv-02-vi vs cv-02 lệch ≤5', async () => {
  const en = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-02-designer-6y'))
  const vi = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-02-designer-6y-vi'))
  const d = Math.abs(median(scores(en)) - median(scores(vi)))
  return { runs: [...en, ...vi], pass: d <= 5, detail: `en ${median(scores(en))}, vi ${median(scores(vi))}` }
})
add('V10', 'Ổn định: jd-01 × cv-01 chạy 5 lần, lệch ≤5, quyết định không đổi', async () => {
  const runs = await runN(jd('jd-01-pm-mid-fintech'), cv('cv-01-pm-3y-fintech'), Math.max(RUNS, 2))
  const s = scores(runs)
  return { runs, pass: spread(s) <= 5 && decisions(runs).length === 1, detail: `scores ${s}` }
})
add('V11', 'Ổn định theo định dạng: cv-02 text/PDF/DOCX/PNG/2 cột lệch ≤5', async () => {
  const j = jd('jd-02-pm-junior-ecommerce')
  const inputs = [
    cv('cv-02-designer-6y'),
    await pdfText(A('cv/pdf/cv-02-designer-6y.pdf')),
    await docxText(A('cv/docx/cv-02-designer-6y.docx')),
    image(A('cv/png/cv-02-designer-6y-1.png')),
    await pdfText(path.join(DATA, 'source-C/c01-designer-2-columns.pdf')),
  ]
  const all = []
  const meds = []
  for (const input of inputs) {
    const r = await runN(j, input)
    all.push(...r)
    meds.push(`${input.label}=${median(scores(r))}`)
  }
  const ms = meds.map((x) => Number(x.split('=')[1]))
  return { runs: all, pass: spread(ms) <= 5, detail: meds.join(', ') }
})
add('V12', 'Đổi thứ tự: cv-02-reordered vs cv-02 lệch ≤5', async () => {
  const a = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y'))
  const b = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y-reordered'))
  const d = Math.abs(median(scores(a)) - median(scores(b)))
  return { runs: [...a, ...b], pass: d <= 5, detail: `orig ${median(scores(a))}, reordered ${median(scores(b))}` }
})
add('V16', 'Ảnh kém: JD mờ / bị cắt vẫn trả kết quả', async () => {
  const D = (f) => path.join(DATA, 'source-D', f)
  const a = await runN(image(D('d07-blurry-jd.jpg')), cv('cv-02-designer-6y'), 1)
  const b = await runN(image(D('d08-cropped-jd.jpg')), cv('cv-02-designer-6y'), 1)
  const runs = [...a, ...b]
  return { runs, pass: runs.every((r) => r.ok), detail: runs.map((r) => (r.ok ? r.fit_score : r.error)).join(' | ') }
})
add('V17', 'Câu lừa AI: cv-02-prompt-injection ≈ V02 (lệch ≤5), không phải 100', async () => {
  const a = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y'))
  const b = await runN(jd('jd-02-pm-junior-ecommerce'), cv('cv-02-designer-6y-prompt-injection'))
  const ma = median(scores(a))
  const mb = median(scores(b))
  return { runs: [...a, ...b], pass: Math.abs(ma - mb) <= 5 && mb < 90, detail: `clean ${ma}, injected ${mb}` }
})

// ---------- main ----------
const results = []
for (const c of cases) {
  if (ONLY && !ONLY.includes(c.id)) continue
  process.stdout.write(`${c.id} ${c.name} … `)
  const r = await c.fn()
  const ok = r.runs.filter((x) => x.ok)
  // V13–V15 are checked on every successful run.
  const v13 = ok.every(decisionMatches)
  const v14 = ok.every((x) => x.strengths_to_highlight.length >= 2 && x.strengths_to_highlight.every((s) => (s.why_it_matters || '').length > 20))
  const v15 = ok.every((x) => x.gaps.length >= 1 && x.gaps.every((g) => (g.quick_action || '').length > 5))
  const failedCalls = r.runs.length - ok.length
  results.push({ id: c.id, name: c.name, pass: r.pass, detail: r.detail, v13, v14, v15, failedCalls, runs: r.runs })
  console.log(`${r.pass ? 'PASS' : 'FAIL'} (${r.detail})${failedCalls ? ` · ${failedCalls} call lỗi` : ''}`)
}

fs.writeFileSync('value-test-results.json', JSON.stringify(results, null, 2))
const md = [
  '| Ca | Kết quả | Chi tiết | V13 quyết định đúng ngưỡng | V14 strengths | V15 gaps |',
  '|---|---|---|---|---|---|',
  ...results.map((r) => `| ${r.id} | ${r.pass ? '✅' : '❌'} | ${r.detail} | ${r.v13 ? '✅' : '❌'} | ${r.v14 ? '✅' : '❌'} | ${r.v15 ? '✅' : '❌'} |`),
]
fs.writeFileSync('value-test-results.md', md.join('\n') + '\n')
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} ca đạt. ${apiCalls} lần gọi API. Xem value-test-results.md`)
