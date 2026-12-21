-- Early repay = play to grow, for EVERY loan repaid from now on (owner, 2026-12-01: "someone who repays super early
-- must NOT get a direct limit raise; they play games to grow it a little at a time").
--
-- WHY: the growth step and the notice kept the OLD 48-hour rule for loans FUNDED before 2026-11-27 (hardcoded
-- timestamptz '2026-11-27 00:00:00+07'). On 2026-12-01 a loan funded 11-25 (14 days) was repaid on day 6 and got
-- +$5 waiting to be claimed plus "🎁 your +$X is waiting, tap to claim". The team corrected it by hand. 44 open loans
-- were still on that rule (9 of them shorter than 14 days, so their 2nd half starts before day 7).
--
-- THE RULE (only the REPAYMENT time decides now; the funding date no longer exempts anyone):
--   a loan repaid from app_private.early_rule_all_from() (the cutover; default = when this file is applied):
--     step rule (loans funded before ladder5_from, legacy joiners, Indonesia): the step counts only from the LATER of
--       the loan's 2nd half (app_private.loan_reward_from_at) and 7 days after funding (ladder_rules().early_min_days).
--       Sooner: 'none' / 'too_early', nothing raised, nothing written (re-runnable), so no claim row and no
--       "your +$X is waiting" message (that message only ever follows a limit_claims row, app_private.grant_raise_at).
--     first spin ladder (old_rule 'spin', funded 2026-11-28 .. ladder5_from): the spin counts only from 7 days after
--       funding. Sooner: 'none' / 'too_early', nothing written.
--     tier rule (funded from ladder5_from): unchanged (it already has the 7-day floor, spin, step and grace half).
--   a loan repaid BEFORE the cutover: exactly as before (and every raise already given stays given: 'already').
--   NOT delivered for loans funded before ladder5_from (see the report): the "day 7 to the 2nd half = one limit spin"
--   and "late by under 48 hours = half a step" cases. Those exist only in the tier rule, whose kind the edge function
--   chooses from the funding date; old-rule loans in that window get nothing (play to grow) and late ones nothing.
--
-- THE SWITCH: telegram_bot_settings 'early_rule_all_from' = an ISO time (set here once, to now(), only when the row
-- is missing: running this file twice does not move it). ROLLBACK: update it to '' (empty) = 'infinity' = the old
-- rule for every loan repaid after that. Growth follows at once: the edge growth step leaves this rule to the
-- database (_shared/creditProgression.ts passes earlyRuleForAll: false). The screens and the Messenger loan-timing
-- bot mirror it with a constant (EARLY_RULE_ALL_FROM = 2026-12-01 12:00 Bangkok in src/lib/creditLeveling.ts and
-- supabase/functions/_shared/creditAndPoints.ts): set that to Infinity too and redeploy for their wording.
--
-- RE-CREATED (the newest definitions, everything else byte-identical; the build script counts every swap):
--   app_private.apply_loan_progression_core_at   from 20261201180000_grace_half_step.sql, with the one swap that
--     20261202030000_month_cap_from_gate.sql made in the live body (ladder5_from() -> month_cap_from() in the month's
--     cap test) kept, plus: one "when l.repaid_at >= app_private.early_rule_all_from()" line in each of the two step
--     timing cases, and one too_early block for the first spin ladder.
--   app_private.my_limit_notice_ladder           from 20261201180000_grace_half_step.sql, plus the same "when" line in
--     the "repaid too early" test (with the spin ladder's 7-day floor) and the spin ladder's exemption ended for
--     loans repaid from the cutover. Its answer keeps exactly the same keys.
--   NOT re-created: app_private.my_limit_notice_staging (runs only while the ladder gate is CLOSED, which is exactly
--     staging; the gate is open since 2026-12-01 09:13 Bangkok) and the pace engine (it already calls a repayment
--     "early" by the 2nd half alone, whatever the funding date: app_private.pace_level_at / pace_growth_hook).
--
-- NEW:
--   app_private.early_rule_all_from()            the cutover; empty / missing / unreadable = 'infinity' (off). Never raises.
--   app_private.early_rule_counts_from(loan, spin)  when a repayment from the cutover starts to count.
--   app_private.pace_bump_preview_at(user, now) and public.my_pace_bump()   read only: what the quest on offer
--     (public.my_pace) would add right now, with the same caps as app_private.pace_complete_at (the stored limit,
--     the ceiling, what is left of the tier's 30-day number). {"bump": n} or null (no quest). Writes nothing,
--     establishes nothing (it reads the level the way my_pace() does with no argument).
--   loan_notification_type 'early_repay_play'    once-per-loan marker for the "Repaid early, play to grow" Messenger
--     text (loan-repayment-received-notification), switch telegram_bot_settings 'early_repay_play_msg' (on | off).
--
-- APPLY: after every migration on staging up to 20261202070000_proof_required.sql (filename order). Safe to run twice.
-- REDEPLOY (edge; every function that bundles _shared/creditAndPoints.ts, loanDeadline.ts or messengerLoanTiming.ts):
--   confirm-loan-payment, admin-call-approvals (growth), loan-repayment-received-notification (Messenger text +
--   check-in), sendpulse-events + admin-messenger (loan-timing bot, auto-pay timing), and, unchanged in behaviour
--   but bundling the edited shared files: admin-fund-loan, check-loan-input, kyc-cross-check, loan-access,
--   loan-request-telegram-notification, sendpulse-messenger-verify, stableyard-deposit-address, telegram-webhook,
--   video-call-reminders.
-- Tests: supabase/tests/early_rule_all.chain.test.sql (full chain, once and twice).

set lock_timeout = '5s';

-- ── 1. the switch ─────────────────────────────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value, description)
values ('early_rule_all_from', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'Loans repaid from this time follow the early-repay rules whatever their funding date (no step before the 2nd half and day 7). Empty = off (old 48-hour rule for loans funded before 2026-11-27).')
on conflict (key) do nothing;

insert into public.telegram_bot_settings (key, value, description)
values ('early_repay_play_msg', 'on', 'Messenger "Repaid early, play to grow" text after a repayment too early to grow the limit: on | off')
on conflict (key) do nothing;

alter type public.loan_notification_type add value if not exists 'early_repay_play';

create or replace function app_private.early_rule_all_from()
returns timestamptz
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_raw text;
begin
  select btrim(s.value) into v_raw from public.telegram_bot_settings s where s.key = 'early_rule_all_from';
  if v_raw is null or v_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    return 'infinity'::timestamptz;
  end if;
  return v_raw::timestamptz;
exception when others then
  return 'infinity'::timestamptz;
end;
$function$;

-- When a repayment made from the cutover starts to count. p_spin (the first spin ladder): 7 days after funding.
-- Otherwise the later of the loan's 2nd half (48 hours at the least, as loan_reward_from_at) and 7 days after funding.
create or replace function app_private.early_rule_counts_from(p_loan public.loans, p_spin boolean default false)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when p_loan.funded_at is null then null
    when coalesce(p_spin, false) then p_loan.funded_at + make_interval(days => x.d)
    else greatest(coalesce(app_private.loan_reward_from_at(p_loan), p_loan.funded_at + interval '48 hours'),
                  p_loan.funded_at + make_interval(days => x.d))
  end
  from (select coalesce(nullif(app_private.ladder_rules()->>'early_min_days', '')::integer, 7) as d) x;
$function$;

revoke all on function app_private.early_rule_all_from() from public, anon, authenticated;
revoke all on function app_private.early_rule_counts_from(public.loans, boolean) from public, anon, authenticated;

-- ── 2. the growth step ────────────────────────────────────────────────────────────────────────────────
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
      when l.repaid_at >= app_private.early_rule_all_from() then app_private.early_rule_counts_from(l, false)
      when v_funded >= timestamptz '2026-11-27 00:00:00+07' then coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours')
      else v_funded + interval '48 hours' end;
    if l.repaid_at < v_counts_from then
      return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', v_counts_from);
    end if;
  end if;
  -- early rule for all (20261202080000): a first-spin-ladder loan repaid from the cutover earns its spin only
  -- from 7 days after funding (sooner: nothing, nothing written, like the step's too_early above).
  if v_rule = 'spin' and l.repaid_at >= app_private.early_rule_all_from()
     and l.repaid_at < app_private.early_rule_counts_from(l, true) then
    return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', app_private.early_rule_counts_from(l, true));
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
  if v_budget is not null and (v_rule = 'tier' or p_now >= app_private.month_cap_from()) then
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
      when l.repaid_at >= app_private.early_rule_all_from() then app_private.early_rule_counts_from(l, false)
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

-- ── 3. the borrower's notice (gate open: public.my_limit_notice runs this body) ──────────────────────────────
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
      and not (rule.old_spin and l.funded_at >= timestamptz '2026-11-28 00:00:00+07' and l.funded_at < app_private.ladder5_from()
               and not l.repaid_at >= app_private.early_rule_all_from())
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and l.repaid_at < case
        when rule.budget and l.funded_at >= app_private.ladder5_from()
          then l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
        when l.repaid_at >= app_private.early_rule_all_from() then app_private.early_rule_counts_from(l,
          rule.old_spin and l.funded_at >= timestamptz '2026-11-28 00:00:00+07' and l.funded_at < app_private.ladder5_from())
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

-- ── 4. what the quest on offer would add (the "Repaid early" card shows it) ──────────────────────────────────
-- The same numbers as app_private.pace_complete_at, read only: the level's bump, never past the stored limit or the
-- ceiling (from the paced limit), never past what is left of the tier's 30-day number. Null = no quest on offer
-- (level 0, the engine off for them, no active quest). It reads the level as public.my_pace() does with no argument:
-- looking writes nothing and establishes nothing.
create or replace function app_private.pace_bump_preview_at(p_user uuid, p_now timestamptz)
returns integer
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_level integer := app_private.pace_level_at(p_user, p_now, false);
  v_cs numeric;
  v_from numeric;
  v_bump numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_budget numeric;
begin
  if v_level = 0 or app_private.pace_quest_at(p_user, p_now, false) is null then
    return null;
  end if;
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if v_cs is null then
    return null;
  end if;
  v_from := app_private.paced_limit_at(p_user, p_now, false);
  v_bump := greatest(coalesce((app_private.pace_rules()->'bump_usd'->>(v_level::text))::integer, 0), 0);
  v_info := app_private.limit_ceiling(p_user);
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  v_bump := least(v_bump, greatest(least(v_cs, coalesce(v_ceiling, v_cs)) - v_from, 0));
  select b.budget_usd into v_budget from app_private.growth_budget(v_info) b limit 1;
  if v_budget is not null then
    v_bump := least(v_bump, greatest(floor(v_budget - app_private.spin_budget_used(p_user, p_now, null, true)), 0));
  end if;
  return floor(v_bump)::integer;
end;
$function$;

revoke all on function app_private.pace_bump_preview_at(uuid, timestamptz) from public, anon, authenticated;

-- {"bump": 2} (what the quest on offer adds now, 0 when a cap leaves nothing) or null (no quest; signed out).
create or replace function public.my_pace_bump()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null
    else (select case when b is null then null else jsonb_build_object('bump', b) end
          from (select app_private.pace_bump_preview_at(auth.uid(), now()) as b) x)
  end;
$function$;

revoke all on function public.my_pace_bump() from public, anon;
grant execute on function public.my_pace_bump() to authenticated;

reset lock_timeout;
