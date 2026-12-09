/**
 * Splits compiled ward reports into one section per ward/department report and detects the ward,
 * reporting date, time and shift of each section from its heading. Built from the BMH ward
 * management report format ("TAARIFA YA USIMAMIZI WA WODI …", "Tarehe: 30/11/2026 | Saa: 9:00 mchana").
 * Nothing is guessed silently: every detection records where it came from, and sections without a
 * ward or date are flagged for human verification.
 */
import { blocksToText, type Block } from './types'

export interface OrgUnit {
  id: string
  departmentId: string
  name: string
  aliases: string[]
  kind: 'ward' | 'department'
  /** false for support offices (Engineering, ICT, Procurement…) that are mentioned in reports but do not file ward reports */
  reports?: boolean
}

export interface DetectedSection {
  seq: number
  heading: string | null
  blocks: Block[]
  body: string
  departmentId: string | null
  wardId: string | null
  wardSource: 'heading' | 'body' | 'document' | 'message' | 'user' | 'none'
  reportDate: string | null
  dateSource: 'explicit' | 'inherited' | 'document' | 'message' | 'user' | 'none'
  reportTime: string | null
  shift: 'morning' | 'evening' | 'night' | 'day' | 'full_day' | 'unknown'
  confidence: number
  missingItems: string[]
  needsReview: boolean
  reviewReason: string | null
}

const REPORT_START = /(taarifa\s+ya\s+(usimamizi|utendaji|siku)|ward\s+report|daily\s+(ward|theatre)|theatre\s+report|benjamin\s+mkapa\s+hospital|taarifa\s+ya\s+wodi|usimamizi\s+wa\s+wodi)/i
// "IDARA YA …" starts a report only as a short capitalised title, not inside a sentence ("…kwa idara ya manunuzi")
const IDARA_TITLE = /^\s*IDARA\s+YA\s+[A-Z]/
const DATE_RE = /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.–-]\s*(20\d{2})/
const TIME_RE = /saa\s*[:.]?\s*(\d{1,2}[:.]\d{2})\s*(asubuhi|mchana|jioni|usiku|alasiri)?|(\d{1,2}[:.]\d{2})\s*(hrs|am|pm)/i

/** Normalise for alias matching: lower case, unify spacing and punctuation. */
export function norm(s: string): string {
  return ` ${s.toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9&]+/g, ' ').trim()} `
}

/** Find the most specific ward/department named in a piece of text. Longer aliases win; wards beat departments. */
export function matchUnit(text: string, units: OrgUnit[], raw = text): OrgUnit | null {
  const t = norm(text)
  let best: { u: OrgUnit; score: number } | null = null
  for (const u of units) {
    for (const alias of [u.name, ...u.aliases]) {
      const a = norm(alias)
      if (a.trim().length < 2) continue
      // very short aliases (ICU, NCU, IF…) must appear in capitals in the original text
      if (a.trim().length <= 3 && !new RegExp(`(^|[^A-Za-z])${escapeRe(alias.trim())}([^A-Za-z]|$)`).test(raw)) continue
      if (!t.includes(a)) continue
      // wards beat departments, reporting units beat support offices, then the longest alias wins
      const score = a.length + (u.kind === 'ward' ? 40 : 0) + (u.reports === false ? 0 : 20)
      if (!best || score > best.score) best = { u, score }
    }
  }
  return best?.u ?? null
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function parseDate(text: string): string | null {
  const m = text.match(DATE_RE)
  if (!m) return null
  const d = +m[1], mo = +m[2], y = +m[3]
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCMonth() !== mo - 1) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function detectShift(text: string): DetectedSection['shift'] {
  const t = text.toLowerCase()
  if (/shift\s+ya\s+usiku|night\s+shift|\busiku\b|\bnight\b/.test(t)) return 'night'
  if (/asubuhi\s+na\s+mchana|morning\s+and\s+afternoon/.test(t)) return 'day'
  if (/\bjioni\b|\bevening\b/.test(t)) return 'evening'
  if (/\bmchana\b|\balasiri\b|afternoon/.test(t)) return 'day'
  if (/\basubuhi\b|\bmorning\b/.test(t)) return 'morning'
  if (/saa\s*24|24\s*(hrs|hours|saa)/.test(t)) return 'full_day'
  return 'unknown'
}

function blockText(b: Block): string {
  return b.kind === 'paragraph' ? b.text : b.kind === 'table' ? b.rows.map((r) => r.join(' | ')).join('\n') : ''
}

function isShortHeading(b: Block): boolean {
  if (b.kind !== 'paragraph') return false
  const t = b.text.trim()
  if (t.length > 90 || t.length < 2) return false
  const letters = t.replace(/[^A-Za-z]/g, '')
  if (!letters) return false
  return b.heading === true || letters.replace(/[^A-Z]/g, '').length / letters.length > 0.75
}

const SECTION_HEADING = /^\s*\d*\s*[.)]?\s*(mafanikio|changamoto|hatua|wagonjwa|huduma|vipimo|shughuli|challenges|achievements|other important|shift handover|recommendation|jedwali|pressure sores?|long[- ]stay)/i

