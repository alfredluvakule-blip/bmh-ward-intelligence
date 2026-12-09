-- Official ward roster: the 17 units expected to send a daily report, in the hospital's list order,
-- with their in-charges. Compliance is based only on actual reports found for each ward and date.

alter table public.wards
  add column in_charge_name text,
  add column expects_daily_report boolean not null default false,
  add column roster_order integer;

-- Per-ward daily reporting compliance for the roster wards: a day counts as reported when a report
-- for that ward and date was extracted from any upload (file, scan, or WhatsApp message).
create or replace function public.ward_compliance(p_from date, p_to date)
returns table(ward_id uuid, ward_name text, department_id uuid, roster_order integer, in_charge_name text,
              days_in_period integer, days_reported integer, reports integer,
              compliance_pct numeric, last_report_date date)
-- security definer so a ward in-charge's count includes their ward's sections inside compiled files
-- uploaded under another department; rows are still limited to wards the caller may read.
language sql stable security definer set search_path = public as $$
  with roster as (select w.* from public.wards w where w.active and w.expects_daily_report),
  rep as (
    select ds.ward_id, ds.report_date
    from public.document_sections ds
    join public.documents d on d.id = ds.document_id and d.duplicate_of is null
    where ds.ward_id is not null and ds.report_date is not null
  )
  select r.id, r.name, r.department_id, r.roster_order, r.in_charge_name,
    (p_to - p_from + 1)::int,
    (select count(distinct x.report_date) from rep x where x.ward_id = r.id and x.report_date between p_from and p_to)::int,
    (select count(*) from rep x where x.ward_id = r.id and x.report_date between p_from and p_to)::int,
    round(100.0 * (select count(distinct x.report_date) from rep x where x.ward_id = r.id and x.report_date between p_from and p_to) / greatest(p_to - p_from + 1, 1), 1),
    (select max(x.report_date) from rep x where x.ward_id = r.id and x.report_date <= p_to)
  from roster r
  where public.can_read_department(r.department_id)
  order by r.roster_order nulls last, r.name
$$;
grant execute on function public.ward_compliance(date, date) to authenticated;
