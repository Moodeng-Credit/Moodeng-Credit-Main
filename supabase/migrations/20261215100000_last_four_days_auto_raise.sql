-- The last four days: the full raise lands by itself (owner, 2026-12-11/12).
--
-- THE RULE (TIERS 4 AND 5 ONLY, owner 2026-12-14: "only tier 4 and 5"; a loan FUNDED from the switch):
--   repaid in the last four days before the due day (and on the due day), on time
--       -> the tier's step, and it LANDS AT ONCE: earned and claimed in the same transaction, no "Claim" tap.
--          The borrower is told "your limit is now $X". Then one Pandesal spin (points only).
--   repaid earlier, 7 days or more after funding, on time
--       -> the limit spin, as today (and the +$1 floor of 20261206190000 when it wins nothing).
--   repaid under 7 days after funding, or with the month used up, or at the top
--       -> as today for the limit; plus one Pandesal spin when the loan got no limit wheel.
--   Until now the step was earned from the start of the loan's 2nd half. The 2nd half stays the floor: the
--   new start is the LATER of the 2nd half and 00:00 (the loan's zone) four days before the due day, so a
--   short loan is never easier than before.
--
-- TIERS 2 AND 3 are not on the rule (app_private.last4_groups): their step still counts from the 2nd half and is
-- claimed, exactly as before, whenever the loan was funded. The tier is the borrower's tier when it is asked
-- (app_private.limit_ceiling), as everywhere else in the growth step.
--
-- WHAT DOES NOT CHANGE: app_private.loan_reward_from_at (Pandesal, the pace engine, the jar, legacy joiners'
-- and Indonesia's step all keep the 2nd half), the 7-day floor, grace, the 30-day number, the ceilings, the
-- +$1. A loan funded BEFORE the switch keeps the date it was shown, and its raise is claimed as today.
--
-- SWITCH. telegram_bot_settings 'last_four_days_from' (a timestamp; loans funded from it). Missing or
-- unreadable = off, and everything below answers exactly as before. NOT inserted here.
--   on:  insert into public.telegram_bot_settings (key, value) values ('last_four_days_from', '<time>')
--        on conflict (key) do update set value = excluded.value;
--   off: delete from public.telegram_bot_settings where key = 'last_four_days_from';
-- The bots' copy of the date is LAST_FOUR_DAYS_FROM (supabase/functions/_shared/creditAndPoints.ts): set it
-- to the same moment and redeploy the functions that use it. The app shows the database's dates.
--
-- The number of days is public.ladder_settings.rules->>'full_last_days' (default 4, 1 to 14).
--
-- NO RAISE WITHOUT INCOME PROOF (20261214130000_raise_needs_proof and the three after it) comes first: a
-- borrower whose proof is missing gets this raise as a WAITING claim through app_private.grant_raise_at (the
-- one writer), with the "your raise is waiting" message that asks for the proof. Nothing lands by itself for
-- them, and public.my_limit_growth does not say "full_auto" to them. Once the proof is in they claim it as any
-- other waiting raise. raise_needs_proof off = no borrower is held back here.
--
-- The three function bodies at the end are the LIVE ones (read from the database on 2026-12-12, compared again
-- on 2026-12-14 after the proof, payday + 1 and scorecard migrations: unchanged) with the marked lines changed;
-- nothing else in them is touched. Read them again before applying if anything has redefined them since.

-- ── 1. The switch and the date ────────────────────────────────────────────────────────────────────────────
create or replace function app_private.last4_from()
returns timestamptz
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_raw text;
begin
  select btrim(s.value) into v_raw from public.telegram_bot_settings s where s.key = 'last_four_days_from';
  if v_raw is null or v_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    return 'infinity'::timestamptz;
  end if;
  return v_raw::timestamptz;
exception when others then
  return 'infinity'::timestamptz;
end;
$function$;

revoke all on function app_private.last4_from() from public, anon, authenticated;

create or replace function app_private.last4_days()
returns integer
language sql
stable
security definer
set search_path to ''
as $function$
  select app_private.rule_int((select s.rules->>'full_last_days' from public.ladder_settings s limit 1), 4, 1, 14);
$function$;

revoke all on function app_private.last4_days() from public, anon, authenticated;

-- The tiers on the rule. One place to change it.
create or replace function app_private.last4_groups()
returns text[]
language sql
immutable
set search_path to ''
as $function$
  select array['g4', 'g5']::text[];
$function$;

revoke all on function app_private.last4_groups() from public, anon, authenticated;

-- This loan goes by the last-four-days rule: funded from the switch, and its borrower is in tier 4 or 5.
-- (The tier is only read for a loan funded from the switch: with the switch off nothing new is read.)
create or replace function app_private.loan_on_last4(l public.loans)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when coalesce(l.funded_at >= app_private.last4_from(), false)
      then coalesce(app_private.limit_ceiling(l.borrower_user_id)->>'group', '') = any (app_private.last4_groups())
    else false
  end;
$function$;

revoke all on function app_private.loan_on_last4(public.loans) from public, anon, authenticated;

-- From when a repayment of this loan earns the tier's full step. A loan on the rule: the later of the 2nd
-- half and 00:00 (the loan's zone) N days before its final due day. Every other loan: the 2nd half, the
-- expression the growth step used until now.
create or replace function app_private.loan_full_from_at(l public.loans)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when app_private.loan_on_last4(l) then
      greatest(
        coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours'),
        -- loan_day_end(day) is 00:00 of the day after: the day before the first counted day ends at its start.
        app_private.loan_day_end((l.due_date at time zone 'UTC')::date - (app_private.last4_days() + 1), l.due_timezone))
    else coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours')
  end;
$function$;

revoke all on function app_private.loan_full_from_at(public.loans) from public, anon, authenticated;

-- ── 2. A raise that lands by itself ───────────────────────────────────────────────────────────────────────
-- "Your limit is now $X" (the plain limit-up message, the one private.notify_limit_up sends). A claim made by
-- the database is silent there (moodeng.limit_claiming), so the automatic raise says it here.
create or replace function app_private.tell_limit_landed(p_user uuid, p_from numeric, p_to numeric)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_user is null or p_to is null or p_from is null or p_to <= p_from then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('action', 'limit_up', 'userId', p_user, 'from', p_from, 'to', p_to),
    timeout_milliseconds := 30000);
exception when others then
  raise warning 'tell_limit_landed failed: %', sqlerrm;
end;
$function$;

revoke all on function app_private.tell_limit_landed(uuid, numeric, numeric) from public, anon, authenticated;

-- Earned and claimed in one go. The raise is written as a limit_claims row like every other (so the month,
-- the admin history and the pace engine's "claimed" sum read it the same way) and claimed at once through
-- app_private.claim_limit_increase_at, which keeps every one of its own refusals: a borrower who is overdue
-- elsewhere, on hold, or at the ceiling keeps the raise WAITING and is told so, exactly as today.
-- Income proof missing (app_private.raise_proof_state): nothing is tried here, the raise goes through
-- app_private.grant_raise_at as a waiting claim, which also sends the one message that asks for the proof.
-- Answers { landed, waiting, claim_id }. The growth step says "auto" only when ALL of it landed; a part
-- that waits makes it an ordinary claim on screen. The caller holds the borrower's row lock.
create or replace function app_private.grant_raise_auto_at(p_user uuid, p_amount numeric, p_source text, p_ref uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_from numeric;
  v_res jsonb;
  v_landed numeric := 0;
begin
  if p_user is null or p_amount is null or p_amount <= 0 then
    return jsonb_build_object('landed', 0, 'waiting', 0);
  end if;
  -- (as app_private.grant_raise_at: tier 1 never grows by any path)
  if (app_private.limit_ceiling(p_user)->>'group') = 'g1' then
    raise warning 'grant_raise_auto_at: nothing granted to % (tier 1 never grows); source %', p_user, p_source;
    return jsonb_build_object('landed', 0, 'waiting', 0);
  end if;
  if app_private.limit_claims_on() and app_private.raise_proof_state(p_user) <> 'ok' then
    v_id := app_private.grant_raise_at(p_user, p_amount, p_source, p_ref, p_now, true);
    return jsonb_build_object('landed', 0, 'waiting', p_amount, 'claim_id', v_id);
  end if;
  select app_private.effective_limit(u.cs) into v_from from public.users u where u.id = p_user;
  if not app_private.limit_claims_on() then
    -- Claims are off: the raise is applied directly, as app_private.grant_raise_at does (the limit-up trigger tells them).
    update public.users set cs = least(app_private.effective_limit(cs) + p_amount, 135) where id = p_user;
    return jsonb_build_object('landed', p_amount, 'waiting', 0);
  end if;
  insert into public.limit_claims (user_id, amount, source, ref, earned_at, budget_at_earn)
  values (p_user, p_amount, p_source, p_ref, p_now,
          (select b.budget_usd from app_private.growth_budget(app_private.limit_ceiling(p_user)) b limit 1))
  returning id into v_id;
  v_res := app_private.claim_limit_increase_at(p_user, v_id, p_now);
  v_landed := least(greatest(coalesce(app_private.safe_num(v_res->>'claimed'), 0), 0), p_amount);
  if v_landed > 0 then
    perform app_private.tell_limit_landed(p_user, v_from, v_from + v_landed);
  end if;
  if v_landed < p_amount then
    perform app_private.tell_limit_earned(p_user, p_amount - v_landed, v_id);
  end if;
  return jsonb_build_object('landed', v_landed, 'waiting', p_amount - v_landed, 'claim_id', v_id);
end;
$function$;

revoke all on function app_private.grant_raise_auto_at(uuid, numeric, text, uuid, timestamptz) from public, anon, authenticated;

-- ── 3. The Pandesal spin after a repayment ────────────────────────────────────────────────────────────────
-- A loan on the rule, fully repaid ON TIME at the full limit, 7 days or more after funding, that got no limit
-- wheel (no limit_boost_spins row): the step that landed, the month used up, the top, a paced loan. It earns
-- the day's extra Pandesal spin, the one a repayment under 7 days already earns (app_private.daily_quick_repay,
-- whose tests these are; that one keeps its own under-7-days and 48-hour tests). Points only. Tiers 2 to 5.
create or replace function app_private.daily_repay_spin(l public.loans, p_cs numeric)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    app_private.loan_on_last4(l)
    -- loan_on_last4 is tiers 4 and 5 only; the list below keeps legacy joiners and Indonesia out whatever it says
    and coalesce(app_private.limit_ceiling(l.borrower_user_id)->>'group', '') in ('g2', 'g3', 'g4', 'g5')
    and l.borrower_user_id is not null and l.refunded_at is null and not coalesce(l.is_test, false)
    and l.repayment_status::text = 'Paid' and l.repaid_at is not null and l.funded_at is not null
    and l.repaid_at >= l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
    and coalesce(app_private.is_loan_repaid_on_time(l), false)
    and coalesce(l.loan_amount, 0) >= least(
          app_private.effective_limit(p_cs),
          app_private.effective_limit(coalesce(nullif(l.limit_when_requested, 0), l.credit_limit_at_repayment, p_cs)))
    and l.lender_user_id is distinct from l.borrower_user_id
    and (l.lender_user_id is null
         or not coalesce(l.lender_user_id = any(app_private.linked_user_ids(l.borrower_user_id)), true))
    and not exists (select 1 from public.limit_boost_spins s where s.loan_id = l.id),
    false);
$function$;

revoke all on function app_private.daily_repay_spin(public.loans, numeric) from public, anon, authenticated;

create or replace function app_private.daily_early_loan(p_user uuid, p_now timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_valid integer := app_private.pe_int(app_private.daily_cfg()->>'early_valid_days', 2, 1, 14);
  v_id uuid;
begin
  if not app_private.ladder_live() then
    return null;
  end if;
  select l.id into v_id
  from public.loans l join public.users u on u.id = l.borrower_user_id
  where l.borrower_user_id = p_user
    and l.funded_at >= app_private.ladder5_from()
    and l.repaid_at <= p_now
    and app_private.pe_day(l.repaid_at) > app_private.pe_day(p_now) - v_valid
    -- last four days (20261215100000): also a counted on-time repayment that got no limit wheel.
    and (app_private.daily_quick_repay(l, u.cs) or app_private.daily_repay_spin(l, u.cs))
    and not exists (select 1 from public.daily_spins s where s.loan_id = l.id)
  order by l.repaid_at, l.id
  limit 1;
  if v_id is null or not app_private.daily_tier_rule(p_user) then
    return null;
  end if;
  return v_id;
end;
$function$;

revoke all on function app_private.daily_early_loan(uuid, timestamptz) from public, anon, authenticated;

-- ── 4. The growth step (live body; the three marked places) ───────────────────────────────────────────────
create or replace function app_private.apply_loan_progression_core_at(p_loan uuid, p_kind text, p_expected_cs numeric, p_step_to numeric, p_drawn numeric, p_now timestamp with time zone, p_roll numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- last four days (2026-12-13)
  v_auto jsonb;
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
      -- last four days (20261215100000): a loan funded from the switch earns the step only from the start of
      -- the 4th day before its due day (never sooner than the 2nd half). Every other loan: the 2nd half, as before.
      when l.repaid_at >= app_private.loan_full_from_at(l) then 'full'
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
      -- last four days (20261215100000): on a loan funded from the switch the step LANDS at once (earned and
      -- claimed in this transaction). Whatever could not land (overdue elsewhere, a hold, the ceiling) waits
      -- to be claimed, as every raise does today.
      if app_private.loan_on_last4(l) then
        v_auto := app_private.grant_raise_auto_at(v_user, v_to - v_at, 'step', p_loan, p_now);
        return jsonb_build_object('status', 'applied', 'spin', false, 'kind', 'full', 'from_limit', v_at, 'to_limit', v_to,
          'claim', coalesce((v_auto->>'waiting')::numeric, 0) > 0, 'auto', coalesce((v_auto->>'landed')::numeric, 0) > 0 and coalesce((v_auto->>'waiting')::numeric, 0) <= 0);
      end if;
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

-- ── 5. What the app shows for the open loan (live body; the two marked places) ────────────────────────────
create or replace function public.my_limit_growth(p_loan uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_on boolean := now() >= app_private.repay_plus_one_from();
  v_cs numeric;
  v_room jsonb;
  v_reason text;
  v_core_ok boolean;
  v_left numeric;
  v_ceiling numeric;
  v_at numeric;
  v_base numeric;
  v_cap numeric;
  v_step numeric;
  l public.loans%rowtype;
  v_found boolean := false;
  v_open jsonb;
  v_early numeric := 0;
  v_full numeric := 0;
  v_grace numeric := 0;
  v_spin boolean := false;
  v_tier_rule boolean;
  v_spin_rule boolean := false;
  v_loan_paced boolean := false;
  v_min_days integer := (app_private.ladder_rules()->>'early_min_days')::integer;
  v_full_from timestamptz;
  v_due_at timestamptz;
  v_grace_until timestamptz;
  v_phase text;
  v_none text;
  v_halves integer;
begin
  if v_uid is null then
    return jsonb_build_object('on', false, 'tier', null);
  end if;
  select u.cs into v_cs from public.users u where u.id = v_uid;
  if not found then
    return jsonb_build_object('on', false, 'tier', null);
  end if;

  -- The loan: the one asked for (theirs only), or the one due first.
  if p_loan is not null then
    select * into l from public.loans x
    where x.id = p_loan and x.borrower_user_id = v_uid and x.funded_at is not null and x.refunded_at is null
      and not coalesce(x.is_test, false) and x.loan_status::text = 'Lent'
      and coalesce(x.repayment_status::text, 'Unpaid') <> 'Paid';
    v_found := found;
  else
    select * into l from public.loans x
    where x.borrower_user_id = v_uid and x.funded_at is not null and x.refunded_at is null
      and not coalesce(x.is_test, false) and x.loan_status::text = 'Lent'
      and coalesce(x.repayment_status::text, 'Unpaid') <> 'Paid'
    order by x.due_date, x.funded_at
    limit 1;
    v_found := found;
  end if;

  v_room := app_private.repay_plus_one_room(v_uid, v_now, case when v_found then l.id end);
  v_reason := v_room->>'reason';
  if v_reason = 'no_tier' or v_room->>'tier' is null then
    return jsonb_build_object('on', false, 'tier', null);
  end if;
  v_left := app_private.safe_num(v_room->>'left');
  v_ceiling := app_private.safe_num(v_room->>'ceiling');
  v_at := app_private.safe_num(v_room->>'at');
  v_base := coalesce(app_private.safe_num(v_room->>'paced'), v_at);
  v_step := coalesce(app_private.safe_num(v_room->>'step'), 0);
  v_cap := greatest(least(v_left, v_ceiling - v_at), 0);
  -- The growth step itself needs only verified, approved and not paused (no "overdue elsewhere" test); the +$1 needs all.
  v_core_ok := v_reason is null or v_reason in ('overdue', 'at_ceiling', 'month');

  if v_found then
    v_tier_rule := l.funded_at >= app_private.ladder5_from();
    -- The first spin ladder (a loan funded from 2026-11-28 to the tier switch, old_rule 'spin'): a spin of
    -- $2 to $5 instead of a step (as app_private.apply_loan_progression_core_at).
    v_spin_rule := not v_tier_rule and l.funded_at >= timestamptz '2026-11-28 00:00:00+07'
      and coalesce(app_private.limit_ceiling(v_uid)->>'old_rule', 'step') = 'spin';
    -- A loan asked for at a paced limit (the growth step's own test): the pace engine's catch-up, no step, no
    -- grace half, no spin.
    v_loan_paced := to_regclass('public.loan_pace_requests') is not null
      and exists (select 1 from public.loan_pace_requests r where r.loan_id = l.id and r.paced_limit < app_private.effective_limit(v_cs))
      and app_private.pace_applies(v_uid);
    -- When a repayment counts for the full step (as app_private.apply_loan_progression_core_at).
    v_full_from := case
      -- last four days (20261215100000): the same date the growth step uses, never before the 7-day floor.
      when v_tier_rule and not v_loan_paced and app_private.loan_on_last4(l)
        then greatest(app_private.early_rule_counts_from(l, false), app_private.loan_full_from_at(l))
      when v_tier_rule or v_now >= app_private.early_rule_all_from() then app_private.early_rule_counts_from(l, v_spin_rule)
      when l.funded_at >= timestamptz '2026-11-27 00:00:00+07'
        then coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours')
      else l.funded_at + interval '48 hours' end;
    v_due_at := app_private.loan_past_due_at(l);
    v_grace_until := v_due_at + make_interval(hours => app_private.late_grace_hours());
    v_phase := case
      when l.repayment_schedule_late_at is not null or v_now >= v_grace_until then 'late'
      when v_now >= v_due_at then 'grace'
      when v_now >= v_full_from then 'full'
      else 'early' end;

    if app_private.loan_growth_shape(l, v_cs) then
      if v_on and v_reason is null then
        v_early := greatest(least(1, v_left, v_ceiling - v_base), 0);
      end if;
      if v_core_ok then
        if v_loan_paced then
          v_full := greatest(least(10, app_private.effective_limit(v_cs) - greatest(floor(l.loan_amount), 10)), 0);
        elsif v_spin_rule then
          -- What the spin is sure to give: its smallest prize ($2), capped like the spin.
          v_full := least(2, v_step, v_cap);
        else
          v_full := least(v_step, v_cap);
          if v_tier_rule then
            select h.halves into v_halves from public.limit_half_steps h where h.user_id = v_uid;
            v_grace := floor((floor(least(v_step, v_cap)) + coalesce(v_halves, 0)) / 2);
            v_spin := v_phase = 'early' and v_now >= l.funded_at + make_interval(days => v_min_days) and v_cap > 0
              and jsonb_array_length(app_private.spin_prizes(v_room->>'odds_group')) > 0;
          end if;
        end if;
      end if;
    end if;
    if v_early = 0 and v_full = 0 and v_grace = 0 then
      v_none := case
        when not app_private.loan_is_full_limit(l, v_cs) then 'not_full_limit'
        when v_ceiling - v_at < 1 then 'at_top'
        when v_left < 1 then 'month_used'
      end;
    end if;
    v_open := jsonb_build_object('loan_id', l.id, 'phase', v_phase,
      'early_amount', v_early, 'early_spin', v_spin, 'full_amount', v_full, 'full_from', v_full_from,
      'grace_amount', v_grace, 'grace_until', v_grace_until, 'none_reason', v_none, 'due_date', l.due_date,
      -- last four days: the full step lands by itself (no Claim tap) and a Pandesal spin follows.
      -- Not said to a borrower whose income proof is missing: their raise waits for it (raise_needs_proof).
      'full_auto', coalesce(v_tier_rule and not v_loan_paced and app_private.loan_on_last4(l)
        and app_private.raise_proof_state(v_uid) = 'ok', false),
      'zone', case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end);
  end if;

  return jsonb_build_object(
    'on', v_on,
    'tier', (v_room->>'tier')::integer,
    'budget', app_private.safe_num(v_room->>'budget'),
    'used', app_private.safe_num(v_room->>'used'),
    'left', v_left,
    'resets_at', app_private.budget_frees_at(v_uid, v_now),
    'limit', v_at,
    'usable_limit', least(v_at, app_private.paced_limit_at(v_uid, v_now, false) + app_private.pending_claims(v_uid)),
    'ceiling', v_ceiling,
    'spin_slices', app_private.spin_slices(v_room->>'odds_group', app_private.safe_num(v_room->>'early_max'), v_on),
    'streak', jsonb_build_object(
      'count', coalesce((select s.repaid_count from public.limit_sure_state s where s.user_id = v_uid), 0),
      'every', (app_private.ladder_rules()->'sure'->>'repay_every')::integer,
      'amount', 1),
    'open_loan', v_open);
end;
$function$;

revoke all on function public.my_limit_growth(uuid) from public, anon;
grant execute on function public.my_limit_growth(uuid) to authenticated, service_role;


-- "Move my due date" (20261220210000, PR #2412): where that file is already applied (app_private.loan_reward_due_date
-- exists), the last four days count from the due date BEFORE the borrower's own moves, as every reward window does.
-- loan_full_from_at above reads due_date as written; this re-creates it exactly as 20261220210000 does, so either
-- order of the two files gives the same function. Without 20261220210000 nothing happens here.
do $guard$
begin
  if to_regprocedure('app_private.loan_reward_due_date(public.loans)') is not null
     and to_regprocedure('app_private.loan_full_from_at(public.loans)') is not null then
    execute $f$
create or replace function app_private.loan_full_from_at(l public.loans)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when app_private.loan_on_last4(l) then
      greatest(
        coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours'),
        -- loan_day_end(day) is 00:00 of the day after: the day before the first counted day ends at its start.
        -- "Move my due date": the due date before the borrower's own moves (team extensions stay in it).
        app_private.loan_day_end((app_private.loan_reward_due_date(l) at time zone 'UTC')::date - (app_private.last4_days() + 1), l.due_timezone))
    else coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours')
  end;
$function$;
$f$;
    execute 'revoke all on function app_private.loan_full_from_at(public.loans) from public, anon, authenticated';
  end if;
end $guard$;

notify pgrst, 'reload schema';
