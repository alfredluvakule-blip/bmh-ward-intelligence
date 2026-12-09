-- =============================================================================
-- BMH Ward & Department Performance Intelligence System
-- Phase 1: core schema, roles, row-level security, audit trail, storage
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  'system_admin',
  'hospital_management',
  'director_nursing',
  'nursing_officer',
  'ward_incharge',
  'department_head',
  'report_viewer'
);

create type public.department_category as enum (
  'emergency', 'critical_care', 'theatre', 'surgical', 'medical',
  'private', 'obstetrics', 'paediatric', 'clinical_support', 'support_service',
  'administration', 'other'
);

create type public.file_kind as enum (
  'pdf', 'docx', 'doc', 'xlsx', 'xls', 'csv', 'image', 'whatsapp_txt', 'whatsapp_zip', 'text', 'other'
);

create type public.processing_status as enum (
  'uploaded',      -- file stored, waiting for extraction
  'queued',        -- picked for background processing
  'extracting',    -- text / OCR / table extraction running
  'extracted',     -- raw content extracted
  'classifying',   -- AI classification running
  'classified',    -- structured records created
  'needs_review',  -- low confidence / missing information, human must verify
  'failed',        -- error, can be retried
  'duplicate'      -- identical file already in the system
);

create type public.shift_type as enum ('morning', 'evening', 'night', 'day', 'full_day', 'unknown');

create type public.challenge_status as enum (
  'new', 'reported', 'under_follow_up', 'in_progress', 'resolved',
  'partially_resolved', 'reopened', 'pending_external_department', 'unconfirmed'
);

create type public.challenge_category as enum (
  'human_resource', 'equipment_breakdown', 'medical_supplies', 'medication_shortage',
  'infrastructure', 'water_electricity', 'ict_his_failure', 'delayed_investigations',
  'delayed_ward_rounds', 'bed_capacity', 'discharge_financial', 'infection_prevention',
  'patient_safety', 'other'
);

create type public.achievement_category as enum (
  'services_delivered', 'patients_attended', 'ward_rounds_completed', 'investigations_conducted',
  'medications_administered', 'successful_procedures', 'equipment_received',
  'infrastructure_improvement', 'patient_satisfaction', 'other'
);

create type public.period_type as enum ('daily', 'weekly', 'monthly', 'quarterly', 'annual', 'custom');

create type public.pressure_injury_origin as enum ('hospital_acquired', 'community_acquired', 'transferred_in', 'unknown');
create type public.case_status as enum ('new', 'existing', 'resolved');

-- ---------------------------------------------------------------------------
-- Organisation: departments & wards
-- ---------------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  category public.department_category not null default 'other',
  description text,
  -- Patients staying longer than this many days are flagged as long-stay (per-department threshold)
  long_stay_threshold_days integer check (long_stay_threshold_days is null or long_stay_threshold_days > 0),
  -- Expected reporting frequency, used for reporting compliance
  expected_reports_per_day integer not null default 1 check (expected_reports_per_day >= 0),
  -- Alternative names / Kiswahili names used in WhatsApp reports, used for automatic identification
  aliases text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wards (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete restrict,
  code text not null unique,
  name text not null,
  bed_capacity integer check (bed_capacity is null or bed_capacity >= 0),
  aliases text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (department_id, name)
);
create index on public.wards(department_id);

-- ---------------------------------------------------------------------------
-- Users / profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  designation text,
  role public.app_role not null default 'report_viewer',
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  -- Explicit authorisation to see patient-identifiable information (names, reg numbers, diagnoses)
  can_view_patient_identifiers boolean not null default false,
  -- New accounts are inactive until a System Administrator approves them
  active boolean not null default false,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.profiles(role);
create index on public.profiles(department_id);

-- ---------------------------------------------------------------------------
-- Helper functions used by RLS (security definer so they can read profiles)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.has_role(roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and role = any(roles) from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(array['system_admin']::public.app_role[])
$$;

-- Roles that can see every department
create or replace function public.has_hospital_wide_access()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(array['system_admin','hospital_management','director_nursing','nursing_officer','report_viewer']::public.app_role[])
$$;

create or replace function public.user_department_id()
returns uuid language sql stable security definer set search_path = public as $$
  select department_id from public.profiles where id = auth.uid() and active
$$;

-- Can the current user read records belonging to this department?
create or replace function public.can_read_department(dept uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.has_hospital_wide_access()
    or (dept is not null and dept = public.user_department_id())
  )
$$;

-- Can the current user upload reports?
create or replace function public.can_upload()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(array['system_admin','hospital_management','director_nursing','nursing_officer','ward_incharge','department_head']::public.app_role[])
$$;

-- Can the current user correct / edit extracted records for this department?
create or replace function public.can_edit_department(dept uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(array['system_admin','director_nursing','nursing_officer','hospital_management']::public.app_role[])
      or (public.has_role(array['ward_incharge','department_head']::public.app_role[])
          and dept is not null and dept = public.user_department_id())
$$;

create or replace function public.can_view_patient_identifiers()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and can_view_patient_identifiers from public.profiles where id = auth.uid()), false)
$$;

