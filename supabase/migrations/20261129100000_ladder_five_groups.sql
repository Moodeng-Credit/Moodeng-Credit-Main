-- The five-group credit ladder with a monthly growth budget (George, 2026-11-29;
-- docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md sections 0-2). Server side: _shared/creditAndPoints.ts
-- (LADDER_GROUPS) and _shared/creditProgression.ts. Builds on 20261128190100_limit_spin_hardening.sql: apply
-- that one first (it is not live yet either), then this one, then the edge functions.
--
-- DEPLOY_NOTES (fix rounds 2026-11-29). One sitting, at a quiet hour, well before 2026-12-08 00:00 Bangkok
-- (app_private.ladder5_from). The old edge code raises limits directly with NO per-loan marker. Until step 5
-- the NEW functions raise nothing at all (they record a hold on each repaid loan and alert once), so it
-- does not matter in which order the edge functions go out or how long that takes.
--   0. BEFORE anything: save the live body of the loan-request gate (it was never in a migration):
--        select pg_get_functiondef('public.enforce_borrower_credit_limits'::regproc);
--      Keep the output with the rollback notes. Check it differs from section 10d below only in the limit
--      line (15 -> 10, 140 -> 135). If it differs anywhere else, STOP and fold the live body in first.
--      Also check that nobody is above the cap this file enforces everywhere:
--        select count(*) from public.users where cs > 135;      -- expected 0; if not, tell the owner first
--      and run the rolled-back borrower insert test of the loans triggers (spec section 5).
--   1. Deploy the edge function admin-messenger FIRST. The database calls it with the new 'spin_held' shape
--      ({items: [...]}) from the first unlock run after step 3; the new function still accepts the old shape.
--   2. Apply 20261128190100_limit_spin_hardening.sql (once: it refuses to run again after step 3).
--   3. Apply, in this order: this file (it notes "migrated_at" in public.ladder_deploy_state),
--      20261128200000_chomp_bonus_proof.sql, 20261129110000_game_lucky_try.sql,
--      20261129150000_pace_engine.sql (switched off).
--   4. Deploy EVERY edge function that grows a limit or imports _shared/creditProgression.ts /
--      _shared/repaymentFollowUps.ts: confirm-loan-payment, telegram-webhook, video-call-reminders,
--      admin-call-approvals (and any other the import search finds on the day). Check each one is live.
--   5. Only then, by hand, once:
--        select app_private.ladder_mark_functions_deployed();
--      It stores "functions deployed at". Nothing else ever sets it. From then on the growth step works, and
--      refuses every loan repaid BEFORE that moment unless a hold is recorded for it.
--   6. Markers for raises the old code made since step 3 (p_to = now, the default):
--        select app_private.backfill_window_progressions();
--      Read its answer ({"looked_at", "marked"}); running it again must answer "marked": 0.
--   7. Release the holds recorded between steps 4 and 5 (reason 'not_deployed'):
--        select loan_id, user_id, created_at from public.loan_growth_holds where reason = 'not_deployed' and resolved_at is null;
--      Re-run growth for each on the user page (a loan the backfill marked answers "already"; nothing doubles).
--      A loan repaid in the window with NO hold (the old code handled it and did not raise) stays refused;
--      if it should have grown: select public.admin_allow_loan_growth('<loan id>', 'what was checked');
--      then Re-run growth.
--   8. Deploy the website.
--   9. Checks: select * from public.ladder_deploy_state;  (both times set)
--              select count(*) from public.loan_growth_holds where reason = 'not_deployed' and resolved_at is null;  (0)
--              select public.admin_held_spins();           (as an admin; the first unlock run sends ONE
--              Discord message listing every spin already stuck)
--              one test repayment by a team account: a row in public.loan_progressions.
--
-- WHAT THIS CHANGES
--   1. app_private.ladder_groups(): the ONE table of groups in SQL (same numbers as LADDER_GROUPS in
--      TypeScript; src/test/creditLeveling.test.ts checks they match), plus ladder5_from() (the switch date,
--      2026-12-08 00:00 Bangkok) and ladder_legacy_before() (2026-09-01 00:00 Bangkok).
--   2. app_private.limit_ceiling: returns the borrower's GROUP (g1..g5), start and ceiling. Sources in order:
--      team number -> team-approved document (90 days) -> AI-read payslip (at most g4, never lowers) ->
--      sign-up answer (old and new answers). Borrowers who joined before 2026-09-01 get exactly what the old
--      function returned (kept as limit_ceiling_legacy), plus "group": null.
--      Nobody's limit is cut, and nobody above their new top grows: someone with a real loan funded before
--      the switch whose limit is above the group's top gets a ceiling equal to the limit they HAVE (the old
--      tops 35 / 60 / 140 are not kept; limit_ceiling_prior only picks the rule of loans funded before the
--      switch). A team-set row (borrower_limit_ceilings) wins over all of it.
--   3. AI-read evidence (folded in from the unmerged branch income-evidence-rule): safe_num,
--      prescreen_payslip_monthly_php, limit_ai_evidence, admin_ceiling_review_list.
--   4. public.my_limit_ceiling: what the borrower's app sees: ceiling, mode ('budget' | 'step'), budget,
--      budget_left, prior, source, answered, proof_until. Never the peso figure, the group, or the review.
--   5. borrower_limit_ceilings.group_id (new, nullable); ceiling check relaxed from >= 15 to >= 10;
--      admin_set_limit_ceiling takes whole dollars 10..80 and an optional group; admin_limit_ceiling shows it.
--   6. guard_ladder_inputs: a borrower can only move their own income answer DOWN, new answers included.
--   7. public.apply_loan_progression: new signature (the 7-argument one from the hardening file is dropped).
--      Under the user-row lock it now reads paused / approved / ceiling / group itself, checks the kind it
--      was asked for against its own rule, and enforces the monthly budget. app_private.spin_budget_used is
--      the only definition of "used this month".
--   8. app_private.unlock_limit_spins_at: budget spins are capped again when they open; a spin that cannot
--      open because growth is paused or the borrower is not approved is marked once (held_since) and the team
--      is told once (admin-messenger 'spin_held'); public.admin_held_spins() lists them.
--   9. limit_boost_spins: new nullable columns kind, held_since, held_reason (no existing row changes).
--  10. The $10 floor: effective_limit(), the limit-at-request trigger, my_limit_notice, notify_limit_up (a rise
--      from $10 is announced), enforce_borrower_credit_limits, record_loan_payment and
--      apply_idr_peg_on_repayment (the limit they record), link_credit_facility_loan (loans under $10, not
--      $15, are skipped as tests). Those last five are the live bodies with only that number changed.
--  11. app_private.apply_group_start: sets a never-funded g1 borrower's limit to $10. Nothing calls it yet.
--  12. Fix round 2026-11-29: the budget counts every raise (spins, +$10 steps, game wins, quest bumps) in a
--      closed 30-day window and caps every raise written from the switch to a budget-group borrower; the
--      database decides early / full itself and checks the loan (Paid, not refunded, full-limit); a step is
--      +$10 at most unless the borrower joined before 2026-09-01; the deploy window (ladder_deploy_state,
--      loan_growth_holds, backfill_window_progressions); one confirmed alert for stuck spins; every limit
--      reads as at most $135 (the request gate and the two repayment recorders read 140 before).
--      New tables: ladder_deploy_state, loan_growth_holds, limit_budget_extras.
--
-- Safe to run more than once. No existing row is rewritten: new nullable columns, one check constraint
-- swapped for a looser one, functions replaced, one trigger re-created (its WHEN clause changes).
-- DDL on users / loans / limit_boost_spins / borrower_limit_ceilings gives up after 5 seconds if it cannot get
-- its lock (error 55P03, nothing changed): run the migration again.
--
-- ROLLBACK ORDER (if ever needed; nothing here is destructive)
--   a. Redeploy the previous edge functions (they call the 7-argument apply_loan_progression).
--   b. Re-run 20261128190100_limit_spin_hardening.sql. It REFUSES to run while public.ladder_deploy_state
--      exists (so that nobody undoes the ladder by accident). For a deliberate rollback, in the same session:
--        set moodeng.allow_hardening_rerun = 'yes';
--      then run the file: it restores apply_loan_progression (7 arguments),
--      unlock_limit_spins_at, my_limit_notice, my_next_limit_spin and the limit-at-request trigger function.
--      Then: drop function public.apply_loan_progression(uuid, text, numeric, numeric, numeric);
--   c. Restore from their last migrations: limit_ceiling + guard_ladder_inputs (20261128030000),
--      my_limit_ceiling (20261127010000), admin_limit_ceiling + admin_set_limit_ceiling (20261128010000; drop
--      the 4-argument admin_set_limit_ceiling first), notify_limit_up + its trigger (20261125180000),
--      record_loan_payment (20261107170000), apply_idr_peg_on_repayment (20261107200000),
--      link_credit_facility_loan (20261107140000), enforce_borrower_credit_limits (the number 10 back to 15).
--   d. Optional: drop the new functions, the columns on limit_boost_spins (kind, held_since, held_reason,
--      held_alert_tried_at, held_alerted_at), group_id, and the tables ladder_deploy_state,
--      loan_growth_holds, limit_budget_extras. Leaving them is harmless. Put the ceiling check back to >= 15
--      only if no row is below 15. enforce_borrower_credit_limits: restore the body saved in DEPLOY_NOTES
--      step 0 (10 back to 15, 135 back to 140).
--   e. The game lucky try: re-run 20261128200000_chomp_bonus_proof.sql (restores chomp_level_reward).
--   f. Redeploy the previous admin-messenger LAST (the old one answers 200 to the new 'spin_held' shape
--      without posting; harmless, but stuck spins would then be marked alerted by nobody and retried hourly).
--   Limits already raised stay raised (a limit is never lowered).
--
-- Tests: supabase/tests/ladder5.test.sql, supabase/tests/game_lucky_try.test.sql (the long random run).

-- ── 1. the groups, the dates, the floor ─────────────────────────────────────────────────────────────────
-- Same numbers as LADDER_GROUPS (_shared/creditAndPoints.ts, src/config/creditTiers.ts). early_max is the
-- most an early repayment's spin may draw.
create or replace function app_private.ladder_groups()
returns table (id text, pos integer, min_php numeric, start_usd numeric, top_usd numeric, mode text, budget_usd numeric, early_max numeric)
language sql
immutable
set search_path to ''
as $function$
  values
    ('g1'::text, 1, 0::numeric, 10::numeric, 25::numeric, 'budget'::text, 2::numeric, 1::numeric),
    ('g2', 2, 10000, 15, 35, 'budget', 5, 2),
    ('g3', 3, 15000, 15, 45, 'step', null, null),
    ('g4', 4, 20000, 15, 60, 'step', null, null),
    ('g5', 5, 25000, 15, 80, 'step', null, null);
$function$;

-- Loans funded from this moment use the five-group growth rules; earlier loans keep the rules they had.
create or replace function app_private.ladder5_from()
returns timestamptz
language sql
immutable
set search_path to ''
as $function$
  select timestamptz '2026-12-08 00:00:00+07';
$function$;

-- Borrowers who joined before this are left exactly as they were (George, 2026-11-28).
create or replace function app_private.ladder_legacy_before()
returns timestamptz
language sql
immutable
set search_path to ''
as $function$
  select timestamptz '2026-09-01 00:00:00+07';
$function$;

-- The group a monthly peso income belongs to.
create or replace function app_private.ladder_group_for_php(p_php numeric)
returns text
language sql
immutable
set search_path to ''
as $function$
  select g.id from app_private.ladder_groups() g where g.min_php <= greatest(coalesce(p_php, 0), 0) order by g.min_php desc limit 1;
$function$;

-- The group a team number stands for when the team did not name one: the lowest group whose top holds it.
create or replace function app_private.ladder_group_for_ceiling(p_ceiling numeric)
returns text
language sql
immutable
set search_path to ''
as $function$
  select coalesce(
    (select g.id from app_private.ladder_groups() g where g.top_usd >= floor(p_ceiling) order by g.top_usd limit 1),
    'g5');
$function$;

-- A limit as every rule reads it: none saved (or zero) = $15, never under $10, never over $135.
-- Same as getEffectiveCreditLimit in TypeScript (verified borrower).
create or replace function app_private.effective_limit(p_cs numeric)
returns numeric
language sql
immutable
set search_path to ''
as $function$
  select case when p_cs is null or p_cs <= 0 then 15::numeric else least(greatest(p_cs, 10), 135) end;
$function$;

revoke all on function app_private.ladder_groups() from public, anon, authenticated;
revoke all on function app_private.ladder5_from() from public, anon, authenticated;
revoke all on function app_private.ladder_legacy_before() from public, anon, authenticated;
revoke all on function app_private.ladder_group_for_php(numeric) from public, anon, authenticated;
revoke all on function app_private.ladder_group_for_ceiling(numeric) from public, anon, authenticated;
revoke all on function app_private.effective_limit(numeric) from public, anon, authenticated;

