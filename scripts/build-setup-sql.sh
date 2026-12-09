#!/usr/bin/env bash
# Builds one SQL file (all migrations + seed) for pasting into the Supabase SQL Editor.
# Safe to run again: it first removes everything this app created (DELETES APP DATA), then rebuilds.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-bmh-database-setup.sql}
{
cat <<'HDR'
-- BMH Ward Intelligence: full database setup for Supabase.
-- Paste into Supabase -> SQL Editor -> New query, then Run.
-- WARNING: this resets the app's tables (public schema). Only run it on a new project, or when told to.
begin;

-- 1. Remove anything a previous (partial) run created
drop trigger if exists on_auth_user_created on auth.users;
drop policy if exists reports_upload on storage.objects;
drop policy if exists reports_read on storage.objects;
drop policy if exists reports_delete on storage.objects;
drop schema if exists public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
HDR
for f in supabase/migrations/*.sql; do echo; echo "-- ===== $(basename "$f") ====="; cat "$f"; done
echo; echo "-- ===== seed: departments and wards ====="; cat supabase/seed.sql
cat <<'FTR'

-- 2. Accounts that signed up before the tables existed: the earliest becomes System Administrator
insert into public.profiles (id, email, role, active, approved_at)
select u.id, u.email,
       case when row_number() over (order by u.created_at) = 1 then 'system_admin'::public.app_role else 'report_viewer'::public.app_role end,
       row_number() over (order by u.created_at) = 1,
       case when row_number() over (order by u.created_at) = 1 then now() end
from auth.users u
on conflict (id) do nothing;

commit;
select 'BMH database ready' as status, (select count(*) from public.wards where expects_daily_report) as daily_wards, (select count(*) from public.profiles) as accounts;
FTR
} > "$out"
echo "wrote $out"
