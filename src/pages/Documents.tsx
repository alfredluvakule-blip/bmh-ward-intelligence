import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, ExternalLink, FileStack, Pencil, RotateCcw } from 'lucide-react'
import { supabase, logEvent } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useReferenceData } from '../lib/useReferenceData'
import { can } from '../lib/permissions'
import { FILE_KIND_LABELS, SHIFT_LABELS, STATUS_LABELS } from '../lib/labels'
import { fmtDate, fmtDateTime } from '../lib/format'
import { formatBytes } from '../lib/files'
import { openOriginal } from '../lib/upload'
import type { DocumentRow, FileKind, ProcessingStatus, ShiftType } from '../lib/types'
import { Alert, Badge, Button, EmptyState, Field, Input, PageHeader, Select, Spinner, Table, Td, Textarea, Th } from '../components/ui'
import { FilterBar, emptyFilters, type FilterState } from '../components/Filters'
import { ProcessingBadge } from '../components/StatusBadge'
import { Modal } from '../components/Modal'

const PAGE = 50

export function DocumentsPage() {
  const [params, setParams] = useSearchParams()
  const { profile } = useAuth()
  const [filters, setFilters] = useState<FilterState>({ ...emptyFilters(), departmentId: params.get('department') ?? '', wardId: params.get('ward') ?? '' })
  const [status, setStatus] = useState<string>(params.get('status') ?? '')
  const [kind, setKind] = useState<string>('')
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<DocumentRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<DocumentRow | null>(null)
  const focusId = params.get('id')

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    let q = supabase.from('document_overview').select('*', { count: 'exact' })
    if (focusId) q = q.eq('id', focusId)
    if (filters.departmentId) q = q.eq('department_id', filters.departmentId)
    if (filters.wardId) q = q.eq('ward_id', filters.wardId)
    if (filters.from) q = q.gte('report_date', filters.from)
    if (filters.to) q = q.lte('report_date', filters.to)
    if (filters.search) q = q.ilike('original_filename', `%${filters.search.replace(/[%_]/g, '')}%`)
    if (status === 'unassigned') q = q.is('department_id', null).is('duplicate_of', null)
    else if (status) q = q.eq('processing_status', status)
    if (kind) q = q.eq('file_kind', kind)
    const { data, error, count } = await q.order('uploaded_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) setError(error.message)
    setRows((data as DocumentRow[]) ?? [])
    setTotal(count ?? 0)
    setLoading(false)
  }, [filters, status, kind, page, focusId])

  useEffect(() => { void load() }, [load])
  useEffect(() => { setPage(0) }, [filters, status, kind])
  // Refresh while documents are being processed in the background
  useEffect(() => {
    if (!rows.some((r) => ['uploaded', 'queued', 'extracting', 'classifying'].includes(r.processing_status))) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [rows, load])

  async function open(d: DocumentRow, download: boolean) {
    const path = d.storage_path ?? (d.duplicate_of ? (await supabase.from('documents').select('storage_path').eq('id', d.duplicate_of).single()).data?.storage_path : null)
    if (!path) { setError('The original file is not available.'); return }
    try {
      await openOriginal(path, d.original_filename, download)
      void logEvent(download ? 'document.download' : 'document.view', 'documents', d.id)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  async function retry(d: DocumentRow) {
    const { error } = await supabase.rpc('retry_document', { p_document_id: d.id })
    if (error) setError(error.message); else void load()
  }

  return (
    <>
      <PageHeader title="All Documents" subtitle="Every report and attachment received, with its source, reporting date, department and processing state. Duplicates are kept for traceability but are never counted twice."
        actions={can(profile, 'upload') ? <Link to="/upload"><Button>Upload reports</Button></Link> : undefined} />
      <QueueStatus />
      {focusId && <div className="mb-3"><Alert tone="blue">Showing one document. <button className="font-medium underline" onClick={() => { params.delete('id'); setParams(params) }}>Show all documents</button></Alert></div>}
      <FilterBar value={filters} onChange={setFilters} extra={
        <>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="unassigned">Department not identified</option>
              {(Object.keys(STATUS_LABELS) as ProcessingStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </Select>
          </Field>
        </>
      } />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Type:</span>
        <div className="w-52">
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="py-1">
            <option value="">All types</option>
            {(Object.keys(FILE_KIND_LABELS) as FileKind[]).map((k) => <option key={k} value={k}>{FILE_KIND_LABELS[k]}</option>)}
          </Select>
        </div>
        <span className="ml-auto text-slate-500">{total} document(s)</span>
      </div>
      {error && <div className="mb-3"><Alert tone="red">{error}</Alert></div>}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? <Spinner /> : rows.length === 0 ? (
          <div className="p-4"><EmptyState icon={<FileStack className="h-8 w-8" />} title="No documents match these filters">Upload reports or WhatsApp exports to start building the hospital's reporting record.</EmptyState></div>
        ) : (
          <Table head={<tr><Th>Document</Th><Th>Department / ward</Th><Th>Report date</Th><Th>Source</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr>}>
            {rows.map((d) => (
              <tr key={d.id} className={d.id === focusId ? 'bg-teal-50/50' : undefined}>
                <Td className="max-w-sm">
                  <Link to={`/documents/${d.id}`} className="block truncate font-medium text-teal-800 hover:underline" title={d.original_filename}>{d.original_filename}</Link>
                  <p className="text-xs text-slate-500">{FILE_KIND_LABELS[d.file_kind]} · {formatBytes(d.file_size)}
                    {d.section_count > 0 && ` · ${d.section_count} ward report(s)`}{d.message_count > 0 && ` · ${d.message_count} messages`}{d.attachment_count > 0 && ` · ${d.attachment_count} attachment(s)`}</p>
                  {d.parent_document_id && <Link to={`/documents/${d.parent_document_id}`} className="text-xs text-slate-500 underline">From a WhatsApp export / archive</Link>}
                  {d.duplicate_of && <Link to={`/documents/${d.duplicate_of}`} className="block text-xs text-slate-500 underline">Duplicate of an earlier upload</Link>}
                </Td>
                <Td>
                  {d.department_name ?? <span className="text-amber-700">Not identified</span>}
                  {d.ward_name && <p className="text-xs text-slate-500">{d.ward_name}</p>}
                </Td>
                <Td>
                  {fmtDate(d.report_date)}
                  {d.shift !== 'unknown' && <p className="text-xs text-slate-500">{SHIFT_LABELS[d.shift]} shift</p>}
                  {d.metadata_source === 'user_verified' && <Badge tone="green">verified</Badge>}
                </Td>
                <Td>
                  <p className="text-xs">{d.whatsapp_sender ? `WhatsApp: ${d.whatsapp_sender}` : `${d.batch_source === 'whatsapp_import' ? 'WhatsApp import' : 'Upload'} by ${d.uploaded_by_name || 'user'}`}</p>
                  <p className="text-xs text-slate-500">{fmtDateTime(d.uploaded_at)}</p>
                </Td>
                <Td>
                  <ProcessingBadge status={d.processing_status} />
                  {d.processing_error && <p className="mt-1 max-w-48 text-xs text-red-700">{d.processing_error}</p>}
                </Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" className="px-2" title="Open original" onClick={() => open(d, false)}><ExternalLink className="h-4 w-4" /></Button>
                    <Button variant="ghost" className="px-2" title="Download original" onClick={() => open(d, true)}><Download className="h-4 w-4" /></Button>
                    {can(profile, 'edit_records') && <Button variant="ghost" className="px-2" title="Correct department, ward, date or shift" onClick={() => setEditing(d)}><Pencil className="h-4 w-4" /></Button>}
                    {d.processing_status === 'failed' && can(profile, 'upload') && <Button variant="ghost" className="px-2" title="Retry processing" onClick={() => retry(d)}><RotateCcw className="h-4 w-4" /></Button>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      {total > PAGE && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} of {Math.ceil(total / PAGE)}</span>
          <Button variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {editing && <EditDocument doc={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
    </>
  )
}

function EditDocument({ doc, onClose, onSaved }: { doc: DocumentRow; onClose: () => void; onSaved: () => void }) {
  const { departments, wards } = useReferenceData()
  const { profile } = useAuth()
  const [form, setForm] = useState({
    department_id: doc.department_id ?? '', ward_id: doc.ward_id ?? '', report_date: doc.report_date ?? '', shift: doc.shift, reason: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hospitalWide = can(profile, 'hospital_wide')
  const deptOptions = departments.filter((d) => hospitalWide || d.id === profile?.department_id)

  async function save() {
    setBusy(true); setError(null)
    const patch = {
      department_id: form.department_id || null,
      ward_id: form.ward_id || null,
      report_date: form.report_date || null,
      shift: form.shift,
      metadata_source: 'user_verified',
    }
    const { error } = await supabase.from('documents').update(patch).eq('id', doc.id)
    if (error) { setError(error.message); setBusy(false); return }
    // Record each human correction for quality control
    const changes: [string, string | null, string | null][] = [
      ['department_id', doc.department_id, patch.department_id],
      ['ward_id', doc.ward_id, patch.ward_id],
      ['report_date', doc.report_date, patch.report_date],
      ['shift', doc.shift, patch.shift],
    ]
    const rows = changes.filter(([, a, b]) => (a ?? null) !== (b ?? null)).map(([field, a, b]) => ({
      table_name: 'documents', record_id: doc.id, field_name: field, old_value: a, new_value: b, reason: form.reason || null, corrected_by: profile!.id,
    }))
    if (rows.length) await supabase.from('corrections').insert(rows)
    setBusy(false)
    onSaved()
  }

  return (
    <Modal title="Correct document details" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save and mark verified</Button></>}>
      <p className="text-sm text-slate-600">{doc.original_filename}</p>
      <Field label="Department">
        <Select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value, ward_id: '' })}>
          <option value="">Not identified</option>
          {deptOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Ward">
        <Select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })}>
          <option value="">Not identified</option>
          {wards.filter((w) => !form.department_id || w.department_id === form.department_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Reporting date"><Input type="date" value={form.report_date} onChange={(e) => setForm({ ...form, report_date: e.target.value })} /></Field>
        <Field label="Shift">
          <Select value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value as ShiftType })}>
            {Object.entries(SHIFT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Reason for correction (optional)"><Textarea rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      {error && <Alert tone="red">{error}</Alert>}
    </Modal>
  )
}

interface Queue { waiting: number; running: number; done: number; needs_review: number; failed: number; last_processed_at: string | null }
function QueueStatus() {
  const [q, setQ] = useState<Queue | null>(null)
  useEffect(() => {
    let live = true
    const load = () => supabase.rpc('processing_queue_status').then(({ data }) => { if (live) setQ(data as Queue) })
    void load()
    const t = setInterval(load, 5000)
    return () => { live = false; clearInterval(t) }
  }, [])
  if (!q) return null
  const total = q.waiting + q.running + q.done + q.needs_review + q.failed
  if (!total) return null
  const pct = Math.round(((q.done + q.needs_review + q.failed) / total) * 100)
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium text-slate-700">Background processing</span>
        <span className="text-slate-500">{q.waiting} waiting · {q.running} in progress · {q.done} done</span>
        {q.needs_review > 0 && <Link className="text-amber-700 underline" to="/documents?status=needs_review">{q.needs_review} need verification</Link>}
        {q.failed > 0 && <Link className="text-red-700 underline" to="/documents?status=failed">{q.failed} failed</Link>}
        {q.last_processed_at && <span className="ml-auto text-xs text-slate-400">Last processed {fmtDateTime(q.last_processed_at)}</span>}
      </div>
      <div className="mt-2 h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-teal-600 transition-all" style={{ width: `${pct}%` }} /></div>
      {q.waiting + q.running > 0 && !q.last_processed_at && <p className="mt-1 text-xs text-slate-500">If nothing moves, the processing worker is not running: see the README (Background worker).</p>}
    </div>
  )
}
