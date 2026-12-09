import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import type { SupabaseClient } from '@supabase/supabase-js'
import { extractDocx } from './extract/docx'
import { extractCsv, extractXlsx } from './extract/spreadsheet'
import { extractPdf } from './extract/pdf'
import { ocrImage } from './extract/ocr'
import { convertWithLibreOffice } from './extract/tools'
import { blocksToText, textToBlocks, type Block, type Extraction } from './types'
import { detectSections, matchUnit, parseDate, type DetectedSection, type OrgUnit } from './sections'
import { looksLikeWhatsApp, parseWhatsAppChat } from './whatsapp'
import { detectLanguage } from './language'
import { parseRollCall, type RollCallEntry } from './rollcall'

export interface DocRow {
  id: string
  batch_id: string | null
  parent_document_id: string | null
  storage_path: string | null
  original_filename: string
  file_kind: string
  department_id: string | null
  ward_id: string | null
  report_date: string | null
  shift: string
  metadata_source: string
  uploaded_by: string
  whatsapp_sent_at: string | null
  retry_count: number
}

import { PermanentError } from './errors'
export { PermanentError }

const BUCKET = 'reports'
const LOW_OCR_CONFIDENCE = 60
const ZIP_MAX_FILES = 3000
const ZIP_MAX_BYTES = 1024 * 1024 * 1024
const SUPPORTED_IN_ZIP = /\.(pdf|docx?|xlsx?|csv|jpe?g|png|webp|tiff?|txt)$/i
const PROCESSABLE = /\.(pdf|docx?|xlsx?|csv|jpe?g|png|webp|tiff?|txt)$/i

export const ext = (name: string) => (name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase()

export function kindOf(name: string): string {
  const e = ext(name)
  if (e === '.pdf') return 'pdf'
  if (e === '.docx') return 'docx'
  if (e === '.doc') return 'doc'
  if (e === '.xlsx') return 'xlsx'
  if (e === '.xls') return 'xls'
  if (e === '.csv') return 'csv'
  if (['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.heic'].includes(e)) return 'image'
  if (e === '.txt') return 'text'
  return 'other'
}

export async function processDocument(sb: SupabaseClient, doc: DocRow, units: OrgUnit[], log: (m: string) => void): Promise<void> {
  if (!doc.storage_path) throw new PermanentError('The original file is not stored')
  const { data: blob, error } = await sb.storage.from(BUCKET).download(doc.storage_path)
  if (error || !blob) throw new Error(`Could not download file: ${error?.message ?? 'unknown'}`)
  const buf = Buffer.from(await blob.arrayBuffer())
  const e = ext(doc.original_filename)

  // Archives and chat exports
  if (doc.file_kind === 'whatsapp_zip' || e === '.zip') return processZip(sb, doc, buf, units, log)
  if (doc.file_kind === 'whatsapp_txt' || (e === '.txt' && looksLikeWhatsApp(buf.toString('utf8')))) {
    return processChat(sb, doc, buf.toString('utf8'), new Map(), units, log)
  }

  const ex = await extract(buf, doc.file_kind, e)
  await saveExtraction(sb, doc, ex, units)
}

export async function extract(buf: Buffer, kind: string, e: string): Promise<Extraction> {
  switch (kind) {
    case 'docx': {
      const { blocks } = await extractDocx(buf)
      return { blocks, ocrUsed: false, warnings: [] }
    }
    case 'doc': {
      const { blocks } = await extractDocx(await convertWithLibreOffice(buf, '.doc', 'docx'))
      return { blocks, ocrUsed: false, warnings: ['Converted from the old Word format'] }
    }
    case 'xlsx': return { blocks: await extractXlsx(buf), ocrUsed: false, warnings: [] }
    case 'xls': return { blocks: await extractXlsx(await convertWithLibreOffice(buf, '.xls', 'xlsx')), ocrUsed: false, warnings: ['Converted from the old Excel format'] }
    case 'csv': return { blocks: extractCsv(buf.toString('utf8')), ocrUsed: false, warnings: [] }
    case 'pdf': return extractPdf(buf)
    case 'image': {
      if (e === '.heic') throw new PermanentError('iPhone HEIC photos cannot be read yet. Share the photo as JPEG (WhatsApp does this automatically) and upload again.')
      const r = await ocrImage(buf, e || '.png')
      return { blocks: textToBlocks(r.text), ocrUsed: true, ocrConfidence: r.confidence, warnings: [] }
    }
    case 'text': return { blocks: textToBlocks(buf.toString('utf8')), ocrUsed: false, warnings: [] }
    default: throw new PermanentError(`This file type (${e || 'unknown'}) cannot be processed`)
  }
}

function sectionRows(docId: string, sections: DetectedSection[], extra: Partial<Record<string, unknown>> = {}) {
  return sections.map((s) => ({
    document_id: docId,
    seq: s.seq,
    heading: s.heading,
    body: s.body,
    blocks: s.blocks,
    department_id: s.departmentId,
    ward_id: s.wardId,
    report_date: s.reportDate,
    report_time: s.reportTime,
    shift: s.shift,
    date_source: s.dateSource,
    ward_source: s.wardSource,
    detection_confidence: s.confidence,
    missing_items: s.missingItems,
    needs_review: s.needsReview,
    review_reason: s.reviewReason,
    ...extra,
  }))
}

async function insertChunks(sb: SupabaseClient, table: string, rows: Record<string, unknown>[], select?: string) {
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < rows.length; i += 300) {
    const q = sb.from(table).insert(rows.slice(i, i + 300))
    const { data, error } = select ? await q.select(select) : await q
    if (error) throw new Error(`Saving ${table} failed: ${error.message}`)
    if (data) out.push(...(data as unknown as Record<string, unknown>[]))
  }
  return out
}