-- ---------------------------------------------------------------------------
-- Reporting periods
-- ---------------------------------------------------------------------------
create table public.reporting_periods (
  id uuid primary key default gen_random_uuid(),
  period_type public.period_type not null,
  label text not null,
  start_date date not null,
  end_date date not null,
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  unique (period_type, start_date, end_date)
);

-- ---------------------------------------------------------------------------
-- Upload batches & documents (source of truth for traceability)
-- ---------------------------------------------------------------------------
create table public.upload_batches (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'manual_upload' check (source in ('manual_upload', 'whatsapp_import')),
  label text,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  total_files integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.upload_batches(id) on delete set null,
  parent_document_id uuid references public.documents(id) on delete set null, -- e.g. attachment inside a WhatsApp ZIP
  storage_path text unique,
  original_filename text not null,
  mime_type text,
  file_kind public.file_kind not null default 'other',
  file_size bigint not null default 0 check (file_size >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  duplicate_of uuid references public.documents(id) on delete set null,
  -- Classification hints (entered at upload or detected by extraction)
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  shift public.shift_type not null default 'unknown',
  metadata_source text not null default 'unknown' check (metadata_source in ('unknown','user_entered','ai_detected','user_verified')),
  -- Processing state
  processing_status public.processing_status not null default 'uploaded',
  processing_error text,
  retry_count integer not null default 0,
  processed_at timestamptz,
  -- Extracted content (Phase 2)
  extracted_text text,
  detected_language text,
  page_count integer,
  -- WhatsApp origin
  whatsapp_sender text,
  whatsapp_sent_at timestamptz,
  notes text,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.documents(sha256);
create index on public.documents(department_id, report_date);
create index on public.documents(processing_status);
create index on public.documents(batch_id);
create index on public.documents(uploaded_at desc);

-- Messages from WhatsApp chat exports (Phase 2 fills this)
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  chat_document_id uuid not null references public.documents(id) on delete cascade,
  line_number integer not null,
  sent_at timestamptz,
  sender text,
  body text not null default '',
  attachment_filename text,
  attachment_document_id uuid references public.documents(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  is_system_message boolean not null default false,
  created_at timestamptz not null default now(),
  unique (chat_document_id, line_number)
);
create index on public.whatsapp_messages(sent_at);

-- One structured report extracted from a document or a WhatsApp message (Phase 3 fills this)
create table public.extracted_reports (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  shift public.shift_type not null default 'unknown',
  report_type text,                  -- e.g. 'daily_ward_report', 'theatre_report', 'equipment_inventory'
  summary text,
  structured_data jsonb not null default '{}'::jsonb,  -- department-specific fields, formats preserved
  missing_fields text[] not null default '{}',
  completeness_score numeric(5,2) check (completeness_score is null or completeness_score between 0 and 100),
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  needs_review boolean not null default false,
  review_reason text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  model_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.extracted_reports(department_id, report_date);
create index on public.extracted_reports(document_id);

-- ---------------------------------------------------------------------------
-- Achievements
-- ---------------------------------------------------------------------------
create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.extracted_reports(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  shift public.shift_type not null default 'unknown',
  category public.achievement_category not null default 'other',
  description text not null,
  quantity numeric,
  unit text,
  source_excerpt text,
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  needs_review boolean not null default false,
  verified boolean not null default false,
  corrected_by uuid references auth.users(id),
  corrected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.achievements(department_id, report_date);

-- ---------------------------------------------------------------------------
-- Challenges: one row per CONTINUING challenge; each mention is an occurrence
-- ---------------------------------------------------------------------------
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category public.challenge_category not null default 'other',
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  location_detail text,          -- room / bed / area as written in reports, e.g. "Chumba Tembo", "Room 05", "HDU"
  responsible_department_id uuid references public.departments(id) on delete set null,
  responsible_person text,
  first_reported_date date,
  last_reported_date date,
  status public.challenge_status not null default 'new',
  promised_completion_date date,
  resolved_date date,
  resolution_evidence text,
  resolution_evidence_document_id uuid references public.documents(id) on delete set null,
  outstanding_actions text,
  occurrence_count integer not null default 0,
  needs_review boolean not null default false,
  review_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Never mark a challenge resolved without supporting evidence
  constraint resolved_requires_evidence check (
    status not in ('resolved') or (resolution_evidence is not null and length(trim(resolution_evidence)) > 0)
  ),
  constraint resolved_requires_date check (status <> 'resolved' or resolved_date is not null)
);
create index on public.challenges(department_id, status);
create index on public.challenges(category);
create index on public.challenges(last_reported_date);

create table public.challenge_occurrences (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete set null,
  report_date date,
  excerpt text,
  reported_status public.challenge_status,
  is_unverified_claim boolean not null default false,
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  created_at timestamptz not null default now(),
  unique (challenge_id, document_id, excerpt)
);
create index on public.challenge_occurrences(challenge_id, report_date);

create table public.follow_up_actions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null, -- copied from the challenge for filtering
  ward_id uuid references public.wards(id) on delete set null,
  action_description text not null,
  action_taken text,
  feedback text,
  responsible_department_id uuid references public.departments(id) on delete set null,
  responsible_office text,
  due_date date,
  completed_date date,
  status public.challenge_status not null default 'reported',
  source_document_id uuid references public.documents(id) on delete set null,
  report_date date,
  needs_review boolean not null default false,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.follow_up_actions(challenge_id);

create or replace function public.follow_up_copy_scope()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select department_id, ward_id into new.department_id, new.ward_id from public.challenges where id = new.challenge_id;
  return new;
end $$;
create trigger follow_up_copy_scope before insert or update of challenge_id on public.follow_up_actions
for each row execute function public.follow_up_copy_scope();
create index on public.follow_up_actions(due_date) where completed_date is null;

-- Full history of every challenge (written by trigger)
create table public.challenge_history (
  id bigint generated always as identity primary key,
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  change_type text not null,
  old_status public.challenge_status,
  new_status public.challenge_status,
  details jsonb not null default '{}'::jsonb
);
create index on public.challenge_history(challenge_id, changed_at);

-- ---------------------------------------------------------------------------
-- Specialised modules
-- ---------------------------------------------------------------------------
create table public.equipment_records (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  equipment_name text not null,
  total_quantity integer check (total_quantity is null or total_quantity >= 0),
  functional_quantity integer check (functional_quantity is null or functional_quantity >= 0),
  non_functional_quantity integer check (non_functional_quantity is null or non_functional_quantity >= 0),
  fault_description text,
  repair_status text,
  responsible_team text,
  replacement_required boolean,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.equipment_records(department_id, report_date);

create table public.patient_census (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  shift public.shift_type not null default 'unknown',
  patients_attended integer,     -- e.g. EMD "wagonjwa 116 ndani ya saa 18"
  daily_target integer,          -- e.g. EMD target of 129 patients per day
  critically_ill integer,
  total_patients integer,
  new_admissions integer,
  discharges integer,
  transfers_in integer,
  transfers_out integer,
  deaths integer,
  bed_capacity integer,
  occupied_beds integer,
  available_beds integer,
  awaiting_transfer integer,
  investigation_turnaround text, -- e.g. "saa 3 hadi 4"
  notes text,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.patient_census(ward_id, report_date);

create table public.ward_rounds (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  team_or_specialty text,
  round_time text,
  completed boolean,
  delayed boolean,
  delay_reason text,
  pending_investigations text,
  follow_up_actions text,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);

-- Pressure injuries: de-identified clinical record; identifiers in a separate restricted table
create table public.pressure_injuries (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  case_key text,                 -- stable pseudonymous key to link the same case across days
  grade text,
  anatomical_location text,
  date_identified date,
  duration_days integer,
  origin public.pressure_injury_origin not null default 'unknown',
  origin_detail text,            -- as written, e.g. "From ICU", "Nyumbani", "General Surgery"
  wound_condition text,          -- e.g. clean, septic
  dressing_frequency text,
  interventions text,
  prevention_measures text,
  progress text,
  case_status public.case_status not null default 'new',
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.pressure_injuries(ward_id, report_date);

create table public.pressure_injury_identifiers (
  pressure_injury_id uuid primary key references public.pressure_injuries(id) on delete cascade,
  patient_name text,
  registration_number text,
  age text,
  sex text
);

create table public.long_stay_records (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  case_key text,
  admission_date date,
  length_of_stay_days integer,
  reason_for_prolonged_stay text,
  pending_investigations_or_procedures text,
  management_plan text,
  responsible_team text,         -- treating team / specialty, e.g. "G/surgery", "Nephrology I"
  payment_type text,             -- e.g. Cash, NHIF
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.long_stay_records(ward_id, report_date);

create table public.long_stay_identifiers (
  long_stay_record_id uuid primary key references public.long_stay_records(id) on delete cascade,
  patient_name text,
  registration_number text,
  main_diagnosis text,
  age text,
  sex text
);

-- Ward-level pressure injury counts (some units report only totals: existing, new today, high risk)
create table public.pressure_injury_summaries (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  existing_cases integer,
  new_cases_today integer,
  high_risk_patients integer,
  prevention_measures text,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);

-- Ward quality checklist ("Other important ward issues": hygiene, medicines, supplies, equipment, IPC, safety, documentation)
create table public.ward_quality_checks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  area text not null check (area in ('cleanliness_hygiene','medicine_availability','medical_supplies','equipment_condition',
                                     'infection_prevention','patient_safety','documentation','water','electricity','network_his','other')),
  status text,                   -- as reported, e.g. Good / Yes / Functional / Maintained
  satisfactory boolean,          -- null when the report does not make it clear
  comment text,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.ward_quality_checks(ward_id, report_date);

-- Cash patients' length of stay and outstanding accommodation bills (discharge / financial challenges)
create table public.outstanding_bills (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  report_id uuid references public.extracted_reports(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  case_key text,
  days_in_ward integer,
  days_billed integer,
  amount_tzs numeric(14,2),
  treatment_status text,         -- e.g. still on treatment, discharged but not left
  discharged_awaiting_payment boolean,
  payment_type text,
  source_excerpt text,
  confidence numeric(4,3),
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.outstanding_bill_identifiers (
  outstanding_bill_id uuid primary key references public.outstanding_bills(id) on delete cascade,
  patient_name text,
  registration_number text
);

-- ---------------------------------------------------------------------------
-- Human corrections of AI output (quality control)
-- ---------------------------------------------------------------------------
create table public.corrections (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id uuid not null,
  field_name text not null,
  old_value text,
  new_value text,
  reason text,
  corrected_by uuid not null default auth.uid() references auth.users(id),
  corrected_at timestamptz not null default now()
);
create index on public.corrections(table_name, record_id);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text,
  link text,
  kind text not null default 'info' check (kind in ('info','success','warning','error')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications(user_id, read_at, created_at desc);

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  table_name text,
  record_id text,
  old_data jsonb,
  new_data jsonb
);
create index on public.audit_logs(occurred_at desc);
create index on public.audit_logs(table_name, record_id);

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_id text := coalesce(v_new->>'id', v_old->>'id', v_new->>'pressure_injury_id', v_old->>'pressure_injury_id', v_new->>'long_stay_record_id', v_old->>'long_stay_record_id', v_new->>'outstanding_bill_id', v_old->>'outstanding_bill_id');
begin
  -- Do not copy bulky extracted text or patient identifiers into the audit log
  v_old := v_old - 'extracted_text' - 'patient_name' - 'registration_number' - 'main_diagnosis';
  v_new := v_new - 'extracted_text' - 'patient_name' - 'registration_number' - 'main_diagnosis';
  insert into public.audit_logs(actor_id, actor_email, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end $$;

-- Record a client-side event (login, export, file download) in the audit log
create or replace function public.log_event(p_action text, p_table text default null, p_record text default null, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_action !~ '^[a-z_\.]{2,60}$' then raise exception 'invalid action'; end if;
  insert into public.audit_logs(actor_id, actor_email, action, table_name, record_id, new_data)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), p_action, p_table, p_record, p_details);
  if p_action = 'auth.login' then
    update public.profiles set last_seen_at = now() where id = auth.uid();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Generic updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['departments','wards','profiles','documents','extracted_reports','achievements',
    'challenges','follow_up_actions','equipment_records','patient_census','pressure_injuries','long_stay_records']
  loop
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function public.touch_updated_at()', t);
  end loop;
  foreach t in array array['departments','wards','profiles','documents','extracted_reports','achievements',
    'challenges','challenge_occurrences','follow_up_actions','equipment_records','patient_census','ward_rounds',
    'pressure_injuries','pressure_injury_identifiers','long_stay_records','long_stay_identifiers','reporting_periods','corrections',
    'pressure_injury_summaries','ward_quality_checks','outstanding_bills','outstanding_bill_identifiers']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles: auto-create on sign-up, first user becomes System Administrator
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_first boolean;
  v_admin record;
begin
  perform pg_advisory_xact_lock(hashtext('bmh_first_user'));
  select not exists (select 1 from public.profiles) into v_first;
  insert into public.profiles(id, email, full_name, role, active, approved_at, can_view_patient_identifiers)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when v_first then 'system_admin'::public.app_role else 'report_viewer'::public.app_role end,
    v_first,
    case when v_first then now() else null end,
    false
  );
  if not v_first then
    for v_admin in select id from public.profiles where role = 'system_admin' and active loop
      insert into public.notifications(user_id, title, body, link, kind)
      values (v_admin.id, 'New account awaiting approval',
              coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email) || ' has registered and needs a role assignment.',
              '/users', 'warning');
    end loop;
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Users may update their own name/designation only; role and permission changes are admin-only
create or replace function public.update_my_profile(p_full_name text, p_designation text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.profiles set full_name = left(trim(p_full_name), 200), designation = left(trim(p_designation), 200)
  where id = auth.uid();
end $$;

-- Guard: prevent an admin from removing the last active System Administrator
create or replace function public.guard_last_admin()
returns trigger language plpgsql as $$
begin
  if old.role = 'system_admin' and old.active and (new.role <> 'system_admin' or not new.active) then
    if not exists (select 1 from public.profiles where role = 'system_admin' and active and id <> old.id) then
      raise exception 'At least one active System Administrator is required';
    end if;
  end if;
  if new.active and not old.active and new.approved_at is null then
    new.approved_at := now();
    new.approved_by := auth.uid();
  end if;
  return new;
end $$;
create trigger guard_last_admin before update on public.profiles for each row execute function public.guard_last_admin();

-- ---------------------------------------------------------------------------
-- Documents: duplicate detection and kind validation
-- ---------------------------------------------------------------------------
create or replace function public.documents_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_original uuid;
begin
  new.sha256 := lower(new.sha256);
  select id into v_original from public.documents
   where sha256 = new.sha256 and duplicate_of is null and id <> new.id
   order by uploaded_at limit 1;
  if v_original is not null then
    new.duplicate_of := v_original;
    new.processing_status := 'duplicate';
  end if;
  if new.ward_id is not null and new.department_id is null then
    select department_id into new.department_id from public.wards where id = new.ward_id;
  end if;
  return new;
end $$;
create trigger documents_before_insert before insert on public.documents
for each row execute function public.documents_before_insert();

-- Lets the client check for duplicates before uploading the bytes (returns only id/name/date of the match)
create or replace function public.find_duplicates(p_hashes text[])
returns table(sha256 text, document_id uuid, original_filename text, uploaded_at timestamptz)
language sql stable security definer set search_path = public as $$
  select d.sha256, d.id, d.original_filename, d.uploaded_at
  from public.documents d
  where public.is_active_user() and d.duplicate_of is null and d.sha256 = any(select lower(x) from unnest(p_hashes) x)
$$;

-- Retry a failed document (re-queues it for background processing)
create or replace function public.retry_document(p_document_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_dept uuid;
begin
  select department_id into v_dept from public.documents where id = p_document_id;
  if not (public.can_upload() and (public.has_hospital_wide_access() or v_dept = public.user_department_id())) then
    raise exception 'not allowed';
  end if;
  update public.documents
     set processing_status = 'queued', processing_error = null, retry_count = retry_count + 1
   where id = p_document_id and processing_status = 'failed';
end $$;

-- ---------------------------------------------------------------------------
-- Challenge history + guards
-- ---------------------------------------------------------------------------
create or replace function public.challenge_history_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.challenge_history(challenge_id, changed_by, change_type, new_status, details)
    values (new.id, auth.uid(), 'created', new.status, jsonb_build_object('title', new.title));
  elsif new.status is distinct from old.status then
    insert into public.challenge_history(challenge_id, changed_by, change_type, old_status, new_status, details)
    values (new.id, auth.uid(), 'status_changed', old.status, new.status,
            jsonb_build_object('resolution_evidence', new.resolution_evidence));
  elsif row(new.title, new.description, new.category, new.responsible_department_id, new.responsible_person,
            new.promised_completion_date, new.outstanding_actions)
        is distinct from
        row(old.title, old.description, old.category, old.responsible_department_id, old.responsible_person,
            old.promised_completion_date, old.outstanding_actions) then
    insert into public.challenge_history(challenge_id, changed_by, change_type, old_status, new_status, details)
    values (new.id, auth.uid(), 'details_updated', old.status, new.status, '{}'::jsonb);
  end if;
  return new;
end $$;
create trigger challenge_history after insert or update on public.challenges
for each row execute function public.challenge_history_trigger();

-- Keep occurrence counts and first/last reported dates in sync
create or replace function public.challenge_occurrence_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(new.challenge_id, old.challenge_id);
begin
  update public.challenges c set
    occurrence_count = s.n,
    first_reported_date = coalesce(least(c.first_reported_date, s.first_d), s.first_d, c.first_reported_date),
    last_reported_date = greatest(coalesce(c.last_reported_date, s.last_d), s.last_d)
  from (select count(*)::int n, min(report_date) first_d, max(report_date) last_d
          from public.challenge_occurrences where challenge_id = v_id) s
  where c.id = v_id;
  if tg_op = 'INSERT' then
    insert into public.challenge_history(challenge_id, changed_by, change_type, details)
    values (new.challenge_id, auth.uid(), 'reported_again',
            jsonb_build_object('document_id', new.document_id, 'report_date', new.report_date, 'excerpt', left(new.excerpt, 500)));
  end if;
  return null;
end $$;
create trigger challenge_occurrence_sync after insert or delete on public.challenge_occurrences
for each row execute function public.challenge_occurrence_sync();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.departments enable row level security;
alter table public.wards enable row level security;
alter table public.profiles enable row level security;
alter table public.reporting_periods enable row level security;
alter table public.upload_batches enable row level security;
alter table public.documents enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.extracted_reports enable row level security;
alter table public.achievements enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_occurrences enable row level security;
alter table public.follow_up_actions enable row level security;
alter table public.challenge_history enable row level security;
alter table public.equipment_records enable row level security;
alter table public.patient_census enable row level security;
alter table public.ward_rounds enable row level security;
alter table public.pressure_injuries enable row level security;
alter table public.pressure_injury_identifiers enable row level security;
alter table public.long_stay_records enable row level security;
alter table public.long_stay_identifiers enable row level security;
alter table public.corrections enable row level security;
alter table public.pressure_injury_summaries enable row level security;
alter table public.ward_quality_checks enable row level security;
alter table public.outstanding_bills enable row level security;
alter table public.outstanding_bill_identifiers enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- Reference data: any active user reads, admins manage
create policy departments_read on public.departments for select to authenticated using (public.is_active_user());
create policy departments_admin on public.departments for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy wards_read on public.wards for select to authenticated using (public.is_active_user());
create policy wards_admin on public.wards for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy periods_read on public.reporting_periods for select to authenticated using (public.is_active_user());
create policy periods_write on public.reporting_periods for all to authenticated
  using (public.has_role(array['system_admin','hospital_management','director_nursing']::public.app_role[]))
  with check (public.has_role(array['system_admin','hospital_management','director_nursing']::public.app_role[]));

-- Profiles: own row always readable (even when pending); admins read/manage all; managers can see the directory
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_directory on public.profiles for select to authenticated using (public.has_hospital_wide_access());
create policy profiles_admin_update on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy profiles_admin_delete on public.profiles for delete to authenticated using (public.is_admin() and id <> auth.uid());

-- Upload batches
create policy batches_read on public.upload_batches for select to authenticated
  using (uploaded_by = auth.uid() or public.has_hospital_wide_access());
create policy batches_insert on public.upload_batches for insert to authenticated
  with check (public.can_upload() and uploaded_by = auth.uid());
create policy batches_update on public.upload_batches for update to authenticated
  using (uploaded_by = auth.uid()) with check (uploaded_by = auth.uid());

-- Documents
create policy documents_read on public.documents for select to authenticated
  using (public.can_read_department(department_id) or (uploaded_by = auth.uid() and public.is_active_user()));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.can_upload() and uploaded_by = auth.uid()
              and (department_id is null or public.has_hospital_wide_access() or department_id = public.user_department_id()));
create policy documents_update on public.documents for update to authenticated
  using (public.can_edit_department(department_id) or (uploaded_by = auth.uid() and public.can_upload()))
  with check (public.can_edit_department(department_id) or (uploaded_by = auth.uid() and public.can_upload()
              and (department_id is null or public.has_hospital_wide_access() or department_id = public.user_department_id())));
create policy documents_delete on public.documents for delete to authenticated using (public.is_admin());

-- Department-scoped extracted data: read by department scope, corrected by editors
do $$
declare t text;
begin
  foreach t in array array['whatsapp_messages','extracted_reports','achievements','challenges','equipment_records',
                           'patient_census','ward_rounds','pressure_injuries','long_stay_records',
                           'pressure_injury_summaries','ward_quality_checks','outstanding_bills','follow_up_actions']
  loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (public.can_read_department(department_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.can_edit_department(department_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.can_edit_department(department_id)) with check (public.can_edit_department(department_id))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using (public.is_admin())', t);
  end loop;
end $$;

-- Challenge children inherit the parent challenge's department scope
create policy occurrences_read on public.challenge_occurrences for select to authenticated
  using (exists (select 1 from public.challenges c where c.id = challenge_id and public.can_read_department(c.department_id)));
create policy occurrences_write on public.challenge_occurrences for all to authenticated
  using (exists (select 1 from public.challenges c where c.id = challenge_id and public.can_edit_department(c.department_id)))
  with check (exists (select 1 from public.challenges c where c.id = challenge_id and public.can_edit_department(c.department_id)));
create policy history_read on public.challenge_history for select to authenticated
  using (exists (select 1 from public.challenges c where c.id = challenge_id and public.can_read_department(c.department_id)));

-- Patient identifiers: only explicitly authorised users, within their department scope
create policy pi_identifiers_read on public.pressure_injury_identifiers for select to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.pressure_injuries p where p.id = pressure_injury_id and public.can_read_department(p.department_id)));
create policy pi_identifiers_write on public.pressure_injury_identifiers for all to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.pressure_injuries p where p.id = pressure_injury_id and public.can_edit_department(p.department_id)))
  with check (public.can_view_patient_identifiers() and exists (
    select 1 from public.pressure_injuries p where p.id = pressure_injury_id and public.can_edit_department(p.department_id)));
create policy ls_identifiers_read on public.long_stay_identifiers for select to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.long_stay_records l where l.id = long_stay_record_id and public.can_read_department(l.department_id)));
create policy ls_identifiers_write on public.long_stay_identifiers for all to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.long_stay_records l where l.id = long_stay_record_id and public.can_edit_department(l.department_id)))
  with check (public.can_view_patient_identifiers() and exists (
    select 1 from public.long_stay_records l where l.id = long_stay_record_id and public.can_edit_department(l.department_id)));

create policy bill_identifiers_read on public.outstanding_bill_identifiers for select to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.outstanding_bills b where b.id = outstanding_bill_id and public.can_read_department(b.department_id)));
create policy bill_identifiers_write on public.outstanding_bill_identifiers for all to authenticated
  using (public.can_view_patient_identifiers() and exists (
    select 1 from public.outstanding_bills b where b.id = outstanding_bill_id and public.can_edit_department(b.department_id)))
  with check (public.can_view_patient_identifiers() and exists (
    select 1 from public.outstanding_bills b where b.id = outstanding_bill_id and public.can_edit_department(b.department_id)));

