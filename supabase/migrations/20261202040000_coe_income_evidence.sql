-- A strong certificate of employment (COE) or official salary notice counts as AI-read income evidence for
-- the credit ladder (George's ladder, 20261129100000_ladder_five_groups.sql; spec
-- docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md). NOT APPLIED: needs George's OK.
--
-- WHY. app_private.limit_ai_evidence only knew two things: a pre-screening payslip read (income score 9+)
-- and a clean uploaded payslip. The pre-screening "coe" answer was ignored, even when the grader gave it
-- 10/10: a borrower with an official government salary notice in the tier 3 band (P14k-20k) was placed by
-- the sign-up answer in tier 2 (cap $25); the team moved them by hand (a borrower_limit_ceilings row).
--
-- WHAT THE GRADER STORES. grade.answers[q='coe'] = {q, score 0-10, note, transcript}: a score for "real,
-- theirs, recent", a sentence for the team, NO figure (most COEs print no salary at all). So the figure is
-- read separately: _shared/coeSalary.ts reads the file of a COE scored 9+ (Gemini, 3 reads, a figure only
-- when most reads agree within 5%, the lowest kept) into the new column pre_screenings.coe_read. It runs at
-- the end of every grading, and for older rows via kyc-cross-check {"coe_read": "all", "dry": false}.
--
-- THE RULE (all of it, or the COE does not count):
--   * the switch telegram_bot_settings 'coe_evidence' is 'on' (this file writes 'off'; see DEPLOY ORDER);
--   * the borrower's LATEST graded pre-screening, with the same gates as the pre-screening payslip: verdict
--     'good', not rejected by the team, team decision not 'not_fit';
--   * its COE answer scored 9 or 10 by the grader, and coe_read was made from THAT file;
--   * coe_read: agreed, a COE or an official salary notice (not a contract or job offer), readable, in their
--     name, pesos, no warnings, an issue date printed on it no more than 365 days before the grading and not
--     after it;
--   * the pay as a month (app_private.prescreen_coe_monthly_php):
--       per month       -> as printed
--       per half month  -> x 2
--       per year        -> / 13 (a Philippine yearly figure usually includes the 13th-month pay)
--       per day / hour  -> does NOT count (days worked are unknown; never guessed)
--     and, unless every read said it is take-home ("net"), x 0.85: a COE prints basic or gross pay, while
--     the payslip readers use NET pay; 85% is roughly what is left after SSS/GSIS, PhilHealth and Pag-IBIG.
--   * dated = the day it was graded (when we saw it); counts for 90 days, like the other evidence.
--   * ONLY WHEN NOTHING ELSE IS THERE: no qualifying payslip read (pre-screening or uploaded) and no income
--     questions evidence (app_private.limit_intake_evidence). So the COE never changes a borrower who is
--     already placed by evidence, up or down: it only gives evidence to someone who had none.
-- Everything else is unchanged and still applies in app_private.limit_ceiling: the lower of said and shown,
-- at most tier 4 on an AI read, never below the no-proof tier (tier 2), a team row wins, an approved
-- document wins, legacy joiners and Indonesia keep the old rule. limit_ceiling itself is NOT touched.
--
-- KNOCK-ON EFFECTS (by design, through the functions that already read limit_ai_evidence):
--   * has_income_proof: true for such a borrower, so the app stops asking "Show your income".
--   * apply_group_start: at approval a COE-placed tier 3/4 borrower keeps the default $15 instead of $10.
--   * admin_ceiling_review_list / the admin Ladder row show evidence 'coe'.
--   * Nobody's stored limit changes when this is applied. A tier 2 borrower moved to tier 3 gets the higher
--     CAP ($35) and tier 3's growth rules; the limit grows only through the normal ladder steps.
--
-- DEPLOY ORDER (each step a prod change: George's OK first)
--   0. Just before: check the live body still matches the one this file replaces (20261129100000 section 3):
--        select md5(pg_get_functiondef('app_private.limit_ai_evidence(uuid)'::regprocedure));
--      expected f48d6e9593eb73ce1ffabab2ff557e3e (2026-12-01). If it differs, STOP and fold the live body in.
--   1. Apply this migration. It changes NOTHING for anyone: two nullable columns, and the switch
--      telegram_bot_settings 'coe_evidence' written as 'off' (missing = off too).
--   2. Deploy kyc-cross-check (it grades pre-screenings and holds the backfill action). From then on every
--      COE scored 9+ is read and saved (coe_read); still nothing changes while the switch is off.
--   3. Backfill the older rows, dry first:  POST kyc-cross-check {"coe_read": "all", "limit": 20}
--      (reads and shows, saves nothing), then the same with "dry": false.
--   4. Dry run: supabase/queries/coe_evidence_dry_run.sql. It turns the switch on INSIDE a transaction it
--      rolls back, and lists every borrower whose tier / cap would change. Read it with George.
--   5. On George's word:  update public.telegram_bot_settings set value = 'on', updated_at = now() where key = 'coe_evidence';
--   Merging the PR deploys no edge function (deploys are by hand). If kyc-cross-check goes out before step 1,
--   the COE read is inert: its select names the missing column, so it skips with no AI call; step 3 catches up.
--
-- ROLLBACK: the switch off is enough (the ladder is then exactly as before). To remove it all: re-run the
-- limit_ai_evidence definition from 20261129100000_ladder_five_groups.sql (section 3); the columns, the two
-- helpers and the settings row can stay (nothing else reads them) or be dropped.
--
-- Safe to run more than once. Tests: supabase/tests/coe_income_evidence.test.sql (on its own) and
-- supabase/tests/coe_income_evidence.ladder5.test.sql (through the real limit_ceiling, on top of ladder5).

-- ── 1. where the read is kept (DDL under a 5 s lock timeout) ───────────────────────────────────────────
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  alter table public.pre_screenings
    add column if not exists coe_read jsonb,
    add column if not exists coe_read_at timestamptz;
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

comment on column public.pre_screenings.coe_read is
  'The salary read from the COE answer (scored 9+), by _shared/coeSalary.ts: {v, doc, agreed, kind, readable, name_matches, employer, issued_on, amount, currency, per, basis, warnings, problem, model}. Never the holder''s name. Read by app_private.prescreen_coe_monthly_php.';
comment on column public.pre_screenings.coe_read_at is 'When coe_read was saved.';
-- (No grant to authenticated: the admin page reads the outcome through limit_ceiling, not this column.)

-- ── 2. the COE read as monthly pesos ───────────────────────────────────────────────────────────────────
-- p_read = pre_screenings.coe_read, p_seen = the day the pre-screening was graded. Null when it does not
-- qualify (see the rule above). Never raises.
create or replace function app_private.prescreen_coe_monthly_php(p_read jsonb, p_seen date)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_amount numeric;
  v_issued date;
  v_monthly numeric;
begin
  if p_read is null or jsonb_typeof(p_read) <> 'object' or p_seen is null then
    return null;
  end if;
  if coalesce(p_read->>'agreed', '') <> 'true'
     or coalesce(p_read->>'readable', '') <> 'true'
     or coalesce(p_read->>'name_matches', '') <> 'true'
     or coalesce(p_read->>'kind', '') not in ('coe', 'salary_notice')
     or upper(coalesce(p_read->>'currency', '')) <> 'PHP'
  then
    return null;
  end if;
  if p_read ? 'warnings' and jsonb_typeof(p_read->'warnings') <> 'null' then
    if jsonb_typeof(p_read->'warnings') <> 'array' or jsonb_array_length(p_read->'warnings') > 0 then
      return null;
    end if;
  end if;
  v_issued := app_private.safe_date(p_read->>'issued_on');
  if v_issued is null or v_issued > p_seen or v_issued < p_seen - 365 then
    return null;
  end if;
  v_amount := app_private.safe_num(p_read->>'amount');
  if v_amount is null or v_amount <= 0 then
    return null;
  end if;
  v_monthly := case p_read->>'per'
    when 'month' then v_amount
    when 'half_month' then v_amount * 2
    when 'year' then v_amount / 13
  end;
  if v_monthly is null then
    return null;
  end if;
  if coalesce(p_read->>'basis', '') <> 'net' then
    v_monthly := v_monthly * 0.85;
  end if;
  v_monthly := round(v_monthly);
  if v_monthly <= 0 or v_monthly > 500000 then
    return null;
  end if;
  return v_monthly;
exception when others then
  return null;
end;
$function$;

revoke all on function app_private.prescreen_coe_monthly_php(jsonb, date) from public, anon, authenticated;

-- ── 3. the switch ──────────────────────────────────────────────────────────────────────────────────────
-- telegram_bot_settings 'coe_evidence': only 'on' is on; 'off', anything else and a missing row are OFF.
-- This file writes 'off' when the row is missing (a row already there is left as it is). While it is off
-- the ladder is exactly as before; the reads are still made and saved, and the dry run can look at them.
--   update public.telegram_bot_settings set value = 'on', updated_at = now() where key = 'coe_evidence';
insert into public.telegram_bot_settings (key, value, description, updated_at)
select 'coe_evidence', 'off',
  'on = a COE / salary notice the pre-screening grader scored 9+ (with a salary read that agrees) counts as AI-read income evidence for the ladder, only when there is no other evidence. Migration 20261202040000.',
  now()
where not exists (select 1 from public.telegram_bot_settings where key = 'coe_evidence');

create or replace function app_private.coe_evidence_on()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select btrim(s.value) = 'on' from public.telegram_bot_settings s where s.key = 'coe_evidence'), false);
$function$;