/** Store extracted content and detected sections, and fill in document metadata nobody entered. */
async function saveExtraction(sb: SupabaseClient, doc: DocRow, ex: Extraction, units: OrgUnit[]) {
  const text = blocksToText(ex.blocks)
  const fromMessage = !!doc.whatsapp_sent_at
  const sections = text ? detectSections(ex.blocks, {
    units,
    documentWard: doc.department_id ? { departmentId: doc.department_id, wardId: doc.ward_id } : undefined,
    documentDate: doc.report_date,
    documentShift: doc.shift as DetectedSection['shift'],
  }).map((s) => (fromMessage && s.dateSource === 'document' ? { ...s, dateSource: 'message' as const, reviewReason: s.reviewReason?.replace('date taken from upload details, not the report', 'date taken from the WhatsApp message time') ?? null } : s)) : []

  const roll = text ? parseRollCall(text, units) : null
  const rollDate = roll ? parseDate(text) ?? doc.report_date ?? doc.whatsapp_sent_at?.slice(0, 10) ?? parseDate(doc.original_filename) : null
  if (roll) {
    // A roll-call list is a compliance record, not a ward report
    sections.length = 0
    ex.warnings.push(...await recordRollCall(sb, doc.id, roll, rollDate, null))
  }
  await sb.from('document_sections').delete().eq('document_id', doc.id)
  if (sections.length) await insertChunks(sb, 'document_sections', sectionRows(doc.id, sections))

  const inferred = inferMetadata(doc, sections)
  const reasons: string[] = [...ex.warnings, ...inferred.warnings]
  if (!text) reasons.push('No readable text was found')
  if (ex.ocrUsed && (ex.ocrConfidence ?? 0) < LOW_OCR_CONFIDENCE) reasons.push(`Low OCR confidence (${ex.ocrConfidence}%): check the text against the original`)
  if (sections.length && sections.every((s) => s.needsReview)) reasons.push('Ward or date could not be identified')
  const needsReview = (!!roll && !rollDate) || !text || (ex.ocrUsed && (ex.ocrConfidence ?? 0) < LOW_OCR_CONFIDENCE) || (sections.length > 0 && sections.every((s) => s.needsReview)) || inferred.warnings.length > 0

  await sb.from('documents').update({
    extracted_text: text,
    extracted_content: { blocks: ex.blocks },
    page_count: ex.pageCount ?? null,
    ocr_used: ex.ocrUsed,
    ocr_confidence: ex.ocrConfidence ?? null,
    section_count: sections.length,
    detected_language: detectLanguage(text),
    ...inferred.patch,
    processing_status: needsReview ? 'needs_review' : 'extracted',
    processing_error: reasons.length ? reasons.join('. ') : null,
    processed_at: new Date().toISOString(),
    locked_at: null, locked_by: null, next_attempt_at: null,
  }).eq('id', doc.id).throwOnError()
}

