import { PageHeader, Alert, Badge } from '../components/ui'
import { RecordsTable } from '../components/RecordsTable'
import { ChallengeStatusBadge } from '../components/StatusBadge'
import { useAuth } from '../auth/AuthProvider'
import { can } from '../lib/permissions'
import { fmtDate } from '../lib/format'
import {
  ACHIEVEMENT_CATEGORY_LABELS, CHALLENGE_CATEGORY_LABELS, CHALLENGE_STATUS_LABELS,
} from '../lib/labels'
import type { AchievementCategory, ChallengeCategory, ChallengeStatus } from '../lib/types'

const PHASE3 = 'Records appear here automatically once uploaded reports are extracted and classified (Phases 2 and 3). Each one links back to the report it came from.'
type Named = { name: string } | null
const deptWard = (r: { departments?: Named; wards?: Named }) => (
  <>{r.departments?.name ?? <span className="text-amber-700">Not identified</span>}{r.wards?.name && <p className="text-xs text-slate-500">{r.wards.name}</p>}</>
)

interface AchievementRow { id: string; document_id: string; report_date: string | null; needs_review: boolean; category: AchievementCategory; description: string; quantity: number | null; unit: string | null; verified: boolean; departments: Named; wards: Named }
export function AchievementsPage() {
  return (
    <>
      <PageHeader title="Achievements" subtitle="Services delivered, patients attended, procedures, equipment received and other achievements reported by wards and departments." />
      <RecordsTable<AchievementRow>
        table="achievements" select="id, document_id, report_date, needs_review, category, description, quantity, unit, verified, departments!achievements_department_id_fkey(name), wards(name)"
        searchColumn="description" emptyTitle="No achievements extracted yet" emptyBody={PHASE3}
        statusFilter={{ column: 'category', label: 'Category', options: ACHIEVEMENT_CATEGORY_LABELS }}
        columns={[
          { header: 'Department / ward', render: deptWard },
          { header: 'Category', render: (r) => ACHIEVEMENT_CATEGORY_LABELS[r.category] },
          { header: 'Achievement', render: (r) => <>{r.description}{r.verified && <span className="ml-1"><Badge tone="green">verified</Badge></span>}</>, className: 'max-w-md' },
          { header: 'Quantity', render: (r) => r.quantity != null ? `${r.quantity} ${r.unit ?? ''}` : '—' },
        ]}
      />
    </>
  )
}

interface ChallengeRow { id: string; report_date: string | null; needs_review: boolean; title: string; category: ChallengeCategory; status: ChallengeStatus; first_reported_date: string | null; last_reported_date: string | null; occurrence_count: number; responsible_person: string | null; departments: Named; wards: Named; responsible: Named }
export function ChallengesPage() {
  return (
    <>
      <PageHeader title="Challenges" subtitle="Each continuing challenge appears once, with every day it was reported linked to it. A challenge is only marked resolved when there is supporting evidence." />
      <RecordsTable<ChallengeRow>
        table="challenges" dateColumn="last_reported_date"
        select="id, report_date:last_reported_date, needs_review, title, category, status, first_reported_date, last_reported_date, occurrence_count, responsible_person, departments!challenges_department_id_fkey(name), wards(name), responsible:departments!challenges_responsible_department_id_fkey(name)"
        searchColumn="title" emptyTitle="No challenges recorded yet" emptyBody={PHASE3}
        statusFilter={{ column: 'status', label: 'Status', options: CHALLENGE_STATUS_LABELS }}
        columns={[
          { header: 'Department / ward', render: deptWard },
          { header: 'Challenge', render: (r) => <><p className="font-medium text-slate-800">{r.title}</p><p className="text-xs text-slate-500">{CHALLENGE_CATEGORY_LABELS[r.category]}</p></>, className: 'max-w-md' },
          { header: 'Status', render: (r) => <ChallengeStatusBadge status={r.status} /> },
          { header: 'First / last reported', render: (r) => <>{fmtDate(r.first_reported_date)}<p className="text-xs text-slate-500">{fmtDate(r.last_reported_date)}</p></> },
          { header: 'Times reported', render: (r) => r.occurrence_count > 1 ? <Badge tone="amber">{r.occurrence_count}×</Badge> : r.occurrence_count },
          { header: 'Responsible', render: (r) => <>{r.responsible?.name ?? '—'}{r.responsible_person && <p className="text-xs text-slate-500">{r.responsible_person}</p>}</> },
        ]}
      />
    </>
  )
}