-- ── 5 + 9. new columns (nothing existing changes) ───────────────────────────────────────────────────────
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
  v_name text;
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;

  -- The team may name the group; null = worked out from the number (ladder_group_for_ceiling).
  alter table public.borrower_limit_ceilings add column if not exists group_id text;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.conname = 'borrower_limit_ceilings_group_id_check') then
    alter table public.borrower_limit_ceilings
      add constraint borrower_limit_ceilings_group_id_check check (group_id in ('g1', 'g2', 'g3', 'g4', 'g5'));
  end if;
  -- The floor is $10 now. Every existing row passed ">= 15", so it passes ">= 10": no row is touched.
  for v_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.contype = 'c'
      and c.conname <> 'borrower_limit_ceilings_min_10'
      and pg_get_constraintdef(c.oid) ~ 'ceiling_usd >= \(?15'
  loop
    execute format('alter table public.borrower_limit_ceilings drop constraint %I', v_name);
  end loop;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.conname = 'borrower_limit_ceilings_min_10') then
    alter table public.borrower_limit_ceilings add constraint borrower_limit_ceilings_min_10 check (ceiling_usd >= 10);
  end if;

  -- kind: null or 'spin' = the first spin rules (loans funded before ladder5_from); 'early' / 'full' = the
  -- monthly budget (an early repayment's small draw / a second-half repayment taking what is left).
  -- held_since / held_reason: set by the unlock job the first time it could not open this spin because
  -- growth is paused or the borrower is not approved; cleared when it opens.
  alter table public.limit_boost_spins
    add column if not exists kind text,
    add column if not exists held_since timestamptz,
    add column if not exists held_reason text;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.limit_boost_spins'::regclass and c.conname = 'limit_boost_spins_kind_check') then
    alter table public.limit_boost_spins
      add constraint limit_boost_spins_kind_check check (kind in ('spin', 'early', 'full'));
  end if;

  -- When the team was last sent an alert about this stuck spin (at most one try an hour), and when
  -- admin-messenger confirmed the alert really reached Discord (public.mark_spins_alerted).
  alter table public.limit_boost_spins
    add column if not exists held_alert_tried_at timestamptz,
    add column if not exists held_alerted_at timestamptz;

  -- One row: when this migration first ran, and when the new edge functions took over (set once, see
  -- DEPLOY_NOTES). A loan repaid before functions_deployed_at was handled by the OLD code, which raised
  -- limits without a marker: the growth step refuses it unless the team recorded a hold for it.
  create table if not exists public.ladder_deploy_state (
    id boolean primary key default true check (id),
    migrated_at timestamptz not null default now(),
    functions_deployed_at timestamptz,
    set_by text
  );
  insert into public.ladder_deploy_state (id) values (true) on conflict (id) do nothing;
  -- backfill_done_at: set by app_private.backfill_window_progressions; until then no loan repaid before
  -- "functions deployed at" is released (the deploy order, enforced). not_deployed_alerted_at: the one
  -- "repayments are being held" team alert was handed to a caller.
  alter table public.ladder_deploy_state
    add column if not exists backfill_done_at timestamptz,
    add column if not exists not_deployed_alerted_at timestamptz;

  -- Growth that was due on a loan but not applied (paused, not approved, an error), or a loan the team
  -- checked by hand and allowed to be re-run. One row per loan, kept after the loan grows (resolved_at).
  create table if not exists public.loan_growth_holds (
    loan_id uuid primary key references public.loans(id) on delete cascade,
    user_id uuid not null,
    reason text not null,
    detail text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    resolved_at timestamptz
  );

  -- Limit raises that count toward the monthly budget but are neither a spin nor a step: a game lucky-try
  -- win ('game'), a pace-engine quest bump ('quest'). app_private.spin_budget_used adds them up.
  -- result: what the re-run finally answered for this loan (set with resolved_at).
  alter table public.loan_growth_holds add column if not exists result text;

  create table if not exists public.limit_budget_extras (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    kind text not null,
    amount numeric not null check (amount > 0),
    ref uuid,
    created_at timestamptz not null default now()
  );
  -- 'game' = a lucky-try win, 'quest' = a pace-engine bump, 'admin' = the team's +1 level button.
  alter table public.limit_budget_extras drop constraint if exists limit_budget_extras_kind_check;
  alter table public.limit_budget_extras add constraint limit_budget_extras_kind_check check (kind in ('game', 'quest', 'admin'));
  create index if not exists limit_budget_extras_user_idx on public.limit_budget_extras (user_id, created_at desc);
  create index if not exists loan_progressions_user_idx on public.loan_progressions (user_id, created_at desc);

  comment on column public.borrower_limit_ceilings.group_id is
    'The ladder group the team chose for this borrower (g1..g5). Null: worked out from ceiling_usd (app_private.ladder_group_for_ceiling).';
  comment on column public.limit_boost_spins.kind is
    'null/spin = first spin rules (loan funded before the switch, app_private.ladder5_from); early = monthly-budget spin for an early repayment; full = second-half repayment taking the rest of the month''s budget.';
  comment on column public.limit_boost_spins.held_since is
    'When the unlock job first could not open this spin because growth is paused or the borrower is not approved. Cleared when it opens.';
  comment on column public.limit_boost_spins.held_alerted_at is
    'When the team alert about this stuck spin was confirmed sent (admin-messenger spin_held). Null = not yet: the unlock job tries again, at most once an hour (held_alert_tried_at).';

  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
alter table public.ladder_deploy_state enable row level security;
alter table public.loan_growth_holds enable row level security;
alter table public.limit_budget_extras enable row level security;
revoke all on public.ladder_deploy_state, public.loan_growth_holds, public.limit_budget_extras from anon, authenticated;

-- ── 3. AI-read evidence (from the branch income-evidence-rule, unchanged readers) ───────────────────────
-- A number out of text, or null. Never raises.
create or replace function app_private.safe_num(p_text text)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  return btrim(p_text)::numeric;
exception when others then
  return null;
end;
$function$;

-- Monthly pesos from the pre-screening income read (pre_screenings.grade->'income'->'read'), or null when it
-- does not qualify. Qualifies: a readable peso payslip with no problem and no warnings and a net pay.
-- Pay period (period_start..period_end, inclusive):
--   13-16 days  -> a half-month payslip: net pay x 2
--   over 35 days -> several months on one slip: scaled down to 30 days
--   anything else, or no dates -> net pay as it is (a lower bound; never doubled on a guess)
create or replace function app_private.prescreen_payslip_monthly_php(p_read jsonb)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_read jsonb := p_read;
  v_net numeric;
  v_start date;
  v_end date;
  v_days integer;
begin
  if v_read is null then
    return null;
  end if;
  -- Older rows could hold the read as a JSON string.
  if jsonb_typeof(v_read) = 'string' then
    v_read := (v_read #>> '{}')::jsonb;
  end if;
  if jsonb_typeof(v_read) <> 'object' then
    return null;
  end if;
  if coalesce(v_read->>'doc_type', '') <> 'payslip'
     or upper(coalesce(v_read->>'currency', '')) <> 'PHP'
     or coalesce(v_read->>'readable', '') <> 'true'
     or btrim(coalesce(v_read->>'problem', '')) <> ''
  then
    return null;
  end if;
  if v_read ? 'warnings' and jsonb_typeof(v_read->'warnings') <> 'null' then
    if jsonb_typeof(v_read->'warnings') <> 'array' or jsonb_array_length(v_read->'warnings') > 0 then
      return null;
    end if;
  end if;
  v_net := app_private.safe_num(v_read->>'net_pay');
  if v_net is null or v_net <= 0 then
    return null;
  end if;
  v_start := app_private.safe_date(v_read->>'period_start');
  v_end := app_private.safe_date(v_read->>'period_end');
  if v_start is not null and v_end is not null then
    v_days := v_end - v_start + 1;
    if v_days between 13 and 16 then
      return round(v_net * 2);
    elsif v_days > 35 then
      return round(v_net * 30 / v_days);
    end if;
  end if;
  return round(v_net);
exception when others then
  return null;
end;
$function$;

-- The AI-read evidence that counts for one borrower, or null:
--   {"monthly_php": 15000, "evidence": "pre_screening" | "document", "dated": "2026-11-15"}
-- (a) their LATEST graded pre-screening, when it is good (verdict 'good', not rejected by the team) and the
--     income score is 9 or 10 out of 10;
-- (b) uploaded payslips nobody decided yet whose AI check is clean: finished, green, "looks good",
--     score 85+, no flags.
-- Only items dated in the last 90 days (same clock as approved proof). The lowest figure wins.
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
  )
  select jsonb_build_object('monthly_php', i.php, 'evidence', i.evidence, 'dated', i.dated)
  from items i
  where i.php > 0 and i.dated >= current_date - 90
  order by i.php asc, i.dated desc
  limit 1;
$function$;

revoke all on function app_private.safe_num(text) from public, anon, authenticated;
revoke all on function app_private.prescreen_payslip_monthly_php(jsonb) from public, anon, authenticated;
revoke all on function app_private.limit_ai_evidence(uuid) from public, anon, authenticated;

-- ── 1b. hooks for the pace engine (20261129150000_pace_engine.sql replaces both) ───────────────────────
-- growth_rule_override(user): 'budget' = this borrower grows by the lower bracket's rule for now (pay any
--   time, a spin after each repayment, at most $5 of stored-limit growth in 30 days) whatever their group;
--   null = their own group's rule. Here: always null.
-- pace_growth_hook(user, loan, now): not null = the pace engine dealt with this loan's growth itself (the
--   stored limit is not raised); null = grow as usual. Here: always null.
-- Created ONLY when missing, so re-running this file never puts the do-nothing versions back over the pace
-- engine's.
do $hooks$
begin
  if to_regprocedure('app_private.growth_rule_override(uuid)') is null then
    execute $f$create function app_private.growth_rule_override(p_user uuid) returns text
      language sql stable security definer set search_path to '' as 'select null::text'$f$;
    execute 'revoke all on function app_private.growth_rule_override(uuid) from public, anon, authenticated';
  end if;
  if to_regprocedure('app_private.pace_growth_hook(uuid, uuid, timestamptz)') is null then
    execute $f$create function app_private.pace_growth_hook(p_user uuid, p_loan uuid, p_now timestamptz) returns jsonb
      language sql security definer set search_path to '' as 'select null::jsonb'$f$;
    execute 'revoke all on function app_private.pace_growth_hook(uuid, uuid, timestamptz) from public, anon, authenticated';
  end if;
end
$hooks$;

-- The monthly budget that applies to a borrower, from limit_ceiling's answer: their group's when it is a
-- budget group, or the lower bracket's ($5 a month, early spin up to $2: g2's numbers) while the answer
-- carries "rule_override": "budget". No row = +$10 steps. The ONE place every rule asks.
create or replace function app_private.growth_budget(p_info jsonb)
returns table (budget_usd numeric, early_max numeric)
language sql
immutable
set search_path to ''
as $function$
  select g.budget_usd, g.early_max
  from app_private.ladder_groups() g
  where g.mode = 'budget'
    and g.id = case when p_info->>'rule_override' = 'budget'
                         and not exists (select 1 from app_private.ladder_groups() o where o.id = p_info->>'group' and o.mode = 'budget')
                    then 'g2' else p_info->>'group' end;
$function$;

revoke all on function app_private.growth_budget(jsonb) from public, anon, authenticated;

