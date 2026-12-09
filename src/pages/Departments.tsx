import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { daysAgoIso, todayIso } from '../lib/format'
import { DEPARTMENT_CATEGORY_LABELS } from '../lib/labels'
import type { DepartmentCategory } from '../lib/types'
import { WardDailyReports } from '../components/WardDailyReports'
import { Alert, Badge, Card, Field, Input, PageHeader, Spinner, Table, Td, Th } from '../components/ui'

interface Row {
  department_id: string
  department_name: string
  category: DepartmentCategory
  days_in_period: number
  days_reported: number
  reports: number
  compliance_pct: number
}

export function DepartmentsPage() {
  const [from, setFrom] = useState(daysAgoIso(6))
  const [to, setTo] = useState(todayIso())
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setRows(null)
    supabase.rpc('reporting_compliance', { p_from: from, p_to: to }).then(({ data, error }) => {
      if (error) setError(error.message)
      setRows((data as Row[]) ?? [])
    })
  }, [from, to])

  return (
    <>
      <PageHeader title="Department Reports" subtitle="Daily reporting per ward and per department: on how many days of the period each department submitted at least one report. Departments keep their own reporting formats." />
      <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:w-1/2">
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {error && <Alert tone="red">{error}</Alert>}
      <div className="mb-4"><WardDailyReports from={from} to={to} /></div>
      <Card title="Reporting compliance by department">
        {!rows ? <Spinner /> : (
          <Table head={<tr><Th>Department</Th><Th>Type</Th><Th>Days reported</Th><Th>Compliance</Th><Th>Reports</Th><Th /></tr>}>
            {rows.map((r) => {
              const tone = r.compliance_pct >= 90 ? 'green' : r.compliance_pct >= 60 ? 'amber' : 'red'
              return (
                <tr key={r.department_id}>
                  <Td className="font-medium text-slate-800">{r.department_name}</Td>
                  <Td>{DEPARTMENT_CATEGORY_LABELS[r.category]}</Td>
                  <Td>{r.days_reported} of {r.days_in_period}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-28 rounded bg-slate-200"><div className={`h-2 rounded ${tone === 'green' ? 'bg-emerald-600' : tone === 'amber' ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${Math.min(100, r.compliance_pct)}%` }} /></div>
                      <Badge tone={tone}>{r.compliance_pct}%</Badge>
                    </div>
                  </Td>
                  <Td>{r.reports}</Td>
                  <Td><Link className="text-sm text-teal-700 hover:underline" to={`/documents?department=${r.department_id}`}>View reports</Link></Td>
                </tr>
              )
            })}
          </Table>
        )}
        <p className="mt-3 text-xs text-slate-500">Compliance counts reports whose reporting date falls in the period. Reports without an identified date are excluded until their date is detected or entered.</p>
      </Card>
    </>
  )
}