interface FollowUpRow { id: string; report_date: string | null; source_document_id: string | null; document_id: string | null; action_description: string; action_taken: string | null; feedback: string | null; responsible_office: string | null; due_date: string | null; completed_date: string | null; status: ChallengeStatus; challenges: { title: string } | null }
export function FollowUpPage() {
  return (
    <>
      <PageHeader title="Follow-up Tracker" subtitle="Actions taken and still outstanding for each challenge: who is responsible, what feedback was received and whether the promised completion date has passed." />
      <RecordsTable<FollowUpRow>
        table="follow_up_actions" dateColumn="report_date" orderBy="due_date"
        select="id, report_date, document_id:source_document_id, action_description, action_taken, feedback, responsible_office, due_date, completed_date, status, challenges(title, department_id)"
        searchColumn="action_description" emptyTitle="No follow-up actions yet" emptyBody={PHASE3}
        statusFilter={{ column: 'status', label: 'Status', options: CHALLENGE_STATUS_LABELS }}
        columns={[
          { header: 'Challenge', render: (r) => r.challenges?.title ?? '—', className: 'max-w-xs' },
          { header: 'Action', render: (r) => <>{r.action_description}{r.action_taken && <p className="text-xs text-slate-500">Taken: {r.action_taken}</p>}{r.feedback && <p className="text-xs text-slate-500">Feedback: {r.feedback}</p>}</>, className: 'max-w-md' },
          { header: 'Responsible', render: (r) => r.responsible_office ?? '—' },
          { header: 'Due', render: (r) => {
            const overdue = !r.completed_date && r.due_date && r.due_date < new Date().toISOString().slice(0, 10)
            return <>{fmtDate(r.due_date)}{overdue && <div><Badge tone="red">Overdue</Badge></div>}</>
          } },
          { header: 'Status', render: (r) => <ChallengeStatusBadge status={r.status} /> },
        ]}
      />
    </>
  )
}

function PatientDataNotice() {
  const { profile } = useAuth()
  return can(profile, 'view_patient_identifiers')
    ? <div className="mb-4"><Alert tone="amber">You are authorised to see patient-identifiable information. Access is recorded in the audit trail. Do not copy identifiers into management reports.</Alert></div>
    : <div className="mb-4"><Alert tone="blue">Patient names, registration numbers and diagnoses are hidden. Only users explicitly authorised by a System Administrator can see them.</Alert></div>
}