-- Corrections: editors write their own, everyone with access reads
create policy corrections_read on public.corrections for select to authenticated using (public.is_active_user());
create policy corrections_insert on public.corrections for insert to authenticated
  with check (corrected_by = auth.uid() and public.has_role(array['system_admin','hospital_management','director_nursing','nursing_officer','ward_incharge','department_head']::public.app_role[]));

-- Notifications: own only
create policy notifications_own_read on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_own_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_admin_insert on public.notifications for insert to authenticated with check (public.is_admin());
create policy notifications_own_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- Audit log: read-only for administrators and hospital management; nobody can update/delete through the API
create policy audit_read on public.audit_logs for select to authenticated
  using (public.has_role(array['system_admin','hospital_management']::public.app_role[]));

-- Lock down direct API access for anon
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- Dashboard summary (respects RLS because it runs as the caller)
-- ---------------------------------------------------------------------------
create or replace view public.document_overview with (security_invoker = true) as
select d.id, d.original_filename, d.file_kind, d.file_size, d.processing_status, d.processing_error, d.retry_count,
       d.report_date, d.shift, d.uploaded_at, d.duplicate_of, d.department_id, d.ward_id, d.batch_id, d.storage_path,
       d.mime_type, d.metadata_source, d.uploaded_by,
       dep.name as department_name, w.name as ward_name, p.full_name as uploaded_by_name, b.source as batch_source