-- ── 2. the ceiling ──────────────────────────────────────────────────────────────────────────────────────
-- The function as it was before this migration (20261128030000_ladder_input_guard.sql), word for word.
-- Kept for borrowers who joined before 2026-09-01: limit_ceiling answers them with exactly this.
create or replace function app_private.limit_ceiling_legacy(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;

revoke all on function app_private.limit_ceiling_legacy(uuid) from public, anon, authenticated;

-- The ceiling the rules BEFORE the five groups give a borrower who is not a legacy joiner: 35, 60 or 140
-- (or the team's number). Used for two things only: the growth rule of loans funded before ladder5_from
-- ("old_rule"), and the floor under the ceiling of borrowers who already had a funded loan then.
-- It is a floor, so nothing that happens after the switch may push it UP:
--   * a document created on or after ladder5_from can lower it but not raise it (the lower of "with every
--     document" and "with the documents from before the switch" is taken);
--   * the new low answers (under_10k, 10_15k) read like the old low answer (under_200): $35, not $60.
create or replace function app_private.limit_ceiling_prior(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  ok as (
    select php, dated, created_at from docs where php > 0 and dated >= current_date - 90
  ),
  doc_all as (
    select php from ok order by dated desc, created_at desc limit 1
  ),
  doc_before as (
    select php from ok where created_at < app_private.ladder5_from() order by dated desc, created_at desc limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  ),
  said as (
    select case when (select income_type from me) = 'none'
                  or (select monthly_income from me) in ('under_200', 'under_10k', '10_15k') then 35 else 60 end as ceiling
  ),
  tier as (
    select
      coalesce((select case when php >= 23000 then 140 when php >= 12000 then 60 else 35 end from doc_all), (select ceiling from said)) as with_all,
      coalesce((select case when php >= 23000 then 140 when php >= 12000 then 60 else 35 end from doc_before), (select ceiling from said)) as with_before
  )
  -- The team's number is NOT used here (fix round 2026-11-29): this function only picks the rule of loans
  -- funded before the switch, and a team cap must not change which rule that was.
  select (select least(with_all, with_before)::numeric from tier);
$function$;

revoke all on function app_private.limit_ceiling_prior(uuid) from public, anon, authenticated;

-- The borrower's group, start and ceiling.
--   {"ceiling": 35, "group": "g2", "start": 15, "source": "sign_up", "old_rule": "spin", "answered": true}
-- source: 'team' | 'income_proof' | 'ai_evidence' | 'sign_up'.
-- old_rule: 'spin' | 'step', the growth rule for a loan funded BEFORE ladder5_from (the first spin ladder:
--   prior ceiling $35 and joined from October 2026). Loans funded later go by the group.
-- grandfathered (+ group_top): the ceiling is above the group's top because of the floor described above.
-- Legacy joiners (before 2026-09-01): limit_ceiling_legacy's answer plus "group": null. Nothing else.
create or replace function app_private.limit_ceiling(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_joined timestamptz;
  v_income text;
  v_type text;
  v_team_ceiling numeric;
  v_team_group text;
  v_has_team boolean := false;
  v_doc_php numeric;
  v_doc_dated date;
  v_ai jsonb;
  v_ai_php numeric;
  v_ai_group text;
  v_said text;
  v_group text;
  v_top numeric;
  v_start numeric;
  v_ceiling numeric;
  v_prior numeric;
  v_floor numeric;
  v_out jsonb;
begin
  select u.cs, u.created_at, u.monthly_income, u.income_type into v_cs, v_joined, v_income, v_type
  from public.users u where u.id = p_user;

  if v_joined is not null and v_joined < app_private.ladder_legacy_before() then
    return app_private.limit_ceiling_legacy(p_user) || jsonb_build_object('group', null);
  end if;

  -- 4. What they said at sign-up. New answers name their group; the old answers keep what they gave before
  --    (under_200 or no income: top $35 = g2; anything else, or no answer: top $60 = g4). Saying "25k+"
  --    alone never reaches g5. "No income" never sits above g2, whatever amount was picked.
  v_said := case v_income
    when 'under_10k' then 'g1'
    when '10_15k' then 'g2'
    when 'under_200' then 'g2'
    when '15_20k' then 'g3'
    else 'g4'
  end;
  if v_type = 'none' and v_said in ('g3', 'g4') then
    v_said := 'g2';
  end if;

  -- 1. The team's number.
  select c.ceiling_usd, c.group_id, true into v_team_ceiling, v_team_group, v_has_team
  from public.borrower_limit_ceilings c where c.user_id = p_user;
  v_has_team := coalesce(v_has_team, false);

  begin
    -- 2. A team-approved income document from the last 90 days (the latest one).
    select x.php, x.dated into v_doc_php, v_doc_dated
    from (
      select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
        least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
        d.created_at
      from public.income_documents d
      where d.user_id = p_user and d.decision = 'approved'
    ) x
    where x.php > 0 and x.dated >= current_date - 90
    order by x.dated desc, x.created_at desc
    limit 1;

    if v_doc_php is not null then
      v_group := app_private.ladder_group_for_php(v_doc_php);
      v_out := jsonb_build_object('source', 'income_proof', 'monthly_php', v_doc_php, 'proof_until', v_doc_dated + 90);
    else
      -- 3. A payslip the AI read. At most g4, and only when that is not below what they said.
      v_ai := app_private.limit_ai_evidence(p_user);
      v_ai_php := app_private.safe_num(v_ai->>'monthly_php');
      if v_ai_php is not null and v_ai_php > 0 then
        v_ai_group := app_private.ladder_group_for_php(v_ai_php);
        if v_ai_group = 'g5' then
          v_ai_group := 'g4';
        end if;
      end if;
      if v_ai_group is not null and v_ai_group >= v_said then
        v_group := v_ai_group;
        v_out := jsonb_build_object(
          'source', 'ai_evidence',
          'monthly_php', v_ai_php,
          'evidence', v_ai->>'evidence',
          'proof_until', (v_ai->>'dated')::date + 90,
          'base_ceiling', (select g.top_usd from app_private.ladder_groups() g where g.id = v_said))
          || case when app_private.ladder_group_for_php(v_ai_php) = 'g5' then jsonb_build_object('review_for', 'g5') else '{}'::jsonb end;
      else
        v_group := v_said;
        v_out := jsonb_build_object('source', 'sign_up', 'answered', v_income is not null);
      end if;
    end if;
    select g.top_usd into v_ceiling from app_private.ladder_groups() g where g.id = v_group;
    v_out := v_out || jsonb_build_object('ceiling', v_ceiling);
  end;

  -- 1. The team's number wins over all of that. It replaces the CEILING; the borrower stays in the group
  --    their income put them in (and keeps that group's rule) unless the team named a group explicitly.
  if v_has_team then
    v_ceiling := floor(v_team_ceiling);
    v_group := coalesce(v_team_group, v_group);
    v_out := jsonb_build_object('ceiling', v_ceiling, 'source', 'team');
  end if;

  select g.top_usd, g.start_usd into v_top, v_start from app_private.ladder_groups() g where g.id = v_group;

  v_prior := app_private.limit_ceiling_prior(p_user);
  v_out := v_out || jsonb_build_object(
    'group', v_group,
    'start', v_start,
    'old_rule', case when v_prior <= 35 and v_joined >= timestamptz '2026-10-01 00:00:00+07' then 'spin' else 'step' end);

  -- Nobody's limit is cut, and nobody above their group's top grows (spec section 1: "keeps their limit
  -- and stops growing"). A borrower who had a real funded loan before the switch (not refunded, not a test)
  -- and whose limit is already above the group's top gets a ceiling equal to the limit they have: no
  -- further raise until their group moves up. The old tops (35 / 60 / 140) are NOT kept. The team's number
  -- is taken as it is.
  if not v_has_team and v_cs is not null and exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.funded_at is not null and l.funded_at < app_private.ladder5_from()
      and l.refunded_at is null and not coalesce(l.is_test, false)
  ) then
    v_floor := floor(app_private.effective_limit(v_cs));
    if v_floor > v_ceiling then
      v_out := v_out || jsonb_build_object('ceiling', v_floor, 'grandfathered', true, 'group_top', v_top);
    end if;
  end if;

  -- The growth rule may be switched to the lower bracket's for a while (pace level 2+, or a team pin):
  -- group, top and limit stay as they are; only how the limit grows changes (app_private.growth_budget).
  if app_private.growth_rule_override(p_user) = 'budget' then
    v_out := v_out || jsonb_build_object('rule_override', 'budget');
  end if;

  return v_out;
end;
$function$;

-- (limit_ceiling keeps the grants it had; app_private is not reachable by anon or authenticated.)

-- Raises the OLD code made (it wrote users.cs with no marker), inferred from what exists: take the earliest
-- loan repaid inside the window that the old code handled (repaid before "functions deployed at", limit at
-- repayment saved, no marker and no Limit Spin row of its own). Everything the limit has grown since that
-- repayment, minus every raise that IS recorded since then (spins opened, +$10 step markers, game wins and
-- admin steps), is counted as used. It may count too much (a referral boost in that time counts as a raise
-- too); it never counts too little while such a loan is inside the window.
create or replace function app_private.unmarked_raises(p_user uuid, p_now timestamptz)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select greatest(
      app_private.effective_limit(u.cs) - f.at_repay
      - coalesce((select sum(s.to_limit - s.from_limit) from public.limit_boost_spins s
                  where s.user_id = p_user and s.applied_at >= f.repaid_at and s.to_limit > s.from_limit), 0)
      - coalesce((select sum(p.to_limit - p.from_limit) from public.loan_progressions p
                  where p.user_id = p_user and p.kind = 'step' and p.created_at >= f.repaid_at and p.to_limit > p.from_limit), 0)
      - coalesce((select sum(e.amount) from public.limit_budget_extras e
                  where e.user_id = p_user and e.kind in ('game', 'admin') and e.created_at >= f.repaid_at), 0),
      0)
    from public.users u
    cross join lateral (
      select l.repaid_at, l.credit_limit_at_repayment as at_repay
      from public.loans l
      where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
        and l.credit_limit_at_repayment is not null
        and l.repaid_at >= p_now - interval '30 days' and l.repaid_at <= p_now
        and l.repaid_at < coalesce((select d.functions_deployed_at from public.ladder_deploy_state d), 'infinity'::timestamptz)
        and not exists (select 1 from public.loan_progressions p where p.loan_id = l.id)
        and not exists (select 1 from public.limit_boost_spins s where s.loan_id = l.id)
      order by l.repaid_at
      limit 1
    ) f
    where u.id = p_user), 0);
$function$;

revoke all on function app_private.unmarked_raises(uuid, timestamptz) from public, anon, authenticated;

-- "Used this month": what the monthly budget has already given this borrower. EVERY raise counts, whatever
-- rule or group it was earned under (a step taken in a +$10 group still counts if the borrower is in a
-- budget group inside the same 30 days):
--   Limit Spin rows opened in the window        -> the raise each really gave;
--   Limit Spin rows still waiting (p_with_waiting) -> what each may give (drawn + bonus);
--   +$10 steps (loan_progressions kind 'step')  -> the raise, by when it was written;
--   game wins, quest bumps and admin steps (limit_budget_extras) -> their amount;
--   raises the old code made with no marker (app_private.unmarked_raises) -> inferred, never under-counted.
-- The window is the last 30 days, CLOSED on both ends: a raise exactly 30 days old still counts.
-- p_except: a spin row to leave out (the one being opened).
-- This is the ONLY definition; later migrations add rows to limit_budget_extras, never a second function.
create or replace function app_private.spin_budget_used(p_user uuid, p_now timestamptz, p_except uuid, p_with_waiting boolean)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select
    coalesce((
      select sum(case
          when s.applied_at is null then s.drawn + coalesce(s.bonus, 0)
          else greatest(s.to_limit - s.from_limit, 0)
        end)
      from public.limit_boost_spins s
      where s.user_id = p_user
        and s.id is distinct from p_except
        and ((s.applied_at is null and p_with_waiting) or s.applied_at >= p_now - interval '30 days')), 0)
    + coalesce((
      select sum(greatest(p.to_limit - p.from_limit, 0))
      from public.loan_progressions p
      where p.user_id = p_user and p.kind = 'step' and p.created_at >= p_now - interval '30 days'), 0)
    + coalesce((
      select sum(e.amount)
      from public.limit_budget_extras e
      where e.user_id = p_user and e.created_at >= p_now - interval '30 days'), 0)
    + app_private.unmarked_raises(p_user, p_now);
$function$;

-- When the month's budget next has room again: 30 days after the oldest raise still inside the window.
-- Null when nothing is inside it. (For the countdown card only; the rules use spin_budget_used.)
create or replace function app_private.budget_frees_at(p_user uuid, p_now timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select min(x.at) + interval '30 days' + interval '1 second'
  from (
    select s.applied_at as at from public.limit_boost_spins s
    where s.user_id = p_user and s.applied_at >= p_now - interval '30 days' and s.to_limit > s.from_limit
    union all
    select p.created_at from public.loan_progressions p
    where p.user_id = p_user and p.kind = 'step' and p.created_at >= p_now - interval '30 days' and p.to_limit > p.from_limit
    union all
    select e.created_at from public.limit_budget_extras e
    where e.user_id = p_user and e.created_at >= p_now - interval '30 days'
  ) x;
$function$;

revoke all on function app_private.budget_frees_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.spin_budget_used(uuid, timestamptz, uuid, boolean) from public, anon, authenticated;

-- ── 4. what the borrower's app sees ─────────────────────────────────────────────────────────────────────
-- Their own rule and nothing else: no peso figure, no group, no review, nothing that hints other rules exist.
--   mode: 'budget' (pay any time; the limit grows by at most `budget` a month) | 'step' (2nd half, +$10)
--   prior: 'spin' | 'step', for a loan funded before ladder5_from only
--   source: 'team' | 'income_proof' | 'sign_up' (an AI-read payslip shows as 'sign_up', answered)
create or replace function app_private.borrower_ceiling_view(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v jsonb := app_private.limit_ceiling(p_user);
  v_source text := v->>'source';
  v_budget numeric;
  v_out jsonb;
begin
  if v is null or app_private.safe_num(v->>'ceiling') is null then
    return null;
  end if;
  select g.budget_usd into v_budget from app_private.growth_budget(v) g;
  v_out := jsonb_build_object(
    'ceiling', floor(app_private.safe_num(v->>'ceiling')),
    'mode', case when v_budget is not null then 'budget' else 'step' end,
    'prior', coalesce(v->>'old_rule', 'step'),
    'source', case when v_source in ('team', 'income_proof') then v_source else 'sign_up' end,
    'answered', case when v_source = 'sign_up' then coalesce((v->>'answered')::boolean, false) else true end);
  if v_source = 'income_proof'
     or (v_source = 'ai_evidence' and app_private.safe_num(v->>'base_ceiling') < app_private.safe_num(v->>'ceiling')) then
    v_out := v_out || jsonb_build_object('proof_until', v->'proof_until');
  end if;
  if v_budget is not null then
    v_out := v_out || jsonb_build_object(
      'budget', v_budget,
      'budget_left', greatest(v_budget - app_private.spin_budget_used(p_user, now(), null, true), 0));
  end if;
  return v_out;
end;
$function$;

revoke all on function app_private.borrower_ceiling_view(uuid) from public, anon, authenticated;

create or replace function public.my_limit_ceiling()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null else app_private.borrower_ceiling_view(auth.uid()) end;
$function$;

revoke all on function public.my_limit_ceiling() from public, anon;
grant execute on function public.my_limit_ceiling() to authenticated;

-- ── 5. admin: see and set a borrower's ladder ───────────────────────────────────────────────────────────
create or replace function public.admin_limit_ceiling(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_team public.borrower_limit_ceilings%rowtype;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select * into v_team from public.borrower_limit_ceilings where user_id = p_user;
  return app_private.limit_ceiling(p_user)
    || jsonb_build_object('team_ceiling', v_team.ceiling_usd, 'team_note', v_team.note, 'team_set_at', v_team.set_at,
         'team_group', v_team.group_id);
end;
$function$;

-- p_ceiling null = clear the team's number (back to proof / sign-up). Whole dollars, $10 to $80.
-- p_group: the group the team wants (g1..g5); null = worked out from the number.
-- The 3-argument version is dropped first, or a call with 3 arguments would match two functions.
drop function if exists public.admin_set_limit_ceiling(uuid, numeric, text);
create or replace function public.admin_set_limit_ceiling(p_user uuid, p_ceiling numeric, p_note text default null, p_group text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_ceiling is null then
    delete from public.borrower_limit_ceilings where user_id = p_user;
  else
    if p_ceiling <> floor(p_ceiling) or p_ceiling < 10 or p_ceiling > 80 then
      raise exception 'Ceiling must be a whole number of dollars from 10 to 80' using errcode = '22023';
    end if;
    if p_group is not null and p_group not in ('g1', 'g2', 'g3', 'g4', 'g5') then
      raise exception 'Group must be g1, g2, g3, g4 or g5' using errcode = '22023';
    end if;
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id, note, set_by, set_at)
    values (p_user, p_ceiling, p_group, nullif(trim(p_note), ''), auth.uid(), now())
    on conflict (user_id) do update
      set ceiling_usd = excluded.ceiling_usd, group_id = excluded.group_id, note = excluded.note,
          set_by = excluded.set_by, set_at = excluded.set_at;
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'limit_ceiling_set', 'borrower_limit_ceilings', p_user,
    jsonb_build_object('ceiling', p_ceiling, 'group', p_group, 'note', nullif(trim(p_note), '')));
  return public.admin_limit_ceiling(p_user);
end;
$function$;

revoke all on function public.admin_limit_ceiling(uuid) from public, anon;
revoke all on function public.admin_set_limit_ceiling(uuid, numeric, text, text) from public, anon;
grant execute on function public.admin_limit_ceiling(uuid) to authenticated;
grant execute on function public.admin_set_limit_ceiling(uuid, numeric, text, text) to authenticated;

-- Admin: borrowers whose AI-read payslip points to a higher group than they have, for a "confirm with one
-- tap" list. One row each, ready ones first, then highest income first:
--   user_id, limit, ceiling, group, source, monthly_php, evidence, evidence_date, suggested_group,
--   suggested_ceiling, repaid_loans, ready, needs_human_look
-- suggested_group is the group the payslip's amount belongs to (g5 at P25,000+). A row appears when that
-- group's top is above their current ceiling: an AI-read g4 waiting for g5, or a team number / approved
-- document below what the payslip shows.
-- ready: a g5 review is only ready once they have fully repaid at least one loan (a refunded loan does not
--   count). Until then the row is still returned, with ready = false, so the admin can show it as "not yet".
-- needs_human_look: the payslip shows more than P100,000 a month, far outside what we normally see.
-- Members who joined before 2026-09-01 are left alone (George, 2026-11-28) and never listed.
create or replace function public.admin_ceiling_review_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_rows jsonb;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  with cand as (
    select p.user_id from public.pre_screenings p
    where p.user_id is not null and p.graded_at >= now() - interval '95 days'
    union
    select d.user_id from public.income_documents d
    where d.decision is null and d.created_at >= now() - interval '95 days'
  ),
  seen as (
    select u.id, u.cs, app_private.limit_ai_evidence(u.id) as e, app_private.limit_ceiling(u.id) as c
    from cand
    join public.users u on u.id = cand.user_id
    where u.created_at >= app_private.ladder_legacy_before()
  ),
  picked as (
    select s.id, s.cs, s.c, s.e,
      (s.e->>'monthly_php')::numeric as php,
      app_private.ladder_group_for_php((s.e->>'monthly_php')::numeric) as suggested,
      (select count(*) from public.loans l
        where l.borrower_user_id = s.id and l.funded_at is not null and l.refunded_at is null
          and (l.repayment_status = 'Paid'
               or (coalesce(l.total_repayment_amount, 0) > 0 and coalesce(l.repaid_amount, 0) >= l.total_repayment_amount))) as repaid
    from seen s
    where s.e is not null and (s.e->>'monthly_php')::numeric > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', p.id,
      'limit', p.cs,
      'ceiling', (p.c->>'ceiling')::numeric,
      'group', p.c->>'group',
      'source', p.c->>'source',
      'monthly_php', p.php,
      'evidence', p.e->>'evidence',
      'evidence_date', p.e->>'dated',
      'suggested_group', p.suggested,
      'suggested_ceiling', g.top_usd,
      'repaid_loans', p.repaid,
      'ready', (p.suggested <> 'g5' or p.repaid >= 1),
      'needs_human_look', p.php > 100000)
      order by (p.suggested <> 'g5' or p.repaid >= 1) desc, p.php desc, p.id), '[]'::jsonb)
  into v_rows
  from picked p
  join app_private.ladder_groups() g on g.id = p.suggested
  where g.top_usd > (p.c->>'ceiling')::numeric;
  return v_rows;
end;
$function$;

revoke all on function public.admin_ceiling_review_list() from public, anon;
grant execute on function public.admin_ceiling_review_list() to authenticated;

-- ── 6. the income answer can only move down from the app ────────────────────────────────────────────────
-- Runs inside the borrower's own update, as the borrower: it must not call anything in app_private (they
-- cannot, and every profile save would fail). So the order of the answers is written out here, by the
-- group each one leads to (same as limit_ceiling): 1 under_10k · 2 under_200, 10_15k · 3 15_20k ·
-- 4 everything else, including no answer. Answering for the first time is free; after that the answer may
-- stay in its group or move to a lower one. A blocked change is quietly kept as it was, so the bio form
-- still saves everything else. income_type 'none' still cannot be undone from the app.
create or replace function app_private.guard_ladder_inputs()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_old integer;
  v_new integer;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  new.created_at := old.created_at;
  if old.monthly_income is not null and new.monthly_income is distinct from old.monthly_income then
    v_old := case old.monthly_income when 'under_10k' then 1 when 'under_200' then 2 when '10_15k' then 2 when '15_20k' then 3 else 4 end;
    v_new := case new.monthly_income when 'under_10k' then 1 when 'under_200' then 2 when '10_15k' then 2 when '15_20k' then 3 else 4 end;
    if v_new > v_old then
      new.monthly_income := old.monthly_income;
    end if;
  end if;
  if old.income_type = 'none' and new.income_type is distinct from 'none' then
    new.income_type := old.income_type;
  end if;
  return new;
end;
$function$;

-- ── 11. the $10 start ───────────────────────────────────────────────────────────────────────────────────
-- Sets the limit to $10 for a borrower in g1 who has never had a funded loan and still has the default
-- limit (none, or $15). Anyone else is left alone. True when it changed something. Nothing calls this yet:
-- the income questions will, when they place a new borrower.
create or replace function app_private.apply_group_start(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  select u.cs into v_cs from public.users u where u.id = p_user for update;
  if not found or (v_cs is not null and v_cs <> 15) then
    return false;
  end if;
  if (app_private.limit_ceiling(p_user)->>'group') is distinct from 'g1' then
    return false;
  end if;
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null) then
    return false;
  end if;
  update public.users set cs = 10 where id = p_user;
  return true;
end;
$function$;

revoke all on function app_private.apply_group_start(uuid) from public, anon, authenticated;

-- ── 10a. the limit when the loan was requested: the floor is $10 ────────────────────────────────────────
-- Same trigger as in the hardening file; only the function body changes. Self-contained on purpose (it
-- runs inside the borrower's own insert): none saved = $15, never under $10.
create or replace function app_private.set_loan_limit_when_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cs numeric;
begin
  if tg_op = 'INSERT' then
    select u.cs into v_cs from public.users u where u.id = new.borrower_user_id;
    new.limit_when_requested := case when v_cs is null or v_cs <= 0 then 15 else greatest(v_cs, 10) end;
  else
    new.limit_when_requested := old.limit_when_requested;
  end if;
  return new;
end;
$function$;

revoke all on function app_private.set_loan_limit_when_requested() from public, anon, authenticated;

-- ── 7. the growth step, atomically ──────────────────────────────────────────────────────────────────────
-- The edge function (service role) proposes that a repaid loan earns growth; this function checks it
-- against the database's own picture, under the borrower's row lock, and writes everything in one
-- transaction, at most once per loan (public.loan_progressions).
--   p_kind  'step'  raise to p_step_to (the next step), never past the ceiling. A step is at most +$10;
--                   only borrowers who joined before 2026-09-01 (legacy) may take an old-ladder step (+$20)
--           'spin'  the first spin rules, only for a loan funded before ladder5_from: p_drawn (+$1 Shark
--                   bonus on top), never past the ceiling
--           'early' | 'full'  the monthly budget. The caller's choice between the two is IGNORED: the
--                   database decides from the loan itself (repaid_at against app_private.loan_reward_from_at):
--                   before the second half = 'early' (p_drawn, at most the group's early_max; 1 when none is
--                   given), in the second half = 'full' (everything left of the month). The answer says which.
--   p_expected_cs  the limit the decision was made on. If it moved, nothing is written ('changed').
-- The database checks for itself that the loan is Paid, not refunded, was a full-limit loan (against
-- loans.limit_when_requested) and was repaid after the new edge functions took over
-- (public.ladder_deploy_state) or has a recorded hold (public.loan_growth_holds).
-- The budget (g1 $2, g2 $5 per rolling 30 days, app_private.spin_budget_used) applies to EVERY raise written
-- from ladder5_from to a borrower in a budget group: a +$10 step or a first-rules spin earned on a loan
-- funded before the switch is cut to what is left of the month. The Shark bonus counts INSIDE it.
-- Answers {status}:
--   applied | waiting   written (the limit raised now / a spin saved to open later)
--   already             this loan grew before: the saved numbers, nothing written
--   none                nothing to add (at the ceiling, or the month's budget is used up); recorded
--   changed             the limit moved, or (reason 'rule') the kind does not fit the database's rule
--   paused              growth is paused for this borrower; a hold is recorded
--   not_approved        a step for a borrower who is not approved; a hold is recorded (a spin is saved waiting)
--   skip                nothing written. reason: loan (no such loan, refunded, no borrower) | borrower |
--                       not_paid | before_deploy | no_funding_time | not_full_limit | no_ceiling
create or replace function app_private.apply_loan_progression_core_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_backfilled timestamptz;
  v_hook jsonb;
  l public.loans%rowtype;
  v_user uuid;
  v_funded timestamptz;
  v_raw numeric;
  v_cs numeric;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_legacy boolean;
  v_verified boolean;
  v_counts_from timestamptz;
  v_first_hold boolean;
  v_done record;
  v_spin record;
  v_deployed timestamptz;
  v_at_request numeric;
  v_since numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_group text;
  v_rule text;
  v_kind text := p_kind;
  v_budget numeric;
  v_early_max numeric;
  v_left numeric;
  v_room numeric;
  v_cap numeric;
  v_drawn numeric;
  v_bonus numeric := 0;
  v_to numeric;
  v_open timestamptz;
  v_wait boolean := false;
begin
  if p_kind is null or p_kind not in ('step', 'spin', 'early', 'full') then
    raise exception 'p_kind must be step, spin, early or full' using errcode = '22023';
  end if;
  if p_kind = 'step' and p_step_to is null then
    raise exception 'p_step_to is required for a step' using errcode = '22023';
  end if;
  if p_kind = 'spin' and (p_drawn is null or floor(p_drawn) < 1) then
    raise exception 'p_drawn is required for a spin' using errcode = '22023';
  end if;
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;

  select * into l from public.loans x where x.id = p_loan;
  if not found or l.borrower_user_id is null or l.refunded_at is not null then
    return jsonb_build_object('status', 'skip', 'reason', 'loan');
  end if;
  v_user := l.borrower_user_id;
  v_funded := l.funded_at;

  select u.cs, coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at,
         (u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE')
  into v_raw, v_paused, v_status, v_joined, v_verified
  from public.users u where u.id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'skip', 'reason', 'borrower');
  end if;
  -- The limit as stored (none = 15) is what the caller's expectation is compared with; every sum below
  -- starts from the limit as the rules read it (never under 10).
  v_raw := coalesce(v_raw, 15);
  v_cs := app_private.effective_limit(v_raw);
  v_legacy := v_joined is not null and v_joined < app_private.ladder_legacy_before();

  -- Already grew on this loan (or a spin saved before loan_progressions existed): the saved numbers. For a
  -- spin, its row's numbers win (the unlock job rewrites them when it opens or closes the spin).
  select s.from_limit, s.to_limit, s.unlocks_at, s.applied_at into v_spin
  from public.limit_boost_spins s where s.loan_id = p_loan;
  select p.kind, p.from_limit, p.to_limit into v_done
  from public.loan_progressions p where p.loan_id = p_loan;
  if v_done.kind is not null or v_spin.to_limit is not null then
    return jsonb_build_object(
      'status', 'already',
      'kind', coalesce(v_done.kind, 'spin'),
      'from_limit', coalesce(v_spin.from_limit, v_done.from_limit),
      'to_limit', coalesce(v_spin.to_limit, v_done.to_limit),
      'unlocks_at', v_spin.unlocks_at,
      'applied_at', v_spin.applied_at,
      'spin', coalesce(v_done.kind, 'spin') = 'spin');
  end if;

  -- The loan itself, as the database has it: fully paid, with a repayment time.
  if l.repayment_status::text is distinct from 'Paid' or l.repaid_at is null then
    return jsonb_build_object('status', 'skip', 'reason', 'not_paid');
  end if;

  -- The deploy window. A loan repaid before the new edge functions took over was handled by the old code,
  -- which raised limits with no marker: growing it again here would raise the limit twice. Refused, unless
  -- the team recorded a hold for this loan (public.admin_allow_loan_growth, after checking it by hand).
  select d.functions_deployed_at, d.backfill_done_at into v_deployed, v_backfilled from public.ladder_deploy_state d;
  -- "Functions deployed at" is set ONLY by a person (app_private.ladder_mark_functions_deployed, DEPLOY_NOTES).
  -- Until then old and new edge functions may both be running, so NOTHING is raised here: the loan gets a
  -- recorded hold (the re-run tool releases it once the time is set) and the caller is told whether this
  -- is the first such hold, so the team is alerted once, not once per repayment.
  if v_deployed is null then
    -- "first" is claimed atomically (one row, one winner): exactly one repayment carries the team alert.
    update public.ladder_deploy_state set not_deployed_alerted_at = p_now where not_deployed_alerted_at is null
    returning true into v_first_hold;
    v_first_hold := coalesce(v_first_hold, false);
    insert into public.loan_growth_holds (loan_id, user_id, reason, created_at, updated_at)
    values (p_loan, v_user, 'not_deployed', p_now, p_now)
    on conflict (loan_id) do nothing;
    return jsonb_build_object('status', 'skip', 'reason', 'not_deployed', 'first', v_first_hold);
  end if;
  -- The deploy order, enforced: no loan repaid before "functions deployed at" is released (hold or not)
  -- until the backfill has marked what the old code already raised (DEPLOY_NOTES step 6).
  if l.repaid_at < v_deployed and v_backfilled is null then
    return jsonb_build_object('status', 'skip', 'reason', 'backfill_pending');
  end if;
  if l.repaid_at < v_deployed
     and not exists (select 1 from public.loan_growth_holds h where h.loan_id = p_loan) then
    return jsonb_build_object('status', 'skip', 'reason', 'before_deploy', 'deployed_at', v_deployed);
  end if;

  -- Verified, as the edge function requires it (World ID or Didit): nobody else grows a limit.
  if not coalesce(v_verified, false) then
    return jsonb_build_object('status', 'none', 'reason', 'not_verified');
  end if;

  if v_funded is null then
    return jsonb_build_object('status', 'skip', 'reason', 'no_funding_time');
  end if;

  -- A full-limit loan: asked for at least the limit they had when they asked (saved on the loan by trigger).
  -- Older loans have none saved: today's limit minus every Limit Spin raise opened since funding (the same
  -- sum as limitWhenFunded in creditProgression.ts).
  v_at_request := l.limit_when_requested;
  if v_at_request is null or v_at_request <= 0 then
    select coalesce(sum(s.to_limit - s.from_limit), 0) into v_since
    from public.limit_boost_spins s
    where s.user_id = v_user and s.applied_at > v_funded and s.to_limit > s.from_limit;
    v_at_request := greatest(v_cs - v_since, 10);
  end if;
  if coalesce(l.loan_amount, 0) < least(v_cs, app_private.effective_limit(v_at_request)) then
    return jsonb_build_object('status', 'skip', 'reason', 'not_full_limit');
  end if;

  -- Growth paused (the refund flow sets it): nothing is written on the loan, so it can still grow once the
  -- team unpauses and re-runs it. The hold is recorded.
  if v_paused then
    insert into public.loan_growth_holds (loan_id, user_id, reason, created_at, updated_at)
    values (p_loan, v_user, 'paused', p_now, p_now)
    on conflict (loan_id) do update set reason = excluded.reason, updated_at = excluded.updated_at, resolved_at = null;
    return jsonb_build_object('status', 'paused', 'cs', v_cs);
  end if;

  -- The database's own ceiling and group, read now.
  v_info := app_private.limit_ceiling(v_user);
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  if v_ceiling is null or v_ceiling <= 0 then
    return jsonb_build_object('status', 'skip', 'reason', 'no_ceiling');
  end if;
  v_group := v_info->>'group';
  select g.budget_usd, g.early_max into v_budget, v_early_max from app_private.growth_budget(v_info) g;

  -- The rule this loan goes by: before the switch, the rule it was funded under; after, the group's.
  if v_funded < app_private.ladder5_from() then
    v_rule := case when coalesce(v_info->>'old_rule', 'step') = 'spin' and v_funded >= timestamptz '2026-11-28 00:00:00+07'
                   then 'spin' else 'step' end;
  elsif v_budget is not null then
    v_rule := 'budget';
  else
    v_rule := 'step';
  end if;

  -- Not an approved borrower right now: a step is not applied; a spin is saved waiting (below) and the
  -- unlock job opens it only once they are approved again.
  if v_status is distinct from 'approved' and v_rule = 'step' then
    insert into public.loan_growth_holds (loan_id, user_id, reason, detail, created_at, updated_at)
    values (p_loan, v_user, 'not_approved', v_status, p_now, p_now)
    on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = excluded.updated_at, resolved_at = null;
    return jsonb_build_object('status', 'not_approved', 'access', v_status, 'cs', v_cs);
  end if;

  if v_raw is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_raw);
  end if;

  -- The pace engine first (20261129150000): a loan asked for at a paced limit below the stored limit does
  -- not raise the STORED limit; the engine gives its own catch-up instead and says what it did.
  v_hook := app_private.pace_growth_hook(v_user, p_loan, p_now);
  if v_hook is not null then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_cs, v_cs, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'pace') || v_hook;
  end if;

  if (case when p_kind in ('early', 'full') then 'budget' else p_kind end) <> v_rule then
    return jsonb_build_object('status', 'changed', 'reason', 'rule', 'rule', v_rule, 'cs', v_raw);
  end if;

  -- From the switch, the monthly budget covers every raise written to a borrower in a budget group,
  -- whatever rule the loan was funded under. What is left of it (waiting spins count as used):
  if v_budget is not null and (v_rule = 'budget' or p_now >= app_private.ladder5_from()) then
    v_left := floor(v_budget - app_private.spin_budget_used(v_user, p_now, null, true));
  end if;
  v_room := least(v_ceiling, 135) - v_cs;

  if p_kind = 'step' then
    -- The database decides the timing of a step too (the same rule as countsFromAt in creditAndPoints.ts and
    -- my_limit_notice): a loan funded before 2026-11-27 counts from 48 hours after funding; later ones from
    -- the start of their second half. A caller that sends 'step' for an earlier repayment gets 'none':
    -- nothing is raised and nothing is written.
    v_counts_from := case
      when v_funded >= timestamptz '2026-11-27 00:00:00+07' then coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours')
      else v_funded + interval '48 hours' end;
    if l.repaid_at < v_counts_from then
      return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', v_counts_from);
    end if;
    -- A step is +$10 at most. Only a legacy borrower (joined before 2026-09-01) keeps the old ladder's
    -- bigger step ($20 -> $40). Anything larger is a caller's mistake, not a rule: refused loudly.
    if p_step_to > v_cs + (case when v_legacy then 20 else 10 end) then
      raise exception 'step from % to % is larger than this borrower''s ladder allows', v_cs, p_step_to using errcode = '22023';
    end if;
    v_to := greatest(v_cs, least(floor(p_step_to), v_ceiling, 135));
    if v_left is not null then
      v_to := least(v_to, v_cs + greatest(v_left, 0));
    end if;
    if v_to <= v_cs then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_cs, v_cs, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', case when v_room > 0 and v_left is not null and v_left <= 0 then 'budget' else 'ceiling' end);
    end if;
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'step', v_cs, v_to, p_now);
    update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
    update public.users set cs = v_to where id = v_user;
    return jsonb_build_object('status', 'applied', 'spin', false, 'from_limit', v_cs, 'to_limit', v_to);
  end if;

  if p_kind = 'spin' then
    -- The first spin rules (a loan funded before the switch): +$2 to +$5, the Shark bonus on top.
    v_kind := 'spin';
    v_drawn := least(floor(p_drawn), 5);
    if exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = v_user) then
      v_bonus := 1;
    end if;
    if v_room <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_cs, v_cs, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'ceiling');
    end if;
    v_cap := least(v_drawn + v_bonus, v_room);
    if v_left is not null then
      if v_left <= 0 then
        -- The month is used up: the spin is kept, waiting for the month to have room (the unlock job opens
        -- it then, cut to what is left).
        v_wait := true;
      else
        v_cap := least(v_cap, v_left);
      end if;
    end if;
    v_to := v_cs + v_cap;
  else
    -- The monthly budget. The database decides which of the two it is, from the loan.
    v_kind := case when l.repaid_at >= app_private.loan_reward_from_at(l) then 'full' else 'early' end;
    v_cap := floor(least(v_left, v_room));
    if v_cap is null or v_cap <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_cs, v_cs, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', case when v_left <= 0 then 'budget' else 'ceiling' end, 'kind', v_kind);
    end if;
    v_drawn := least(case when v_kind = 'full' then v_budget
                          else least(greatest(floor(coalesce(p_drawn, 1)), 1), v_early_max) end, v_cap);
    -- The Shark bonus counts inside the budget: used only when there is still $1 of budget and room for it.
    if v_drawn < v_cap and exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = v_user) then
      v_bonus := 1;
    end if;
    v_to := v_cs + v_drawn + v_bonus;
  end if;

  -- A spin row (any of the three spin kinds). It opens 72 hours after funding and 72 hours after their last
  -- spin (next_spin_open_at); a borrower who is not approved right now always waits.
  v_open := coalesce(app_private.next_spin_open_at(v_user, v_funded, p_loan), p_now);
  update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
  if v_wait or v_status is distinct from 'approved' or v_open > p_now then
    insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
    values (v_user, p_loan, v_drawn, v_bonus, v_cs, v_to, v_open, null, true, v_kind);
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'spin', v_cs, v_to, p_now);
    if v_bonus = 1 then
      delete from public.limit_spin_bonus_bank where user_id = v_user;
    end if;
    -- A spin waiting for the month's budget: the answer names when the month next has room, not a time
    -- that has already passed (the repay screen and the team message show it).
    return jsonb_build_object('status', 'waiting', 'spin', true, 'kind', v_kind, 'from_limit', v_cs, 'to_limit', v_to,
      'unlocks_at', case when v_wait then greatest(v_open, coalesce(app_private.budget_frees_at(v_user, p_now), v_open)) else v_open end);
  end if;

  -- Opens now. The spin row first: the limit-up message (pg_net, after commit) looks for it.
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (v_user, p_loan, v_drawn, v_bonus, v_cs, v_to, p_now, p_now, false, v_kind);
  insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
  values (p_loan, v_user, 'spin', v_cs, v_to, p_now);
  if v_bonus = 1 then
    delete from public.limit_spin_bonus_bank where user_id = v_user;
  end if;
  update public.users set cs = v_to where id = v_user;
  return jsonb_build_object('status', 'applied', 'spin', true, 'kind', v_kind, 'from_limit', v_cs, 'to_limit', v_to);
