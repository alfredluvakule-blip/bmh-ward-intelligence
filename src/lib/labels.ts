import type {
  AchievementCategory, AppRole, ChallengeCategory, ChallengeStatus, DepartmentCategory,
  FileKind, ProcessingStatus, ShiftType,
} from './types'

export const ROLE_LABELS: Record<AppRole, string> = {
  system_admin: 'System Administrator',
  hospital_management: 'Hospital Management',
  director_nursing: 'Director of Nursing Services',
  nursing_officer: 'Nursing Officer',
  ward_incharge: 'Ward In-charge',
  department_head: 'Department Head',
  report_viewer: 'Report Viewer',
}

export const STATUS_LABELS: Record<ProcessingStatus, string> = {
  uploaded: 'Uploaded',
  queued: 'Queued',
  extracting: 'Extracting',
  extracted: 'Extracted',
  classifying: 'Classifying',
  classified: 'Classified',
  needs_review: 'Needs review',
  failed: 'Failed',
  duplicate: 'Duplicate',
}

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  pdf: 'PDF', docx: 'Word', doc: 'Word (old)', xlsx: 'Excel', xls: 'Excel (old)', csv: 'CSV',
  image: 'Image / scan', whatsapp_txt: 'WhatsApp chat', whatsapp_zip: 'WhatsApp export (ZIP)',
  text: 'Text', other: 'Other',
}

export const SHIFT_LABELS: Record<ShiftType, string> = {
  morning: 'Morning', evening: 'Evening', night: 'Night', day: 'Day', full_day: '24 hours', unknown: 'Not stated',
}

export const CHALLENGE_STATUS_LABELS: Record<ChallengeStatus, string> = {
  new: 'New', reported: 'Reported', under_follow_up: 'Under follow-up', in_progress: 'In progress',
  resolved: 'Resolved', partially_resolved: 'Partially resolved', reopened: 'Reopened',
  pending_external_department: 'Pending external department', unconfirmed: 'Unconfirmed',
}

export const CHALLENGE_CATEGORY_LABELS: Record<ChallengeCategory, string> = {
  human_resource: 'Human resource shortage',
  equipment_breakdown: 'Medical equipment breakdown',
  medical_supplies: 'Medical supplies shortage',
  medication_shortage: 'Medication shortage',
  infrastructure: 'Infrastructure',
  water_electricity: 'Water / electricity interruption',
  ict_his_failure: 'Internet / HIS failure',
  delayed_investigations: 'Delayed investigations',
  delayed_ward_rounds: 'Delayed ward rounds',
  bed_capacity: 'Bed capacity',
  discharge_financial: 'Discharge / financial',
  infection_prevention: 'Infection prevention & control',
  patient_safety: 'Patient safety',
  other: 'Other',
}

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  services_delivered: 'Services delivered',
  patients_attended: 'Patients attended',
  ward_rounds_completed: 'Ward rounds completed',
  investigations_conducted: 'Investigations conducted',
  medications_administered: 'Medications administered',
  successful_procedures: 'Successful procedures',
  equipment_received: 'Equipment received',
  infrastructure_improvement: 'Infrastructure improvement',
  patient_satisfaction: 'Patient / family satisfaction',
  other: 'Other',
}

export const DEPARTMENT_CATEGORY_LABELS: Record<DepartmentCategory, string> = {
  emergency: 'Emergency', critical_care: 'Critical care', theatre: 'Theatre', surgical: 'Surgical',
  medical: 'Medical', private: 'Private / VIP', obstetrics: 'Obstetrics', paediatric: 'Paediatric',
  clinical_support: 'Clinical support', support_service: 'Support service', administration: 'Administration',
  other: 'Other',
}
