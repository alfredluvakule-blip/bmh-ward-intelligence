import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Download, ExternalLink, MessageSquareText, Paperclip, RefreshCw, RotateCcw } from 'lucide-react'
import { supabase, logEvent } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useReferenceData } from '../lib/useReferenceData'
import { can } from '../lib/permissions'
import { FILE_KIND_LABELS, SHIFT_LABELS } from '../lib/labels'
import { fmtDate, fmtDateTime } from '../lib/format'
import { formatBytes } from '../lib/files'
import { openOriginal } from '../lib/upload'
import type { DocumentRow, DocumentSection, ShiftType, WhatsAppMessage } from '../lib/types'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Spinner, Table, Td, Textarea, Th } from '../components/ui'
import { ProcessingBadge } from '../components/StatusBadge'
import { Modal } from '../components/Modal'

const ACTIVE = ['uploaded', 'queued', 'extracting', 'classifying']
const DATE_SOURCE: Record<DocumentSection['date_source'], string> = {
  explicit: 'stated in report', inherited: 'from earlier section', document: 'from upload details', message: 'WhatsApp message time', user: 'verified by user', none: 'not stated',
}
const WARD_SOURCE: Record<DocumentSection['ward_source'], string> = {
  heading: 'report heading', body: 'report text', document: 'upload details', message: 'WhatsApp message', user: 'verified by user', none: 'not identified',
}
const MISSING: Record<string, string> = {
  ward: 'ward', report_date: 'reporting date', achievements: 'achievements section', challenges: 'challenges section', follow_up_actions: 'follow-up actions',
}