/**
 * Split blocks into sections. A new section starts at a report title ("TAARIFA YA USIMAMIZI WA WODI",
 * "DAILY WARD REPORT", "BENJAMIN MKAPA HOSPITAL") or at a short capitalised line naming a ward or
 * department that is not a sub-heading such as "CHANGAMOTO" or "MAFANIKIO".
 */
export function splitSections(blocks: Block[], units: OrgUnit[]): Block[][] {
  const sections: Block[][] = []
  let cur: Block[] = []
  let curHasContent = false
  const startNew = () => { if (cur.length) sections.push(cur); cur = []; curHasContent = false }

  for (const b of blocks) {
    if (b.kind === 'page') continue
    const text = blockText(b)
    const isTitle = b.kind === 'paragraph' && text.length < 160 && (REPORT_START.test(text) || (IDARA_TITLE.test(text) && isShortHeading(b)))
    const reportingUnits = units.filter((u) => u.reports !== false)
    const namesUnit = isShortHeading(b) && !SECTION_HEADING.test(text) && !!matchUnit(text, reportingUnits, text)
    const isDateOnly = b.kind === 'paragraph' && /^\s*(tarehe[:\s]*)?\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*20\d{2}\s*$/i.test(text)
    if ((isTitle || namesUnit || isDateOnly) && curHasContent) startNew()
    cur.push(b)
    if (!(isTitle || namesUnit || isDateOnly)) curHasContent = true
  }
  startNew()
  return sections.filter((s) => s.some((b) => blockText(b).trim().length > 0))
}

export interface DetectContext {
  units: OrgUnit[]
  /** Values the uploader entered for the whole document */
  documentWard?: { departmentId: string | null; wardId: string | null }
  documentDate?: string | null
  documentShift?: DetectedSection['shift']
}

const EXPECTED: [string, RegExp][] = [
  ['achievements', /mafanikio|achievement/i],
  ['challenges', /changamoto|challenge/i],
  ['follow_up_actions', /hatua\s+za|ufuatiliaji|action|follow[- ]?up|recommendation/i],
]

