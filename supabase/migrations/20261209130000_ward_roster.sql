-- Official ward roster (the 17 units expected to send a daily report), their in-charges,
-- and daily submission marks taken from the ✅ / ❎ roll-call lists shared in WhatsApp.

alter table public.wards
  add column in_charge_name text,
  add column expects_daily_report boolean not null default false,
  add column roster_order integer;

create table public.ward_submissions (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references public.wards(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  report_date date not null,
  submitted boolean not null,
  in_charge_name text,
  source text not null default 'roll_call' check (source in ('roll_call', 'user')),
  source_document_id uuid references public.documents(id) on delete set null,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete set null,
  source_line text,
  recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ward_id, report_date)
);
create index on public.ward_submissions(report_date);
create index on public.ward_submissions(department_id, report_date);

create or replace function public.ward_submission_scope() returns trigger
language plpgsql set search_path = public as $$
begin
  select department_id into new.department_id from public.wards where id = new.ward_id;
  return new;
end $$;
create trigger ward_submission_scope before insert or update of ward_id on public.ward_submissions
  for each row execute function public.ward_submission_scope();
create trigger touch_ward_submissions before update on public.ward_submissions
  for each row execute function public.touch_updated_at();
create trigger audit_ward_submissions after insert or update or delete on public.ward_submissions
  for each row execute function public.audit_trigger();

alter table public.ward_submissions enable row level security;
create policy ward_submissions_read on public.ward_submissions for select to authenticated
  using (public.can_read_department(department_id));
create policy ward_submissions_insert on public.ward_submissions for insert to authenticated
  with check (public.can_edit_department(department_id) and source = 'user' and recorded_by = auth.uid());
create policy ward_submissions_update on public.ward_submissions for update to authenticated
  using (public.can_edit_department(department_id))
  with check (public.can_edit_department(department_id) and source = 'user' and recorded_by = auth.uid());
create policy ward_submissions_delete on public.ward_submissions for delete to authenticated using (public.is_admin());

-- Per-ward daily reporting compliance for the roster wards.
-- A day counts as reported when the roll-call marks it ✅ or a ward report for that day was extracted;
-- it counts as missed when the roll-call marks it ❎ and no report was found.
create or replace function public.ward_compliance(p_from date, p_to date)
returns table(ward_id uuid, ward_name text, department_id uuid, roster_order integer, in_charge_name text,
              days_in_period integer, days_reported integer, days_marked_missing integer,
              days_unknown integer, compliance_pct numeric, last_report_date date)
language sql stable security invoker set search_path = public as $$
  with days as (select generate_series(p_from, p_to, interval '1 day')::date as day),
  roster as (select w.* from public.wards w where w.active and w.expects_daily_report),
  grid as (
    select r.id as ward_id, d.day,
      bool_or(s.submitted) as marked_yes,
      bool_or(s.submitted = false) as marked_no,
      exists (select 1 from public.document_sections ds where ds.ward_id = r.id and ds.report_date = d.day) as has_report
    from roster r cross join days d
    left join public.ward_submissions s on s.ward_id = r.id and s.report_date = d.day
    group by r.id, d.day
  )
  select r.id, r.name, r.department_id, r.roster_order, r.in_charge_name,
    count(g.day)::int,
    count(g.day) filter (where g.has_report or coalesce(g.marked_yes, false))::int,
    count(g.day) filter (where not g.has_report and coalesce(g.marked_no, false) and not coalesce(g.marked_yes, false))::int,
    count(g.day) filter (where not g.has_report and g.marked_yes is null)::int,
    round(100.0 * count(g.day) filter (where g.has_report or coalesce(g.marked_yes, false)) / greatest(count(g.day), 1), 1),
    (select max(x.day) from (
       select ds.report_date as day from public.document_sections ds where ds.ward_id = r.id and ds.report_date <= p_to
       union all select s.report_date from public.ward_submissions s where s.ward_id = r.id and s.submitted and s.report_date <= p_to) x)
  from roster r join grid g on g.ward_id = r.id
  where public.can_read_department(r.department_id)
  group by r.id, r.name, r.department_id, r.roster_order, r.in_charge_name
  order by r.roster_order nulls last, r.name
$$;
grant execute on function public.ward_compliance(date, date) to authenticated;