interface PressureRow { id: string; document_id: string; report_date: string | null; needs_review: boolean; case_key: string | null; grade: string | null; anatomical_location: string | null; date_identified: string | null; duration_days: number | null; origin: string; interventions: string | null; prevention_measures: string | null; progress: string | null; case_status: string; departments: Named; wards: Named; pressure_injury_identifiers: { patient_name: string | null; registration_number: string | null } | null }
export function PressureSoresPage() {
  const { profile } = useAuth()
  const showIds = can(profile, 'view_patient_identifiers')
  return (
    <>
      <PageHeader title="Pressure Sores / Pressure Injuries" subtitle="New, existing and resolved pressure injury cases by ward, with grade, location, origin, interventions and documented progress." />
      <PatientDataNotice />
      <RecordsTable<PressureRow>
        table="pressure_injuries"
        select={`id, document_id, report_date, needs_review, case_key, grade, anatomical_location, date_identified, duration_days, origin, interventions, prevention_measures, progress, case_status, departments!pressure_injuries_department_id_fkey(name), wards(name)${showIds ? ', pressure_injury_identifiers(patient_name, registration_number)' : ''}`}
        searchColumn="anatomical_location" emptyTitle="No pressure injury records yet" emptyBody={PHASE3}
        statusFilter={{ column: 'case_status', label: 'Case status', options: { new: 'New', existing: 'Existing', resolved: 'Resolved' } }}
        columns={[
          { header: 'Ward', render: deptWard },
          ...(showIds ? [{ header: 'Patient', render: (r: PressureRow) => <>{r.pressure_injury_identifiers?.patient_name ?? '—'}<p className="text-xs text-slate-500">{r.pressure_injury_identifiers?.registration_number}</p></> }] : [{ header: 'Case', render: (r: PressureRow) => r.case_key ?? '—' }]),
          { header: 'Grade / location', render: (r) => <>{r.grade ?? '—'}<p className="text-xs text-slate-500">{r.anatomical_location}</p></> },
          { header: 'Identified', render: (r) => <>{fmtDate(r.date_identified)}{r.duration_days != null && <p className="text-xs text-slate-500">{r.duration_days} days</p>}</> },
          { header: 'Origin', render: (r) => r.origin.replace('_', ' ') },
          { header: 'Interventions / progress', render: (r) => <>{r.interventions}{r.progress && <p className="text-xs text-slate-500">{r.progress}</p>}</>, className: 'max-w-sm' },
          { header: 'Case', render: (r) => <Badge tone={r.case_status === 'resolved' ? 'green' : r.case_status === 'new' ? 'red' : 'amber'}>{r.case_status}</Badge> },
        ]}
      />
    </>
  )
}

interface LongStayRow { id: string; document_id: string; report_date: string | null; needs_review: boolean; case_key: string | null; admission_date: string | null; length_of_stay_days: number | null; reason_for_prolonged_stay: string | null; pending_investigations_or_procedures: string | null; management_plan: string | null; responsible_team: string | null; departments: Named; wards: Named; long_stay_identifiers: { patient_name: string | null; registration_number: string | null; main_diagnosis: string | null } | null }
export function LongStayPage() {
  const { profile } = useAuth()
  const showIds = can(profile, 'view_patient_identifiers')
  return (
    <>
      <PageHeader title="Long-Stay Patients" subtitle="Patients staying beyond each department's threshold (set in Settings), with the reason for prolonged admission and what is pending." />
      <PatientDataNotice />
      <RecordsTable<LongStayRow>
        table="long_stay_records"
        select={`id, document_id, report_date, needs_review, case_key, admission_date, length_of_stay_days, reason_for_prolonged_stay, pending_investigations_or_procedures, management_plan, responsible_team, departments!long_stay_records_department_id_fkey(name), wards(name)${showIds ? ', long_stay_identifiers(patient_name, registration_number, main_diagnosis)' : ''}`}
        searchColumn="reason_for_prolonged_stay" emptyTitle="No long-stay records yet" emptyBody={PHASE3}
        columns={[
          { header: 'Ward', render: deptWard },
          ...(showIds ? [{ header: 'Patient / diagnosis', render: (r: LongStayRow) => <>{r.long_stay_identifiers?.patient_name ?? '—'}<p className="text-xs text-slate-500">{r.long_stay_identifiers?.main_diagnosis}</p></> }] : [{ header: 'Case', render: (r: LongStayRow) => r.case_key ?? '—' }]),
          { header: 'Admitted', render: (r) => fmtDate(r.admission_date) },
          { header: 'Length of stay', render: (r) => r.length_of_stay_days != null ? `${r.length_of_stay_days} days` : '—' },
          { header: 'Reason / pending', render: (r) => <>{r.reason_for_prolonged_stay ?? '—'}{r.pending_investigations_or_procedures && <p className="text-xs text-slate-500">Pending: {r.pending_investigations_or_procedures}</p>}</>, className: 'max-w-sm' },
          { header: 'Plan / team', render: (r) => <>{r.management_plan ?? '—'}{r.responsible_team && <p className="text-xs text-slate-500">{r.responsible_team}</p>}</>, className: 'max-w-xs' },
        ]}
      />
    </>
  )
}

