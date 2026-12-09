import { useCallback, useMemo, useRef, useState, type DragEvent } from 'react'
import { CheckCircle2, CopyX, FileUp, Loader2, RotateCcw, Trash2, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useReferenceData } from '../lib/useReferenceData'
import { can } from '../lib/permissions'
import {
  ACCEPTED_EXTENSIONS, MAX_FILE_BYTES, detectFileKind, extensionOf, formatBytes, guessDateFromName,
  guessShiftFromName, isAccepted, safeStorageName, sha256Hex,
} from '../lib/files'
import { runPool, uploadWithProgress, withRetry } from '../lib/upload'
import { FILE_KIND_LABELS, SHIFT_LABELS } from '../lib/labels'
import type { FileKind, ShiftType } from '../lib/types'
import { Alert, Badge, Button, Card, Field, Input, Select, Table, Td, Th } from './ui'

type ItemState = 'hashing' | 'ready' | 'duplicate' | 'uploading' | 'saving' | 'done' | 'failed' | 'rejected'

interface Item {
  key: string
  file: File
  kind: FileKind
  sha256?: string
  state: ItemState
  progress: number
  error?: string
  duplicateOf?: { id: string; name: string; uploadedAt: string }
  reportDate: string
  shift: ShiftType
  departmentId: string
  wardId: string
  documentId?: string
}

interface Props {
  source: 'manual_upload' | 'whatsapp_import'
  accept?: string[]
}

