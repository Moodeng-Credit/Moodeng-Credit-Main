-- A MISREAD YEAR MADE ONE PHOTO A WHOLE MONTH (2026-12-02, found 2026-12-21).
--
-- One GCash screenshot of 28 Nov to 2 Dec was read as "28 Nov 2025" to "2 Dec 2026". The statement step counts
-- the days each file spans, so that one photo filled the whole 30-day window: days_covered 30, status 'complete',
-- and papers_history_ok() has passed that borrower ever since, with about a week of history really shown.
--
-- The reader is fixed in statementCoverage.ts (fileRange: a stray early date, or a printed start more than 60 days
-- before the file's first row, is not used). This migration fixes the rows already saved, once:
--
--   * Only a PHOTO (image/*) whose saved range is longer than 120 days. No phone screenshot shows four months; a
--     real bank PDF can (one six-month statement is on file), so PDFs are never touched.
--   * That photo keeps only its last day (from = to; the old start is kept in from_was). The rows of the photo
--     are not saved per file, so its true first day is unknown: one day is the safe count.
--   * days_covered and date_from are worked out again from the files, the same way the reader does it
--     (statementCoverage.coverageOf: the 35 days up to the day it was sent, quiet gaps of up to 3 days between
--     pages count, at most 30). A 'complete' row that no longer reaches statement_min_days_covered becomes
--     'partial' (the team card then says "Partial: only N of 30 days").
--   * The loan form's history check (papers_history_ok) needs days_covered >= 28, so a fixed row no longer passes
--     it on its own: that borrower is asked for a real 30-day history on the next request.
--
-- On 2026-12-21 this matched 2 rows: the one above (30 → 8 days; that borrower passed the history check through
-- this row only) and one 'partial' row (26 → 9; it passes through another paper, unchanged). It changes nothing
-- else. A copy of the old count kept in a pre-screening read (shown_days, 26 on the second row) is left as it is:
-- under 28, it never passed anything. Re-running it is harmless: a fixed photo is no longer longer than 120 days.

create or replace function app_private.statement_days_from_files(p_files jsonb, p_today date)
returns integer
language sql
immutable
set search_path to ''
as $function$
  -- statementCoverage.coverageOf, in SQL: covered days in the 35 days up to p_today, quiet gaps (1-3 days between
  -- covered days) filled, at most 30.
  with r as (
    select greatest((f->>'from')::date, p_today - 34) as a, least((f->>'to')::date, p_today) as b
    from jsonb_array_elements(case when jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end) f
    where jsonb_typeof(f) = 'object'
      and coalesce(f->>'from', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(f->>'to', '') ~ '^\d{4}-\d{2}-\d{2}$'
  ), d as (
    select distinct g::date as day from r cross join lateral generate_series(r.a, r.b, interval '1 day') g where r.a <= r.b
  ), gaps as (
    select day - lag(day) over (order by day) - 1 as gap from d
  )
  select least(30, (select count(*) from d)::int + coalesce((select sum(gap) from gaps where gap between 1 and 3), 0)::int);
$function$;

revoke all on function app_private.statement_days_from_files(jsonb, date) from public, anon, authenticated;

do $$
declare
  v_min integer := 28;
  b record;
  v_files jsonb;
  v_days integer;
  v_today date;
begin
  begin
    v_min := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  exception when others then
    v_min := 28;
  end;
  for b in
    select s.* from public.borrower_statements s
    where jsonb_typeof(s.files) = 'array'
      and exists (select 1 from jsonb_array_elements(s.files) f
                  where jsonb_typeof(f) = 'object' and coalesce(f->>'mime', '') like 'image/%'
                    and coalesce(f->>'from', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(f->>'to', '') ~ '^\d{4}-\d{2}-\d{2}$'
                    and (f->>'to')::date - (f->>'from')::date > 120)
  loop
    select jsonb_agg(case
             when jsonb_typeof(f) = 'object' and coalesce(f->>'mime', '') like 'image/%'
                  and coalesce(f->>'from', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(f->>'to', '') ~ '^\d{4}-\d{2}-\d{2}$'
                  and (f->>'to')::date - (f->>'from')::date > 120
             then f || jsonb_build_object('from', f->>'to', 'from_was', f->>'from')
             else f end order by i)
      into v_files
    from jsonb_array_elements(b.files) with ordinality as x(f, i);
    v_today := (coalesce(b.submitted_at, b.created_at) at time zone 'Asia/Manila')::date;
    v_days := app_private.statement_days_from_files(v_files, v_today);
    update public.borrower_statements s
       set files = v_files,
           days_covered = least(coalesce(s.days_covered, v_days), v_days),
           date_from = (select min((f->>'from')::date) from jsonb_array_elements(v_files) f
                        where jsonb_typeof(f) = 'object' and coalesce(f->>'from', '') ~ '^\d{4}-\d{2}-\d{2}$'),
           status = case when s.status = 'complete' and v_days < v_min then 'partial' else s.status end
     where s.id = b.id;
    raise notice 'statement % : days % -> %', b.id, b.days_covered, least(coalesce(b.days_covered, v_days), v_days);
  end loop;
end;
$$;