interface EquipmentRow { id: string; document_id: string; report_date: string | null; needs_review: boolean; equipment_name: string; total_quantity: number | null; functional_quantity: number | null; non_functional_quantity: number | null; fault_description: string | null; repair_status: string | null; responsible_team: string | null; replacement_required: boolean | null; departments: Named; wards: Named }
export function EquipmentPage() {
  return (
    <>
      <PageHeader title="Medical Equipment Inventory" subtitle="Equipment counts reported by each ward: functional and non-functional quantities, faults, repair status and replacement needs." />
      <RecordsTable<EquipmentRow>
        table="equipment_records"
        select="id, document_id, report_date, needs_review, equipment_name, total_quantity, functional_quantity, non_functional_quantity, fault_description, repair_status, responsible_team, replacement_required, departments!equipment_records_department_id_fkey(name), wards(name)"
        searchColumn="equipment_name" emptyTitle="No equipment records yet" emptyBody={PHASE3}
        columns={[
          { header: 'Ward', render: deptWard },
          { header: 'Equipment', render: (r) => <span className="font-medium text-slate-800">{r.equipment_name}</span> },
          { header: 'Total', render: (r) => r.total_quantity ?? '—' },
          { header: 'Functional', render: (r) => r.functional_quantity ?? '—' },
          { header: 'Not functional', render: (r) => r.non_functional_quantity ? <Badge tone="red">{r.non_functional_quantity}</Badge> : (r.non_functional_quantity ?? '—') },
          { header: 'Fault / repair', render: (r) => <>{r.fault_description ?? '—'}{r.repair_status && <p className="text-xs text-slate-500">{r.repair_status}</p>}</>, className: 'max-w-sm' },
          { header: 'Responsible', render: (r) => <>{r.responsible_team ?? '—'}{r.replacement_required && <div><Badge tone="amber">Replacement needed</Badge></div>}</> },
        ]}
      />
    </>
  )
}

interface CensusRow { id: string; document_id: string; report_date: string | null; needs_review: boolean; shift: string; total_patients: number | null; new_admissions: number | null; discharges: number | null; transfers_in: number | null; transfers_out: number | null; deaths: number | null; bed_capacity: number | null; occupied_beds: number | null; available_beds: number | null; awaiting_transfer: number | null; departments: Named; wards: Named }
export function CensusPage() {
  const n = (v: number | null) => v ?? '—'
  return (
    <>
      <PageHeader title="Patient Census" subtitle="Patients, admissions, discharges, transfers and bed availability as reported by each ward and shift. Aggregate numbers only." />
      <RecordsTable<CensusRow>
        table="patient_census"
        select="id, document_id, report_date, needs_review, shift, total_patients, new_admissions, discharges, transfers_in, transfers_out, deaths, bed_capacity, occupied_beds, available_beds, awaiting_transfer, departments!patient_census_department_id_fkey(name), wards(name)"
        emptyTitle="No census figures yet" emptyBody={PHASE3}
        columns={[
          { header: 'Ward', render: deptWard },
          { header: 'Shift', render: (r) => r.shift },
          { header: 'Patients', render: (r) => n(r.total_patients) },
          { header: 'Admissions', render: (r) => n(r.new_admissions) },
          { header: 'Discharges', render: (r) => n(r.discharges) },
          { header: 'Transfers in / out', render: (r) => `${n(r.transfers_in)} / ${n(r.transfers_out)}` },
          { header: 'Beds occupied / capacity', render: (r) => `${n(r.occupied_beds)} / ${n(r.bed_capacity)}` },
          { header: 'Available', render: (r) => n(r.available_beds) },
          { header: 'Awaiting transfer', render: (r) => n(r.awaiting_transfer) },
        ]}
      />
    </>
  )
}
