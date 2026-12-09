// Error → action table from the "Handoff cho dev" board.
// Rule: 1 primary action (fastest way to a result) + at most 2 secondary
// links under "Cách khác ▾". Same action = same code id; the label may add
// context when that helps fix the error ("Chọn file dưới 10MB").
//
// kind: 'error' (blocking) | 'warning' (blocking) | 'info' (not blocking).
// Unknown errors ("Dự phòng") use kind 'error' (Mya, 2026-12-02: Fallback
// merged into Error).
//
// error_type and action ids must match the problem brief, section 9.3.

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')}MB`

export const ERRORS = {
  password_protected: {
    kind: 'error',
    stage: 'read',
    title: () => 'File đang có mật khẩu nên app không đọc được.',
    body: () => 'Bạn mở file rồi copy nội dung vào đây nhé.',
    primary: { action: 'paste_text', label: 'Dán text' },
    secondary: [
      { action: 'replace_file', label: 'Chọn file đã mở khoá' },
      { action: 'capture_pages', label: 'Chụp ảnh các trang' },
    ],
  },
  too_short: {
    kind: 'warning',
    stage: 'read',
    title: (d) => `App chỉ đọc được ${d.chars} ký tự, chưa đủ 200 ký tự để phân tích chính xác.`,
    body: () => 'Bạn có thể bổ sung ngay trong phần nội dung đã đọc.',
    primary: { action: 'add_content', label: 'Bổ sung nội dung' },
    secondary: [
      { action: 'replace_file', label: 'Chọn file khác' },
      { action: 'paste_text', label: 'Dán text' },
    ],
  },
  empty_file: {
    kind: 'warning',
    stage: 'read',
    title: () => 'File này không có chữ nào để đọc.',
    body: () => 'Bạn thử file khác hoặc dán nội dung vào ô nhé.',
    primary: { action: 'replace_file', label: 'Chọn file khác' },
    secondary: [{ action: 'paste_text', label: 'Dán text' }],
  },
  unsupported_format: {
    kind: 'error',
    stage: 'read',
    title: (d) => `App chưa đọc được file ${d.ext}.`,
    body: () => 'App đọc được PDF, DOCX, JPG, PNG, HEIC. Hãy lưu lại file sang một trong các dạng này.',
    primary: { action: 'replace_file', label: 'Chọn file DOCX/PDF' },
    secondary: [
      { action: 'paste_text', label: 'Dán text' },
      { action: 'capture_pages', label: 'Chụp ảnh các trang' },
    ],
  },
  file_too_large: {
    kind: 'error',
    stage: 'read',
    title: (d) => `File nặng ${mb(d.size)}, quá giới hạn 10MB.`,
    body: () => 'Hãy nén PDF hoặc chỉ xuất các trang cần thiết.',
    primary: { action: 'replace_file', label: 'Chọn file dưới 10MB' },
    secondary: [
      { action: 'paste_text', label: 'Dán text' },
      { action: 'capture_pages', label: 'Chụp ảnh các trang' },
    ],
  },
  images_total_too_large: {
    kind: 'error',
    stage: 'image',
    title: (d) => `Tổng ảnh ${mb(d.total)}, quá 3.5MB (cần bớt khoảng ${mb(Math.max(d.over, 0.1 * 1024 * 1024))}).`,
    body: () => 'Bấm × để xoá bớt ảnh, hoặc chụp lại ít ảnh hơn mà vẫn đủ nội dung.',
    primary: { action: 'replace_images', label: 'Chọn lại ảnh' },
    secondary: [
      { action: 'replace_file', label: 'Chọn file PDF/DOCX' },
      { action: 'paste_text', label: 'Dán text' },
    ],
  },
  scanned_pdf: {
    kind: 'info',
    stage: 'read',
    title: (d) =>
      d.pages > d.count
        ? `File scan có ${d.pages} trang, app chỉ đọc ${d.count} trang đầu.`
        : `Đây là file scan, app đã chuyển thành ${d.count} ảnh để đọc.`,
    body: (d) =>
      d.pages > d.count
        ? `Nếu nội dung quan trọng nằm ở trang ${d.count + 1} trở đi, hãy dán text thay thế.`
        : 'Bạn không cần làm gì thêm.',
    primary: null,
    secondary: [
      { action: 'view_images', label: 'Xem ảnh' },
      { action: 'paste_text', label: 'Dán text thay thế' },
    ],
  },
  unknown_read: {
    kind: 'error',
    stage: 'read',
    title: () => 'App chưa đọc được file này.',
    body: () => 'Bạn thử file khác hoặc dán nội dung vào ô nhé.',
    primary: { action: 'replace_file', label: 'Chọn file khác' },
    secondary: [
      { action: 'paste_text', label: 'Dán text' },
      { action: 'capture_pages', label: 'Chụp ảnh các trang' },
    ],
  },
  unknown_image: {
    kind: 'error',
    stage: 'image',
    title: () => 'Ảnh này chưa xử lý được.',
    body: () => 'Bạn thử ảnh khác hoặc dán nội dung vào ô nhé.',
    primary: { action: 'replace_images', label: 'Chọn ảnh khác' },
    secondary: [{ action: 'paste_text', label: 'Dán text' }],
  },
}