type Tab = 'sections' | 'messages' | 'attachments' | 'text'

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const [doc, setDoc] = useState<(DocumentRow & { extracted_text?: string | null }) | null>(null)
  const [sections, setSections] = useState<DocumentSection[]>([])
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [children, setChildren] = useState<DocumentRow[]>([])
  const [tab, setTab] = useState<Tab>('sections')
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    const [d, t, s, m, c] = await Promise.all([
      supabase.from('document_overview').select('*').eq('id', id).maybeSingle(),
      supabase.from('documents').select('extracted_text').eq('id', id).maybeSingle(),
      supabase.from('document_sections').select('*').eq('document_id', id).order('seq'),
      supabase.from('whatsapp_messages').select('*').eq('chat_document_id', id).order('line_number').limit(5000),
      supabase.from('document_overview').select('*').eq('parent_document_id', id).order('whatsapp_sent_at'),
    ])
    if (!d.data) { setNotFound(true); return }
    setDoc({ ...(d.data as DocumentRow), extracted_text: t.data?.extracted_text ?? null })
    setSections((s.data as DocumentSection[]) ?? [])
    setMessages((m.data as WhatsAppMessage[]) ?? [])
    setChildren((c.data as DocumentRow[]) ?? [])
  }, [id])

  useEffect(() => { void load() }, [load])
  // Follow background processing live
  useEffect(() => {
    if (!doc || (!ACTIVE.includes(doc.processing_status) && !children.some((c) => ACTIVE.includes(c.processing_status)))) return
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [doc, children, load])
  useEffect(() => { if (doc && doc.message_count > 0 && sections.length === 0) setTab('messages') }, [doc, sections.length])

  if (notFound) return <Alert tone="amber">This document does not exist or you do not have access to it.</Alert>
  if (!doc) return <Spinner />

  async function open(download: boolean) {
    try {
      let path = doc!.storage_path
      if (!path && doc!.duplicate_of) path = (await supabase.from('documents').select('storage_path').eq('id', doc!.duplicate_of).single()).data?.storage_path ?? null
      if (!path) throw new Error('The original file is not available')
      await openOriginal(path, doc!.original_filename, download)
      void logEvent(download ? 'document.download' : 'document.view', 'documents', doc!.id)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  async function rpc(name: 'reprocess_document' | 'retry_document') {
    setBusy(true); setError(null)
    const { error } = await supabase.rpc(name, { p_document_id: doc!.id })
    setBusy(false)
    if (error) setError(error.message); else void load()
  }

  const review = sections.filter((s) => s.needs_review).length
  const isChat = doc.file_kind === 'whatsapp_txt' || doc.file_kind === 'whatsapp_zip'
  const tabs: { id: Tab; label: string; n: number; show: boolean }[] = [
    { id: 'sections', label: 'Ward reports found', n: sections.length, show: true },
    { id: 'messages', label: 'WhatsApp messages', n: messages.length, show: isChat },
    { id: 'attachments', label: isChat ? 'Attachments' : 'Files inside', n: children.length, show: children.length > 0 },
    { id: 'text', label: 'Extracted text', n: 0, show: !!doc.extracted_text && !isChat },
  ]

  return (
    <>
      <Link to="/documents" className="mb-3 inline-flex items-center gap-1 text-sm text-teal-700 hover:underline"><ArrowLeft className="h-4 w-4" />All documents</Link>
      <PageHeader title={doc.original_filename}
        subtitle={<>{FILE_KIND_LABELS[doc.file_kind]} · {formatBytes(doc.file_size)} · uploaded by {doc.uploaded_by_name || 'user'} on {fmtDateTime(doc.uploaded_at)}</>}
        actions={<>
          <Button variant="secondary" onClick={() => open(false)}><ExternalLink className="h-4 w-4" />Open original</Button>
          <Button variant="secondary" onClick={() => open(true)}><Download className="h-4 w-4" />Download</Button>
          {doc.processing_status === 'failed' && can(profile, 'upload') && <Button loading={busy} onClick={() => rpc('retry_document')}><RotateCcw className="h-4 w-4" />Retry</Button>}
          {can(profile, 'edit_records') && !ACTIVE.includes(doc.processing_status) && doc.processing_status !== 'duplicate' && doc.processing_status !== 'failed' &&
            <Button variant="secondary" loading={busy} onClick={() => rpc('reprocess_document')}><RefreshCw className="h-4 w-4" />Re-run extraction</Button>}
        </>} />
      {error && <div className="mb-3"><Alert tone="red">{error}</Alert></div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Processing">
          <div className="space-y-1 text-sm">
            <ProcessingBadge status={doc.processing_status} />
            {ACTIVE.includes(doc.processing_status) && <p className="text-xs text-slate-500">Processing in the background. This page updates automatically.</p>}
            {doc.processed_at && <p className="text-xs text-slate-500">Processed {fmtDateTime(doc.processed_at)}</p>}
            {doc.retry_count > 0 && <p className="text-xs text-slate-500">Attempts: {doc.retry_count}</p>}
          </div>
        </Card>
        <Card title="Reporting unit">
          <p className="text-sm font-medium">{doc.department_name ?? (sections.length > 1 ? 'Several wards' : <span className="text-amber-700">Not identified</span>)}</p>
          {doc.ward_name && <p className="text-sm text-slate-600">{doc.ward_name}</p>}
          <p className="mt-1 text-xs text-slate-500">{!doc.department_name && sections.length > 1 ? `${sections.length} ward reports: see the list below` : doc.metadata_source === 'ai_detected' ? 'Detected from the report' : doc.metadata_source === 'user_verified' ? 'Verified by a user' : doc.metadata_source === 'user_entered' ? 'Entered at upload' : sections.length > 1 ? 'Several wards: see the reports below' : '—'}</p>
        </Card>
        <Card title="Reporting date">
          <p className="text-sm font-medium">{fmtDate(doc.report_date)}</p>
          {doc.shift !== 'unknown' && <p className="text-sm text-slate-600">{SHIFT_LABELS[doc.shift]} shift</p>}
          {doc.whatsapp_sent_at && <p className="mt-1 text-xs text-slate-500">Shared on WhatsApp {fmtDateTime(doc.whatsapp_sent_at)}{doc.whatsapp_sender && ` by ${doc.whatsapp_sender}`}</p>}
        </Card>
        <Card title="Content">
          <div className="space-y-1 text-xs text-slate-600">
            {doc.page_count != null && <p>{doc.page_count} page(s)</p>}
            {doc.ocr_used && <p>Read with OCR · confidence <Badge tone={(doc.ocr_confidence ?? 0) >= 60 ? 'green' : 'amber'}>{doc.ocr_confidence}%</Badge></p>}
            {doc.detected_language && <p>Language: {{ sw: 'Kiswahili', en: 'English', 'sw+en': 'Kiswahili and English' }[doc.detected_language] ?? doc.detected_language}</p>}
            {doc.parent_document_id && <p><Link className="text-teal-700 underline" to={`/documents/${doc.parent_document_id}`}>{isChat ? 'Part of' : 'Shared in'} a WhatsApp export / archive</Link></p>}
            {doc.duplicate_of && <p><Link className="text-teal-700 underline" to={`/documents/${doc.duplicate_of}`}>Duplicate of an earlier upload</Link></p>}
          </div>
        </Card>
      </div>

      {doc.processing_error && <div className="mb-4"><Alert tone={doc.processing_status === 'failed' ? 'red' : 'amber'}>{doc.processing_error}</Alert></div>}
      {review > 0 && <div className="mb-4"><Alert tone="amber">{review} report(s) below need human verification. Check the ward and date against the original and correct them if needed.</Alert></div>}

      <div className="mb-3 flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? 'border-teal-700 font-medium text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {t.label}{t.n > 0 && <span className="ml-1 text-xs text-slate-400">({t.n})</span>}
          </button>
        ))}
      </div>

      {tab === 'sections' && <SectionsList sections={sections} messages={messages} onChanged={load} pending={ACTIVE.includes(doc.processing_status)} />}
      {tab === 'messages' && <MessagesList messages={messages} />}
      {tab === 'attachments' && <ChildrenList rows={children} />}
      {tab === 'text' && <Card><pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap text-xs text-slate-800">{doc.extracted_text}</pre></Card>}
    </>
  )
}

function SectionsList({ sections, messages, onChanged, pending }: { sections: DocumentSection[]; messages: WhatsAppMessage[]; onChanged: () => void; pending: boolean }) {
  const { deptById, wardById } = useReferenceData()
  const { profile } = useAuth()
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<DocumentSection | null>(null)
  const [onlyReview, setOnlyReview] = useState(false)
  const msgById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  if (!sections.length) return <EmptyState title={pending ? 'Waiting for extraction' : 'No ward reports found in this document'}>{pending ? 'The worker will split this document into ward reports shortly.' : 'Nothing that looks like a ward or department report was found.'}</EmptyState>
  const shown = onlyReview ? sections.filter((s) => s.needs_review) : sections
  return (
    <>
      <label className="mb-2 flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />Only reports needing verification</label>
      <div className="space-y-2">
        {shown.map((s) => {
          const unit = s.ward_id ? wardById.get(s.ward_id)?.name : s.department_id ? deptById.get(s.department_id)?.name : null
          const msg = s.whatsapp_message_id ? msgById.get(s.whatsapp_message_id) : null
          return (
            <div key={s.id} className={`rounded-xl border bg-white shadow-sm ${s.needs_review ? 'border-amber-300' : 'border-slate-200'}`}>
              <button className="flex w-full flex-wrap items-start justify-between gap-3 px-4 py-3 text-left" onClick={() => setOpen(open === s.id ? null : s.id)}>
                <div className="min-w-0">
                  <p className="text-xs text-slate-400">Report {s.seq}{msg && ` · WhatsApp ${fmtDateTime(msg.sent_at)} · ${msg.sender ?? ''}`}</p>
                  <p className="font-medium text-slate-800">{unit ?? <span className="text-amber-700">Ward not identified</span>}</p>
                  {s.heading && <p className="truncate text-xs text-slate-500">{s.heading}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span title={`Ward from: ${WARD_SOURCE[s.ward_source]}`}><Badge tone={s.ward_source === 'none' ? 'amber' : 'slate'}>{WARD_SOURCE[s.ward_source]}</Badge></span>
                  <span>{fmtDate(s.report_date)}</span>
                  <Badge tone={s.date_source === 'explicit' || s.date_source === 'user' || s.date_source === 'message' ? 'slate' : 'amber'}>{DATE_SOURCE[s.date_source]}</Badge>
                  {s.shift !== 'unknown' && <Badge tone="blue">{SHIFT_LABELS[s.shift]}{s.report_time ? ` · ${s.report_time}` : ''}</Badge>}
                  {s.verified_at && <Badge tone="green"><CheckCircle2 className="mr-1 h-3 w-3" />verified</Badge>}
                  {s.needs_review && <Badge tone="amber">verify</Badge>}
                </div>
              </button>
              {(s.review_reason || s.missing_items.length > 0) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-2 text-xs">
                  {s.review_reason && <span className="text-amber-800">⚠ {s.review_reason}</span>}
                  {s.missing_items.length > 0 && <span className="text-slate-500">Not reported: {s.missing_items.map((m) => MISSING[m] ?? m).join(', ')}</span>}
                </div>
              )}
              {open === s.id && (
                <div className="border-t border-slate-100 px-4 py-3">
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-xs text-slate-800">{s.body}</pre>
                  {can(profile, 'edit_records') && <Button variant="secondary" className="mt-3" onClick={() => setEditing(s)}>Correct ward or date</Button>}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {editing && <EditSection section={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
    </>
  )
}

function EditSection({ section, onClose, onSaved }: { section: DocumentSection; onClose: () => void; onSaved: () => void }) {
  const { departments, wards } = useReferenceData()
  const { profile } = useAuth()
  const hospitalWide = can(profile, 'hospital_wide')
  const [f, setF] = useState({ department_id: section.department_id ?? '', ward_id: section.ward_id ?? '', report_date: section.report_date ?? '', shift: section.shift, reason: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save() {
    if (!f.department_id || !f.report_date) { setError('Department and reporting date are required to verify a report.'); return }
    setBusy(true); setError(null)
    const patch = {
      department_id: f.department_id, ward_id: f.ward_id || null, report_date: f.report_date, shift: f.shift,
      ward_source: 'user', date_source: 'user', needs_review: false, review_reason: null,
      missing_items: section.missing_items.filter((m) => m !== 'ward' && m !== 'report_date'),
      verified_by: profile!.id, verified_at: new Date().toISOString(),
    }
    const { error } = await supabase.from('document_sections').update(patch).eq('id', section.id)
    if (error) { setError(error.message); setBusy(false); return }
    const changes = ([['department_id', section.department_id, patch.department_id], ['ward_id', section.ward_id, patch.ward_id], ['report_date', section.report_date, patch.report_date], ['shift', section.shift, patch.shift]] as const)
      .filter(([, a, b]) => (a ?? null) !== (b ?? null))
      .map(([field, a, b]) => ({ table_name: 'document_sections', record_id: section.id, field_name: field, old_value: a, new_value: b, reason: f.reason || null, corrected_by: profile!.id }))
    if (changes.length) await supabase.from('corrections').insert(changes)
    setBusy(false); onSaved()
  }
  return (
    <Modal title={`Verify report ${section.seq}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save and mark verified</Button></>}>
      <Field label="Department">
        <Select value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value, ward_id: '' })}>
          <option value="">Choose…</option>
          {departments.filter((d) => hospitalWide || d.id === profile?.department_id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Ward">
        <Select value={f.ward_id} onChange={(e) => setF({ ...f, ward_id: e.target.value })}>
          <option value="">Whole department</option>
          {wards.filter((w) => w.department_id === f.department_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Reporting date"><Input type="date" value={f.report_date} onChange={(e) => setF({ ...f, report_date: e.target.value })} /></Field>
        <Field label="Shift">
          <Select value={f.shift} onChange={(e) => setF({ ...f, shift: e.target.value as ShiftType })}>
            {Object.entries(SHIFT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Reason (optional)"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      {error && <Alert tone="red">{error}</Alert>}
    </Modal>
  )
}

function MessagesList({ messages }: { messages: WhatsAppMessage[] }) {
  const [q, setQ] = useState('')
  const [showSystem, setShowSystem] = useState(false)
  const shown = messages.filter((m) => (showSystem || !m.is_system_message) && (!q || `${m.sender} ${m.body} ${m.attachment_filename}`.toLowerCase().includes(q.toLowerCase())))
  if (!messages.length) return <EmptyState icon={<MessageSquareText className="h-8 w-8" />} title="No messages yet" />
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="w-72"><Input placeholder="Search messages…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} />Show system messages</label>
        <span className="ml-auto text-sm text-slate-500">{shown.length} of {messages.length}</span>
      </div>
      <Table head={<tr><Th>Time</Th><Th>Sender</Th><Th>Message</Th></tr>}>
        {shown.slice(0, 1000).map((m) => (
          <tr key={m.id}>
            <Td className="whitespace-nowrap text-xs">{fmtDateTime(m.sent_at)}</Td>
            <Td className="whitespace-nowrap text-xs font-medium">{m.sender ?? <span className="text-slate-400">system</span>}</Td>
            <Td className="max-w-2xl">
              {m.duplicate_of && <Badge tone="slate">already imported from an earlier export</Badge>}
              {m.body && <p className="whitespace-pre-wrap text-sm">{m.body}</p>}
              {m.attachment_filename && (
                <p className="mt-1 flex items-center gap-1 text-xs">
                  <Paperclip className="h-3 w-3" />
                  {m.attachment_document_id ? <Link className="text-teal-700 underline" to={`/documents/${m.attachment_document_id}`}>{m.attachment_filename}</Link> : <span className="text-amber-700">{m.attachment_filename} (not included in the upload)</span>}
                </p>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {shown.length > 1000 && <p className="mt-2 text-xs text-slate-500">Showing the first 1,000 messages. Use search to narrow down.</p>}
    </Card>
  )
}

function ChildrenList({ rows }: { rows: DocumentRow[] }) {
  return (
    <Card>
      <Table head={<tr><Th>File</Th><Th>Shared</Th><Th>Department / ward</Th><Th>Reports found</Th><Th>Status</Th></tr>}>
        {rows.map((c) => (
          <tr key={c.id}>
            <Td><Link className="font-medium text-teal-700 hover:underline" to={`/documents/${c.id}`}>{c.original_filename}</Link><p className="text-xs text-slate-500">{FILE_KIND_LABELS[c.file_kind]}</p></Td>
            <Td className="text-xs">{c.whatsapp_sent_at ? <>{fmtDateTime(c.whatsapp_sent_at)}<br />{c.whatsapp_sender}</> : '—'}</Td>
            <Td>{c.department_name ?? <span className="text-amber-700">Not identified</span>}{c.ward_name && <p className="text-xs text-slate-500">{c.ward_name}</p>}</Td>
            <Td>{c.section_count}</Td>
            <Td><ProcessingBadge status={c.processing_status} /></Td>
          </tr>
        ))}
      </Table>
    </Card>
  )
}
