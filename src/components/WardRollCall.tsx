import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { can } from '../lib/permissions'
import { fmtDate } from '../lib/format'
import { Alert, Badge, Button, Card, Field, Input, Spinner, Table, Td, Th } from './ui'

interface ComplianceRow {
  ward_id: string
  ward_name: string
  roster_order: number | null
  in_charge_name: string | null
  days_in_period: number
  days_reported: number
  days_marked_missing: number
  days_unknown: number
  compliance_pct: number
  last_report_date: string | null
}
interface Mark { ward_id: string; submitted: boolean; source: 'roll_call' | 'user'; source_line: string | null }

/** Daily reporting of the 17 roster wards: period compliance plus the ✅/❎ roll-call for one day. */
export function WardRollCall({ from, to }: { from: string; to: string }) {
  const { profile } = useAuth()
  const [rows, setRows] = useState<ComplianceRow[] | null>(null)
  const [day, setDay] = useState(to)
  const [marks, setMarks] = useState<Map<string, Mark>>(new Map())
  const [reported, setReported] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const canEdit = can(profile, 'edit_records')

  useEffect(() => { setDay(to) }, [to])

  const load = useCallback(async () => {
    const [c, m, s] = await Promise.all([
      supabase.rpc('ward_compliance', { p_from: from, p_to: to }),
      supabase.from('ward_submissions').select('ward_id, submitted, source, source_line').eq('report_date', day),
      supabase.from('document_sections').select('ward_id').eq('report_date', day).not('ward_id', 'is', null),
    ])
    setError(c.error?.message ?? m.error?.message ?? s.error?.message ?? null)
    setRows((c.data as ComplianceRow[]) ?? [])
    setMarks(new Map(((m.data as Mark[]) ?? []).map((x) => [x.ward_id, x])))
    setReported(new Set(((s.data as { ward_id: string }[]) ?? []).map((x) => x.ward_id)))
  }, [from, to, day])

  useEffect(() => { setRows(null); load() }, [load])

  async function setMark(wardId: string, submitted: boolean) {
    setSaving(wardId)
    const { error } = await supabase.from('ward_submissions').upsert(
      { ward_id: wardId, report_date: day, submitted, source: 'user', recorded_by: profile!.id },
      { onConflict: 'ward_id,report_date' })
    setSaving(null)
    if (error) setError(error.message); else load()
  }

  const dayYes = rows?.filter((r) => reported.has(r.ward_id) || marks.get(r.ward_id)?.submitted).length ?? 0

  return (
    <Card title="Daily ward reports (roll-call)">
      <p className="mb-3 text-sm text-slate-600">
        The wards expected to report every day. A day counts as reported when the WhatsApp roll-call marks the ward ✅ or a report
        for that ward and date was found in an upload. Roll-call lists posted in the group are read automatically from the chat export.
      </p>
      {error && <Alert tone="red">{error}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">No wards are set to report daily. Set them in Settings.</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div className="w-48"><Field label="Roll-call for"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field></div>
            <p className="pb-2 text-sm text-slate-700"><span className="font-semibold">{dayYes} of {rows.length}</span> wards reported on {fmtDate(day)}</p>
          </div>
          <Table head={<tr><Th>#</Th><Th>Ward</Th><Th>In-charge</Th><Th>{fmtDate(day)}</Th><Th>Days reported</Th><Th>Compliance</Th><Th>Last report</Th>{canEdit && <Th />}</tr>}>
            {rows.map((r) => {
              const mark = marks.get(r.ward_id)
              const hasReport = reported.has(r.ward_id)
              const tone = r.compliance_pct >= 90 ? 'green' : r.compliance_pct >= 60 ? 'amber' : 'red'
              return (
                <tr key={r.ward_id}>
                  <Td className="text-slate-400">{r.roster_order}</Td>
                  <Td className="font-medium text-slate-800">{r.ward_name}</Td>
                  <Td>{r.in_charge_name ?? <span className="text-slate-400">not known yet</span>}</Td>
                  <Td>
                    {hasReport || mark?.submitted ? <Badge tone="green">✅ Reported</Badge>
                      : mark ? <Badge tone="red">✗ Not reported</Badge>
                      : <Badge tone="slate">No information</Badge>}
                    <div className="mt-1 text-xs text-slate-500">
                      {hasReport ? 'report found in uploads' : mark?.source === 'user' ? 'marked by a user' : mark ? 'from WhatsApp roll-call' : ''}
                      {hasReport && mark && !mark.submitted && <span className="text-amber-700"> (roll-call said not reported)</span>}
                    </div>
                  </Td>
                  <Td>{r.days_reported} of {r.days_in_period}{r.days_marked_missing > 0 && <span className="text-xs text-red-700"> · {r.days_marked_missing} missed</span>}</Td>
                  <Td><Badge tone={tone}>{r.compliance_pct}%</Badge></Td>
                  <Td>{fmtDate(r.last_report_date)}</Td>
                  {canEdit && (
                    <Td className="whitespace-nowrap">
                      <Button variant="ghost" loading={saving === r.ward_id} disabled={mark?.submitted === true} onClick={() => setMark(r.ward_id, true)} title="Mark reported">✅</Button>
                      <Button variant="ghost" disabled={mark?.submitted === false || saving === r.ward_id} onClick={() => setMark(r.ward_id, false)} title="Mark not reported"><span className="text-red-600">✗</span></Button>
                    </Td>
                  )}
                </tr>
              )
            })}
          </Table>
          {canEdit && <p className="mt-3 text-xs text-slate-500">Use ✅ / ✗ to correct a day by hand. A hand correction is kept even if the same roll-call is imported again.</p>}
        </>
      )}
    </Card>
  )
}
