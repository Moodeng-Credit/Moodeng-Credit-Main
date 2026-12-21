-- Late within 48 hours = half step (owner, 2026-12-01; spec 6w in docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md).
--
-- THE RULE (the tier rule only: a loan funded from app_private.ladder5_from() by a borrower in tier 2 to 5,
-- with the ladder gate OPEN). A loan repaid LATE but within 48 hours after the end of its due day (the loan's
-- zone, else Manila; the same clock as "on time") gets HALF of the step an on-time repayment would have got
-- right now, i.e. half of least(the tier's step, what is left of the 30-day number, what is left under the
-- cap). Half is paid in whole dollars, rounded down; a leftover half dollar is saved per borrower
-- (public.limit_half_steps, 0 or 1 half) and two halves make +$1, paid when the second half arrives. The
-- arithmetic is in half dollars: total = saved half (0 or 1) + the on-time step in dollars; paid =
-- floor(total / 2) dollars; saved after = total mod 2. What is paid is never more than the on-time step
-- would have been, so it always fits inside the 30-day number and the cap; when the on-time step would be
-- $0 (the month is used up, at the cap) nothing is paid and no half is saved. Paid dollars are an ordinary
-- 'step' raise: loan_progressions kind 'step', earned then claimed (app_private.grant_raise_at), counted in
-- the 30-day number (app_private.spin_budget_used reads kind 'step').
--   Repaid more than 48 hours after the end of the due day: nothing, as before ('late').
--   Two-payment loans (the existing rule, 20261116120000): the loan counts as repaid when its last part is
--   paid (repaid_at), and a part paid after its deadline stamps repayment_schedule_late_at. In grace = the
--   last payment came less than 48 hours after the end of the final due day AND, when a part was stamped
--   late, that stamp came less than 48 hours after the end of the latest part deadline before it. A first
--   part paid days late = 'late', even if the last part was on time.
--   A grace repayment is NOT on time: app_private.is_loan_repaid_on_time and loan_repay_counts are not
--   touched, so the sure path, streaks, Pandesal on-time rewards and limit spins never count it.
--   A paced loan (the pace engine, 20261129150000) repaid in grace gets nothing, as a late one did: the pace
--   engine's catch-up is a full step and has no half (owner's call, see the report).
--   Tier 1, legacy joiners, exempt Indonesian borrowers, and loans funded before ladder5_from (the step and
--   first-spin rules): unchanged.
--   One record per grace loan: public.loan_grace_steps (team only). The borrower's dashboard notice and the
--   team's "Loan repaid" card read it.
--
-- THE BORROWER'S NOTICE (public.my_limit_notice, gate open only): the "paid late" answer no longer counts a
-- grace loan (it would say "did not grow"); new keys "grace": true and "grace_since" (sent only then): their
-- latest fully repaid loan in the last 30 days was a grace repayment. The app says "You paid a little late, so your
-- Moodeng grew half as much this time." "late" stays a boolean in every answer (the website reads the gate
-- from it, src/lib/ladderGate.ts).
--
-- FRESH INCOME AFTER ANY LATE REPAYMENT (public.income_refresh_state, gate open only): a loan fully repaid
-- late (grace or later; not on time by is_loan_repaid_on_time), repaid from when the gate opened and this
-- file was applied (ladder_deploy_state.grace_rules_from), marks the borrower: "stale": true and "late": true
-- until they send income information newer than that repayment (approved, or not decided and not sent back).
-- That is the same answer the app already turns into the required "show your latest income" step on the
-- next loan request (src/lib/incomeAsk.ts, behind the server switch income_ask). It works whatever
-- income_refresh_days says (that switch is only the age of the proof) and also with no proof at all.
--
-- GATE CLOSED: apply_loan_progression_core_at answers not_deployed before any of this runs; my_limit_notice
-- runs staging's body; income_refresh_state answers exactly what it answered before. The edge functions
-- run staging's growth code. Nothing changes until a person opens the gate.
--
-- APPLY: after every migration on staging up to 20261201170000_money_history.sql (filename order). Safe to run twice.
-- REDEPLOY (edge): confirm-loan-payment, loan-repayment-received-notification, admin-call-approvals.
-- ROLLBACK: re-run the apply_loan_progression_core_at and my_limit_notice_ladder blocks of
--   20261129100000_ladder_five_groups.sql and the income_refresh_state block of
--   20261130120500_data_first_capture.sql; then (optional) drop function app_private.is_loan_repaid_in_grace(public.loans),
--   app_private.late_grace_hours(); drop table public.loan_grace_steps, public.limit_half_steps; alter table
--   public.ladder_deploy_state drop column grace_rules_from. Raises already earned stay earned.
--
-- Tests: supabase/tests/grace_half_step.chain.test.sql (full chain, once and twice).