revoke all on function app_private.coe_evidence_on() from public, anon, authenticated;

-- ── 4. the COE item for one borrower (switch or not; the dry run reads it) ─────────────────────────────
-- {"monthly_php": 15725, "evidence": "coe", "dated": "2026-11-24"} or null. Their LATEST graded
-- pre-screening, the same gates as the pre-screening payslip, the COE scored 9+, the read made from that
-- same file, a qualifying monthly figure, graded in the last 90 days.
create or replace function app_private.limit_coe_evidence(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with ps as (
    select p.grade->'answers' as graded, p.answers as sent, p.coe_read,
      p.graded_at, p.verdict, p.team_decision, p.team_rejected_at
    from public.pre_screenings p
    where p.user_id = p_user and p.graded_at is not null and p.grade is not null
    order by p.graded_at desc
    limit 1
  ),
  c as (
    select app_private.prescreen_coe_monthly_php(ps.coe_read, ps.graded_at::date) as php,
      ps.graded_at::date as dated
    from ps
    where ps.verdict = 'good'
      and ps.team_rejected_at is null
      and coalesce(ps.team_decision, '') <> 'not_fit'
      and app_private.safe_num((
        select a->>'score' from jsonb_array_elements(case when jsonb_typeof(ps.graded) = 'array' then ps.graded else '[]'::jsonb end) a
        where a->>'q' = 'coe' limit 1)) >= 9
      and ps.coe_read->>'doc' is not null
      and ps.coe_read->>'doc' = (
        select s->>'doc' from jsonb_array_elements(case when jsonb_typeof(ps.sent) = 'array' then ps.sent else '[]'::jsonb end) s
        where s->>'q' = 'coe' limit 1)
  )
  select jsonb_build_object('monthly_php', c.php, 'evidence', 'coe', 'dated', c.dated)
  from c
  where c.php > 0 and c.dated >= current_date - 90;
$function$;

revoke all on function app_private.limit_coe_evidence(uuid) from public, anon, authenticated;

-- ── 5. the AI-read evidence, now with the COE as a last resort ─────────────────────────────────────────
-- {"monthly_php": 15000, "evidence": "pre_screening" | "document" | "coe", "dated": "2026-11-15"} or null.
-- (a) and (b) exactly as in 20261129100000 (the lowest figure of the two wins). (c) the COE, only with the
-- switch on, and only when neither (a) nor (b) gives anything AND the income questions proved nothing
-- (limit_intake_evidence is null): it never replaces or lowers other evidence.
create or replace function app_private.limit_ai_evidence(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with ps as (
    select p.grade->'income' as inc, p.graded_at, p.verdict, p.team_decision, p.team_rejected_at
    from public.pre_screenings p
    where p.user_id = p_user and p.graded_at is not null and p.grade is not null
    order by p.graded_at desc
    limit 1
  ),
  items as (
    select app_private.prescreen_payslip_monthly_php(ps.inc->'read') as php,
      least(coalesce(app_private.safe_date(
        case when jsonb_typeof(ps.inc->'read') = 'object' then ps.inc->'read'->>'period_end' end), ps.graded_at::date),
        ps.graded_at::date) as dated,
      'pre_screening'::text as evidence
    from ps
    where ps.verdict = 'good'
      and ps.team_rejected_at is null
      and coalesce(ps.team_decision, '') <> 'not_fit'
      and app_private.safe_num(ps.inc->>'score') >= 9
    union all
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type),
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date),
      'document'
    from public.income_documents d
    where d.user_id = p_user
      and d.decision is null
      and d.status = 'done'
      and d.doc_type = 'payslip'
      and d.risk = 'green'
      and d.verdict = 'looks_good'
      and d.score >= 85
      and upper(coalesce(d.extracted->>'currency', '')) = 'PHP'
      and (d.flags is null or jsonb_typeof(d.flags) = 'null'
           or (jsonb_typeof(d.flags) = 'array' and jsonb_array_length(d.flags) = 0))
  ),
  found as (
    select jsonb_build_object('monthly_php', i.php, 'evidence', i.evidence, 'dated', i.dated) as e
    from items i
    where i.php > 0 and i.dated >= current_date - 90
    order by i.php asc, i.dated desc
    limit 1
  )
  select coalesce(
    (select f.e from found f),
    (select app_private.limit_coe_evidence(p_user)
     where app_private.coe_evidence_on() and app_private.limit_intake_evidence(p_user) is null));
$function$;

revoke all on function app_private.limit_ai_evidence(uuid) from public, anon, authenticated;