end;
$function$;

revoke all on function app_private.apply_loan_progression_core_at(uuid, text, numeric, numeric, numeric, timestamptz) from public, anon, authenticated;

-- What everything calls: the step above, and then the loan's recorded hold (if any) is CLOSED whenever the
-- answer is final (applied, waiting, already, none, or a skip that will never change: refunded, not paid,
-- not a full-limit loan, no funding time, no ceiling), with the answer saved on it (result). It stays open
-- for: changed (the caller retries), paused / not_approved (the team acts, then re-runs), not_deployed,
-- backfill_pending and before_deploy.
create or replace function app_private.apply_loan_progression_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r jsonb := app_private.apply_loan_progression_core_at(p_loan, p_kind, p_expected_cs, p_step_to, p_drawn, p_now);
begin
  if r->>'status' in ('applied', 'waiting', 'already', 'none')
     or (r->>'status' = 'skip' and coalesce(r->>'reason', '') not in ('not_deployed', 'backfill_pending', 'before_deploy')) then
    update public.loan_growth_holds
    set resolved_at = coalesce(resolved_at, p_now), result = concat_ws(' / ', r->>'status', r->>'reason'), updated_at = p_now
    where loan_id = p_loan and (resolved_at is null or result is null);
  end if;
  return r;
end;
$function$;

