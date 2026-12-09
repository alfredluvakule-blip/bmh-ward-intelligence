import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { fmtDate } from '../lib/format'
import { Alert, Badge, Card, Field, Input, Spinner, Table, Td, Th } from './ui'

interface ComplianceRow {
  ward_id: string
  ward_name: string
  department_id: string
  roster_order: number | null
  in_charge_name: string | null
  days_in_period: number
  days_reported: number
  reports: number
  compliance_pct: number
  last_report_date: string | null
}

/** Daily reporting of the roster wards, based only on reports actually found in uploads. */
export function WardDailyReports({ from, to }: { from: string; to: string }) {
  const [rows, setRows] = useState<ComplianceRow[] | null>(null)
  const [day, setDay] = useState(to)
  const [reported, setReported] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setDay(to) }, [to])

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([
      supabase.rpc('ward_compliance', { p_from: from, p_to: to }),
      supabase.from('document_sections').select('ward_id').eq('report_date', day).not('ward_id', 'is', null),
    ])
    setError(c.error?.message ?? s.error?.message ?? null)
    setRows((c.data as ComplianceRow[]) ?? [])
    setReported(new Set(((s.data as { ward_id: string }[]) ?? []).map((x) => x.ward_id)))
  }, [from, to, day])

  useEffect(() => { setRows(null); load() }, [load])

  const dayYes = rows?.filter((r) => reported.has(r.ward_id)).length ?? 0

  return (
    <Card title="Daily ward reports">
      <p className="mb-3 text-sm text-slate-600">
        The wards expected to report every day, with their in-charges. A day counts as reported only when a report for that
        ward and date was found in an uploaded file, scan or WhatsApp export.
      </p>
      {error && <Alert tone="red">{error}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">No wards are set to report daily. Set them in Settings.</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div className="w-48"><Field label="Show day"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field></div>
            <p className="pb-2 text-sm text-slate-700"><span className="font-semibold">{dayYes} of {rows.length}</span> wards have a report for {fmtDate(day)}</p>
          </div>
          <Table head={<tr><Th>#</Th><Th>Ward</Th><Th>In-charge</Th><Th>{fmtDate(day)}</Th><Th>Days reported</Th><Th>Compliance</Th><Th>Last report</Th><Th /></tr>}>
            {rows.map((r) => {
              const tone = r.compliance_pct >= 90 ? 'green' : r.compliance_pct >= 60 ? 'amber' : 'red'
              return (
                <tr key={r.ward_id}>
                  <Td className="text-slate-400">{r.roster_order}</Td>
                  <Td className="font-medium text-slate-800">{r.ward_name}</Td>
                  <Td>{r.in_charge_name ?? <span className="text-slate-400">not set</span>}</Td>
                  <Td>{reported.has(r.ward_id) ? <Badge tone="green">Report found</Badge> : <Badge tone="slate">No report found</Badge>}</Td>
                  <Td>{r.days_reported} of {r.days_in_period}</Td>
                  <Td><Badge tone={tone}>{r.compliance_pct}%</Badge></Td>
                  <Td>{fmtDate(r.last_report_date)}</Td>
                  <Td><Link className="text-sm text-teal-700 hover:underline" to={`/documents?department=${r.department_id}`}>View reports</Link></Td>
                </tr>
              )
            })}
          </Table>
          <p className="mt-3 text-xs text-slate-500">In-charge names can be edited in Settings, or are updated when a numbered "in-charge – ward" list is uploaded.</p>
        </>
      )}
    </Card>
  )
}