from public.documents d
left join public.departments dep on dep.id = d.department_id
left join public.wards w on w.id = d.ward_id
left join public.profiles p on p.id = d.uploaded_by
left join public.upload_batches b on b.id = d.batch_id;

create or replace function public.dashboard_summary(p_from date default null, p_to date default null, p_department uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with docs as (
    select * from public.documents
    where (p_department is null or department_id = p_department)
      and (p_from is null or coalesce(report_date, uploaded_at::date) >= p_from)
      and (p_to is null or coalesce(report_date, uploaded_at::date) <= p_to)
  ), ch as (
    select * from public.challenges
    where (p_department is null or department_id = p_department)
      and (p_from is null or coalesce(last_reported_date, created_at::date) >= p_from)
      and (p_to is null or coalesce(first_reported_date, created_at::date) <= p_to)
  )
  select jsonb_build_object(
    'total_reports', (select count(*) from docs where duplicate_of is null),
    'duplicates', (select count(*) from docs where duplicate_of is not null),
    'reporting_departments', (select count(distinct department_id) from docs where department_id is not null and duplicate_of is null),
    'active_departments', (select count(*) from public.departments where active),
    'awaiting_processing', (select count(*) from docs where processing_status in ('uploaded','queued','extracting','classifying')),
    'needs_review', (select count(*) from docs where processing_status = 'needs_review'),
    'failed', (select count(*) from docs where processing_status = 'failed'),
    'unassigned', (select count(*) from docs where department_id is null and duplicate_of is null),
    'total_achievements', (select count(*) from public.achievements a
        where (p_department is null or a.department_id = p_department)
          and (p_from is null or a.report_date >= p_from) and (p_to is null or a.report_date <= p_to)),
    'total_challenges', (select count(*) from ch),
    'new_challenges', (select count(*) from ch where status = 'new'),
    'unresolved_challenges', (select count(*) from ch where status not in ('resolved')),
    'resolved_challenges', (select count(*) from ch where status = 'resolved'),
    'repeated_challenges', (select count(*) from ch where occurrence_count > 1),
    'overdue_actions', (select count(*) from public.follow_up_actions f join ch on ch.id = f.challenge_id
        where f.completed_date is null and f.due_date < current_date),
    'incomplete_reports', (select count(*) from public.extracted_reports r
        where (p_department is null or r.department_id = p_department)
          and (p_from is null or r.report_date >= p_from) and (p_to is null or r.report_date <= p_to)
          and cardinality(r.missing_fields) > 0),
    'documents_by_status', coalesce((select jsonb_object_agg(processing_status, n) from
        (select processing_status, count(*) n from docs group by 1) s), '{}'::jsonb),
    'documents_by_kind', coalesce((select jsonb_object_agg(file_kind, n) from
        (select file_kind, count(*) n from docs where duplicate_of is null group by 1) s), '{}'::jsonb),
    'documents_by_department', coalesce((select jsonb_agg(jsonb_build_object('department', coalesce(dep.name, 'Not yet identified'), 'count', s.n) order by s.n desc)
        from (select department_id, count(*) n from docs where duplicate_of is null group by 1) s
        left join public.departments dep on dep.id = s.department_id), '[]'::jsonb),
    'uploads_by_day', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'count', s.n) order by s.day)
        from (select uploaded_at::date as day, count(*) n from docs where uploaded_at > now() - interval '30 days' group by 1) s), '[]'::jsonb)
  )