/**
 * When the uploader gave no department/date, take them from the report itself if all sections agree.
 * A guess taken earlier from a WhatsApp caption gives way to the report's own heading, and the
 * disagreement is reported for verification. Values a person entered or verified are never changed.
 */
export function inferMetadata(doc: Pick<DocRow, 'metadata_source' | 'department_id' | 'ward_id' | 'report_date' | 'shift'>, sections: DetectedSection[]): { patch: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = []
  if (doc.metadata_source === 'user_entered' || doc.metadata_source === 'user_verified') {
    const fromHeading = sections.filter((s) => s.wardSource === 'heading')
    if (doc.department_id && fromHeading.length && fromHeading.every((s) => s.departmentId !== doc.department_id)) {
      warnings.push('The department entered at upload differs from the department named in the report')
    }
    return { patch: {}, warnings }
  }
  const patch: Record<string, unknown> = {}
  const named = sections.filter((s) => s.wardSource === 'heading')
  const depts = new Set(named.map((s) => s.departmentId))
  const wards = new Set(named.map((s) => s.wardId))
  if (depts.size === 1) {
    const dept = [...depts][0]
    if (doc.department_id && doc.department_id !== dept) {
      warnings.push('The ward suggested by the WhatsApp message differs from the ward named in the report; the report heading was used')
    }
    if (doc.department_id !== dept) patch.department_id = dept
    const ward = wards.size === 1 ? [...wards][0] : null
    if (ward && ward !== doc.ward_id) patch.ward_id = ward
    else if (!ward && doc.department_id !== dept) patch.ward_id = null
  }
  const dates = sections.filter((s) => s.dateSource === 'explicit' && !s.reviewReason?.includes('typing error')).map((s) => s.reportDate!).sort()
  if (!doc.report_date && dates.length) patch.report_date = dates[0]
  const shifts = new Set(sections.map((s) => s.shift).filter((s) => s !== 'unknown'))
  if (doc.shift === 'unknown' && shifts.size === 1) patch.shift = [...shifts][0]
  if (Object.keys(patch).length) patch.metadata_source = 'ai_detected'
  return { patch, warnings }
}

