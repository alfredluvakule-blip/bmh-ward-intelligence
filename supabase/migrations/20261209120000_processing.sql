-- =============================================================================
-- Phase 2: background document processing (extraction, OCR, WhatsApp parsing)
-- =============================================================================

alter table public.documents
  add column extracted_content jsonb,                 -- structured blocks: paragraphs, tables, sheets, pages
  add column ocr_used boolean not null default false,
  add column ocr_confidence numeric(5,2),
  add column section_count integer not null default 0,
  add column processing_started_at timestamptz,
  add column locked_at timestamptz,
  add column locked_by text,
  add column next_attempt_at timestamptz;

create index on public.documents(next_attempt_at) where processing_status in ('uploaded', 'queued');
create index on public.documents(parent_document_id);

-- Overlapping WhatsApp exports (the same group exported again a week later) repeat old messages.
-- Each message gets a fingerprint so repeats are linked to the first copy and never counted twice.
alter table public.whatsapp_messages
  add column fingerprint text,
  add column duplicate_of uuid references public.whatsapp_messages(id) on delete set null;
create index on public.whatsapp_messages(fingerprint);

-- One ward/department report found inside a document or a WhatsApp message.
-- Compiled BMH reports hold many wards and several days in one file, so this is
-- the unit that Phase 3 classifies.
create table public.document_sections (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete cascade,
  seq integer not null,
  heading text,
  body text not null,
  blocks jsonb not null default '[]'::jsonb,
  department_id uuid references public.departments(id) on delete set null,
  ward_id uuid references public.wards(id) on delete set null,
  report_date date,
  report_time text,
  shift public.shift_type not null default 'unknown',
  date_source text not null default 'none' check (date_source in ('explicit','inherited','document','message','user','none')),
  ward_source text not null default 'none' check (ward_source in ('heading','body','document','message','user','none')),
  detection_confidence numeric(4,3),
  missing_items text[] not null default '{}',
  needs_review boolean not null default false,
  review_reason text,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  classified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, seq)
);
create index on public.document_sections(department_id, report_date);
create index on public.document_sections(ward_id, report_date);
create index on public.document_sections(classified_at) where classified_at is null;

create trigger touch_document_sections before update on public.document_sections
  for each row execute function public.touch_updated_at();
create trigger audit_document_sections after update or delete on public.document_sections
  for each row execute function public.audit_trigger();

alter table public.document_sections enable row level security;
create policy sections_read on public.document_sections for select to authenticated
  using (public.can_read_department(department_id));
create policy sections_update on public.document_sections for update to authenticated
  using (public.can_edit_department(department_id))
  with check (public.can_edit_department(department_id));
create policy sections_delete on public.document_sections for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Work queue
-- ---------------------------------------------------------------------------

-- Claim documents for a worker. Uses SKIP LOCKED so several workers can run safely.
-- Also re-claims documents whose worker died mid-way (lock older than 20 minutes).
create or replace function public.claim_documents(p_worker text, p_limit integer default 3)
returns setof public.documents
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select id from public.documents
    where (
        (processing_status in ('uploaded', 'queued') and (next_attempt_at is null or next_attempt_at <= now()))
        or (processing_status in ('extracting') and locked_at < now() - interval '20 minutes')
      )
    order by coalesce(next_attempt_at, uploaded_at)
    limit greatest(1, least(p_limit, 20))
    for update skip locked
  )
  update public.documents d
     set processing_status = 'extracting', locked_at = now(), locked_by = p_worker,
         processing_started_at = now(), processing_error = null
    from picked where d.id = picked.id
  returning d.*;
end $$;
revoke all on function public.claim_documents(text, integer) from public, anon, authenticated;
grant execute on function public.claim_documents(text, integer) to service_role;

-- Re-run extraction for a document (after a correction, or to pick up a better OCR engine)
create or replace function public.reprocess_document(p_document_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_dept uuid; v_status public.processing_status;
begin
  select department_id, processing_status into v_dept, v_status from public.documents where id = p_document_id;
  if v_status is null then raise exception 'document not found'; end if;
  if not public.can_edit_department(v_dept) then raise exception 'not allowed'; end if;
  if v_status = 'duplicate' then raise exception 'duplicates are not processed'; end if;
  if v_status = 'extracting' then raise exception 'document is being processed'; end if;
  update public.documents
     set processing_status = 'queued', processing_error = null, next_attempt_at = null, retry_count = 0
   where id = p_document_id;
end $$;

-- Retry now also clears the back-off delay
create or replace function public.retry_document(p_document_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_dept uuid;
begin
  select department_id into v_dept from public.documents where id = p_document_id;
  if not (public.can_upload() and (public.has_hospital_wide_access() or v_dept = public.user_department_id())) then
    raise exception 'not allowed';
  end if;
  update public.documents
     set processing_status = 'queued', processing_error = null, next_attempt_at = null
   where id = p_document_id and processing_status = 'failed';
end $$;

-- Processing overview for the progress panel
create or replace function public.processing_queue_status()
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'waiting', count(*) filter (where processing_status in ('uploaded','queued')),
    'running', count(*) filter (where processing_status in ('extracting','classifying')),
    'done', count(*) filter (where processing_status in ('extracted','classified')),
    'needs_review', count(*) filter (where processing_status = 'needs_review'),
    'failed', count(*) filter (where processing_status = 'failed'),
    'last_processed_at', max(processed_at)
  ) from public.documents where duplicate_of is null
$$;
grant execute on function public.processing_queue_status() to authenticated;

-- Notify the uploader when a document fails for good
create or replace function public.notify_processing_result()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.processing_status = 'failed' and old.processing_status is distinct from 'failed' then
    insert into public.notifications(user_id, title, body, link, kind)
    values (new.uploaded_by, 'A report could not be processed', new.original_filename || ': ' || coalesce(new.processing_error, 'unknown error'),
            '/documents?id=' || new.id, 'error');
  end if;
  return new;
end $$;
create trigger notify_processing_result after update of processing_status on public.documents
  for each row execute function public.notify_processing_result();

-- Recreate the overview view with the new columns
drop view if exists public.document_overview;
create view public.document_overview with (security_invoker = true) as
select d.id, d.original_filename, d.file_kind, d.file_size, d.processing_status, d.processing_error, d.retry_count,
       d.report_date, d.shift, d.uploaded_at, d.duplicate_of, d.department_id, d.ward_id, d.batch_id, d.storage_path,
       d.mime_type, d.metadata_source, d.uploaded_by, d.parent_document_id, d.section_count, d.ocr_used, d.ocr_confidence,
       d.processed_at, d.whatsapp_sender, d.whatsapp_sent_at, d.page_count, d.detected_language,
       dep.name as department_name, w.name as ward_name, p.full_name as uploaded_by_name, b.source as batch_source,
       (select count(*) from public.whatsapp_messages m where m.chat_document_id = d.id) as message_count,
       (select count(*) from public.documents c where c.parent_document_id = d.id) as attachment_count
from public.documents d
left join public.departments dep on dep.id = d.department_id
left join public.wards w on w.id = d.ward_id
left join public.profiles p on p.id = d.uploaded_by
left join public.upload_batches b on b.id = d.batch_id;
grant select on public.document_overview to authenticated;