set lock_timeout = '5s';

-- ── 1. tables ─────────────────────────────────────────────────────────────────────────────────────────
-- The saved half dollar, per borrower (0 or 1 half). Team / server only.
create table if not exists public.limit_half_steps (
  user_id uuid primary key references public.users(id) on delete cascade,
  halves smallint not null default 0 check (halves between 0 and 1),
  updated_at timestamptz not null default now()
);
alter table public.limit_half_steps enable row level security;
revoke all on public.limit_half_steps from anon, authenticated;

-- One row per loan repaid in grace that the growth step looked at (also when nothing could be paid).
--   would_step  what an on-time repayment would have got at that moment (dollars)
--   paid        whole dollars earned now (a 'step' raise; 0 = only a half was saved, or nothing fit)
--   halves_before / halves_after  the borrower's saved half before and after
create table if not exists public.loan_grace_steps (
  loan_id uuid primary key references public.loans(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  would_step numeric not null check (would_step >= 0),
  paid numeric not null check (paid >= 0),
  halves_before smallint not null check (halves_before between 0 and 1),
  halves_after smallint not null check (halves_after between 0 and 1),
  created_at timestamptz not null default now()
);
create index if not exists loan_grace_steps_user_idx on public.loan_grace_steps (user_id, created_at desc);
alter table public.loan_grace_steps enable row level security;
revoke all on public.loan_grace_steps from anon, authenticated;

-- From when a late repayment asks for fresh income (set once, the first time this file runs).
alter table public.ladder_deploy_state add column if not exists grace_rules_from timestamptz;
update public.ladder_deploy_state set grace_rules_from = now() where grace_rules_from is null;

-- ── 2. the grace window ───────────────────────────────────────────────────────────────────────────────
-- Same number as LATE_GRACE_HOURS in _shared/creditAndPoints.ts and src/lib/creditLeveling.ts.
create or replace function app_private.late_grace_hours()
returns integer
language sql
immutable
set search_path to ''
as $function$
  select 48;
$function$;

-- Fully repaid, NOT on time, and late by less than 48 hours (see the top). False for an on-time loan.
create or replace function app_private.is_loan_repaid_in_grace(p_loan public.loans)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select coalesce(
    app_private.is_loan_fully_repaid(p_loan)
    and not coalesce(app_private.is_loan_repaid_on_time(p_loan), false)
    and coalesce(p_loan.repaid_at, p_loan.updated_at)
          < app_private.loan_past_due_at(p_loan) + make_interval(hours => app_private.late_grace_hours())
    and (p_loan.repayment_schedule_late_at is null
         or p_loan.repayment_schedule_late_at < (
              select max(app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone))
              from jsonb_array_elements(case when jsonb_typeof(p_loan.repayment_schedule) = 'array' then p_loan.repayment_schedule else '[]'::jsonb end) part
              where app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone) <= p_loan.repayment_schedule_late_at
            ) + make_interval(hours => app_private.late_grace_hours())),
    false);
$function$;

revoke all on function app_private.late_grace_hours() from public, anon, authenticated;
revoke all on function app_private.is_loan_repaid_in_grace(public.loans) from public, anon, authenticated;