/** WhatsApp chat: store every message, link attachments, and treat substantive messages as report sections. */
async function processChat(sb: SupabaseClient, doc: DocRow, chatText: string, files: Map<string, Buffer>, units: OrgUnit[], log: (m: string) => void) {
  const messages = parseWhatsAppChat(chatText)
  if (!messages.length) throw new PermanentError('No WhatsApp messages were found in this file')

  await sb.from('documents').delete().eq('parent_document_id', doc.id).is('storage_path', null) // stale duplicate placeholders
  await sb.from('document_sections').delete().eq('document_id', doc.id)
  await sb.from('whatsapp_messages').delete().eq('chat_document_id', doc.id)

  // Messages already imported from an earlier, overlapping export of the same group
  const fps = messages.map(messageFingerprint)
  const seen = new Map<string, string>()
  for (let i = 0; i < fps.length; i += 200) {
    const { data } = await sb.from('whatsapp_messages').select('id, fingerprint').in('fingerprint', fps.slice(i, i + 200)).is('duplicate_of', null).neq('chat_document_id', doc.id)
    for (const r of data ?? []) if (!seen.has(r.fingerprint)) seen.set(r.fingerprint, r.id)
  }
  const isRepeat = (i: number) => seen.has(fps[i])

  const msgRows = messages.map((m, i) => {
    const head = m.body.split('\n').slice(0, 4).join('\n')
    const unit = matchUnit(head, units, head) ?? (m.sender ? matchUnit(m.sender, units, m.sender) : null)
    return {
      chat_document_id: doc.id,
      line_number: m.lineNumber,
      sent_at: m.sentAt,
      sender: m.sender,
      body: m.body,
      attachment_filename: m.attachment,
      department_id: unit?.departmentId ?? doc.department_id,
      ward_id: unit?.kind === 'ward' ? unit.id : unit ? null : doc.ward_id,
      is_system_message: m.isSystem,
      fingerprint: fps[i],
      duplicate_of: seen.get(fps[i]) ?? null,
    }
  })
  const saved = await insertChunks(sb, 'whatsapp_messages', msgRows, 'id, line_number') as { id: string; line_number: number }[]
  const idByLine = new Map(saved.map((r) => [r.line_number, r.id]))

  // Substantive typed reports become sections
  const sectionData: Record<string, unknown>[] = []
  let seq = 0
  const rollCallNotes: string[] = []
  for (const [mi, m] of messages.entries()) {
    if (m.isSystem || isRepeat(mi)) continue
    const roll = parseRollCall(m.body, units)
    if (roll) {
      const date = parseDate(m.body) ?? m.sentAt?.slice(0, 10) ?? null
      rollCallNotes.push(...await recordRollCall(sb, doc.id, roll, date, idByLine.get(m.lineNumber) ?? null))
      continue
    }
    if (m.body.trim().length < 60) continue
    const msgDate = m.sentAt?.slice(0, 10) ?? null
    const head = m.body.split('\n').slice(0, 4).join('\n')
    const unit = matchUnit(head, units, head) ?? (m.sender ? matchUnit(m.sender, units, m.sender) : null)
    const secs = detectSections(textToBlocks(m.body), {
      units,
      documentWard: unit ? { departmentId: unit.departmentId, wardId: unit.kind === 'ward' ? unit.id : null } : doc.department_id ? { departmentId: doc.department_id, wardId: doc.ward_id } : undefined,
      documentDate: msgDate,
    })
    for (const s of secs) {
      seq++
      const fixed: DetectedSection = {
        ...s, seq,
        dateSource: s.dateSource === 'document' ? 'message' : s.dateSource,
        wardSource: s.wardSource === 'document' ? (unit ? 'message' : 'document') : s.wardSource,
        reviewReason: s.reviewReason?.replace('date taken from upload details, not the report', 'date taken from the WhatsApp message time') ?? null,
      }
      if (fixed.dateSource === 'message') { fixed.reviewReason = fixed.reviewReason?.replace(/;?\s*date taken from the WhatsApp message time/, '') || null }
      if (fixed.wardSource !== 'none') { fixed.needsReview = fixed.dateSource === 'none'; fixed.missingItems = fixed.missingItems.filter((x) => x !== 'ward') }
      sectionData.push(...sectionRows(doc.id, [fixed], { whatsapp_message_id: idByLine.get(m.lineNumber) ?? null }))
    }
  }
  if (sectionData.length) await insertChunks(sb, 'document_sections', sectionData)

  // Attachments from a ZIP export become their own documents, linked to the message that shared them
  let attached = 0
  const usedFiles = new Set<string>()
  for (const m of messages) {
    if (!m.attachment) continue
    const data = files.get(m.attachment) ?? files.get(m.attachment.split('/').pop()!)
    if (!data) continue
    usedFiles.add(m.attachment)
    const head = m.body.split('\n').slice(0, 3).join('\n')
    const unit = matchUnit(head, units, head) ?? (m.sender ? matchUnit(m.sender, units, m.sender) : null)
    const childId = await storeChild(sb, doc, m.attachment, data, {
      whatsapp_sender: m.sender,
      whatsapp_sent_at: m.sentAt,
      report_date: parseDate(head) ?? m.sentAt?.slice(0, 10) ?? null,
      department_id: unit?.departmentId ?? doc.department_id,
      ward_id: unit?.kind === 'ward' ? unit.id : unit ? null : doc.ward_id,
    })
    const msgId = idByLine.get(m.lineNumber)
    if (childId && msgId) await sb.from('whatsapp_messages').update({ attachment_document_id: childId }).eq('id', msgId)
    attached++
  }
  // Files in the export that no message mentions are still kept
  for (const [name, data] of files) {
    if (usedFiles.has(name) || !PROCESSABLE.test(name)) continue
    await storeChild(sb, doc, name, data, { department_id: doc.department_id, ward_id: doc.ward_id })
    attached++
  }

  const repeats = messages.filter((_, i) => isRepeat(i)).length
  const dates = messages.map((m) => m.sentAt).filter(Boolean).sort() as string[]
  const missingMedia = messages.filter((m) => m.mediaOmitted).length
  const notes: string[] = []
  if (repeats) notes.push(`${repeats} message(s) were already imported from an earlier export and are not counted again`)
  if (missingMedia) notes.push(`${missingMedia} attachment(s) were exported without media; export again with "Include media" to read them`)
  const missingFiles = messages.filter((m) => m.attachment && !files.has(m.attachment) && !files.has(m.attachment.split('/').pop()!)).length
  if (missingFiles) notes.push(`${missingFiles} attachment(s) mentioned in the chat were not in the upload`)
  notes.push(...rollCallNotes)

  await sb.from('documents').update({
    extracted_text: chatText.slice(0, 2_000_000),
    extracted_content: { whatsapp: { messages: messages.length, repeated: repeats, first: dates[0] ?? null, last: dates[dates.length - 1] ?? null, attachments: attached } },
    section_count: sectionData.length,
    detected_language: detectLanguage(chatText.slice(0, 200_000)),
    report_date: doc.report_date ?? dates[0]?.slice(0, 10) ?? null,
    file_kind: doc.file_kind === 'whatsapp_zip' ? 'whatsapp_zip' : 'whatsapp_txt',
    processing_status: 'extracted',
    processing_error: notes.length ? notes.join('. ') : null,
    processed_at: new Date().toISOString(),
    locked_at: null, locked_by: null, next_attempt_at: null,
  }).eq('id', doc.id).throwOnError()
  log(`chat: ${messages.length} messages, ${sectionData.length} report sections, ${attached} attachments`)
}