$$;

-- Reporting compliance: for each active department, days with at least one report in the range
create or replace function public.reporting_compliance(p_from date, p_to date)
returns table(department_id uuid, department_name text, category public.department_category,
              days_in_period integer, days_reported integer, reports integer, compliance_pct numeric)
language sql stable security invoker set search_path = public as $$
  select dep.id, dep.name, dep.category,
         (p_to - p_from + 1)::int,
         count(distinct d.report_date) filter (where d.report_date between p_from and p_to)::int,
         count(d.id) filter (where d.report_date between p_from and p_to)::int,
         round(100.0 * count(distinct d.report_date) filter (where d.report_date between p_from and p_to) / greatest(p_to - p_from + 1, 1), 1)
  from public.departments dep
  left join public.documents d on d.department_id = dep.id and d.duplicate_of is null
  where dep.active and dep.expected_reports_per_day > 0
  group by dep.id, dep.name, dep.category
  order by dep.name
$$;

grant select on public.document_overview to authenticated;
grant execute on function public.dashboard_summary(date, date, uuid) to authenticated;
grant execute on function public.reporting_compliance(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Secure storage bucket for original files (private; access mirrors documents RLS)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('reports', 'reports', false, 104857600)
on conflict (id) do nothing;

create policy reports_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'reports' and public.can_upload() and (storage.foldername(name))[1] = auth.uid()::text);
create policy reports_read on storage.objects for select to authenticated
  using (bucket_id = 'reports' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.documents d where d.storage_path = name)
  ));
create policy reports_delete on storage.objects for delete to authenticated
  using (bucket_id = 'reports' and public.is_admin());
