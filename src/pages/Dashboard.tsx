import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { useReferenceData } from '../lib/useReferenceData'
import { daysAgoIso, todayIso } from '../lib/format'
import { FILE_KIND_LABELS, STATUS_LABELS } from '../lib/labels'
import type { DashboardSummary, FileKind, ProcessingStatus } from '../lib/types'
import { Alert, Card, EmptyState, Field, Input, PageHeader, Select, Spinner, StatTile } from '../components/ui'

const TEAL = '#0f766e'

export function DashboardPage() {
  const { departments } = useReferenceData()
  const [from, setFrom] = useState(daysAgoIso(30))
  const [to, setTo] = useState(todayIso())
  const [dept, setDept] = useState('')
  const [data, setData] = useState<DashboardSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setData(null)
    supabase.rpc('dashboard_summary', { p_from: from || null, p_to: to || null, p_department: dept || null }).then(({ data, error }) => {
      if (!live) return
      if (error) setError(error.message); else setData(data as DashboardSummary)
    })
    return () => { live = false }
  }, [from, to, dept])

  return (
    <>
      <PageHeader title="Hospital Dashboard" subtitle="Reporting activity and performance across Benjamin Mkapa Hospital wards and departments." />
      <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3">
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Department">
          <Select value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
      </div>
      {error && <Alert tone="red">{error}</Alert>}
      {!data ? <Spinner /> : <DashboardBody d={data} />}
    </>
  )
}

function DashboardBody({ d }: { d: DashboardSummary }) {
  const statusData = Object.entries(d.documents_by_status).map(([k, v]) => ({ name: STATUS_LABELS[k as ProcessingStatus] ?? k, value: v }))
  const kindData = Object.entries(d.documents_by_kind).map(([k, v]) => ({ name: FILE_KIND_LABELS[k as FileKind] ?? k, value: v }))
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile label="Reports received" value={d.total_reports} tone="teal" hint={d.duplicates ? `${d.duplicates} duplicate(s) excluded` : 'Unique files'} />
        <StatTile label="Reporting departments" value={`${d.reporting_departments} / ${d.active_departments}`} hint="With at least one report" />
        <StatTile label="Total achievements" value={d.total_achievements} tone="green" />
        <StatTile label="Total challenges" value={d.total_challenges} tone="amber" />
        <StatTile label="New challenges" value={d.new_challenges} tone="blue" />
        <StatTile label="Unresolved challenges" value={d.unresolved_challenges} tone="red" />
        <StatTile label="Resolved challenges" value={d.resolved_challenges} tone="green" hint="With supporting evidence" />
        <StatTile label="Overdue follow-up actions" value={d.overdue_actions} tone="red" />
        <StatTile label="Repeated challenges" value={d.repeated_challenges} tone="amber" hint="Reported on more than one day" />
        <StatTile label="Incomplete reports" value={d.incomplete_reports} tone="amber" hint="Missing required information" />
      </div>

      {(d.awaiting_processing > 0 || d.unassigned > 0 || d.failed > 0) && (
        <Alert tone="blue">
          {d.awaiting_processing > 0 && <span>{d.awaiting_processing} document(s) are waiting for extraction. </span>}
          {d.unassigned > 0 && <span><Link className="underline" to="/documents?status=unassigned">{d.unassigned} document(s)</Link> have no department identified yet. </span>}
          {d.failed > 0 && <span><Link className="underline" to="/documents?status=failed">{d.failed} document(s)</Link> failed processing and can be retried.</span>}
        </Alert>
      )}

      {d.total_reports === 0 ? (
        <EmptyState title="No reports in this period">Upload ward reports or import a WhatsApp group export to see activity here.</EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card title="Reports received by department">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={d.documents_by_department} layout="vertical" margin={{ left: 20, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="department" width={170} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Reports" fill={TEAL} radius={[0, 4, 4, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card title="Uploads per day (last 30 days)">
            <div className="h-72">
              <ResponsiveContainer>
                <LineChart data={d.uploads_by_day} margin={{ right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" name="Files" stroke={TEAL} strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card title="Processing status">
            <MiniBars data={statusData} />
          </Card>
          <Card title="File types received">
            <MiniBars data={kindData} />
          </Card>
        </div>
      )}
    </div>
  )
}

function MiniBars({ data }: { data: { name: string; value: number }[] }) {
  return (
    <div className="h-56">
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
          <Tooltip />
          <Bar dataKey="value" name="Documents" radius={[4, 4, 0, 0]} maxBarSize={48}>
            {data.map((_, i) => <Cell key={i} fill={TEAL} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
