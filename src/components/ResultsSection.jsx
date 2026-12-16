import { useState } from 'react'
import { track } from '../lib/analytics'

const DECISION_CLASS = {
  Apply: 'decision-apply',
  Consider: 'decision-consider',
  Skip: 'decision-skip',
}

const ARC_RADIUS = 52
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS

function FitScoreArc({ fitScore, decision }) {
  const clamped = Math.max(0, Math.min(100, fitScore))
  const dashOffset = ARC_CIRCUMFERENCE * (1 - clamped / 100)

  return (
    <div className={`fit-score-arc ${DECISION_CLASS[decision] || ''}`}>
      <div className="fit-score-arc-ring">
        <svg viewBox="0 0 120 120" className="fit-score-arc-svg">
          <circle className="fit-score-arc-track" cx="60" cy="60" r={ARC_RADIUS} />
          <circle
            className="fit-score-arc-progress"
            cx="60"
            cy="60"
            r={ARC_RADIUS}
            strokeDasharray={ARC_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="fit-score-arc-center">
          <span className="fit-score-arc-value">{fitScore}%</span>
        </div>
      </div>
      <div className="fit-score-arc-info">
        <span className="fit-score-arc-caption">Mức độ phù hợp</span>
        <span className="fit-score-arc-decision">{decision}</span>
      </div>
    </div>
  )
}

function buildCopyText({ result, jdMode, jdText, profileMode, profileText }) {
  // For image inputs the API returns the transcribed text (result.source_texts).
  const jdSection = jdMode === 'image' ? result.source_texts?.jd || '[Không đọc được JD từ ảnh]' : jdText
  const profileSection =
    profileMode === 'image' ? result.source_texts?.profile || '[Không đọc được CV từ ảnh]' : profileText

  const requirementsText = result.requirements
    .map((r) => `- [${r.priority || 'must'}] ${r.fit} ${r.item}${r.note ? ` — ${r.note}` : ''}`)
    .join('\n')

  const strengthsText = result.strengths_to_highlight
    .map((s) => `- ${s.strength} — ${s.why_it_matters}`)
    .join('\n')

  const gapsText = result.gaps.map((g) => `- ${g.gap} (Gợi ý: ${g.quick_action})`).join('\n')

  return `Bạn là chuyên gia tuyển dụng và viết CV. Hãy cập nhật CV của tôi để phù hợp với JD dưới đây.

# INPUT
## JD
${jdSection}

## CV hiện tại
${profileSection}

## Phân tích Fit Check (fit ${result.fit_score}%, ${result.decision})
Lý do: ${result.score_reasoning}

Yêu cầu của JD ([must] = bắt buộc, [nice] = lợi thế; ✅ đáp ứng, ⚠️ một phần, ❌ chưa):
${requirementsText}

Điểm mạnh nên nhấn mạnh:
${strengthsText}

Gap cần xử lý:
${gapsText}

# QUY TẮC BẮT BUỘC
1. Chỉ dùng sự thật có trong CV. KHÔNG bịa kinh nghiệm, số liệu, công cụ hay chức danh.
2. Với yêu cầu ❌/⚠️: nếu CV có bằng chứng liên quan thì viết lại để làm rõ. Nếu thật sự không có thì KHÔNG thêm vào CV, đưa vào mục "Gap thật sự" và hỏi tôi.
3. Ưu tiên yêu cầu [must] trước [nice].
4. Dùng từ khóa của JD một cách tự nhiên (thân thiện ATS), không nhồi từ khóa.
5. Giữ cấu trúc và thứ tự CV gốc. Mỗi bullet: hành động + kết quả đo được (chỉ dùng số liệu có trong CV gốc); tối đa 25 từ (khoảng 1–2 dòng), 1 ý duy nhất; bắt đầu bằng động từ hành động; mỗi vị trí công việc tối đa 5 bullet.
6. Viết CV bằng ngôn ngữ của JD.

# OUTPUT (theo đúng thứ tự)
A. CV hoàn chỉnh đã cập nhật.
B. "Gap thật sự": yêu cầu mà CV không có bằng chứng, kèm câu hỏi để tôi bổ sung nếu có.
C. Tối đa 3 gợi ý ngắn để chuẩn bị phỏng vấn cho các gap còn lại.`
}

function ResultsSection({ loading, error, result, jdMode, jdText, profileMode, profileText }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    const text = buildCopyText({ result, jdMode, jdText, profileMode, profileText })
    const props = {
      decision: result.decision,
      fit_score: result.fit_score,
      jd_mode: jdMode,
      cv_mode: profileMode,
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      track('optimize_copy_clicked', { ...props, copy_success: true })
    } catch {
      setCopied(false)
      track('optimize_copy_clicked', { ...props, copy_success: false })
    }
  }

  return (
    <div className="panel results-panel">
      <h2>Kết quả phân tích</h2>

      {loading && <p className="placeholder-text">Đang phân tích...</p>}

      {!loading && error && <p className="error-text">{error}</p>}

      {!loading && !error && !result && (
        <p className="placeholder-text">Kết quả sẽ hiển thị ở đây sau khi phân tích.</p>
      )}

      {!loading && !error && result && (
        <div className="results-content">
          <FitScoreArc fitScore={result.fit_score} decision={result.decision} />

          <p className="score-reasoning">{result.score_reasoning}</p>

          <div className="table-wrapper">
            <table className="requirements-table">
              <thead>
                <tr>
                  <th>Yêu cầu</th>
                  <th>Fit</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {result.requirements.map((r, idx) => (
                  <tr key={idx}>
                    <td>{r.item}</td>
                    <td>{r.fit}</td>
                    <td>{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ideal-candidate">
            <h3>Chân dung ứng viên lý tưởng</h3>
            <p>{result.ideal_candidate}</p>
          </div>

          <div className="strengths">
            <h3>Điểm mạnh nên nhấn mạnh</h3>
            <ul>
              {result.strengths_to_highlight.map((s, idx) => (
                <li key={idx}>
                  <strong>{s.strength}</strong>
                  <span className="strength-why"> — {s.why_it_matters}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="gaps">
            <h3>Gaps chính</h3>
            <ul>
              {result.gaps.map((g, idx) => (
                <li key={idx}>
                  {g.gap}
                  <div className="gap-action">Gợi ý: {g.quick_action}</div>
                </li>
              ))}
            </ul>
          </div>

          {(result.decision === 'Apply' || result.decision === 'Consider') && (
            <div className="copy-block">
              <button type="button" className="copy-button" onClick={handleCopy}>
                {copied ? 'Đã copy!' : 'Copy prompt tối ưu CV'}
              </button>
              <span className="hint-text">Dán vào ChatGPT hoặc Claude</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default ResultsSection
