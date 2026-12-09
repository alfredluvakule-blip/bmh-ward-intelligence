import { useReferenceData } from '../lib/useReferenceData'
import { Field, Input, Select } from './ui'

export interface FilterState {
  from: string
  to: string
  departmentId: string
  wardId: string
  search: string
}

export function FilterBar({ value, onChange, showSearch = true, extra }: {
  value: FilterState
  onChange: (v: FilterState) => void
  showSearch?: boolean
  extra?: React.ReactNode
}) {
  const { departments, wards } = useReferenceData()
  const wardOptions = wards.filter((w) => !value.departmentId || w.department_id === value.departmentId)
  return (
    <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-6">
      <Field label="From"><Input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /></Field>
      <Field label="To"><Input type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></Field>
      <Field label="Department">
        <Select value={value.departmentId} onChange={(e) => onChange({ ...value, departmentId: e.target.value, wardId: '' })}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Ward">
        <Select value={value.wardId} onChange={(e) => onChange({ ...value, wardId: e.target.value })}>
          <option value="">All wards</option>
          {wardOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      </Field>
      {extra}
      {showSearch && <Field label="Search"><Input placeholder="Search…" value={value.search} onChange={(e) => onChange({ ...value, search: e.target.value })} /></Field>}
    </div>
  )
}

export const emptyFilters = (): FilterState => ({ from: '', to: '', departmentId: '', wardId: '', search: '' })