-- ── 3. the growth step ────────────────────────────────────────────────────────────────────────────────
-- 20261129100000's function with the grace case added (marked "grace" below); everything else is unchanged.
create or replace function app_private.apply_loan_progression_core_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz,
  p_roll numeric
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
  v_at numeric;
  v_claim uuid;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_legacy boolean;
  v_late_grows boolean;
  v_verified boolean;
  v_counts_from timestamptz;
  v_done record;
  v_spin record;
  v_deployed timestamptz;
  v_at_request numeric;
  v_since numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_group text;
  v_rule text;
  v_case text;
  v_min_days integer;
  v_kind text := p_kind;
  v_budget numeric;
  v_early_max numeric;
  v_step_max numeric;
  v_odds_group text;
  v_left numeric;
  v_room numeric;
  v_cap numeric;
  v_drawn numeric;
  v_bonus numeric := 0;
  v_to numeric;
  v_open timestamptz;
  v_wait boolean := false;
  v_notch jsonb;
  -- grace (2026-12-01)
  v_would numeric;
  v_halves integer;
  v_total integer;
  v_pay numeric;
  v_grace jsonb;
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
  if p_roll is null or p_roll < 0 or p_roll >= 1 then
    raise exception 'a roll in [0, 1) is required' using errcode = '22023';
  end if;

  select * into l from public.loans x where x.id = p_loan;
  if not found or l.borrower_user_id is null or l.refunded_at is not null then
    return jsonb_build_object('status', 'skip', 'reason', 'loan');
  end if;
  v_user := l.borrower_user_id;
  v_funded := l.funded_at;

  select u.cs, coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at,
         (u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'),
         u.market = 'ID' and app_private.is_id_exempt(u.id)
  into v_raw, v_paused, v_status, v_joined, v_verified, v_late_grows
  from public.users u where u.id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'skip', 'reason', 'borrower');
  end if;
  -- The limit as stored (none = 15) is what the caller's expectation is compared with; every sum below
  -- starts from the limit as the rules read it (never under 10).
  v_raw := coalesce(v_raw, 15);
  v_cs := app_private.effective_limit(v_raw);
  -- The limit they have EARNED: the stored limit plus what is waiting to be claimed (spec 6p). Every cap
  -- below is measured from it; the caller's expectation and the full-limit check stay on the stored limit.
  v_at := v_cs + app_private.pending_claims(v_user);
  v_legacy := v_joined is not null and v_joined < app_private.ladder_legacy_before();
  -- Who keeps the rule "a late repayment still grows": legacy joiners (the join date) and every EXEMPT
  -- Indonesian borrower (app_private.is_id_exempt: on the track, no loan ever asked off it; owner,
  -- 2026-11-30). v_legacy alone still decides the bigger old step.
  v_late_grows := v_legacy or coalesce(v_late_grows, false);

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
  -- Until then old and new edge functions may both be running, so NOTHING is raised here.
  -- Fix round 2026-11-30 (review): while the gate is closed NOTHING is written here (no hold row, for
  -- anyone: tiered, legacy or Indonesia) and the caller falls back to staging's growth code
  -- (_shared/creditProgressionStaging.ts), so a closed gate is exactly staging. The backfill (DEPLOY_NOTES
  -- step 6) then marks what that code raised, and every loan repaid before the gate opened stays the old
  -- code's ('before_deploy').
  if v_deployed is null then
    return jsonb_build_object('status', 'skip', 'reason', 'not_deployed');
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
  -- sum as limitWhenFunded in creditProgression.ts). The spin needs a full-limit loan too.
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

  -- The database's own ceiling and tier, read now.
  v_info := app_private.limit_ceiling(v_user);
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  if v_ceiling is null or v_ceiling <= 0 then
    return jsonb_build_object('status', 'skip', 'reason', 'no_ceiling');
  end if;
  v_group := v_info->>'group';
  select g.budget_usd, g.early_max, g.step_usd, g.odds_group into v_budget, v_early_max, v_step_max, v_odds_group
  from app_private.growth_budget(v_info) g;

  -- Tier 1 (NO LOAN): no growth, whatever the loan and whatever number the team set. Recorded on the loan.
  if v_group = 'g1' then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'tier1');
  end if;

  -- The rule this loan goes by: before the switch, the rule it was funded under; after, the tier rule for
  -- tiers 2 to 5 and the plain step for everyone the tiers do not apply to (legacy joiners, Indonesia).
  if v_funded < app_private.ladder5_from() then
    v_rule := case when coalesce(v_info->>'old_rule', 'step') = 'spin' and v_funded >= timestamptz '2026-11-28 00:00:00+07'
                   then 'spin' else 'step' end;
  elsif v_budget is not null then
    v_rule := 'tier';
  else
    v_rule := 'step';
  end if;

  -- The tier rule: which case this repayment is. The 7-day floor is checked first (a short loan repaid in
  -- its second half but under 7 days after funding still earns nothing).
  if v_rule = 'tier' then
    v_min_days := (app_private.ladder_rules()->>'early_min_days')::integer;
    -- On time is required for the step AND for the spin (a late part of a two-payment loan counts as late).
    -- grace: late by less than 48 hours after the end of the due day = half the step (below).
    v_case := case
      when l.repaid_at < v_funded + make_interval(days => v_min_days) then 'too_early'
      when not coalesce(app_private.is_loan_repaid_on_time(l), false) then
        case when app_private.is_loan_repaid_in_grace(l) then 'grace' else 'late' end
      when l.repaid_at >= coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours') then 'full'
      else 'early' end;
  end if;

  -- Not an approved borrower right now: a step or a tier-rule spin is not applied (the hold is recorded and
  -- the team re-runs it). A first-rules spin is saved waiting (below); the unlock job opens it only once
  -- they are approved again.
  if v_status is distinct from 'approved' and (v_rule = 'step' or (v_rule = 'tier' and v_case in ('full', 'early', 'grace'))) then
    insert into public.loan_growth_holds (loan_id, user_id, reason, detail, created_at, updated_at)
    values (p_loan, v_user, 'not_approved', v_status, p_now, p_now)
    on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = excluded.updated_at, resolved_at = null;
    return jsonb_build_object('status', 'not_approved', 'access', v_status, 'cs', v_cs);
  end if;

  if v_raw is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_raw);
  end if;

  -- A kind that does not fit the database's own rule: refused before anything is decided or written.
  if (case when p_kind in ('early', 'full') then 'tier' else p_kind end) <> v_rule then
    return jsonb_build_object('status', 'changed', 'reason', 'rule', 'rule', v_rule, 'cs', v_raw);
  end if;

  -- The rule's own "nothing" cases come BEFORE the pace engine (fix round 2026-11-30, review; spec 6f): a
  -- paced loan repaid under 7 days after funding, or after its due day, gets no catch-up either. Same
  -- answers, and the same recording on the loan, as the rule's own branches further down.
  if v_rule = 'tier' and v_case in ('too_early', 'late') then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', v_case)
      || case when v_case = 'too_early' then jsonb_build_object('counts_from', v_funded + make_interval(days => v_min_days)) else '{}'::jsonb end;
  end if;
  if v_rule = 'step' then
    v_counts_from := case
      when v_funded >= timestamptz '2026-11-27 00:00:00+07' then coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours')
      else v_funded + interval '48 hours' end;
    if l.repaid_at < v_counts_from then
      return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', v_counts_from);
    end if;
  end if;
  if v_rule in ('step', 'spin') and not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
    return jsonb_build_object('status', 'none', 'reason', 'late');
  end if;

  -- grace: a paced loan (the pace engine's own test, read only) repaid in grace gets nothing, as a late one
  -- did: the engine's catch-up has no half. Recorded on the loan; no half is saved.
  if v_rule = 'tier' and v_case = 'grace' and to_regclass('public.loan_pace_requests') is not null
     and exists (select 1 from public.loan_pace_requests r where r.loan_id = p_loan and r.paced_limit < v_cs)
     and app_private.pace_applies(v_user) then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'grace_paced', 'kind', 'grace');
  end if;

  -- The pace engine (20261129150000): a loan asked for at a paced limit below the stored limit does
  -- not raise the STORED limit; the engine gives its own catch-up instead and says what it did.
  v_hook := app_private.pace_growth_hook(v_user, p_loan, p_now);
  if v_hook is not null then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'pace') || v_hook;
  end if;

  -- From the switch, the month's cap covers every raise written to a borrower in tier 2 to 5, whatever rule
  -- the loan was funded under. What is left of it (waiting spins count as used):
  if v_budget is not null and (v_rule = 'tier' or p_now >= app_private.ladder5_from()) then
    v_left := floor(v_budget - app_private.spin_budget_used(v_user, p_now, null, true));
  end if;
  v_room := least(v_ceiling, 135) - v_at;

  if v_rule = 'tier' then
    if v_case in ('too_early', 'late') then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      return jsonb_build_object('status', 'none', 'reason', v_case)
        || case when v_case = 'too_early' then jsonb_build_object('counts_from', v_funded + make_interval(days => v_min_days)) else '{}'::jsonb end;
    end if;
    v_kind := v_case;
    v_cap := floor(least(v_left, v_room));
    if v_cap is null or v_cap <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      return jsonb_build_object('status', 'none', 'reason', case when v_left <= 0 then 'budget' else 'ceiling' end, 'kind', v_kind);
    end if;
    if v_case = 'grace' then
      -- Paid late, within 48 hours: half of what an on-time repayment would get now, in half dollars. The
      -- saved half (0 or 1) is added; whole dollars are paid, a half that is left over is saved.
      v_would := least(v_step_max, v_cap);
      select h.halves into v_halves from public.limit_half_steps h where h.user_id = v_user for update;
      v_halves := coalesce(v_halves, 0);
      v_total := floor(v_would)::integer + v_halves;
      v_pay := floor(v_total / 2);
      insert into public.limit_half_steps (user_id, halves, updated_at) values (v_user, v_total % 2, p_now)
      on conflict (user_id) do update set halves = excluded.halves, updated_at = excluded.updated_at;
      insert into public.loan_grace_steps (loan_id, user_id, would_step, paid, halves_before, halves_after, created_at)
      values (p_loan, v_user, v_would, v_pay, v_halves, v_total % 2, p_now)
      on conflict (loan_id) do nothing;
      v_grace := jsonb_build_object('would_step', v_would, 'paid', v_pay, 'half_saved', v_total % 2 = 1);
      if v_pay > 0 then
        v_to := v_at + v_pay;
        insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
        values (p_loan, v_user, 'step', v_at, v_to, p_now);
        v_claim := app_private.grant_raise_at(v_user, v_pay, 'step', p_loan, p_now, true);
        return jsonb_build_object('status', 'applied', 'spin', false, 'kind', 'grace', 'from_limit', v_at, 'to_limit', v_to,
          'claim', v_claim is not null, 'grace', v_grace);
      end if;
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      return jsonb_build_object('status', 'none', 'reason', 'grace_half_saved', 'kind', 'grace', 'grace', v_grace);
    end if;
    if v_case = 'full' then
      -- Held into its second half and paid on time: the tier's step, now.
      v_to := v_at + least(v_step_max, v_cap);
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'step', v_at, v_to, p_now);
      v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'step', p_loan, p_now, true);
      return jsonb_build_object('status', 'applied', 'spin', false, 'kind', 'full', 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
    end if;
    -- Paid early (7 days or more after funding): one spin, drawn here.
    v_drawn := least(app_private.spin_prize(v_odds_group, p_roll), v_early_max, v_cap);
    if v_drawn is null or v_drawn <= 0 then
      -- "Try again next time": a spin row with nothing on it (the wheel still turns), and one notch.
      insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
      values (v_user, p_loan, 0, 0, v_at, v_at, p_now, p_now, false, 'early');
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'spin', v_at, v_at, p_now);
      v_notch := app_private.sure_notch_at(v_user, 'spin', p_loan, p_now, false);
      return jsonb_build_object('status', 'none', 'reason', 'spin_lost', 'spin', true, 'kind', 'early', 'from_limit', v_at, 'to_limit', v_at)
        || case when v_notch is null then '{}'::jsonb else jsonb_build_object('notch', v_notch) end;
    end if;
    v_to := v_at + v_drawn;
  elsif p_kind = 'step' then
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
    -- On time is required (owner, 2026-11-30) for everyone who joined from 2026-09-01, also for a loan
    -- funded before the switch. Legacy joiners and Indonesia keep today's rule: lateness does not block
    -- their step.
    if not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'late');
    end if;
    -- A step is +$10 at most. Only a legacy borrower (joined before 2026-09-01) keeps the old ladder's
    -- bigger step ($20 -> $40); an Indonesian borrower who joined later does not. Anything larger is a
    -- caller's mistake, not a rule: refused loudly.
    if p_step_to > v_cs + (case when v_legacy then 20 else 10 end) then
      raise exception 'step from % to % is larger than this borrower''s ladder allows', v_cs, p_step_to using errcode = '22023';
    end if;
    -- (the caller names the step from the stored limit; it is added to the limit they have earned)
    v_to := greatest(v_at, least(v_at + floor(p_step_to) - v_cs, v_ceiling, 135));
    if v_left is not null then
      -- A loan funded before the switch, written after it: what is left of the month, one tier step at most.
      v_to := least(v_to, v_at + greatest(least(v_left, v_step_max), 0));
    end if;
    if v_to <= v_at then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', case when v_room > 0 and v_left is not null and v_left <= 0 then 'budget' else 'ceiling' end);
    end if;
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'step', v_at, v_to, p_now);
    update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
    v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'step', p_loan, p_now, v_budget is not null);
    return jsonb_build_object('status', 'applied', 'spin', false, 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
  else
    -- The first spin rules (a loan funded before the switch): +$2 to +$5, one saved +$1 from the bank on top.
    -- On time is required here too (owner, 2026-11-30; nobody on this rule is a legacy joiner or Indonesian,
    -- but the same test is kept): a loan paid after its due day gets no spin.
    if not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'late');
    end if;
    v_kind := 'spin';
    v_drawn := least(floor(p_drawn), 5);
    if exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = v_user) then
      v_bonus := 1;
    end if;
    if v_room <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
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
        -- Written after the switch: what is left of the month, one tier step at most.
        v_cap := least(v_cap, v_left, v_step_max);
      end if;
    end if;
    v_to := v_at + v_cap;
  end if;

  -- A spin row that carries a raise (a first-rules spin, or a won tier spin). It opens 72 hours after
  -- funding and 72 hours after their last spin (next_spin_open_at); a borrower who is not approved right
  -- now always waits.
  v_open := coalesce(app_private.next_spin_open_at(v_user, v_funded, p_loan), p_now);
  update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
  if v_wait or v_status is distinct from 'approved' or v_open > p_now then
    insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
    values (v_user, p_loan, v_drawn, v_bonus, v_at, v_to, v_open, null, true, v_kind);
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'spin', v_at, v_to, p_now);
    if v_bonus = 1 then
      perform app_private.bank_take_one(v_user);
    end if;
    -- A spin waiting for the month's cap: the answer names when the month next has room, not a time
    -- that has already passed (the repay screen and the team message show it).
    return jsonb_build_object('status', 'waiting', 'spin', true, 'kind', v_kind, 'from_limit', v_at, 'to_limit', v_to,
      'unlocks_at', case when v_wait then greatest(v_open, coalesce(app_private.budget_frees_at(v_user, p_now), v_open)) else v_open end);
  end if;

  -- Opens now. The spin row first: the limit-up message (pg_net, after commit) looks for it.
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (v_user, p_loan, v_drawn, v_bonus, v_at, v_to, p_now, p_now, false, v_kind);
  insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
  values (p_loan, v_user, 'spin', v_at, v_to, p_now);
  if v_bonus = 1 then
    perform app_private.bank_take_one(v_user);
  end if;
  v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'spin', p_loan, p_now, v_budget is not null);
  return jsonb_build_object('status', 'applied', 'spin', true, 'kind', v_kind, 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
end;
$function$;

revoke all on function app_private.apply_loan_progression_core_at(uuid, text, numeric, numeric, numeric, timestamptz, numeric) from public, anon, authenticated;

-- ── 4. the borrower's notice (gate open: my_limit_notice runs this body) ─────────────────────────────────
-- 20261129100000's my_limit_notice_ladder with two changes (marked "grace"):
--   late         a loan repaid in grace (one with a public.loan_grace_steps row) is no longer counted here:
--                it did grow (or saved a half), so "did not grow" would be wrong
--   grace        NEW: their latest fully repaid loan in the last 30 days was repaid in grace (a grace row),
--                and nothing was repaid after it. The app shows "You paid a little late, so your Moodeng grew
--                half as much this time."
--   grace_since  when that loan was repaid
--   Both keys are sent ONLY when it is true: every other answer is exactly what it was (same five keys;
--   signed out {"show": false, "late": false}).
-- "late" stays a boolean in every answer (src/lib/ladderGate.ts reads the gate from it).
create or replace function app_private.my_limit_notice_ladder()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id, app_private.effective_limit(u.cs) as cs, app_private.limit_ceiling(u.id) as info,
      -- "legacy" here = a late repayment still grows their limit: joined before 2026-09-01, or Indonesia
      ((u.created_at is not null and u.created_at < app_private.ladder_legacy_before())
        or coalesce(u.market = 'ID' and app_private.is_id_exempt(u.id), false)) as legacy
    from public.users u where u.id = auth.uid()
  ),
  rule as (
    select me.id, me.cs, me.legacy,
      coalesce(floor(app_private.safe_num(me.info->>'ceiling')), 1000) as ceiling,
      app_private.grows_on_tier(me.info) as budget,
      coalesce(me.info->>'old_rule', 'step') = 'spin' as old_spin,
      coalesce(me.info->>'group', '') = 'g1' as tier1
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
      and not (rule.old_spin and l.funded_at >= timestamptz '2026-11-28 00:00:00+07' and l.funded_at < app_private.ladder5_from())
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and l.repaid_at < case
        when rule.budget and l.funded_at >= app_private.ladder5_from()
          then l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
        when l.funded_at >= timestamptz '2026-11-27 00:00:00+07' then app_private.loan_reward_from_at(l)
        else l.funded_at + interval '48 hours'
      end
      and l.repaid_at > now() - interval '30 days'
  ),
  -- "paid late, so the limit did not grow this time": a full-limit loan fully repaid after its due day in
  -- the last 30 days, the limit has not grown since and is below the ceiling. Not for legacy joiners or
  -- Indonesia (late does not block them) and not for tier 1. grace: not a loan repaid in grace.
  late as (
    select max(l.repaid_at) as at from public.loans l, rule
    where l.borrower_user_id = rule.id and l.repayment_status = 'Paid' and l.refunded_at is null and not coalesce(l.is_test, false)
      and not rule.legacy and not rule.tier1
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and not coalesce(app_private.is_loan_repaid_on_time(l), false)
      and l.repaid_at > now() - interval '30 days'
      and not exists (select 1 from public.loan_grace_steps g where g.loan_id = l.id)
  ),
  -- grace: their latest fully repaid loan (last 30 days) was repaid in grace, and nothing was repaid since.
  grace as (
    select max(l.repaid_at) as at from public.loans l, rule
    where l.borrower_user_id = rule.id and l.repayment_status = 'Paid' and l.refunded_at is null and not coalesce(l.is_test, false)
      and not rule.legacy and not rule.tier1
      and l.repaid_at > now() - interval '30 days'
      and exists (select 1 from public.loan_grace_steps g where g.loan_id = l.id)
      and not exists (
        select 1 from public.loans l2
        where l2.borrower_user_id = rule.id and l2.repayment_status = 'Paid' and l2.refunded_at is null
          and not coalesce(l2.is_test, false) and l2.repaid_at > l.repaid_at)
  )
  select case when rule.id is null then jsonb_build_object('show', false, 'late', false)
    else jsonb_build_object(
      'show', (select at from reset) is not null or (select at from fast) is not null,
      'limit', rule.cs,
      'since', greatest((select at from reset), (select at from fast)),
      'late', (select at from late) is not null,
      'late_since', (select at from late))
      -- grace: the two keys only when it is true (every other answer keeps exactly its five keys)
      || case when (select at from grace) is not null
              then jsonb_build_object('grace', true, 'grace_since', (select at from grace)) else '{}'::jsonb end
  end
  from (select 1) one left join rule on true;
