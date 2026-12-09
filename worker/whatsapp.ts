/**
 * Parser for WhatsApp "Export chat" text files (Android and iPhone formats, 12/24-hour clocks,
 * multi-line messages, attachments with and without media).
 */

export interface ChatMessage {
  lineNumber: number
  sentAt: string | null      // ISO timestamp with the hospital's UTC offset
  sender: string | null
  body: string
  attachment: string | null  // file name inside the export, when an attachment was shared
  mediaOmitted: boolean      // exported "without media"
  isSystem: boolean
}

// [30/11/2026, 15:02:11] Name: text      (iPhone)
// 30/11/2026, 15:02 - Name: text         (Android)
// 11/30/26, 3:02 PM - Name: text
const LINE = /^‎?\[?(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s?([APap])\.?\s?[Mm]\.?)?\]?\s?(?:[-–]\s)?(.*)$/

const ATTACH_PATTERNS: RegExp[] = [
  /<attached:\s*([^>]+)>/i,                                        // iPhone
  /^‎?(.+?\.[A-Za-z0-9]{2,5})\s+\((?:file attached|faili imeambatishwa)\)/i, // Android (EN / SW)
  /^‎?(.+?\.[A-Za-z0-9]{2,5})\s+\(.*attached.*\)/i,
]
const MEDIA_OMITTED = /<(media omitted|picha imeachwa|vyombo vya habari vimeachwa)>|<.*omitted>/i

export interface ParseOptions {
  /** Hospital time zone offset, e.g. "+03:00" for Tanzania */
  utcOffset?: string
  /** Force day-first or month-first; detected from the file when not given */
  dayFirst?: boolean
}

interface RawStart { line: number; a: number; b: number; y: number; h: number; m: number; s: number; ampm?: string; rest: string }

export function parseWhatsAppChat(text: string, opts: ParseOptions = {}): ChatMessage[] {
  const offset = opts.utcOffset ?? '+03:00'
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const starts: (RawStart | null)[] = lines.map((l, i) => {
    const m = l.match(LINE)
    if (!m) return null
    return { line: i + 1, a: +m[1], b: +m[2], y: +m[3], h: +m[4], m: +m[5], s: m[6] ? +m[6] : 0, ampm: m[7]?.toUpperCase(), rest: m[8] ?? '' }
  })

  // Decide day-first vs month-first from the whole file (Tanzania default: day-first)
  let dayFirst = opts.dayFirst
  if (dayFirst === undefined) {
    const valid = starts.filter((s): s is RawStart => !!s)
    if (valid.some((s) => s.a > 12)) dayFirst = true
    else if (valid.some((s) => s.b > 12)) dayFirst = false
    else dayFirst = true
  }

  const messages: ChatMessage[] = []
  let current: ChatMessage | null = null
  lines.forEach((raw, i) => {
    const s = starts[i]
    if (!s) {
      if (current) current.body += (current.body ? '\n' : '') + raw
      return
    }
    if (current) messages.push(finish(current))
    const day = dayFirst ? s.a : s.b
    const month = dayFirst ? s.b : s.a
    const year = s.y < 100 ? 2000 + s.y : s.y
    let hour = s.h
    if (s.ampm === 'P' && hour < 12) hour += 12
    if (s.ampm === 'A' && hour === 12) hour = 0
    const valid = month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour < 24
    const iso = valid ? `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(s.m)}:${pad(s.s)}${offset}` : null

    // "Name: text" — names may contain colons rarely; take the first ": " after a plausible name
    const colon = s.rest.indexOf(': ')
    const looksLikeSender = colon > 0 && colon < 60
    current = {
      lineNumber: s.line,
      sentAt: iso,
      sender: looksLikeSender ? s.rest.slice(0, colon).replace(/^‎/, '').trim() : null,
      body: looksLikeSender ? s.rest.slice(colon + 2) : s.rest,
      attachment: null,
      mediaOmitted: false,
      isSystem: !looksLikeSender,
    }
  })
  if (current) messages.push(finish(current))
  return messages
}

function finish(m: ChatMessage): ChatMessage {
  const body = m.body.replace(/‎/g, '').trim()
  let attachment: string | null = null
  for (const p of ATTACH_PATTERNS) {
    const hit = body.match(p)
    if (hit) { attachment = hit[1].trim(); break }
  }
  // Android puts a caption on the next line after "(file attached)"
  const cleaned = attachment ? body.replace(/<attached:[^>]+>/i, '').replace(/^.+?\.[A-Za-z0-9]{2,5}\s+\([^)]*\)\s*/i, '').trim() : body
  return { ...m, body: cleaned, attachment, mediaOmitted: MEDIA_OMITTED.test(body) }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Is this text a WhatsApp export? (at least 2 of the first 20 non-empty lines look like message starts) */
export function looksLikeWhatsApp(text: string): boolean {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim()).slice(0, 20)
  return lines.filter((l) => LINE.test(l)).length >= Math.min(2, lines.length)
}