revoke all on function app_private.apply_loan_progression_at(uuid, text, numeric, numeric, numeric, timestamptz) from public, anon, authenticated;

-- What the edge function calls. The 7-argument version from the hardening file trusted the caller's
-- ceiling and had no budget: it is dropped so that nothing can still call it.
-- It never sets "functions deployed at" itself (fix round 2: a first call stamping it while old functions
-- were still running let a loan grow twice). Until a person sets it, every call records a hold and raises
-- nothing.
drop function if exists public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean);
create or replace function public.apply_loan_progression(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  return app_private.apply_loan_progression_at(p_loan, p_kind, p_expected_cs, p_step_to, p_drawn, now());
end;
$function$;

revoke all on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric) to service_role;

-- ── 7b. the deploy window and recorded holds ────────────────────────────────────────────────────────────
-- DEPLOY_NOTES step 5: run once, by hand, when EVERY growth-calling edge function is the new one. Sets
-- "functions deployed at" (only if it is not set yet) and returns it. Nothing else ever sets it.
create or replace function app_private.ladder_mark_functions_deployed(p_at timestamptz default now())
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_at timestamptz;
begin
  update public.ladder_deploy_state
  set functions_deployed_at = coalesce(p_at, now()), set_by = 'ladder_mark_functions_deployed'
  where functions_deployed_at is null;
  select d.functions_deployed_at into v_at from public.ladder_deploy_state d;
  return v_at;
