// Works out what a dropped/picked file really is from its first bytes
// (file signature), not only from its extension. A renamed file (F10, e.g.
// a .doc renamed to .pdf) is reported by its real format.

export const MAX_FILE_BYTES = 10 * 1024 * 1024

export const ACCEPT_ALL = '.pdf,.docx,.jpg,.jpeg,.png,.heic,.heif,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*'
export const ACCEPT_IMAGES = 'image/*,.heic,.heif'

function startsWith(bytes, sig, offset = 0) {
  if (bytes.length < offset + sig.length) return false
  return sig.every((b, i) => bytes[offset + i] === b)
}

function ascii(bytes, from, to) {
  return String.fromCharCode(...bytes.slice(from, to))
}

export function extensionOf(file) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(file?.name || '')
  return m ? `.${m[1].toLowerCase()}` : ''
}

// Returns one of: 'pdf' | 'docx' | 'jpg' | 'png' | 'heic' | 'other'.
// `realExt` is a human-readable name of the detected format, used in the
// "unsupported format" message when the extension lies (F10).
export async function detectFileType(file) {
  let bytes
  try {
    bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  } catch {
    bytes = new Uint8Array()
  }
  const ext = extensionOf(file)

  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return { kind: 'pdf', realExt: '.pdf' } // %PDF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { kind: 'jpg', realExt: '.jpg' }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { kind: 'png', realExt: '.png' }
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12).toLowerCase()
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { kind: 'heic', realExt: '.heic' }
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    // ZIP container: DOCX, but also XLSX, PPTX, Pages… Trust only .docx.
    if (ext === '.docx') return { kind: 'docx', realExt: '.docx' }
    return { kind: 'other', realExt: ext && ext !== '.pdf' ? ext : '.zip' }
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return { kind: 'other', realExt: '.doc' } // legacy Office
  if (startsWith(bytes, [0x3c, 0x3f, 0x78, 0x6d]) || startsWith(bytes, [0x3c, 0x73, 0x76, 0x67])) {
    return { kind: 'other', realExt: '.svg' }
  }
  // Some HEIC files from iOS share sheets arrive without a readable header in
  // the first bytes; fall back to the declared type for images only.
  if (/^image\/hei[cf]$/i.test(file.type || '') || ['.heic', '.heif'].includes(ext)) return { kind: 'heic', realExt: '.heic' }
  return { kind: 'other', realExt: ext || '(không rõ)' }
}

export function isImageKind(kind) {
  return kind === 'jpg' || kind === 'png' || kind === 'heic'
}

export function fileTypeLabel(kind) {
  return { pdf: 'pdf', docx: 'docx', jpg: 'jpg', png: 'png', heic: 'heic' }[kind] || 'other'
}