/** Same time, sender, text and attachment = same message, whichever export it came from. */
export function messageFingerprint(m: { sentAt: string | null; sender: string | null; body: string; attachment: string | null }): string {
  return createHash('sha256').update([m.sentAt ?? '', m.sender ?? '', m.body.replace(/\s+/g, ' ').trim(), m.attachment ?? ''].join('\u0001')).digest('hex').slice(0, 32)
}

/** ZIP: a WhatsApp export (chat + media) or a plain archive of reports. */
async function processZip(sb: SupabaseClient, doc: DocRow, buf: Buffer, units: OrgUnit[], log: (m: string) => void) {
  let zip: JSZip
  try { zip = await JSZip.loadAsync(buf) } catch { throw new PermanentError('The ZIP file is damaged or password-protected') }
  const entries = Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith('__MACOSX') && !f.name.split('/').pop()!.startsWith('.'))
  if (entries.length > ZIP_MAX_FILES) throw new PermanentError(`The ZIP contains more than ${ZIP_MAX_FILES} files`)
  const files = new Map<string, Buffer>()
  let total = 0
  let chat: string | null = null
  for (const f of entries) {
    const base = f.name.split('/').pop()!
    if (!SUPPORTED_IN_ZIP.test(base)) continue
    const data = await f.async('nodebuffer')
    total += data.length
    if (total > ZIP_MAX_BYTES) throw new PermanentError('The ZIP is larger than 1 GB when unpacked')
    if (base.toLowerCase().endsWith('.txt') && chat === null && looksLikeWhatsApp(data.toString('utf8', 0, 4000))) {
      chat = data.toString('utf8')
      continue
    }
    files.set(base, data)
  }
  if (chat !== null) return processChat(sb, { ...doc, file_kind: 'whatsapp_zip' }, chat, files, units, log)

  // Plain archive: every report inside becomes its own document
  let n = 0
  for (const [name, data] of files) {
    if (!PROCESSABLE.test(name)) continue
    await storeChild(sb, doc, name, data, { department_id: doc.department_id, ward_id: doc.ward_id, report_date: doc.report_date })
    n++
  }
  await sb.from('documents').update({
    extracted_content: { archive: { files: n } },
    processing_status: n ? 'extracted' : 'needs_review',
    processing_error: n ? null : 'The ZIP contains no supported report files',
    processed_at: new Date().toISOString(), locked_at: null, locked_by: null,
  }).eq('id', doc.id).throwOnError()
  log(`archive: ${n} files unpacked`)
}

