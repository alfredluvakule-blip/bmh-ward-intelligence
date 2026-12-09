import type { FileKind } from './types'

export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.csv', '.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.heic', '.txt', '.zip']
export const MAX_FILE_BYTES = 100 * 1024 * 1024

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i).toLowerCase() : ''
}

/**
 * Decide what kind of file this is. WhatsApp exports are recognised by their usual names
 * ("WhatsApp Chat with ….txt" / ".zip", "_chat.txt") or, for .txt files, by their content.
 */
export function detectFileKind(name: string, firstLine?: string): FileKind {
  const ext = extensionOf(name)
  const lower = name.toLowerCase()
  const looksWhatsApp = lower.includes('whatsapp') || lower === '_chat.txt' || lower.endsWith('/_chat.txt')
  switch (ext) {
    case '.pdf': return 'pdf'
    case '.docx': return 'docx'
    case '.doc': return 'doc'
    case '.xlsx': return 'xlsx'
    case '.xls': return 'xls'
    case '.csv': return 'csv'
    case '.jpg': case '.jpeg': case '.png': case '.webp': case '.tif': case '.tiff': case '.heic': return 'image'
    case '.zip': return looksWhatsApp ? 'whatsapp_zip' : 'other'
    case '.txt':
      if (looksWhatsApp || (firstLine && isWhatsAppLine(firstLine))) return 'whatsapp_txt'
      return 'text'
    default: return 'other'
  }
}

/** Matches the first line of an Android or iOS WhatsApp export, e.g. "12/03/2025, 08:14 - Sister A: ..." or "[12/03/2025, 08:14:05] ..." */
export function isWhatsAppLine(line: string): boolean {
  return /^‎?\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2}(:\d{2})?(\s?[APap][Mm])?\]?\s?[-–]?\s?/.test(line.trim())
}

export function isAccepted(name: string): boolean {
  return ACCEPTED_EXTENSIONS.includes(extensionOf(name))
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** Make a filename safe for a storage key while keeping it recognisable. */
export function safeStorageName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(-120)
  return cleaned || 'file'
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Guess a reporting date from a filename such as "ICU report 12.03.2025.pdf" or "2025-03-12 EMD.docx". Returns YYYY-MM-DD or null. */
export function guessDateFromName(name: string): string | null {
  const iso = name.match(/(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})/)
  if (iso) return toIso(+iso[1], +iso[2], +iso[3])
  const dmy = name.match(/(\d{1,2})[-_.](\d{1,2})[-_.](20\d{2}|\d{2})(?!\d)/)
  if (dmy) {
    const y = dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3]
    return toIso(y, +dmy[2], +dmy[1])
  }
  // "30th December 2026", "1 Desemba 2026" (English or Kiswahili month names). A year is required:
  // without one the date is left for extraction rather than guessed.
  const named = name.toLowerCase().match(/(\d{1,2})(?:st|nd|rd|th)?[\s_-]+([a-z]+)[\s_,-]+(20\d{2})/)
  if (named) {
    const m = monthIndex(named[2])
    if (m) return toIso(+named[3], m, +named[1])
  }
  return null
}

const MONTHS: [string, string][] = [
  ['jan', 'januari'], ['feb', 'februari'], ['mar', 'machi'], ['apr', 'aprili'], ['may', 'mei'], ['jun', 'juni'],
  ['jul', 'julai'], ['aug', 'agosti'], ['sep', 'septemba'], ['oct', 'oktoba'], ['nov', 'novemba'], ['dec', 'desemba'],
]
function monthIndex(word: string): number | null {
  const i = MONTHS.findIndex(([en, sw]) => word.startsWith(en) || word === sw)
  return i >= 0 ? i + 1 : null
}

function toIso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null
  return dt.toISOString().slice(0, 10)
}

/** Guess the shift from words in a filename (English and Kiswahili). */
export function guessShiftFromName(name: string): 'morning' | 'evening' | 'night' | null {
  const n = name.toLowerCase()
  if (/night|usiku/.test(n)) return 'night'
  if (/evening|jioni/.test(n)) return 'evening'
  if (/morning|asubuhi/.test(n)) return 'morning'
  return null
}