// Page-level errors from the analyze request (F19 + Dự phòng 3). The server
// sends `code`; each banner says the reason (title) and what to do (body).
// Every body ends by reassuring that the inputs are kept.
const KEPT = 'Dữ liệu bạn nhập vẫn được giữ.'
export const ANALYSIS_ERRORS = {
  network_error: {
    title: 'Không kết nối được máy chủ nên chưa phân tích được.',
    body: `Kiểm tra kết nối mạng rồi bấm Thử lại. ${KEPT}`,
  },
  out_of_credit: {
    title: 'App đang tạm hết lượt phân tích.',
    body: `Đây là lỗi phía app, không phải do dữ liệu của bạn. Vui lòng quay lại sau. ${KEPT}`,
  },
  config_error: {
    title: 'App đang gặp lỗi cấu hình.',
    body: `Đây là lỗi phía app, không phải do dữ liệu của bạn. Vui lòng quay lại sau. ${KEPT}`,
  },
  rate_limited: {
    title: 'Đang có quá nhiều lượt phân tích cùng lúc.',
    body: `Đợi khoảng 1 phút rồi bấm Thử lại. ${KEPT}`,
  },
  overloaded: {
    title: 'Máy chủ AI đang quá tải.',
    body: `Đợi vài phút rồi bấm Thử lại. ${KEPT}`,
  },
  timeout: {
    title: 'Phân tích mất quá lâu nên bị dừng.',
    body: `Bấm Thử lại. Nếu vẫn lỗi, dán text thay cho ảnh để nhanh hơn. ${KEPT}`,
  },
  too_large: {
    title: 'Nội dung gửi lên quá nặng.',
    body: `Bớt ảnh hoặc dán text thay cho ảnh rồi thử lại. ${KEPT}`,
  },
  unreadable_input: {
    title: 'Không đọc được chữ trong ảnh.',
    body: `Dùng ảnh rõ nét hơn hoặc dán text rồi thử lại. ${KEPT}`,
  },
  bad_output: {
    title: 'AI trả về kết quả bị lỗi.',
    body: `Bấm Thử lại, lần sau thường sẽ được. ${KEPT}`,
  },
  invalid_input: {
    title: 'Thiếu JD hoặc CV nên chưa phân tích được.',
    body: `Kiểm tra lại 2 ô rồi thử lại. ${KEPT}`,
  },
  unknown_analysis: {
    title: 'Chưa phân tích được do lỗi không xác định.',
    body: `Bấm Thử lại. Nếu vẫn lỗi, thử lại sau ít phút. ${KEPT}`,
  },
}

export function isBlocking(errorType) {
  return !!errorType && ERRORS[errorType]?.kind !== 'info'
}