/** Store an attachment as a child document (queued for its own processing). Duplicates are recorded, not re-stored. */
async function storeChild(sb: SupabaseClient, parent: DocRow, name: string, data: Buffer, meta: Record<string, unknown>): Promise<string | null> {
  const sha = createHash('sha256').update(data).digest('hex')
  const safe = name.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(-120) || 'file'
  const { data: existing } = await sb.from('documents').select('id').eq('sha256', sha).is('duplicate_of', null).limit(1)
  const isDup = !!existing?.length
  let path: string | null = null
  if (!isDup) {
    path = `${parent.uploaded_by}/${parent.batch_id ?? 'archive'}/${parent.id}/${sha.slice(0, 16)}-${safe}`
    const up = await sb.storage.from(BUCKET).upload(path, data, { contentType: mime(name), upsert: true })
    if (up.error) throw new Error(`Could not store attachment ${name}: ${up.error.message}`)
  }
  const fromMessage = meta.whatsapp_sent_at || meta.whatsapp_sender
  const { data: row, error } = await sb.from('documents').upsert({
    batch_id: parent.batch_id,
    parent_document_id: parent.id,
    storage_path: path,
    original_filename: name,
    mime_type: mime(name),
    file_kind: kindOf(name),
    file_size: data.length,
    sha256: sha,
    uploaded_by: parent.uploaded_by,
    metadata_source: fromMessage || meta.department_id ? 'ai_detected' : 'unknown',
    processing_status: 'uploaded',
    ...meta,
  }, { onConflict: 'storage_path', ignoreDuplicates: false }).select('id').single()
  if (error) throw new Error(`Could not register attachment ${name}: ${error.message}`)
  return row?.id ?? null
}

function mime(name: string): string {
  const e = ext(name)
  return ({ '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.doc': 'application/msword',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel', '.csv': 'text/csv',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.txt': 'text/plain' } as Record<string, string>)[e] ?? 'application/octet-stream'
}

export type { Block }

/**
 * Saves a ✅/❎ roll-call as daily submission marks per ward and keeps each ward's in-charge name
 * up to date. Marks a user corrected by hand are never overwritten. Returns notes for the document.
 */
export async function recordRollCall(sb: SupabaseClient, documentId: string, entries: RollCallEntry[], date: string | null, messageId: string | null): Promise<string[]> {
  const notes: string[] = []
  const wards = entries.filter((e) => e.unit?.kind === 'ward')
  const unmatched = entries.filter((e) => e.unit?.kind !== 'ward')
  if (unmatched.length) notes.push(`Roll-call: ward not recognised for ${unmatched.map((e) => `"${e.unitText}"`).join(', ')}; add it as an alias in Settings`)
  for (const e of wards) if (e.inCharge) await sb.from('wards').update({ in_charge_name: e.inCharge }).eq('id', e.unit!.id)
  if (!date) {
    notes.push('Roll-call found but its date is unknown, so submissions were not recorded')
    return notes
  }
  const { data: manual } = await sb.from('ward_submissions').select('ward_id').eq('report_date', date).eq('source', 'user')
  const keep = new Set((manual ?? []).map((r) => r.ward_id))
  const rows = wards.filter((e) => !keep.has(e.unit!.id)).map((e) => ({
    ward_id: e.unit!.id,
    department_id: e.unit!.departmentId,
    report_date: date,
    submitted: e.submitted,
    in_charge_name: e.inCharge,
    source: 'roll_call',
    source_document_id: documentId,
    whatsapp_message_id: messageId,
    source_line: e.line.slice(0, 300),
  }))
  if (rows.length) await sb.from('ward_submissions').upsert(rows, { onConflict: 'ward_id,report_date' }).throwOnError()
  const yes = wards.filter((e) => e.submitted).length
  notes.push(`Roll-call for ${date}: ${yes} of ${wards.length} wards marked as reported`)
  return notes
}