end;
$function$;

revoke all on function app_private.ladder_mark_functions_deployed(timestamptz) from public, anon, authenticated;

-- The edge function records growth that was due but not applied (an error, a limit that kept changing, a
-- ceiling that could not be read). Refused (false) for a loan repaid before the new functions took over:
-- such a loan may already have grown under the old code, and only a person may allow it
-- (admin_allow_loan_growth).
create or replace function public.record_loan_growth_hold(p_loan uuid, p_reason text, p_detail text default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
  v_repaid timestamptz;
  v_deployed timestamptz;
begin
  if p_loan is null or nullif(btrim(coalesce(p_reason, '')), '') is null or p_reason in ('before_deploy', 'team_checked') then
    return false;
  end if;
  select l.borrower_user_id, l.repaid_at into v_user, v_repaid from public.loans l where l.id = p_loan;
  select d.functions_deployed_at into v_deployed from public.ladder_deploy_state d;
  if v_user is null or v_repaid is null or v_deployed is null or v_repaid < v_deployed then
    return false;
  end if;
  if exists (select 1 from public.loan_progressions p where p.loan_id = p_loan) then
    return false;
  end if;
  insert into public.loan_growth_holds (loan_id, user_id, reason, detail)
  values (p_loan, v_user, left(btrim(p_reason), 40), left(p_detail, 500))
  on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = now(), resolved_at = null;
  return true;
end;
$function$;

revoke all on function public.record_loan_growth_hold(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_loan_growth_hold(uuid, text, text) to service_role;

-- Admin: allow ONE loan repaid before the new functions took over to be re-run, after checking by hand
-- that the old code did not already raise the limit for it. A note is required; written to the audit log.
create or replace function public.admin_allow_loan_growth(p_loan uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note saying what was checked is required' using errcode = '22023';
  end if;
  select l.borrower_user_id into v_user from public.loans l where l.id = p_loan;
  if v_user is null then
    raise exception 'No such loan' using errcode = 'P0002';
  end if;
  insert into public.loan_growth_holds (loan_id, user_id, reason, detail)
  values (p_loan, v_user, 'team_checked', left(btrim(p_note), 500))
  on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = now(), resolved_at = null;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'loan_growth_allowed', 'loans', v_user, jsonb_build_object('loan_id', p_loan, 'note', btrim(p_note)));
  return jsonb_build_object('loan_id', p_loan, 'allowed', true);
end;
$function$;

revoke all on function public.admin_allow_loan_growth(uuid, text) from public, anon;
grant execute on function public.admin_allow_loan_growth(uuid, text) to authenticated;

-- The team's "+1 level / -1 level" button (admin-call-approvals 'credit_level'). The edge function names the
-- new limit; this writes it: never past the borrower's ceiling when going up, only if the limit is still
-- the one the admin saw, with an audit row, and (going up) a limit_budget_extras row of kind 'admin' so the
-- raise counts toward the monthly budget like any other.
--   {"status": "applied", "from": 25, "to": 35} | "changed" (the limit moved) | "ceiling" | "none"
create or replace function public.admin_shift_limit(p_user uuid, p_expected_cs numeric, p_to numeric, p_actor uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_raw numeric;
  v_cs numeric;
  v_ceiling numeric;
  v_to numeric := floor(p_to);
begin
  if p_user is null or v_to is null or v_to < 10 or v_to > 135 then
    raise exception 'a whole limit from 10 to 135 is required' using errcode = '22023';
  end if;
  select u.cs into v_raw from public.users u where u.id = p_user for update;
  if not found then
    return jsonb_build_object('status', 'none', 'reason', 'borrower');
  end if;
  if v_raw is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_raw);
  end if;
  v_cs := app_private.effective_limit(v_raw);
  if v_to > v_cs then
    v_ceiling := floor(app_private.safe_num(app_private.limit_ceiling(p_user)->>'ceiling'));
    if v_ceiling is null or v_ceiling <= 0 then
      return jsonb_build_object('status', 'none', 'reason', 'no_ceiling');
    end if;
    v_to := least(v_to, v_ceiling);
    if v_to <= v_cs then
      return jsonb_build_object('status', 'ceiling', 'ceiling', v_ceiling, 'cs', v_cs);
    end if;
    insert into public.limit_budget_extras (user_id, kind, amount, ref) values (p_user, 'admin', v_to - v_cs, p_actor);
  elsif v_to = v_cs then
    return jsonb_build_object('status', 'none', 'reason', 'same');
  end if;
  update public.users set cs = v_to where id = p_user;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (p_actor, 'credit_level_shift', 'users', p_user, jsonb_build_object('from', v_cs, 'to', v_to, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  return jsonb_build_object('status', 'applied', 'from', v_cs, 'to', v_to);
end;
$function$;

revoke all on function public.admin_shift_limit(uuid, numeric, numeric, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_shift_limit(uuid, numeric, numeric, uuid, text) to service_role;

-- May the growth step be re-run for this loan? For the admin tool, to say why not before it tries.
--   {"allowed": true|false, "deployed_at": ..., "repaid_at": ..., "hold": "paused" | null}
create or replace function public.loan_growth_gate(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'allowed', d.functions_deployed_at is not null
      and (l.repaid_at >= d.functions_deployed_at or (h.loan_id is not null and d.backfill_done_at is not null)),
    'reason', case
      when d.functions_deployed_at is null then 'not_deployed'
      when l.repaid_at >= d.functions_deployed_at then null
      when d.backfill_done_at is null then 'backfill_pending'
      when h.loan_id is null then 'before_deploy' end,
    'deployed_at', d.functions_deployed_at,
    'repaid_at', l.repaid_at,
    'hold', h.reason)
  from public.loans l
  left join public.loan_growth_holds h on h.loan_id = l.id
  left join public.ladder_deploy_state d on true
  where l.id = p_loan;
$function$;

revoke all on function public.loan_growth_gate(uuid) from public, anon, authenticated;
grant execute on function public.loan_growth_gate(uuid) to service_role;

-- Admin: the recorded holds that are still open, oldest first (the order to re-run them in), and where the
-- deploy stands. {"deployed_at", "backfill_done_at", "holds": [{loan_id, user_id, reason, detail, created_at}]}
create or replace function public.admin_growth_holds()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'deployed_at', (select d.functions_deployed_at from public.ladder_deploy_state d),
    'backfill_done_at', (select d.backfill_done_at from public.ladder_deploy_state d),
    'holds', (select coalesce(jsonb_agg(jsonb_build_object('loan_id', h.loan_id, 'user_id', h.user_id, 'reason', h.reason,
                                'detail', h.detail, 'created_at', h.created_at) order by h.created_at, h.loan_id), '[]'::jsonb)
              from public.loan_growth_holds h where h.resolved_at is null));
end;
$function$;

revoke all on function public.admin_growth_holds() from public, anon;
grant execute on function public.admin_growth_holds() to authenticated;

-- DEPLOY_NOTES step 5, one-off and safe to run again: markers for raises the OLD edge code made between the
-- migration and the moment the new functions took over (it wrote users.cs directly, with no marker).
-- (p_from defaults to when this migration first ran, p_to to now.)
-- For every loan that is Paid, not refunded, repaid in [p_from, p_to), was a full-limit loan by the limit
-- recorded at repayment (loans.credit_limit_at_repayment) and has neither a marker nor a Limit Spin row:
--   "limit afterwards" = the limit saved on the borrower's next loan request after that repayment
--                        (loans.limit_when_requested, saved by trigger since the hardening migration),
--                        or, when there is none, the limit they have now;
--   raise = limit afterwards - limit at repayment - Limit Spin raises opened in between.
--   raise > 0 -> a marker (kind 'step', from, to, created_at = repaid_at) so the loan answers 'already' and
--   the raise counts toward the monthly budget. raise <= 0 -> nothing is written (the loan stays refused by
--   the deploy-window rule).
-- It CAN detect: a +$10 / +$20 step the old code applied on that repayment.
-- It CANNOT tell a step from any other raise in the same gap (a referral boost, an admin +1 level): those
--   are marked as this loan's step too (the safe side: the loan cannot grow again). It cannot see a raise
--   when credit_limit_at_repayment is empty (unverified borrower at the time), and it never looks at loans
--   repaid before p_from (default: when this migration first ran).
-- Returns {"from", "to", "looked_at", "marked"}.
create or replace function app_private.backfill_window_progressions(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_from timestamptz;
  v_to timestamptz;
  r record;
  v_after numeric;
  v_bound timestamptz;
  v_spins numeric;
  v_raise numeric;
  v_seen integer := 0;
  v_marked integer := 0;
begin
  -- p_to defaults to NOW, not to "functions deployed at": an old function still running a few minutes after
  -- the time was set would otherwise be missed. Loans the new code handled have a marker and are skipped.
  select coalesce(p_from, d.migrated_at), case when d.functions_deployed_at is null then null else coalesce(p_to, now()) end
  into v_from, v_to
  from public.ladder_deploy_state d;
  if v_from is null or v_to is null then
    raise exception 'set "functions deployed at" first (app_private.ladder_mark_functions_deployed)' using errcode = '22023';
  end if;
  for r in
    select l.id, l.borrower_user_id as user_id, l.repaid_at, l.credit_limit_at_repayment as at_repay
    from public.loans l
    where l.repayment_status::text = 'Paid' and l.refunded_at is null and l.borrower_user_id is not null
      and l.repaid_at >= v_from and l.repaid_at < v_to
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and not exists (select 1 from public.loan_progressions p where p.loan_id = l.id)
      and not exists (select 1 from public.limit_boost_spins s where s.loan_id = l.id)
    order by l.borrower_user_id, l.repaid_at
  loop
    v_seen := v_seen + 1;
    perform 1 from public.users u where u.id = r.user_id for update;
    select n.limit_when_requested, n.created_at into v_after, v_bound
    from public.loans n
    where n.borrower_user_id = r.user_id and n.id <> r.id and n.created_at > r.repaid_at and n.limit_when_requested is not null
    order by n.created_at
    limit 1;
    if v_after is null then
      select app_private.effective_limit(u.cs), now() into v_after, v_bound from public.users u where u.id = r.user_id;
    end if;
    select coalesce(sum(s.to_limit - s.from_limit), 0) into v_spins
    from public.limit_boost_spins s
    where s.user_id = r.user_id and s.applied_at > r.repaid_at and s.applied_at <= v_bound and s.to_limit > s.from_limit;
    v_raise := floor(v_after - r.at_repay - v_spins);
    if v_raise > 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (r.id, r.user_id, 'step', r.at_repay, r.at_repay + v_raise, r.repaid_at)
      on conflict (loan_id) do nothing;
      v_marked := v_marked + 1;
    end if;
  end loop;
  update public.ladder_deploy_state set backfill_done_at = now() where backfill_done_at is null;
  return jsonb_build_object('from', v_from, 'to', v_to, 'looked_at', v_seen, 'marked', v_marked,
    'backfill_done_at', (select d.backfill_done_at from public.ladder_deploy_state d));
end;
$function$;

revoke all on function app_private.backfill_window_progressions(timestamptz, timestamptz) from public, anon, authenticated;

-- Has this loan already had its growth step? For the edge function to ask FIRST, so that running a
-- repayment's follow-up again never raises an alert about a loan that already grew. Null = not yet.
create or replace function public.loan_progression_done(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when p.loan_id is null and s.loan_id is null then null else jsonb_build_object(
    'status', 'already',
    'kind', coalesce(p.kind, 'spin'),
    'from_limit', coalesce(s.from_limit, p.from_limit),
    'to_limit', coalesce(s.to_limit, p.to_limit),
    'unlocks_at', s.unlocks_at,
    'applied_at', s.applied_at,
    'spin', coalesce(p.kind, 'spin') = 'spin') end
  from (select p_loan as id) one
  left join public.loan_progressions p on p.loan_id = one.id
  left join public.limit_boost_spins s on s.loan_id = one.id;
$function$;

revoke all on function public.loan_progression_done(uuid) from public, anon, authenticated;
grant execute on function public.loan_progression_done(uuid) to service_role;

-- ── 8. opening waiting spins ────────────────────────────────────────────────────────────────────────────
-- Tells the team that spins are stuck, ONE call for all of them (admin-messenger 'spin_held' posts one
-- Discord message and then confirms each spin with public.mark_spins_alerted). pg_net only queues the
-- call, so the database cannot know here whether the alert arrived: held_alerted_at is set by
-- admin-messenger after Discord accepted it. Never raises: a missed message must not stop the job.
-- p_items: [{"spinId", "userId", "loanId", "reason"}]
drop function if exists app_private.tell_team_spin_held(uuid, uuid, text);
create or replace function app_private.tell_team_spins_held(p_items jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('action', 'spin_held', 'items', p_items),
    timeout_milliseconds := 30000);
exception when others then
  raise warning 'tell_team_spins_held failed: %', sqlerrm;
end;
$function$;

revoke all on function app_private.tell_team_spins_held(jsonb) from public, anon, authenticated;

-- admin-messenger calls this once Discord accepted the alert: these stuck spins are not alerted again.
create or replace function public.mark_spins_alerted(p_spins uuid[])
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n integer;
begin
  update public.limit_boost_spins
  set held_alerted_at = now()
  where id = any(coalesce(p_spins, '{}'::uuid[])) and applied_at is null and held_since is not null and held_alerted_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

revoke all on function public.mark_spins_alerted(uuid[]) from public, anon, authenticated;
grant execute on function public.mark_spins_alerted(uuid[]) to service_role;

-- The work of unlock_limit_spins, with the clock passed in so it can be tested. As in the hardening file
-- (window, refunded loans, one spin per borrower per run, 72 hours since the last raise), plus:
--   * the monthly budget, as it stands at this moment (raises of the last 30 days; this row left out), caps
--     every spin opened for a borrower in a budget group: 'early' / 'full' rows always, and from ladder5_from
--     the first-rules rows (kind null / 'spin') too.
--       an 'early' / 'full' row with nothing left of the month -> closed with no raise (as before);
--       a first-rules row with nothing left of the month       -> stays waiting, untouched, and opens (cut
--                                                                 to what is left) once the month has room;
--   * a spin that cannot open because growth is paused or the borrower is not approved is marked the first
--     time (held_since, held_reason). The team is told in ONE message per run about every stuck spin whose
--     alert is not confirmed yet (held_alerted_at is null), trying again at most once an hour per spin. The
--     first run after this migration therefore sends one summary of everything already stuck.
create or replace function app_private.unlock_limit_spins_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
   r record;
   v_cs numeric;
   v_paused boolean;
   v_status text;
   v_refunded boolean;
   v_recent boolean;
   v_info jsonb;
   v_ceiling numeric;
   v_budget numeric;
   v_left numeric;
   v_first boolean;
   v_add numeric;
   v_to numeric;
   v_reason text;
   v_alerts jsonb := '[]'::jsonb;
   v_done integer := 0;
   v_opened uuid[] := '{}';
begin
   if not app_private.limit_spin_window_open(p_now) then
      return 0;
   end if;
   for r in
      select s.id, s.user_id, s.loan_id, s.drawn, s.bonus, s.kind, s.held_since, s.held_alert_tried_at, s.held_alerted_at
      from public.limit_boost_spins s
      where s.applied_at is null and s.unlocks_at <= p_now
      order by s.unlocks_at
      for update skip locked
   loop
      -- At most one spin per borrower per run.
      if r.user_id = any(v_opened) then
         continue;
      end if;
      select app_private.effective_limit(u.cs), coalesce(u.credit_progression_paused, false), u.loan_access_status::text
      into v_cs, v_paused, v_status
      from public.users u where u.id = r.user_id
      for update;
      if not found then
         continue;
      end if;
      -- The loan this spin came from was refunded: it never should have counted. Close it, no raise, no wheel.
      select exists (select 1 from public.loans l where l.id = r.loan_id and l.refunded_at is not null) into v_refunded;
      if v_refunded then
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
         v_done := v_done + 1;
         continue;
      end if;
      -- Growth paused, or not an approved borrower right now: the spin keeps waiting. Mark it the first
      -- time; put it on this run's alert unless its alert is confirmed or was tried in the last hour.
      if v_paused or v_status is distinct from 'approved' then
         v_reason := case when v_paused then 'paused' else 'not_approved' end;
         if r.held_since is null then
            update public.limit_boost_spins set held_since = p_now, held_reason = v_reason where id = r.id;
         end if;
         if r.held_alerted_at is null and (r.held_alert_tried_at is null or r.held_alert_tried_at <= p_now - interval '1 hour') then
            update public.limit_boost_spins set held_alert_tried_at = p_now where id = r.id;
            v_alerts := v_alerts || jsonb_build_object('spinId', r.id, 'userId', r.user_id, 'loanId', r.loan_id, 'reason', v_reason);
         end if;
         continue;
      end if;
      -- Rule 2 (next_spin_open_at): another spin really raised their limit less than 72 hours ago. Its own
      -- unlocks_at already counted the spins waiting before it. This one waits its turn.
      select exists (
         select 1 from public.limit_boost_spins o
         where o.user_id = r.user_id and o.id <> r.id and o.applied_at is not null
           and o.to_limit > o.from_limit and o.applied_at > p_now - interval '72 hours'
      ) into v_recent;
      if v_recent then
         continue;
      end if;
      v_info := app_private.limit_ceiling(r.user_id);
      v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
      if v_ceiling is null or v_ceiling <= 0 then
         continue;
      end if;
      v_add := r.drawn + coalesce(r.bonus, 0);
      v_first := r.kind is null or r.kind = 'spin';
      v_budget := null;
      select g.budget_usd into v_budget from app_private.growth_budget(v_info) g;
      -- The monthly budget again, as it stands now. (A borrower who has since left the budget groups has
      -- no monthly cap; the spin still adds no more than it was saved with.)
      if v_budget is not null and (not v_first or p_now >= app_private.ladder5_from()) then
         v_left := floor(v_budget - app_private.spin_budget_used(r.user_id, p_now, r.id, false));
         if v_first and v_left <= 0 and least(v_ceiling, 135) > v_cs then
            -- A first-rules spin and the month is used up: it waits for the month to have room.
            continue;
         end if;
         v_add := least(v_add, v_left);
      end if;
      v_to := greatest(v_cs, least(v_cs + greatest(floor(v_add), 0), v_ceiling, 135));
      if v_to > v_cs then
         -- The spin row first: the limit-up message (pg_net, sent after commit) looks for it.
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_to,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
         update public.users set cs = v_to where id = r.user_id;
      else
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
      end if;
      v_opened := v_opened || r.user_id;
      v_done := v_done + 1;
   end loop;
   -- One message for everything stuck and not yet confirmed.
   perform app_private.tell_team_spins_held(v_alerts);
   return v_done;
end;
$function$;

revoke all on function app_private.unlock_limit_spins_at(timestamptz) from public, anon, authenticated;

-- Admin: spins that are due but stuck because growth is paused or the borrower is not approved (marked by
-- the unlock job), oldest first. [{spin_id, user_id, loan_id, reason, held_since, alerted_at, unlocks_at, from_limit, to_limit}]
create or replace function public.admin_held_spins()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'spin_id', s.id, 'user_id', s.user_id, 'loan_id', s.loan_id, 'reason', s.held_reason,
        'held_since', s.held_since, 'alerted_at', s.held_alerted_at, 'unlocks_at', s.unlocks_at,
        'from_limit', s.from_limit, 'to_limit', s.to_limit)
      order by s.held_since, s.id), '[]'::jsonb)
    from public.limit_boost_spins s
    where s.applied_at is null and s.held_since is not null);
end;
$function$;

revoke all on function public.admin_held_spins() from public, anon;
grant execute on function public.admin_held_spins() to authenticated;

-- The countdown card (replaces the hardening file's version): the same answer, except that a first-rules
-- spin waiting for the month's budget shows when the month next has room instead of a time already passed.
create or replace function app_private.next_limit_spin_at(p_user uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id from public.users u
    where u.id = p_user
      and not coalesce(u.credit_progression_paused, false)
      and u.loan_access_status::text = 'approved'
  ),
  pending as (
    select s.unlocks_at as at, s.id, s.kind
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is null
      and not exists (select 1 from public.loans l where l.id = s.loan_id and l.refunded_at is not null)
    order by s.unlocks_at
    limit 1
  ),
  last_raise as (
    select max(s.applied_at) as at
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is not null and s.to_limit > s.from_limit
  ),
  room as (
    select case
      when (p.kind is null or p.kind = 'spin') and p_now >= app_private.ladder5_from() and g.budget_usd is not null
           and g.budget_usd - app_private.spin_budget_used(me.id, p_now, p.id, false) < 1
        then app_private.budget_frees_at(me.id, p_now)
    end as at
    from pending p, me
    left join lateral app_private.growth_budget(app_private.limit_ceiling(me.id)) g on true
  )
  select case when (select at from pending) is null then null
    else jsonb_build_object('unlocks_at',
      greatest((select at from pending),
               coalesce((select at from last_raise) + interval '72 hours', (select at from pending)),
               coalesce((select at from room), (select at from pending))))
  end;
$function$;

revoke all on function app_private.next_limit_spin_at(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_next_limit_spin()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null else app_private.next_limit_spin_at(auth.uid(), now()) end;
$function$;

revoke all on function public.my_next_limit_spin() from public, anon;
grant execute on function public.my_next_limit_spin() to authenticated;

-- ── 10b. "your limit stays" ─────────────────────────────────────────────────────────────────────────────
-- A full-limit loan repaid too early to grow the limit. Same as before, except:
--   * "pays any time" is decided per loan by the group, not by a ceiling number: a loan funded from
--     ladder5_from by a borrower on a monthly budget, or a loan funded on the first spin ladder
--     (2026-11-28 up to ladder5_from) by a borrower whose old rule was the spin;
--   * a missing limit is $15 and no limit reads under $10, as everywhere else;
--   * "below the ceiling" is judged on the whole-dollar ceiling.
create or replace function public.my_limit_notice()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id, app_private.effective_limit(u.cs) as cs, app_private.limit_ceiling(u.id) as info
    from public.users u where u.id = auth.uid()
  ),
  rule as (
    select me.id, me.cs,
      coalesce(floor(app_private.safe_num(me.info->>'ceiling')), 1000) as ceiling,
      exists (select 1 from app_private.growth_budget(me.info)) as budget,
      coalesce(me.info->>'old_rule', 'step') = 'spin' as old_spin
    from me
  ),
  reset as (
    select max(a.created_at) as at from public.admin_audit_logs a, rule
    where a.target_user_id = rule.id and a.action = 'credit_limit_reset_fast_repay' and a.created_at > now() - interval '30 days'
      and rule.cs <= 15
  ),
  fast as (
    select max(l.repaid_at) as at from public.loans l, rule
    where l.borrower_user_id = rule.id and l.repayment_status = 'Paid' and l.refunded_at is null
      and not (rule.budget and l.funded_at >= app_private.ladder5_from())
      and not (rule.old_spin and l.funded_at >= timestamptz '2026-11-28 00:00:00+07' and l.funded_at < app_private.ladder5_from())
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and l.repaid_at < case
        when l.funded_at >= timestamptz '2026-11-27 00:00:00+07' then app_private.loan_reward_from_at(l)
        else l.funded_at + interval '48 hours'
      end
      and l.repaid_at > now() - interval '30 days'
  )
  select case when rule.id is null then jsonb_build_object('show', false)
    else jsonb_build_object(
      'show', (select at from reset) is not null or (select at from fast) is not null,
      'limit', rule.cs,
      'since', greatest((select at from reset), (select at from fast)))
  end
  from (select 1) one left join rule on true;
$function$;

revoke all on function public.my_limit_notice() from public, anon;
grant execute on function public.my_limit_notice() to authenticated;

-- ── 10c. "your limit went up": a rise from $10 is announced ────────────────────────────────────────────
-- The live function with one number changed: the message's "from" was never under 15; now never under 10.
create or replace function private.notify_limit_up()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object(
         'action', 'limit_up',
         'userId', new.id,
         'from', greatest(coalesce(old.cs, 15), 10),
         'to', new.cs),
      timeout_milliseconds := 30000);
   return new;
exception when others then
   raise warning 'notify_limit_up failed: %', sqlerrm;
   return new;
end;
$$;

revoke all on function private.notify_limit_up() from public, anon, authenticated;

-- The trigger's WHEN clause holds the same number, and a WHEN clause can only be changed by re-creating
-- the trigger: a brief lock on users, given up after 5 seconds if it cannot be had (run the migration again).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  drop trigger if exists zz_notify_limit_up on public.users;
  create trigger zz_notify_limit_up
     after update of cs on public.users
     for each row
     when (new.cs > greatest(coalesce(old.cs, 15), 10) and new.loan_access_status = 'approved')
     execute function private.notify_limit_up();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

-- ── 10d. the loan-request gate: a $10 limit means $10 ───────────────────────────────────────────────────
-- public.enforce_borrower_credit_limits (trigger trg_enforce_borrower_credit_limits, before insert on
-- loans) was never in a migration. This is the live body with one line changed: it read every limit as at
-- least $15, so a borrower with a $10 limit could have asked for $15. Now: none saved = $15, never under $10.
-- (Its comment line about the numbers is updated to match.) Settings as live: security definer,
-- search_path = public.
create or replace function public.enforce_borrower_credit_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_role text;
  v_cs integer;
  v_mal integer;
  v_verified boolean;
  v_effective_limit numeric;
  v_outstanding numeric;
  v_active_count integer;
begin
  -- Server-side writers (edge functions, admin) are trusted; only gate clients.
  -- NOTE: this function is SECURITY DEFINER (it must read/lock users past RLS),
  -- which makes current_user report the function owner — so the caller must be
  -- identified from the request JWT role claim, a session GUC set by PostgREST
  -- that clients cannot override. Edge functions carry 'service_role'; direct
  -- admin connections carry no claims at all.
  v_role := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    current_user::text
  );
  if v_role not in ('authenticated', 'anon') then
    return new;
  end if;

  -- (1) Clients may only create pristine loan requests. Defaults already produce
  -- exactly this shape (loanSlice.ts createLoan sends none of these columns), so
  -- legit inserts are unaffected; only forged payloads trip it.
  if new.loan_status is distinct from 'Requested'::loan_status
     or new.repayment_status is distinct from 'Unpaid'::repayment_status
     or coalesce(new.repaid_amount, 0) <> 0
     or new.funded_at is not null
     or new.repaid_at is not null
     or new.lender_user_id is not null
     or new.lender_wallet is not null
     or coalesce(new.hash, '{}'::text[]) <> '{}'::text[]
     or new.onchain_loan_id is not null
     or new.onchain_request_id is not null
     or new.is_sellable
     or new.listing_price is not null
     or new.listing_tx_hash is not null
     or new.loan_note_owner_wallet is not null
     or new.interest_returned_at is not null
     or new.interest_return_hash is not null
  then
    raise exception 'loans: new loans must be created as a plain Requested row; funding and repayment are set server-side';
  end if;

  if new.borrower_user_id is null then
    raise exception 'loans: borrower_user_id is required';
  end if;

  if new.loan_amount is null or new.loan_amount <= 0 then
    raise exception 'loans: loan_amount must be positive';
  end if;

  -- Lock the borrower row so two concurrent requests serialize instead of both
  -- reading the same outstanding total and both squeezing under the limit.
  select u.cs, u.mal, (u.is_world_id::text = 'ACTIVE' or u.is_didit = 'ACTIVE')
    into v_cs, v_mal, v_verified
  from public.users u
  where u.id = new.borrower_user_id
  for update;

  if not found then
    raise exception 'loans: borrower not found';
  end if;

  if not coalesce(v_verified, false) then
    raise exception 'loans: borrower must be verified before requesting a loan';
  end if;

  -- Mirrors getEffectiveCreditLimit (creditLeveling.ts): clamp cs into
  -- [MIN_CREDIT_LIMIT=10, MAX_CREDIT_LIMIT=135], none saved = STARTING_CREDIT_LIMIT=15. Referral boosts are
  -- already baked into cs by redeem_referral_code().
  v_effective_limit := least(greatest(coalesce(nullif(greatest(v_cs, 0), 0), 15), 10), 135);

  -- Mirrors isLoanUsingBorrowerCredit (borrowerCreditUsage.ts): live requests
  -- (< REQUEST_EXPIRATION_DAYS = 7 days old) plus funded-but-not-fully-repaid.
  select coalesce(sum(l.loan_amount), 0), count(*)
    into v_outstanding, v_active_count
  from public.loans l
  where l.borrower_user_id = new.borrower_user_id
    and (
      (l.loan_status = 'Requested'::loan_status
         and l.created_at > now() - interval '7 days')
      or (l.loan_status = 'Lent'::loan_status
         and l.repayment_status is distinct from 'Paid'::repayment_status)
    );

  if coalesce(v_mal, 0) > 0 and v_active_count >= v_mal then
    raise exception 'loans: active loan limit reached (% of % loans in use)', v_active_count, v_mal;
  end if;

  if v_outstanding + new.loan_amount > v_effective_limit then
    raise exception 'loans: request exceeds available credit ($% requested, $% already in use, $% limit)',
      new.loan_amount, v_outstanding, v_effective_limit;
  end if;

  return new;
end;
$function$;

-- ── 10e. public.record_loan_payment: the limit it records at repayment ────────────────────────────────
-- The live function (20261107170000) with one line changed: none saved = $15, never under $10 (it was
-- never under $15). Nothing else in the payment path changes.
create or replace function public.record_loan_payment(
  p_loan_id uuid,
  p_action text,
  p_caller uuid,
  p_spend_hashes text[],
  p_record_hash text,
  p_amount_micros bigint,
  p_from text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans;
  v_record text := lower(p_record_hash);
  v_hash text;
  v_paid numeric := p_amount_micros / 1000000.0;
  v_remaining numeric;
  v_new_repaid numeric;
  v_full boolean;
  v_overpaid_micros bigint := 0;
  v_limit integer;
begin
  if p_spend_hashes is null or cardinality(p_spend_hashes) = 0 then
    return jsonb_build_object('error', 'no_hash');
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if p_action = 'fund' then
    if v_loan.loan_status::text <> 'Requested' or v_loan.lender_user_id is not null then
      return jsonb_build_object('error', 'not_open');
    end if;
    -- Indonesia loans are paid to the borrower's Walt from admin (payout wallet / Binance TH), never
    -- funded on Base: that would pay the loan twice.
    if v_loan.market = 'ID' then
      return jsonb_build_object('error', 'id_loan_paid_by_moodeng', 'message', 'Indonesia loans are paid to Walt from admin');
    end if;
  elsif p_action = 'repay' then
    if v_loan.loan_status::text <> 'Lent' or coalesce(v_loan.repayment_status::text, '') = 'Paid' then
      return jsonb_build_object('error', 'not_awaiting_repayment');
    end if;
  elsif p_action = 'return-interest' then
    if coalesce(v_loan.repayment_status::text, '') <> 'Paid' or v_loan.interest_returned_at is not null then
      return jsonb_build_object('error', 'interest_not_returnable');
    end if;
  else
    return jsonb_build_object('error', 'bad_action');
  end if;

  begin
    foreach v_hash in array (select array_agg(distinct lower(h)) from unnest(p_spend_hashes) as h) loop
      insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p_loan_id);
    end loop;
  exception when unique_violation then
    return jsonb_build_object('error', 'hash_used');
  end;

  if p_action = 'fund' then
    update public.loans
       set hash = coalesce(hash, '{}'::text[]) || v_record,
           lender_user_id = p_caller,
           lender_wallet = lower(p_from),
           loan_status = 'Lent'::public.loan_status,
           funded_at = now(),
           on_hold_since = null,
           on_hold_reason = null
     where id = p_loan_id
     returning * into v_loan;
  elsif p_action = 'repay' then
    v_remaining := greatest(v_loan.total_repayment_amount - coalesce(v_loan.repaid_amount, 0), 0);
    if v_paid > v_remaining then
      v_overpaid_micros := round((v_paid - v_remaining) * 1000000);
    end if;
    v_new_repaid := least(coalesce(v_loan.repaid_amount, 0) + v_paid, v_loan.total_repayment_amount);
    v_full := v_new_repaid >= v_loan.total_repayment_amount - 0.005;
    if v_full and v_loan.credit_limit_at_repayment is null then
      select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                  then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
        into v_limit
        from public.users as u
       where u.id = v_loan.borrower_user_id;
    end if;
    update public.loans
       set hash = coalesce(hash, '{}'::text[]) || v_record,
           repaid_amount = case when v_full then total_repayment_amount else v_new_repaid end,
           repayment_status = (case when v_full then 'Paid' else 'Partial' end)::public.repayment_status,
           repaid_at = case when v_full then now() else repaid_at end,
           credit_limit_at_repayment = coalesce(credit_limit_at_repayment, v_limit)
     where id = p_loan_id
     returning * into v_loan;
  else
    update public.loans
       set interest_returned_at = now(),
           interest_return_hash = v_record
     where id = p_loan_id
     returning * into v_loan;
  end if;

  return jsonb_build_object('loan', to_jsonb(v_loan), 'overpaid_micros', v_overpaid_micros);
end;
$$;

revoke all on function public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text) to service_role;

