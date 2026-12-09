import { runAnalysis } from './_lib/analyzeCore.js'

// Image inputs run two Claude calls (transcribe, then analyse), about
// 80–95s in total, so allow well beyond Vercel's default timeout.
export const config = {
  maxDuration: 180,
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  try {
    const result = await runAnalysis(req.body)
    res.status(200).json(result)
  } catch (error) {
    res.status(error.statusCode || 500).json({
      error: error.message || 'Đã xảy ra lỗi không xác định.',
      code: error.code || (error.statusCode === 400 ? 'invalid_input' : 'unknown_analysis'),
      raw: error.raw || String(error.message || 'unknown').slice(0, 120),
    })
  }
}
