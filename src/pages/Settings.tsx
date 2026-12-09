import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useReferenceData } from '../lib/useReferenceData'
import { can } from '../lib/permissions'
import { DEPARTMENT_CATEGORY_LABELS, ROLE_LABELS } from '../lib/labels'
import { fmtDateTime } from '../lib/format'
import type { Department, DepartmentCategory, Ward } from '../lib/types'
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table, Td, Th } from '../components/ui'
import { Modal } from '../components/Modal'

type Tab = 'profile' | 'departments' | 'audit'

export function SettingsPage() {
  const { profile } = useAuth()
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'profile', label: 'My profile', show: true },
    { id: 'departments', label: 'Departments & wards', show: can(profile, 'manage_settings') },
    { id: 'audit', label: 'Audit trail', show: can(profile, 'view_audit_log') },
  ]
  const [tab, setTab] = useState<Tab>('profile')
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? 'border-teal-700 font-medium text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{t.label}</button>
        ))}
      </div>
      {tab === 'profile' && <MyProfile />}
      {tab === 'departments' && can(profile, 'manage_settings') && <DepartmentsSettings />}
      {tab === 'audit' && can(profile, 'view_audit_log') && <AuditTrail />}
    </>
  )
}

function MyProfile() {
  const { profile, refreshProfile, session } = useAuth()
  const { deptById } = useReferenceData()
  const [name, setName] = useState(profile?.full_name ?? '')
  const [designation, setDesignation] = useState(profile?.designation ?? '')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<{ tone: 'teal' | 'red'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function saveProfile() {
    setBusy(true)
    const { error } = await supabase.rpc('update_my_profile', { p_full_name: name, p_designation: designation })
    setBusy(false)
    setMsg(error ? { tone: 'red', text: error.message } : { tone: 'teal', text: 'Profile saved.' })
    if (!error) await refreshProfile()
  }
  async function changePassword() {
    if (pw.length < 10) { setMsg({ tone: 'red', text: 'Use a password of at least 10 characters.' }); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false); setPw('')
    setMsg(error ? { tone: 'red', text: error.message } : { tone: 'teal', text: 'Password changed.' })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Profile">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{session?.user.email} · {profile && ROLE_LABELS[profile.role]}{profile?.department_id && ` · ${deptById.get(profile.department_id)?.name}`}</p>
          <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Designation" hint="e.g. Nursing Officer In-charge, Head of Department"><Input value={designation} onChange={(e) => setDesignation(e.target.value)} /></Field>
          <Button loading={busy} onClick={saveProfile}>Save profile</Button>
        </div>
      </Card>
      <Card title="Change password">
        <div className="space-y-3">
          <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Button loading={busy} variant="secondary" onClick={changePassword}>Change password</Button>
        </div>
      </Card>
      {msg && <div className="lg:col-span-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </div>
  )
}

function DepartmentsSettings() {
  const { departments, wards, reload } = useReferenceData()
  const [editDept, setEditDept] = useState<Partial<Department> | null>(null)
  const [editWard, setEditWard] = useState<Partial<Ward> | null>(null)
  return (
    <div className="space-y-5">
      <Alert tone="blue">Aliases are the names and abbreviations (English or Kiswahili) used in WhatsApp groups and report headers. Extraction uses them to identify the department and ward automatically.</Alert>
      <Card title="Departments" actions={<Button onClick={() => setEditDept({ category: 'other', expected_reports_per_day: 1, aliases: [], active: true })}><Plus className="h-4 w-4" />Add department</Button>}>
        <Table head={<tr><Th>Code</Th><Th>Name</Th><Th>Type</Th><Th>Long-stay threshold</Th><Th>Expected reports / day</Th><Th>Aliases</Th><Th /></tr>}>
          {departments.map((d) => (
            <tr key={d.id} className={d.active ? '' : 'opacity-50'}>
              <Td className="font-mono text-xs">{d.code}</Td>
              <Td className="font-medium">{d.name}{!d.active && <Badge>inactive</Badge>}</Td>
              <Td>{DEPARTMENT_CATEGORY_LABELS[d.category]}</Td>
              <Td>{d.long_stay_threshold_days ? `${d.long_stay_threshold_days} days` : '—'}</Td>
              <Td>{d.expected_reports_per_day}</Td>
              <Td className="max-w-xs text-xs text-slate-500">{d.aliases.join(', ')}</Td>
              <Td><Button variant="ghost" onClick={() => setEditDept(d)}>Edit</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Wards" actions={<Button onClick={() => setEditWard({ aliases: [], active: true })}><Plus className="h-4 w-4" />Add ward</Button>}>
        <Table head={<tr><Th>Code</Th><Th>Ward</Th><Th>Department</Th><Th>In-charge</Th><Th>Daily report</Th><Th>Aliases</Th><Th /></tr>}>
          {wards.map((w) => (
            <tr key={w.id} className={w.active ? '' : 'opacity-50'}>
              <Td className="font-mono text-xs">{w.code}</Td>
              <Td className="font-medium">{w.name}</Td>
              <Td>{departments.find((d) => d.id === w.department_id)?.name}</Td>
              <Td>{w.in_charge_name ?? '—'}</Td>
              <Td>{w.expects_daily_report ? `Yes (#${w.roster_order ?? '?'})` : 'No'}</Td>
              <Td className="max-w-xs text-xs text-slate-500">{w.aliases.join(', ')}</Td>
              <Td><Button variant="ghost" onClick={() => setEditWard(w)}>Edit</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      {editDept && <DeptForm value={editDept} onClose={() => setEditDept(null)} onSaved={async () => { setEditDept(null); await reload() }} />}
      {editWard && <WardForm value={editWard} departments={departments} onClose={() => setEditWard(null)} onSaved={async () => { setEditWard(null); await reload() }} />}
    </div>
  )
}

const splitAliases = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)

function DeptForm({ value, onClose, onSaved }: { value: Partial<Department>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    code: value.code ?? '', name: value.name ?? '', category: value.category ?? 'other',
    long_stay_threshold_days: value.long_stay_threshold_days?.toString() ?? '',
    expected_reports_per_day: (value.expected_reports_per_day ?? 1).toString(),
    aliases: (value.aliases ?? []).join(', '), active: value.active ?? true,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save() {
    setBusy(true); setError(null)
    const row = {
      code: f.code.trim().toUpperCase(), name: f.name.trim(), category: f.category as DepartmentCategory,
      long_stay_threshold_days: f.long_stay_threshold_days ? Number(f.long_stay_threshold_days) : null,
      expected_reports_per_day: Number(f.expected_reports_per_day || 0), aliases: splitAliases(f.aliases), active: f.active,
    }
    const { error } = value.id
      ? await supabase.from('departments').update(row).eq('id', value.id)
      : await supabase.from('departments').insert(row)
    setBusy(false)
    if (error) setError(error.message); else onSaved()
  }
  return (
    <Modal title={value.id ? 'Edit department' : 'Add department'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!f.code || !f.name} onClick={save}>Save</Button></>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Code"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <div className="col-span-2"><Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
      </div>
      <Field label="Type">
        <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as DepartmentCategory })}>
          {Object.entries(DEPARTMENT_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Long-stay threshold (days)" hint="Blank if not applicable"><Input type="number" min={1} value={f.long_stay_threshold_days} onChange={(e) => setF({ ...f, long_stay_threshold_days: e.target.value })} /></Field>
        <Field label="Expected reports per day" hint="0 = not expected to report daily"><Input type="number" min={0} value={f.expected_reports_per_day} onChange={(e) => setF({ ...f, expected_reports_per_day: e.target.value })} /></Field>
      </div>
      <Field label="Aliases" hint="Comma separated"><Input value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label>
      {error && <Alert tone="red">{error}</Alert>}
    </Modal>
  )
}

function WardForm({ value, departments, onClose, onSaved }: { value: Partial<Ward>; departments: Department[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    code: value.code ?? '', name: value.name ?? '', department_id: value.department_id ?? '',
    bed_capacity: value.bed_capacity?.toString() ?? '', aliases: (value.aliases ?? []).join(', '), active: value.active ?? true,
    in_charge_name: value.in_charge_name ?? '', expects_daily_report: value.expects_daily_report ?? false, roster_order: value.roster_order?.toString() ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save() {
    setBusy(true); setError(null)
    const row = { code: f.code.trim().toUpperCase(), name: f.name.trim(), department_id: f.department_id,
      bed_capacity: f.bed_capacity ? Number(f.bed_capacity) : null, aliases: splitAliases(f.aliases), active: f.active,
      in_charge_name: f.in_charge_name.trim() || null, expects_daily_report: f.expects_daily_report, roster_order: f.roster_order ? Number(f.roster_order) : null }
    const { error } = value.id ? await supabase.from('wards').update(row).eq('id', value.id) : await supabase.from('wards').insert(row)
    setBusy(false)
    if (error) setError(error.message); else onSaved()
  }
  return (
    <Modal title={value.id ? 'Edit ward' : 'Add ward'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!f.code || !f.name || !f.department_id} onClick={save}>Save</Button></>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Code"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <div className="col-span-2"><Field label="Ward name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
      </div>
      <Field label="Department">
        <Select value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value })}>
          <option value="">Choose…</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Bed capacity"><Input type="number" min={0} value={f.bed_capacity} onChange={(e) => setF({ ...f, bed_capacity: e.target.value })} /></Field>
      <Field label="Aliases" hint="Comma separated"><Input value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>
      <Field label="Ward in-charge" hint="Also updated when a numbered in-charge – ward list is uploaded"><Input value={f.in_charge_name} onChange={(e) => setF({ ...f, in_charge_name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={f.expects_daily_report} onChange={(e) => setF({ ...f, expects_daily_report: e.target.checked })} />Expected to report daily</label>
        <Field label="Position on roll-call"><Input type="number" min={1} value={f.roster_order} onChange={(e) => setF({ ...f, roster_order: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label>
      {error && <Alert tone="red">{error}</Alert>}
    </Modal>
  )
}

interface AuditRow { id: number; occurred_at: string; actor_email: string | null; action: string; table_name: string | null; record_id: string | null }
function AuditTrail() {
  const [rows, setRows] = useState<AuditRow[] | null>(null)
  const [table, setTable] = useState('')
  const [page, setPage] = useState(0)
  const load = useCallback(async () => {
    setRows(null)
    let q = supabase.from('audit_logs').select('id, occurred_at, actor_email, action, table_name, record_id')
    if (table) q = q.eq('table_name', table)
    const { data } = await q.order('occurred_at', { ascending: false }).range(page * 100, page * 100 + 99)
    setRows((data as AuditRow[]) ?? [])
  }, [table, page])
  useEffect(() => { void load() }, [load])
  return (
    <Card title="Audit trail" actions={
      <div className="w-56"><Select value={table} onChange={(e) => { setTable(e.target.value); setPage(0) }} className="py-1">
        <option value="">All records</option>
        {['documents', 'profiles', 'departments', 'wards', 'challenges', 'achievements', 'corrections', 'pressure_injury_identifiers', 'long_stay_identifiers'].map((t) => <option key={t} value={t}>{t}</option>)}
      </Select></div>
    }>
      {!rows ? <Spinner /> : (
        <Table head={<tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Record</Th></tr>}>
          {rows.map((r) => (
            <tr key={r.id}><Td className="whitespace-nowrap text-xs">{fmtDateTime(r.occurred_at)}</Td><Td className="text-xs">{r.actor_email ?? 'system'}</Td><Td><Badge>{r.action}</Badge></Td><Td className="text-xs text-slate-500">{r.table_name}{r.record_id && ` · ${r.record_id.slice(0, 8)}`}</Td></tr>
          ))}
        </Table>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
        <Button variant="secondary" disabled={!rows || rows.length < 100} onClick={() => setPage(page + 1)}>Older</Button>
      </div>
    </Card>
  )
}