-- ── 10f. app_private.apply_idr_peg_on_repayment: the same line ──────────────────────────────────────────
-- The live function (20261107200000) with the same one line changed. Indonesia's rules are untouched:
-- every Indonesian borrower's limit is $15 today, so this records exactly what it recorded before.
create or replace function app_private.apply_idr_peg_on_repayment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_rate numeric;
  v_left numeric;
  v_limit integer;
  v_credit numeric := nullif(current_setting('moodeng.id_repay_credit_idr', true), '')::numeric;
begin
  if new.repay_idr is null then
    return new;
  end if;
  if coalesce(new.repaid_amount, 0) <= coalesce(old.repaid_amount, 0) then
    return new;
  end if;
  if coalesce(old.repayment_status::text, '') = 'Paid' then
    return new;
  end if;

  v_rate := coalesce(public.current_usd_idr(), public.latest_usd_idr_any_age(), new.fx_rate_at_request);

  if new.repaid_idr is not distinct from old.repaid_idr then
    if v_credit is not null and v_credit > 0 then
      new.repaid_idr := round(coalesce(old.repaid_idr, 0)
        + least(v_credit, greatest(0, new.repay_idr - coalesce(old.repaid_idr, 0))), 2);
    elsif v_rate is not null and v_rate > 0 then
      new.repaid_idr := round(coalesce(old.repaid_idr, 0) + (new.repaid_amount - coalesce(old.repaid_amount, 0)) * v_rate, 2);
    else
      return new;
    end if;
  end if;

  if coalesce(new.repayment_status::text, '') = 'Paid' then
    return new;
  end if;

  v_left := greatest(0, new.repay_idr - new.repaid_idr);
  if v_left < 1000 then
    new.total_repayment_amount := new.repaid_amount;
    new.repayment_status := 'Paid'::public.repayment_status;
    new.repaid_at := coalesce(new.repaid_at, now());
    if new.credit_limit_at_repayment is null then
      select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                  then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
        into v_limit
        from public.users as u
       where u.id = new.borrower_user_id;
      new.credit_limit_at_repayment := v_limit;
    end if;
  elsif v_rate is not null and v_rate > 0 then
    new.total_repayment_amount := round(new.repaid_amount + v_left / v_rate, 2);
  end if;
  return new;
