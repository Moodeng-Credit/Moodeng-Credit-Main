-- COE / salary notice as income evidence (migration 20261202040000_coe_income_evidence.sql): who would
-- change tier. Two parts. Neither changes anything: part A only reads, part B runs inside a transaction
-- that is ROLLED BACK (it turns the switch on only inside it).
--
-- How to run: paste ONE part into the Supabase SQL editor and run it whole (or psql -f with that part).
-- Part B's answer is the select just before its rollback.
--
-- PART A: runs today, BEFORE the migration. Everyone whose latest graded pre-screening is good (and not
-- turned down) with a COE scored 9+. Only rows with source_now = 'sign_up' can move: anyone placed by a
-- payslip read, the income questions, approved proof or a team row is left as they are, by design. The
-- figure is not known yet (it is read after the migration and the deploy); the note is the grader's
-- sentence, for the team only.
select u.id as user_id,
  u.loan_access_status,
  u.cs as limit_usd,
  u.monthly_income as said,
  c->>'tier' as tier_now,
  c->>'ceiling' as cap_now,
  c->>'source' as source_now,
  (select a->>'score' from jsonb_array_elements(p.grade->'answers') a where a->>'q' = 'coe') as coe_score,
  (select a->>'note' from jsonb_array_elements(p.grade->'answers') a where a->>'q' = 'coe') as coe_note,
  p.graded_at::date as graded
from public.users u
cross join lateral (
  select * from public.pre_screenings p
  where p.user_id = u.id and p.graded_at is not null and p.grade is not null
  order by p.graded_at desc limit 1
) p
cross join lateral (select app_private.limit_ceiling(u.id) as c) lc
where p.verdict = 'good' and p.team_rejected_at is null and coalesce(p.team_decision, '') <> 'not_fit'
  and app_private.safe_num((select a->>'score' from jsonb_array_elements(case when jsonb_typeof(p.grade->'answers') = 'array' then p.grade->'answers' else '[]'::jsonb end) a where a->>'q' = 'coe')) >= 9
order by p.graded_at desc;

-- PART B: AFTER the migration, the deploy and the backfill (DEPLOY ORDER steps 1-3), BEFORE the switch is
-- turned on. The exact answer of app_private.limit_ceiling with the switch off and on, for everyone with a
-- qualifying COE read. Run the whole block at once.
--   changes = 'tier'   their tier and cap would move (always UP: the COE only counts with no other evidence)
--   changes = 'none'   they have a qualifying COE but other evidence / the team / their answer decides
-- issue_within_90 = the stricter dating (the issue date itself in the last 90 days instead of the grading
-- day); false means that rule would drop them.
begin;

create temp table coe_dry_before on commit drop as
select u.id as user_id, app_private.limit_ceiling(u.id) as c
from public.users u
where app_private.limit_coe_evidence(u.id) is not null;

update public.telegram_bot_settings set value = 'on' where key = 'coe_evidence';
insert into public.telegram_bot_settings (key, value, updated_at)
select 'coe_evidence', 'on', now()
where not exists (select 1 from public.telegram_bot_settings where key = 'coe_evidence');

select b.user_id,
  u.loan_access_status,
  u.cs as limit_usd,
  u.monthly_income as said,
  e->>'monthly_php' as coe_monthly_php,
  p.coe_read->>'kind' as kind,
  p.coe_read->>'amount' as printed,
  p.coe_read->>'per' as per,
  p.coe_read->>'basis' as basis,
  p.coe_read->>'issued_on' as issued_on,
  app_private.safe_date(p.coe_read->>'issued_on') >= current_date - 90 as issue_within_90,
  b.c->>'tier' as tier_before, a.c->>'tier' as tier_after,
  b.c->>'ceiling' as cap_before, a.c->>'ceiling' as cap_after,
  b.c->>'source' as source_before, a.c->>'source' as source_after,
  a.c->>'evidence' as evidence_after,
  case when (b.c->>'tier') is distinct from (a.c->>'tier') or (b.c->>'ceiling') is distinct from (a.c->>'ceiling')
    then 'tier' else 'none' end as changes
from coe_dry_before b
join public.users u on u.id = b.user_id
cross join lateral (select app_private.limit_ceiling(b.user_id) as c) a
cross join lateral (select app_private.limit_coe_evidence(b.user_id) as e) ev
cross join lateral (
  select p.coe_read from public.pre_screenings p
  where p.user_id = b.user_id and p.graded_at is not null and p.grade is not null
  order by p.graded_at desc limit 1
) p
order by changes desc, (a.c->>'tier') desc nulls last;

rollback;

-- Check after the rollback (expected: off, or no row before the migration):
--   select value from public.telegram_bot_settings where key = 'coe_evidence';
