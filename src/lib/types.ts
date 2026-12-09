export type AppRole =
  | 'system_admin'
  | 'hospital_management'
  | 'director_nursing'
  | 'nursing_officer'
  | 'ward_incharge'
  | 'department_head'
  | 'report_viewer'

export type ProcessingStatus =
  | 'uploaded' | 'queued' | 'extracting' | 'extracted' | 'classifying'
  | 'classified' | 'needs_review' | 'failed' | 'duplicate'

export type FileKind =
  | 'pdf' | 'docx' | 'doc' | 'xlsx' | 'xls' | 'csv' | 'image' | 'whatsapp_txt' | 'whatsapp_zip' | 'text' | 'other'

export type ShiftType = 'morning' | 'evening' | 'night' | 'day' | 'full_day' | 'unknown'

export type ChallengeStatus =
  | 'new' | 'reported' | 'under_follow_up' | 'in_progress' | 'resolved'
  | 'partially_resolved' | 'reopened' | 'pending_external_department' | 'unconfirmed'

export type ChallengeCategory =
  | 'human_resource' | 'equipment_breakdown' | 'medical_supplies' | 'medication_shortage'
  | 'infrastructure' | 'water_electricity' | 'ict_his_failure' | 'delayed_investigations'
  | 'delayed_ward_rounds' | 'bed_capacity' | 'discharge_financial' | 'infection_prevention'
  | 'patient_safety' | 'other'

export type AchievementCategory =
  | 'services_delivered' | 'patients_attended' | 'ward_rounds_completed' | 'investigations_conducted'
  | 'medications_administered' | 'successful_procedures' | 'equipment_received'
  | 'infrastructure_improvement' | 'patient_satisfaction' | 'other'

export type DepartmentCategory =
  | 'emergency' | 'critical_care' | 'theatre' | 'surgical' | 'medical' | 'private'
  | 'obstetrics' | 'paediatric' | 'clinical_support' | 'support_service' | 'administration' | 'other'

export interface Profile {
  id: string
  email: string
  full_name: string
  designation: string | null
  role: AppRole
  department_id: string | null
  ward_id: string | null
  can_view_patient_identifiers: boolean
  active: boolean
  approved_at: string | null
  last_seen_at: string | null
  created_at: string
}

export interface Department {
  id: string
  code: string
  name: string
  category: DepartmentCategory
  description: string | null
  long_stay_threshold_days: number | null
  expected_reports_per_day: number
  aliases: string[]
  active: boolean
}

export interface Ward {
  id: string
  department_id: string
  code: string
  name: string
  bed_capacity: number | null
  aliases: string[]
  active: boolean
  in_charge_name: string | null
  expects_daily_report: boolean
  roster_order: number | null
}

export interface DocumentRow {
  id: string
  original_filename: string
  file_kind: FileKind
  file_size: number
  processing_status: ProcessingStatus
  processing_error: string | null
  retry_count: number
  report_date: string | null
  shift: ShiftType
  uploaded_at: string
  duplicate_of: string | null
  department_id: string | null
  ward_id: string | null
  batch_id: string | null
  storage_path: string | null
  mime_type: string | null
  metadata_source: string
  uploaded_by: string
  department_name: string | null
  ward_name: string | null
  uploaded_by_name: string | null
  batch_source: string | null
  parent_document_id: string | null
  section_count: number
  ocr_used: boolean
  ocr_confidence: number | null
  processed_at: string | null
  whatsapp_sender: string | null
  whatsapp_sent_at: string | null
  page_count: number | null
  detected_language: string | null
  message_count: number
  attachment_count: number
}

export interface DocumentSection {
  id: string
  document_id: string
  whatsapp_message_id: string | null
  seq: number
  heading: string | null
  body: string
  department_id: string | null
  ward_id: string | null
  report_date: string | null
  report_time: string | null
  shift: ShiftType
  date_source: 'explicit' | 'inherited' | 'document' | 'message' | 'user' | 'none'
  ward_source: 'heading' | 'body' | 'document' | 'message' | 'user' | 'none'
  detection_confidence: number | null
  missing_items: string[]
  needs_review: boolean
  review_reason: string | null
  verified_at: string | null
}

export interface WhatsAppMessage {
  id: string
  line_number: number
  sent_at: string | null
  sender: string | null
  body: string
  attachment_filename: string | null
  attachment_document_id: string | null
  department_id: string | null
  is_system_message: boolean
  duplicate_of: string | null
}

export interface Notification {
  id: string
  title: string
  body: string | null
  link: string | null
  kind: 'info' | 'success' | 'warning' | 'error'
  read_at: string | null
  created_at: string
}

export interface DashboardSummary {
  total_reports: number
  duplicates: number
  reporting_departments: number
  active_departments: number
  awaiting_processing: number
  needs_review: number
  failed: number
  unassigned: number
  total_achievements: number
  total_challenges: number
  new_challenges: number
  unresolved_challenges: number
  resolved_challenges: number
  repeated_challenges: number
  overdue_actions: number
  incomplete_reports: number
  documents_by_status: Record<string, number>
  documents_by_kind: Record<string, number>
  documents_by_department: { department: string; count: number }[]
  uploads_by_day: { day: string; count: number }[]
}