end;
$$;

revoke all on function app_private.apply_idr_peg_on_repayment() from public, anon, authenticated;

-- ── 10g. lender reporting: a $10 loan is a real loan ────────────────────────────────────────────────────
-- The live function (20261107140000) with one number changed. Loans under $15 outside Indonesia were
-- skipped as tests when linking a funded loan to the lender's credit facility; the lowest real loan is now
-- $10, so the cut-off is under $10. THIS CHANGES LENDER REPORTING: $10 to $14.99 loans now link.
create or replace function app_private.link_credit_facility_loan()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
BEGIN
   IF NEW.loan_status IS DISTINCT FROM 'Lent' OR NEW.funded_at IS NULL OR NEW.lender_user_id IS NULL OR coalesce(NEW.is_test, false)
      OR (coalesce(NEW.loan_amount, 0) < 10 AND NEW.market IS DISTINCT FROM 'ID') THEN
      RETURN NULL;
   END IF;
   IF TG_OP = 'UPDATE' AND OLD.loan_status = 'Lent' AND OLD.funded_at IS NOT NULL AND OLD.lender_user_id IS NOT DISTINCT FROM NEW.lender_user_id THEN
      RETURN NULL;
   END IF;
   BEGIN
      INSERT INTO public.credit_facility_loans (facility_id, loan_id, rationale)
      SELECT f.id, NEW.id, app_private.draft_facility_rationale(NEW.id)
        FROM public.credit_facilities f
       WHERE f.lender_user_id = NEW.lender_user_id
         AND (NEW.funded_at AT TIME ZONE 'Asia/Manila')::date >= f.start_date
       ORDER BY f.start_date DESC
       LIMIT 1
      ON CONFLICT DO NOTHING;
   EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'link_credit_facility_loan failed for %: %', NEW.id, SQLERRM;
   END;
   RETURN NULL;
END;
$function$;
