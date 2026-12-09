import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader, Card } from '../components/ui'

/** Honest placeholder for modules scheduled in later phases: describes the module, no inactive controls. */
function Upcoming({ title, phase, intro, items }: { title: string; phase: string; intro: string; items: ReactNode[] }) {
  return (
    <>
      <PageHeader title={title} subtitle={intro} />
      <Card title={`Scheduled for ${phase}`}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
        <p className="mt-4 text-sm text-slate-500">Reports you upload now are stored with their source information and will be analysed when this module is switched on. <Link to="/documents" className="text-teal-700 underline">See documents received so far</Link>.</p>
      </Card>
    </>
  )
}

export const AnalysisPage = () => (
  <Upcoming title="AI Analysis" phase="Phase 4" intro="Cross-day analysis that links reports from different days into one continuing challenge and compares departments fairly."
    items={['Recognise the same challenge reported on several days as one continuing issue', 'Challenges unresolved for more than 7, 14 and 30 days', 'Departments with recurring problems and departments that improved', 'Delayed actions and departments needing management intervention', 'Fair departmental comparison that accounts for reporting completeness', 'Contradictions between reports flagged for verification']} />
)

export const ReportsPage = () => (
  <Upcoming title="Management Reports" phase="Phase 5" intro="Professional management reports generated from verified, source-linked data, in Word, PDF and Excel."
    items={['Daily Hospital Management and Daily Ward Performance reports', 'Weekly Nursing Services report', 'Monthly, Quarterly and Annual Performance reports', 'Infrastructure & Maintenance and Medical Equipment Status reports', 'Patient Safety & Quality Improvement report', 'Outstanding Challenges & Management Action report']} />
)

export const AssistantPage = () => (
  <Upcoming title="AI Assistant" phase="Phase 6" intro="Ask questions about hospital reports in English or Kiswahili. Every answer cites the reporting date, department and source document."
    items={['“Which challenges have remained unresolved for more than 30 days?”', '“What equipment is currently reported as non-functional?”', '“Which departments have not submitted reports this week?”', '“Generate a report for the Director of Nursing Services.”']} />
)
