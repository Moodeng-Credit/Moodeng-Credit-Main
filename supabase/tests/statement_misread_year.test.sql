-- Local test for 20261221110000_statement_misread_year.sql (supabase/tests/statement_misread_year.sh).
-- Stand-ins for the live tables it touches; made-up rows only.
create schema if not exists app_private;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create table public.borrower_statements (
  id uuid primary key default gen_random_uuid(), user_id uuid, status text, files jsonb, days_covered int,
  date_from date, date_to date, created_at timestamptz default now(), submitted_at timestamptz);
create function app_private.statement_setting_int(k text, d int, lo int, hi int) returns int language sql as $$ select d $$;

-- 1. The case found: 8 photos, one read as 28 Nov 2025 → 2 Dec 2026. Sent 2 Dec (Manila).
insert into public.borrower_statements (id, status, days_covered, date_from, submitted_at, files) values
 ('00000000-0000-0000-0000-000000000001', 'complete', 30, '2025-11-28', '2026-12-02 11:28:36+00', '[
  {"from":"2026-11-19","to":"2026-11-20","mime":"image/webp"},
  {"from":"2026-11-17","to":"2026-11-19","mime":"image/webp"},
  {"from":"2026-11-04","to":"2026-11-04","mime":"image/jpeg"},
  {"from":"2026-11-04","to":"2026-11-04","mime":"image/jpeg"},
  {"from":"2026-11-03","to":"2026-11-04","mime":"image/jpeg"},
  {"from":"2025-11-28","to":"2026-12-02","mime":"image/jpeg"},
  {"from":"2026-12-01","to":"2026-12-02","mime":"image/jpeg"},
  {"from":"2026-11-17","to":"2026-11-19","mime":"image/webp"}]');
-- 2. A real six-month bank PDF: never touched.
insert into public.borrower_statements (id, status, days_covered, date_from, submitted_at, files) values
 ('00000000-0000-0000-0000-000000000002', 'complete', 30, '2026-06-01', '2026-12-10 03:00:00+00', '[
  {"from":"2026-06-01","to":"2026-12-09","mime":"application/pdf"}]');
-- 3. A long photo of two months (63 days): not over 120, not touched.
insert into public.borrower_statements (id, status, days_covered, date_from, submitted_at, files) values
 ('00000000-0000-0000-0000-000000000003', 'partial', 26, '2026-09-18', '2026-12-13 03:00:00+00', '[
  {"from":"2026-09-18","to":"2026-11-20","mime":"image/png"}, "junk", {"from":null,"to":"x"}]');
-- 4. A bad photo next to a real full month of photos: still complete.
insert into public.borrower_statements (id, status, days_covered, date_from, submitted_at, files) values
 ('00000000-0000-0000-0000-000000000004', 'complete', 30, '2026-01-01', '2026-12-10 03:00:00+00', '[
  {"from":"2026-01-01","to":"2026-11-14","mime":"image/jpeg"},
  {"from":"2026-11-10","to":"2026-12-10","mime":"image/png"}]');

\i :migration
-- Twice: nothing more changes.
\i :migration

create temp table checks (name text, ok boolean);
insert into checks select 'case 1 days 30 → 8', days_covered = 8 from public.borrower_statements where id = '00000000-0000-0000-0000-000000000001';
insert into checks select 'case 1 complete → partial', status = 'partial' from public.borrower_statements where id = '00000000-0000-0000-0000-000000000001';
insert into checks select 'case 1 date_from now 3 Nov', date_from = '2026-11-03' from public.borrower_statements where id = '00000000-0000-0000-0000-000000000001';
insert into checks select 'case 1 the bad photo keeps its last day + from_was',
  exists (select 1 from public.borrower_statements b, jsonb_array_elements(b.files) f where b.id = '00000000-0000-0000-0000-000000000001'
          and f->>'from' = '2026-12-02' and f->>'to' = '2026-12-02' and f->>'from_was' = '2025-11-28');
insert into checks select 'case 1 other photos unchanged, order kept',
  (select files->0->>'from' = '2026-11-19' and files->7->>'from' = '2026-11-17' and jsonb_array_length(files) = 8 from public.borrower_statements where id = '00000000-0000-0000-0000-000000000001');
insert into checks select 'case 2 PDF untouched', days_covered = 30 and status = 'complete' and files->0->>'from' = '2026-06-01' and files->0 ? 'from_was' is false from public.borrower_statements where id = '00000000-0000-0000-0000-000000000002';
insert into checks select 'case 3 63-day photo untouched', days_covered = 26 and files->0->>'from' = '2026-09-18' from public.borrower_statements where id = '00000000-0000-0000-0000-000000000003';
insert into checks select 'case 4 still complete with 30', days_covered = 30 and status = 'complete' and date_from = '2026-11-10' from public.borrower_statements where id = '00000000-0000-0000-0000-000000000004';
insert into checks select 'days fn: quiet gap of 3 filled, 4 not',
  app_private.statement_days_from_files('[{"from":"2026-12-01","to":"2026-12-01"},{"from":"2026-12-05","to":"2026-12-05"}]', '2026-12-10') = 5
  and app_private.statement_days_from_files('[{"from":"2026-12-01","to":"2026-12-01"},{"from":"2026-12-06","to":"2026-12-06"}]', '2026-12-10') = 2;
insert into checks select 'days fn: only the last 35 days, at most 30',
  app_private.statement_days_from_files('[{"from":"2026-01-01","to":"2026-12-10"}]', '2026-12-10') = 30
  and app_private.statement_days_from_files('[{"from":"2026-10-01","to":"2026-11-01"}]', '2026-12-10') = 0;
insert into checks select 'days fn: junk is ignored', app_private.statement_days_from_files('"x"', '2026-12-10') = 0
  and app_private.statement_days_from_files('[1, {"from":"bad"}]', '2026-12-10') = 0;

select case when ok then 'PASS' else 'FAIL' end, name from checks;
select count(*) filter (where ok) || '/' || count(*) as passed from checks;