$function$;

revoke all on function app_private.my_limit_notice_ladder() from public, anon, authenticated;

-- ── 5. fresh income after a late repayment ─────────────────────────────────────────────────────────────
-- 20261130120500's income_refresh_state with the late mark added (marked "late"). Gate closed, or no late
-- repayment: the same answer as before, key for key. Gate open and a late repayment that nothing newer has
-- answered: {"days": N, "stale": true, "proof_at": ..., "late": true}, also when income_refresh_days is off
-- and when they never sent any proof.
create or replace function public.income_refresh_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  raw text := (select btrim(s.value) from public.telegram_bot_settings s where s.key = 'income_refresh_days');
  v_days integer := case when raw ~ '^[0-9]{1,4}$' then raw::integer else 0 end;
  v_proof timestamptz;
  v_newer boolean;
  v_late_at timestamptz;
  v_late boolean := false;
begin
  -- late: their latest late repayment (grace or later; not on time) since the rule started, unless they sent
  -- income information after it that was approved, or is not decided yet and was not sent back.
  if me is not null and app_private.ladder_live() then
    select max(coalesce(l.repaid_at, l.updated_at)) into v_late_at
    from public.loans l
    where l.borrower_user_id = me and l.funded_at is not null
      and app_private.is_loan_fully_repaid(l)
      and not coalesce(app_private.is_loan_repaid_on_time(l), false)
      and coalesce(l.repaid_at, l.updated_at) >= (select greatest(d.functions_deployed_at, d.grace_rules_from) from public.ladder_deploy_state d);
    v_late := v_late_at is not null and not exists (
      select 1 from public.income_documents d
      where d.user_id = me and d.created_at > v_late_at
        and (d.decision = 'approved' or (d.decision is null and coalesce(d.verdict, '') <> 'resend')));
  end if;
  if me is null or (v_days <= 0 and not v_late) then
    return jsonb_build_object('days', greatest(v_days, 0), 'stale', false, 'proof_at', null);
  end if;
  select max(d.created_at) into v_proof from public.income_documents d
  where d.user_id = me
    and (d.decision = 'approved' or (d.decision is null and d.status = 'done' and d.verdict = 'looks_good'));
  v_newer := v_proof is not null and exists (
    select 1 from public.income_documents d
    where d.user_id = me and d.created_at > v_proof and d.decision is null
      and coalesce(d.verdict, '') <> 'resend');
  return jsonb_build_object(
    'days', greatest(v_days, 0),
    'stale', v_late or (v_days > 0 and v_proof is not null and v_proof < now() - make_interval(days => v_days) and not v_newer),
    'proof_at', v_proof)
    || case when v_late then jsonb_build_object('late', true) else '{}'::jsonb end;
end;
$$;
revoke all on function public.income_refresh_state() from public, anon;
grant execute on function public.income_refresh_state() to authenticated;

reset lock_timeout;