export function detectSections(blocks: Block[], ctx: DetectContext): DetectedSection[] {
  const raw = splitSections(blocks, ctx.units)
  let lastDate: string | null = null
  const out: DetectedSection[] = []
  raw.forEach((secBlocks, i) => {
    const headingBlocks: Block[] = []
    for (const b of secBlocks) {
      if (b.kind !== 'paragraph') break
      if (SECTION_HEADING.test(b.text) && headingBlocks.length) break
      headingBlocks.push(b)
      if (headingBlocks.length >= 4) break
    }
    const headingText = headingBlocks.map((b) => blockText(b)).join('\n')
    const body = blocksToText(secBlocks)

    // Ward / department
    let unit = headingText ? matchUnit(headingText, ctx.units, headingText) : null
    let wardSource: DetectedSection['wardSource'] = unit ? 'heading' : 'none'
    if (!unit && ctx.documentWard?.departmentId) wardSource = 'document'

    // Date
    let reportDate = parseDate(headingText)
    let dateSource: DetectedSection['dateSource'] = reportDate ? 'explicit' : 'none'
    if (!reportDate) {
      const firstLines = body.split('\n').slice(0, 3).join('\n')
      reportDate = parseDate(firstLines)
      if (reportDate) dateSource = 'explicit'
    }
    if (reportDate) lastDate = reportDate
    else if (lastDate) { reportDate = lastDate; dateSource = 'inherited' }
    else if (ctx.documentDate) { reportDate = ctx.documentDate; dateSource = 'document' }

    const time = headingText.match(TIME_RE)
    let shift = detectShift(headingText)
    if (shift === 'unknown' && ctx.documentShift && ctx.documentShift !== 'unknown') shift = ctx.documentShift

    const missing = EXPECTED.filter(([, re]) => !re.test(body)).map(([k]) => k)
    if (!unit && wardSource !== 'document') missing.unshift('ward')
    if (!reportDate) missing.unshift('report_date')

    const reasons: string[] = []
    if (wardSource === 'none') reasons.push('ward or department not identified')
    if (dateSource === 'none') reasons.push('reporting date not stated')
    if (dateSource === 'inherited') reasons.push('date taken from an earlier section')
    if (dateSource === 'document') reasons.push('date taken from upload details, not the report')

    let confidence = 0.4
    if (wardSource === 'heading') confidence += 0.3
    if (dateSource === 'explicit') confidence += 0.25
    else if (dateSource === 'inherited' || dateSource === 'document') confidence += 0.1
    if (shift !== 'unknown') confidence += 0.05

    out.push({
      seq: i + 1,
      heading: headingText.split('\n').slice(0, 3).join(' · ').slice(0, 300) || null,
      blocks: secBlocks,
      body,
      departmentId: unit?.departmentId ?? ctx.documentWard?.departmentId ?? null,
      wardId: unit ? (unit.kind === 'ward' ? unit.id : null) : ctx.documentWard?.wardId ?? null,
      wardSource,
      reportDate,
      dateSource,
      reportTime: time ? `${time[1] ?? time[3]}${time[2] ? ' ' + time[2] : time[4] ? ' ' + time[4] : ''}` : null,
      shift,
      confidence: Math.min(1, Math.round(confidence * 1000) / 1000),
      missingItems: missing,
      needsReview: wardSource === 'none' || dateSource === 'none',
      reviewReason: reasons.length ? reasons.join('; ') : null,
    })
  })
  flagOutlierDates(out)
  return out
}

/** A stated date far from the other dates in the same compilation is probably a typing error: flag it. */
function flagOutlierDates(sections: DetectedSection[]) {
  const explicit = sections.filter((s) => s.dateSource === 'explicit' && s.reportDate).map((s) => s.reportDate!).sort()
  if (explicit.length < 3) return
  const median = Date.parse(explicit[Math.floor(explicit.length / 2)])
  const outliers = new Set<string>()
  for (const s of sections) {
    if (!s.reportDate) continue
    if (s.dateSource === 'inherited' && outliers.has(s.reportDate)) {
      s.needsReview = true
      s.reviewReason = [s.reviewReason, 'inherited a date that looks like a typing error'].filter(Boolean).join('; ')
      continue
    }
    if (s.dateSource !== 'explicit') continue
    const days = Math.abs(Date.parse(s.reportDate) - median) / 86_400_000
    if (days > 20) {
      outliers.add(s.reportDate)
      s.needsReview = true
      s.reviewReason = [s.reviewReason, `stated date ${s.reportDate} is ${Math.round(days)} days from the other reports in this file; possible typing error`].filter(Boolean).join('; ')
    }
  }
}