export function UploadPanel({ source, accept = ACCEPTED_EXTENSIONS }: Props) {
  const { profile, session } = useAuth()
  const { departments, wards } = useReferenceData()
  const [items, setItems] = useState<Item[]>([])
  const [dragging, setDragging] = useState(false)
  const [running, setRunning] = useState(false)
  const [batchLabel, setBatchLabel] = useState('')
  const [keepDuplicates, setKeepDuplicates] = useState(true)
  const [defaults, setDefaults] = useState({ departmentId: '', wardId: '', reportDate: '', shift: 'unknown' as ShiftType })
  const [message, setMessage] = useState<{ tone: 'teal' | 'red' | 'amber'; text: string } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const hospitalWide = can(profile, 'hospital_wide')

  // Department-scoped users may only file reports for their own department
  const allowedDepartments = useMemo(
    () => departments.filter((d) => d.active && (hospitalWide || d.id === profile?.department_id)),
    [departments, hospitalWide, profile?.department_id],
  )
  const forcedDept = !hospitalWide ? profile?.department_id ?? '' : ''

  const update = useCallback((key: string, patch: Partial<Item>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)))
  }, [])

  const addFiles = useCallback(async (files: File[]) => {
    setMessage(null)
    const fresh: Item[] = files.map((file) => {
      const accepted = isAccepted(file.name) && accept.includes(extensionOf(file.name))
      const tooBig = file.size > MAX_FILE_BYTES
      return {
        key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        kind: detectFileKind(file.name),
        state: accepted && !tooBig ? 'hashing' : 'rejected',
        error: !accepted ? `File type ${extensionOf(file.name) || '(none)'} is not supported here` : tooBig ? `Larger than ${formatBytes(MAX_FILE_BYTES)}` : undefined,
        progress: 0,
        reportDate: guessDateFromName(file.name) ?? '',
        shift: guessShiftFromName(file.name) ?? 'unknown',
        departmentId: '',
        wardId: '',
      }
    })
    setItems((prev) => [...prev, ...fresh])

    // Hash locally (for duplicate detection) and sniff WhatsApp text exports
    const hashed: { key: string; sha: string }[] = []
    for (const it of fresh.filter((f) => f.state === 'hashing')) {
      try {
        const buf = await it.file.arrayBuffer()
        const sha = await sha256Hex(buf)
        let kind = it.kind
        if (extensionOf(it.file.name) === '.txt') {
          const head = new TextDecoder().decode(buf.slice(0, 400)).split(/\r?\n/)[0] ?? ''
          kind = detectFileKind(it.file.name, head)
        }
        update(it.key, { sha256: sha, kind, state: 'ready' })
        hashed.push({ key: it.key, sha })
      } catch (e) {
        update(it.key, { state: 'failed', error: e instanceof Error ? e.message : 'Could not read file' })
      }
    }
    if (!hashed.length) return

    // Duplicates already stored in the system
    const { data } = await supabase.rpc('find_duplicates', { p_hashes: hashed.map((h) => h.sha) })
    const existing = new Map<string, { id: string; name: string; uploadedAt: string }>()
    for (const r of (data ?? []) as { sha256: string; document_id: string; original_filename: string; uploaded_at: string }[]) {
      existing.set(r.sha256, { id: r.document_id, name: r.original_filename, uploadedAt: r.uploaded_at })
    }
    // Duplicates within this selection
    setItems((prev) => {
      const seen = new Map<string, string>()
      return prev.map((it) => {
        if (!it.sha256 || it.state !== 'ready') { if (it.sha256) seen.set(it.sha256, it.file.name); return it }
        const ex = existing.get(it.sha256)
        if (ex) return { ...it, state: 'duplicate', duplicateOf: ex }
        if (seen.has(it.sha256)) return { ...it, state: 'duplicate', duplicateOf: { id: '', name: seen.get(it.sha256)!, uploadedAt: '' } }
        seen.set(it.sha256, it.file.name)
        return it
      })
    })
  }, [accept, update])

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDragging(false)
    void addFiles(Array.from(e.dataTransfer.files))
  }

  const pending = items.filter((i) => i.state === 'ready' || i.state === 'failed' || (keepDuplicates && i.state === 'duplicate' && i.duplicateOf?.id))
  const counts = {
    done: items.filter((i) => i.state === 'done').length,
    failed: items.filter((i) => i.state === 'failed').length,
    duplicate: items.filter((i) => i.state === 'duplicate').length,
    rejected: items.filter((i) => i.state === 'rejected').length,
  }

  async function processOne(it: Item, batchId: string) {
    const uid = session!.user.id
    const departmentId = forcedDept || it.departmentId || defaults.departmentId || null
    const wardId = it.wardId || defaults.wardId || null
    const reportDate = it.reportDate || defaults.reportDate || null
    const shift = it.shift !== 'unknown' ? it.shift : defaults.shift
    const userGaveMetadata = Boolean(departmentId || wardId || reportDate || shift !== 'unknown')
    const isDuplicate = it.state === 'duplicate'
    try {
      let storagePath: string | null = null
      if (!isDuplicate) {
        storagePath = `${uid}/${batchId}/${it.sha256!.slice(0, 16)}-${safeStorageName(it.file.name)}`
        update(it.key, { state: 'uploading', error: undefined, progress: 0 })
        await withRetry(() => uploadWithProgress(storagePath!, it.file, (p) => update(it.key, { progress: p })))
      }
      update(it.key, { state: 'saving', progress: 1 })
      const doc = await withRetry(async () => {
        const { data, error } = await supabase.from('documents').insert({
          batch_id: batchId,
          storage_path: storagePath,
          original_filename: it.file.name,
          mime_type: it.file.type || null,
          file_kind: it.kind,
          file_size: it.file.size,
          sha256: it.sha256,
          department_id: departmentId,
          ward_id: wardId,
          report_date: reportDate,
          shift,
          metadata_source: userGaveMetadata ? 'user_entered' : 'unknown',
          uploaded_by: uid,
        }).select('id, processing_status').single()
        if (error) {
          // Same file already registered from this exact storage path (retry after a lost response)
          if (error.code === '23505' && storagePath) {
            const { data: again } = await supabase.from('documents').select('id, processing_status').eq('storage_path', storagePath).maybeSingle()
            if (again) return again
          }
          throw new Error(error.message)
        }
        return data
      })
      update(it.key, { state: isDuplicate ? 'duplicate' : 'done', documentId: doc.id })
      if (isDuplicate) update(it.key, { error: 'Recorded as a duplicate (not counted again)', documentId: doc.id, state: 'done' })
    } catch (e) {
      update(it.key, { state: 'failed', error: e instanceof Error ? e.message : String(e) })
    }
  }

  async function start() {
    if (!session || !pending.length) return
    setRunning(true); setMessage(null)
    try {
      const { data: batch, error } = await supabase.from('upload_batches').insert({
        source, label: batchLabel || null, uploaded_by: session.user.id, total_files: pending.length,
      }).select('id').single()
      if (error) throw new Error(error.message)
      await runPool(pending, 3, (it) => processOne(it, batch.id))
      setItems((prev) => {
        const ok = prev.filter((i) => i.state === 'done').length
        const bad = prev.filter((i) => i.state === 'failed').length
        setMessage(bad
          ? { tone: 'amber', text: `${ok} file(s) stored, ${bad} failed. Use Retry on the failed rows.` }
          : { tone: 'teal', text: `${ok} file(s) stored securely and registered in All Documents.` })
        return prev
      })
    } catch (e) {
      setMessage({ tone: 'red', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setRunning(false)
    }
  }

  async function retryOne(it: Item) {
    if (!session) return
    setRunning(true)
    const { data: batch } = await supabase.from('upload_batches').insert({ source, label: batchLabel || null, uploaded_by: session.user.id, total_files: 1 }).select('id').single()
    if (batch) await processOne({ ...it, state: it.duplicateOf ? 'duplicate' : 'ready' }, batch.id)
    setRunning(false)
  }

  const wardsFor = (deptId: string) => wards.filter((w) => w.active && (!deptId || w.department_id === deptId))

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={clsx('flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition',
          dragging ? 'border-teal-600 bg-teal-50' : 'border-slate-300 bg-white')}
      >
        <FileUp className="mb-3 h-10 w-10 text-teal-700" />
        <p className="font-medium text-slate-800">Drag and drop files here</p>
        <p className="mt-1 text-sm text-slate-500">Accepted: {accept.join(' ')} · up to {formatBytes(MAX_FILE_BYTES)} each · many files at once</p>
        <Button variant="secondary" className="mt-4" onClick={() => inputRef.current?.click()} disabled={running}>Choose files</Button>
        <input ref={inputRef} type="file" multiple hidden accept={accept.join(',')}
          onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      </div>

      <Card title="Report details for this upload" actions={<span className="text-xs text-slate-500">Optional. Applied to files where nothing else is set; extraction will confirm or detect them.</span>}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Batch label"><Input placeholder="e.g. ICU reports week 49" value={batchLabel} onChange={(e) => setBatchLabel(e.target.value)} /></Field>
          <Field label="Department">
            <Select value={forcedDept || defaults.departmentId} disabled={!!forcedDept}
              onChange={(e) => setDefaults({ ...defaults, departmentId: e.target.value, wardId: '' })}>
              <option value="">Detect automatically</option>
              {allowedDepartments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label="Ward">
            <Select value={defaults.wardId} onChange={(e) => setDefaults({ ...defaults, wardId: e.target.value })}>
              <option value="">Detect automatically</option>
              {wardsFor(forcedDept || defaults.departmentId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
          <Field label="Reporting date"><Input type="date" value={defaults.reportDate} onChange={(e) => setDefaults({ ...defaults, reportDate: e.target.value })} /></Field>
          <Field label="Shift">
            <Select value={defaults.shift} onChange={(e) => setDefaults({ ...defaults, shift: e.target.value as ShiftType })}>
              {Object.entries(SHIFT_LABELS).map(([k, v]) => <option key={k} value={k}>{k === 'unknown' ? 'Detect automatically' : v}</option>)}
            </Select>
          </Field>
        </div>
      </Card>

      {items.length > 0 && (
        <Card
          title={`${items.length} file(s) selected`}
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={keepDuplicates} onChange={(e) => setKeepDuplicates(e.target.checked)} />
                Record duplicates for traceability (never counted twice)
              </label>
              <Button variant="ghost" disabled={running} onClick={() => setItems([])}><Trash2 className="h-4 w-4" />Clear list</Button>
              <Button onClick={start} loading={running} disabled={!pending.length || items.some((i) => i.state === 'hashing')}>
                Upload {pending.length} file(s)
              </Button>
            </div>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            <Badge tone="green">{counts.done} stored</Badge>
            <Badge tone="slate">{counts.duplicate} duplicate</Badge>
            {counts.failed > 0 && <Badge tone="red">{counts.failed} failed</Badge>}
            {counts.rejected > 0 && <Badge tone="amber">{counts.rejected} not accepted</Badge>}
          </div>
          {message && <div className="mb-3"><Alert tone={message.tone}>{message.text} {counts.done > 0 && <Link className="font-medium underline" to="/documents">Open All Documents</Link>}</Alert></div>}
          <Table head={<tr><Th>File</Th><Th>Type</Th><Th>Department / ward</Th><Th>Date</Th><Th>Shift</Th><Th>Status</Th><Th /></tr>}>
            {items.map((it) => {
              const editable = it.state === 'ready' || it.state === 'failed' || it.state === 'duplicate'
              const dept = forcedDept || it.departmentId
              return (
                <tr key={it.key}>
                  <Td className="max-w-xs"><p className="truncate font-medium text-slate-800" title={it.file.name}>{it.file.name}</p><p className="text-xs text-slate-500">{formatBytes(it.file.size)}</p></Td>
                  <Td><Badge tone={it.kind.startsWith('whatsapp') ? 'green' : 'slate'}>{FILE_KIND_LABELS[it.kind]}</Badge></Td>
                  <Td className="min-w-48">
                    <Select disabled={!editable || !!forcedDept} value={dept} onChange={(e) => update(it.key, { departmentId: e.target.value, wardId: '' })} className="mb-1 py-1 text-xs">
                      <option value="">{defaults.departmentId ? 'Use batch department' : 'Detect automatically'}</option>
                      {allowedDepartments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </Select>
                    <Select disabled={!editable} value={it.wardId} onChange={(e) => update(it.key, { wardId: e.target.value })} className="py-1 text-xs">
                      <option value="">{defaults.wardId ? 'Use batch ward' : 'Ward: detect'}</option>
                      {wardsFor(dept || defaults.departmentId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </Select>
                  </Td>
                  <Td><Input type="date" disabled={!editable} value={it.reportDate} onChange={(e) => update(it.key, { reportDate: e.target.value })} className="py-1 text-xs" /></Td>
                  <Td>
                    <Select disabled={!editable} value={it.shift} onChange={(e) => update(it.key, { shift: e.target.value as ShiftType })} className="py-1 text-xs">
                      {Object.entries(SHIFT_LABELS).map(([k, v]) => <option key={k} value={k}>{k === 'unknown' ? (defaults.shift !== 'unknown' ? 'Use batch shift' : 'Detect') : v}</option>)}
                    </Select>
                  </Td>
                  <Td className="min-w-44"><ItemStatus it={it} /></Td>
                  <Td>
                    <div className="flex gap-1">
                      {it.state === 'failed' && <Button variant="ghost" className="px-2" title="Retry" disabled={running} onClick={() => retryOne(it)}><RotateCcw className="h-4 w-4" /></Button>}
                      {editable && <Button variant="ghost" className="px-2" title="Remove from list" disabled={running} onClick={() => setItems((p) => p.filter((x) => x.key !== it.key))}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  </Td>
                </tr>
              )
            })}
          </Table>
        </Card>
      )}
    </div>
  )
}

function ItemStatus({ it }: { it: Item }) {
  switch (it.state) {
    case 'hashing': return <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" />Checking…</span>
    case 'ready': return <span className="text-xs text-slate-600">Ready</span>
    case 'uploading': return (
      <div className="w-36"><div className="h-1.5 rounded bg-slate-200"><div className="h-1.5 rounded bg-teal-600 transition-all" style={{ width: `${Math.round(it.progress * 100)}%` }} /></div>
        <p className="mt-1 text-xs text-slate-500">Uploading {Math.round(it.progress * 100)}%</p></div>
    )
    case 'saving': return <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="h-3 w-3 animate-spin" />Registering…</span>
    case 'done': return (
      <span className="flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-4 w-4" />
        {it.error ?? 'Stored'}{it.documentId && <Link className="ml-1 underline" to={`/documents?id=${it.documentId}`}>view</Link>}</span>
    )
    case 'duplicate': return (
      <span className="flex items-start gap-1 text-xs text-slate-600"><CopyX className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Duplicate of {it.duplicateOf?.name}{it.duplicateOf?.uploadedAt ? ` (uploaded ${new Date(it.duplicateOf.uploadedAt).toLocaleDateString('en-GB')})` : ' in this selection: skipped'}</span></span>
    )
    case 'failed': return <span className="flex items-start gap-1 text-xs text-red-700"><XCircle className="mt-0.5 h-4 w-4 shrink-0" />{it.error}</span>
    case 'rejected': return <span className="flex items-start gap-1 text-xs text-amber-700"><XCircle className="mt-0.5 h-4 w-4 shrink-0" />{it.error}</span>
  }
}
