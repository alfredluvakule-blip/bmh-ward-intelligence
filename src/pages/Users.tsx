import { useCallback, useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { useReferenceData } from '../lib/useReferenceData'
import { ROLE_LABELS } from '../lib/labels'
import { needsDepartment } from '../lib/permissions'
import { fmtDateTime } from '../lib/format'
import type { AppRole, Profile } from '../lib/types'
import { Alert, Badge, Button, Field, PageHeader, Select, Spinner, Table, Td, Th } from '../components/ui'
import { Modal } from '../components/Modal'

const ROLE_HELP: Record<AppRole, string> = {
  system_admin: 'Full access, manages users, departments and settings.',
  hospital_management: 'Sees all departments, reads the audit trail, corrects records.',
  director_nursing: 'Sees all departments, corrects records, manages reporting periods.',
  nursing_officer: 'Sees all departments, uploads reports and corrects records.',
  ward_incharge: 'Uploads and corrects reports for their own department only.',
  department_head: 'Uploads and corrects reports for their own department only.',
  report_viewer: 'Read-only access to all departments.',
}

export function UsersPage() {
  const { profile: me } = useAuth()
  const { deptById, wardById } = useReferenceData()
  const [users, setUsers] = useState<Profile[] | null>(null)
  const [editing, setEditing] = useState<Profile | null>(null)
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'inactive'>('all')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false })
    if (error) setError(error.message)
    setUsers((data as Profile[]) ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  const shown = (users ?? []).filter((u) =>
    filter === 'all' ? true : filter === 'pending' ? !u.active && !u.approved_at : filter === 'active' ? u.active : !u.active && !!u.approved_at)
  const pendingCount = (users ?? []).filter((u) => !u.active && !u.approved_at).length

  return (
    <>
      <PageHeader title="User Management" subtitle="Approve new accounts, assign roles and departments, and control who may see patient-identifiable information." />
      {pendingCount > 0 && <div className="mb-4"><Alert tone="amber">{pendingCount} account(s) waiting for approval.</Alert></div>}
      {error && <div className="mb-4"><Alert tone="red">{error}</Alert></div>}
      <div className="mb-3 flex gap-2">
        {(['all', 'pending', 'active', 'inactive'] as const).map((f) => (
          <Button key={f} variant={filter === f ? 'primary' : 'secondary'} onClick={() => setFilter(f)} className="capitalize">{f}</Button>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {!users ? <Spinner /> : (
          <Table head={<tr><Th>User</Th><Th>Role</Th><Th>Department / ward</Th><Th>Patient data</Th><Th>Status</Th><Th>Last sign-in</Th><Th /></tr>}>
            {shown.map((u) => (
              <tr key={u.id}>
                <Td><p className="font-medium text-slate-800">{u.full_name || '—'}</p><p className="text-xs text-slate-500">{u.email}</p>{u.designation && <p className="text-xs text-slate-500">{u.designation}</p>}</Td>
                <Td>{ROLE_LABELS[u.role]}</Td>
                <Td>{u.department_id ? deptById.get(u.department_id)?.name : '—'}{u.ward_id && <p className="text-xs text-slate-500">{wardById.get(u.ward_id)?.name}</p>}</Td>
                <Td>{u.can_view_patient_identifiers ? <Badge tone="amber">Authorised</Badge> : <Badge>Hidden</Badge>}</Td>
                <Td>{u.active ? <Badge tone="green">Active</Badge> : u.approved_at ? <Badge tone="slate">Deactivated</Badge> : <Badge tone="amber">Awaiting approval</Badge>}</Td>
                <Td className="text-xs">{fmtDateTime(u.last_seen_at)}</Td>
                <Td><Button variant={!u.active && !u.approved_at ? 'primary' : 'ghost'} className="px-2" onClick={() => setEditing(u)}>
                  {!u.active && !u.approved_at ? 'Review' : <Pencil className="h-4 w-4" />}</Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      {editing && <EditUser user={editing} isSelf={editing.id === me?.id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
    </>
  )
}

function EditUser({ user, isSelf, onClose, onSaved }: { user: Profile; isSelf: boolean; onClose: () => void; onSaved: () => void }) {
  const { departments, wards } = useReferenceData()
  const [form, setForm] = useState({
    role: user.role, department_id: user.department_id ?? '', ward_id: user.ward_id ?? '',
    can_view_patient_identifiers: user.can_view_patient_identifiers, active: user.active || !user.approved_at,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (needsDepartment(form.role) && !form.department_id) { setError('Ward In-charges and Department Heads must be assigned a department.'); return }
    setBusy(true); setError(null)
    const { error } = await supabase.from('profiles').update({
      role: form.role,
      department_id: form.department_id || null,
      ward_id: form.ward_id || null,
      can_view_patient_identifiers: form.can_view_patient_identifiers,
      active: form.active,
    }).eq('id', user.id)
    if (error) { setError(error.message); setBusy(false); return }
    if (form.active && !user.active) {
      await supabase.from('notifications').insert({ user_id: user.id, title: 'Your account has been approved', body: `Role: ${ROLE_LABELS[form.role]}`, link: '/', kind: 'success' })
    }
    setBusy(false); onSaved()
  }

  return (
    <Modal title={user.approved_at ? 'Edit user' : 'Approve new account'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>{user.approved_at ? 'Save changes' : form.active ? 'Approve account' : 'Save'}</Button></>}>
      <div><p className="font-medium">{user.full_name || user.email}</p><p className="text-sm text-slate-500">{user.email}</p></div>
      <Field label="Role" hint={ROLE_HELP[form.role]}>
        <Select value={form.role} disabled={isSelf} onChange={(e) => setForm({ ...form, role: e.target.value as AppRole })}>
          {(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </Select>
      </Field>
      <Field label="Department" hint={needsDepartment(form.role) ? 'Required: this role only sees its own department.' : 'Optional for hospital-wide roles.'}>
        <Select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value, ward_id: '' })}>
          <option value="">None</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Ward">
        <Select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })}>
          <option value="">None</option>
          {wards.filter((w) => !form.department_id || w.department_id === form.department_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={form.can_view_patient_identifiers} onChange={(e) => setForm({ ...form, can_view_patient_identifiers: e.target.checked })} />
        <span><b>Authorise access to patient-identifiable information</b><br /><span className="text-slate-500">Names, registration numbers and diagnoses in pressure-injury and long-stay records. Grant only where clinically necessary.</span></span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.active} disabled={isSelf} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
        Account active
      </label>
      {isSelf && <p className="text-xs text-slate-500">You cannot change your own role or deactivate yourself.</p>}
      {error && <Alert tone="red">{error}</Alert>}
    </Modal>
  )
}
