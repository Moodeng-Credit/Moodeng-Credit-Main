-- +$1 per on-time repayment (owner, 2026-12-06).
--
-- THE RULE. A fully repaid loan taken at the borrower's full limit and repaid ON TIME that earned no raise of its
-- own gets +$1, once per loan, when their 30-day budget and their tier's ceiling have room. That includes a loan
-- repaid within 48 hours of funding (or under the 7-day floor) and a tier spin that lost ("Try again next time").
--   Not for: late or grace repayments; tier 1; borrowers with no tier budget (legacy joiners, before
--   app_private.ladder_legacy_before(), and Indonesia, users.market = 'ID'); not verified (World ID or Didit
--   ACTIVE); not approved; growth paused; overdue on another loan; test, refunded, self-funded or linked-lender
--   loans (app_private.loan_repay_counts without its 7-day floor); a loan that already got a raise (a step or a
--   won spin in loan_progressions / limit_boost_spins, a limit_claims row of source step/spin for it, a pace
--   catch-up for it, or an earlier +$1). The "sure" every-3rd bump does NOT block it: the streak is extra.
--
-- HOW. public.apply_repay_plus_one(loan) (service role), called by the edge functions after the growth step
-- (_shared/repaymentFollowUps.ts) when that step raised nothing. The +$1 is recorded ONCE in
-- limit_budget_extras (kind 'repay', ref = the loan: a unique index makes it once per loan), which is what
-- charges it to the 30-day budget, then granted as a claim (limit_claims source 'repay', the Messenger
-- "limit up" message) by app_private.grant_raise_at. A paced borrower (paced limit below the stored limit)
-- gets it on the paced limit instead, as the daily spin's limit slice does (pace_quest_completions, quest
-- 'repay_plus_one'): no claim.
--
-- SWITCH. telegram_bot_settings 'repay_plus_one_from' (a timestamp). Missing or unreadable = off. The +$1 only
-- looks at loans repaid from that time. With the switch on (now() >= that time) this migration also:
--   * tier 2: step $1 -> $2, early spin cap $1 -> $2, early spin odds 25% for $2 (a lost spin then gets the
--     +$1 floor). app_private.ladder_groups() and every function that reads it become STABLE (they read the
--     switch); no index, constraint, default or view uses them.
--   * stops new notches (app_private.sure_notch_at returns null). Notches already collected stay.
-- The setting is NOT inserted here: everything above is off until the team sets it.
--
-- public.my_limit_growth(): what the app shows (budget, what is left, the streak, what the open loan can earn).

-- ── 1. The switch ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.repay_plus_one_from()
returns timestamptz
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_raw text;
begin
  select btrim(s.value) into v_raw from public.telegram_bot_settings s where s.key = 'repay_plus_one_from';
  if v_raw is null or v_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    return 'infinity'::timestamptz;
  end if;
  return v_raw::timestamptz;
exception when others then
  return 'infinity'::timestamptz;
end;
$function$;

revoke all on function app_private.repay_plus_one_from() from public, anon, authenticated;

-- ── 2. Where the +$1 is recorded ────────────────────────────────────────────────────────────────────────
alter table public.limit_claims drop constraint limit_claims_source_check;
alter table public.limit_claims add constraint limit_claims_source_check
  check (source = any (array['step'::text, 'spin'::text, 'game'::text, 'sure'::text, 'bank'::text, 'repay'::text, 'streak'::text]));

alter table public.limit_budget_extras drop constraint limit_budget_extras_kind_check;
alter table public.limit_budget_extras add constraint limit_budget_extras_kind_check
  check (kind = any (array['game'::text, 'quest'::text, 'admin'::text, 'sure'::text, 'claim'::text, 'repay'::text]));

-- Once per loan.
create unique index if not exists limit_budget_extras_repay_once on public.limit_budget_extras (ref) where kind = 'repay';

-- The paced borrower's +$1 (pace_quest_completions.quest references pace_quests).
insert into public.pace_quests (id, kind, title, active, sort)
values ('repay_plus_one', 'other', 'Repaid on time: +$1', false, 97)
on conflict (id) do nothing;

-- ── 3. Tier 2's numbers with the switch on (step $2, early spin up to $2) ────────────────────────────────
-- Was IMMUTABLE; now STABLE because it reads the switch. Same columns, same values while the switch is off.
create or replace function app_private.ladder_groups()
returns table (id text, pos integer, name text, min_php numeric, start_usd numeric, top_usd numeric, mode text,
               budget_usd numeric, step_usd numeric, early_max numeric)
language sql
stable
set search_path to ''
as $function$
  select g.id, g.pos, g.name, g.min_php, g.start_usd, g.top_usd, g.mode, g.budget_usd,
    case when g.id = 'g2' and s.plus_one then 2::numeric else g.step_usd end,
    case when g.id = 'g2' and s.plus_one then 2::numeric else g.early_max end
  from (values
    ('g1'::text, 1, 'NO LOAN'::text, 0::numeric, null::numeric, null::numeric, 'none'::text, null::numeric, null::numeric, null::numeric),
    ('g2', 2, 'STARTER', 10000, 10, 25, 'budget', 3, 1, 1),
    ('g3', 3, 'CORE', 14000, 15, 35, 'budget', 5, 5, 2),
    ('g4', 4, 'GROWTH', 20000, 15, 60, 'budget', 10, 10, 5),
    ('g5', 5, 'PRIME', 25000, 15, 80, 'budget', 10, 10, 5)
  ) as g(id, pos, name, min_php, start_usd, top_usd, mode, budget_usd, step_usd, early_max)
  cross join (select now() >= app_private.repay_plus_one_from() as plus_one) s;
$function$;

revoke all on function app_private.ladder_groups() from public, anon, authenticated;

-- The functions that read ladder_groups(): bodies as live, IMMUTABLE -> STABLE.
create or replace function app_private.growth_budget(p_info jsonb)
returns table (budget_usd numeric, early_max numeric, step_usd numeric, odds_group text)
language sql
stable
set search_path to ''
as $function$
  select case when o.id is null then g.budget_usd else least(g.budget_usd, o.budget_usd) end,
         case when o.id is null then g.early_max else least(g.early_max, o.early_max) end,
         case when o.id is null then g.step_usd else least(g.step_usd, o.step_usd) end,
         case when o.id is null then g.id else o.id end
  from app_private.ladder_groups() g
  left join app_private.ladder_groups() o on o.id = 'g2' and p_info->>'rule_override' = 'budget'
  where g.id = p_info->>'group' and g.mode = 'budget'
  union all
  select 0::numeric, 0::numeric, 0::numeric, 'g1'::text
  where p_info->>'group' = 'g1';
$function$;

create or replace function app_private.grows_on_tier(p_info jsonb)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select exists (select 1 from app_private.growth_budget(p_info) b where b.budget_usd > 0);
$function$;

create or replace function app_private.ladder_group_for_ceiling(p_ceiling numeric)
returns text
language sql
stable
set search_path to ''
as $function$
  select coalesce(
    (select g.id from app_private.ladder_groups() g where g.top_usd >= floor(p_ceiling) order by g.top_usd limit 1),
    'g5');
  -- (tier 1 has no top, so a team number never stands for tier 1 on its own; the team names it explicitly.)
$function$;

-- Tier 2's early spin with the switch on: 25% for $2 (the rest loses and gets the +$1 floor). Only the default
-- changes: a team setting (ladder_settings.rules.spin) still wins.
create or replace function app_private.ladder_rules()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with d as (
    select jsonb_build_object(
      'early_min_days', 7,
      'spin', jsonb_build_object(
        'g2', case when now() >= app_private.repay_plus_one_from()
                   then jsonb_build_array(jsonb_build_object('usd', 2, 'pct', 25))
                   else jsonb_build_array(jsonb_build_object('usd', 1, 'pct', 20)) end,
        'g3', jsonb_build_array(jsonb_build_object('usd', 1, 'pct', 20), jsonb_build_object('usd', 2, 'pct', 10)),
        'g4', jsonb_build_array(jsonb_build_object('usd', 3, 'pct', 25), jsonb_build_object('usd', 5, 'pct', 10)),
        'g5', jsonb_build_array(jsonb_build_object('usd', 3, 'pct', 28), jsonb_build_object('usd', 5, 'pct', 12))),
      'sure', jsonb_build_object('notches_for_bump', 5, 'repay_every', 3, 'notch_spin', 1, 'notch_lucky_try', 1),
      'tier1_ai_bar', 85) as rules
  ),
  s as (
    select coalesce((select case when jsonb_typeof(x.rules) = 'object' then x.rules end from public.ladder_settings x), '{}'::jsonb) as rules
  ),
  m as (
    select d.rules || (s.rules - 'sure')
      || jsonb_build_object('sure', (d.rules->'sure') || case when jsonb_typeof(s.rules->'sure') = 'object' then s.rules->'sure' else '{}'::jsonb end) as r
    from d, s
  )
  select m.r || jsonb_build_object(
    'early_min_days', app_private.rule_int(m.r->>'early_min_days', 7, 7, 60),
    'tier1_ai_bar', app_private.rule_int(m.r->>'tier1_ai_bar', 85, 85, 100),
    'spin', case when jsonb_typeof(m.r->'spin') = 'object' then m.r->'spin' else d.rules->'spin' end,
    'sure', jsonb_build_object(
      'notches_for_bump', app_private.rule_int(m.r->'sure'->>'notches_for_bump', 5, 3, 100),
      'repay_every', app_private.rule_int(m.r->'sure'->>'repay_every', 3, 2, 100),
      'notch_spin', app_private.rule_int(m.r->'sure'->>'notch_spin', 1, 0, 1),
      'notch_lucky_try', app_private.rule_int(m.r->'sure'->>'notch_lucky_try', 1, 0, 1)))
  from m, d;
$function$;

-- ── 4. No new notches with the switch on (the live body, one test added) ────────────────────────────────
create or replace function app_private.sure_notch_at(p_user uuid, p_source text, p_ref uuid, p_now timestamptz, p_bank boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rules jsonb := app_private.ladder_rules()->'sure';
  v_add integer := case p_source when 'spin' then (v_rules->>'notch_spin')::integer when 'game' then (v_rules->>'notch_lucky_try')::integer else 0 end;
  v_need integer := (v_rules->>'notches_for_bump')::integer;
  v_rows integer;
  v_n integer;
begin
  -- The sure path starts with the tier rules: nothing is collected before the switch (ladder5_from).
  if p_user is null or p_ref is null or coalesce(v_add, 0) <= 0 or p_now is null or p_now < app_private.ladder5_from() then
    return null;
  end if;
  -- +$1 per on-time repayment (20261206120000): from its switch no new notch is collected (the ones already
  -- collected stay).
  if p_now >= app_private.repay_plus_one_from() then
    return null;
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  if not found or not app_private.grows_on_tier(app_private.limit_ceiling(p_user)) then
    return null;
  end if;
  insert into public.limit_sure_events (user_id, kind, ref, amount, created_at)
  values (p_user, 'notch_' || p_source, p_ref, v_add, p_now)
  on conflict (kind, ref) where kind in ('notch_spin', 'notch_game', 'repaid') and ref is not null do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return null;
  end if;
  insert into public.limit_sure_state (user_id, notches, updated_at) values (p_user, v_add, p_now)
  on conflict (user_id) do update set notches = public.limit_sure_state.notches + excluded.notches, updated_at = excluded.updated_at
  returning notches into v_n;
  if v_n >= v_need then
    if not app_private.repaid_lately_at(p_user, p_now) then
      -- The bar is full and stays full (never more than full): no counted repayment in the last 30 days.
      update public.limit_sure_state set notches = v_need, updated_at = p_now where user_id = p_user and notches <> v_need;
      return jsonb_build_object('notches', v_need, 'need', v_need, 'needs_repay', true);
    end if;
    update public.limit_sure_state set notches = 0, updated_at = p_now where user_id = p_user;
    return jsonb_build_object('notches', 0, 'need', v_need, 'bump', app_private.sure_bump_at(p_user, 'notches', p_ref, p_now, p_bank));
  end if;
  return jsonb_build_object('notches', v_n, 'need', v_need);
end;
$function$;

-- ── 5. A counted repayment, in parts (so the +$1 and the app reuse it without the 7-day floor) ─────────────
-- Taken at the borrower's full limit (the limit saved when they asked; today's limit when none was saved).
create or replace function app_private.loan_is_full_limit(l public.loans, p_cs numeric)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(l.loan_amount, 0) >= least(
           app_private.effective_limit(p_cs),
           app_private.effective_limit(coalesce(nullif(l.limit_when_requested, 0), l.credit_limit_at_repayment, p_cs)));
$function$;

-- The loan's shape: a real loan (not test, not refunded) at the borrower's full limit, not lent by themselves or
-- by a linked account. Paid or not.
create or replace function app_private.loan_growth_shape(l public.loans, p_cs numeric)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    l.borrower_user_id is not null and l.refunded_at is null and not coalesce(l.is_test, false)
    and l.funded_at is not null
    and app_private.loan_is_full_limit(l, p_cs)
    and l.lender_user_id is distinct from l.borrower_user_id
    and (l.lender_user_id is null
         or not coalesce(l.lender_user_id = any(app_private.linked_user_ids(l.borrower_user_id)), true)),
    false);
$function$;

-- A counted repayment with its floor given: the shape, fully paid, on time, p_min_days or more after funding.
create or replace function app_private.loan_repay_counts_after(l public.loans, p_cs numeric, p_min_days integer)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select app_private.loan_growth_shape(l, p_cs)
    and coalesce(
      l.repayment_status::text = 'Paid' and l.repaid_at is not null
      and l.repaid_at >= l.funded_at + make_interval(days => greatest(coalesce(p_min_days, 0), 0))
      and coalesce(app_private.is_loan_repaid_on_time(l), false),
      false);
$function$;

-- Same answer as before (the 7-day floor from the rules), now built from the parts above.
create or replace function app_private.loan_repay_counts(l public.loans, p_cs numeric)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select app_private.loan_repay_counts_after(l, p_cs, (app_private.ladder_rules()->>'early_min_days')::integer);
$function$;

revoke all on function app_private.loan_is_full_limit(public.loans, numeric) from public, anon, authenticated;
revoke all on function app_private.loan_growth_shape(public.loans, numeric) from public, anon, authenticated;
revoke all on function app_private.loan_repay_counts_after(public.loans, numeric, integer) from public, anon, authenticated;
revoke all on function app_private.loan_repay_counts(public.loans, numeric) from public, anon, authenticated;

-- ── 6. The month's budget: a +$1 granted as a claim is marked (not counted again as an unmarked raise) ─────
-- (the live body; 'repay' added next to 'game' / 'admin'. A paced +$1 does not move the limit, so it is not
-- taken off.)
create or replace function app_private.unmarked_raises(p_user uuid, p_now timestamptz)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select greatest(
      app_private.effective_limit(u.cs) + app_private.pending_claims(u.id) - f.at_repay
      - coalesce((select sum(s.to_limit - s.from_limit) from public.limit_boost_spins s
                  where s.user_id = p_user and s.applied_at >= f.repaid_at and s.to_limit > s.from_limit), 0)
      - coalesce((select sum(p.to_limit - p.from_limit) from public.loan_progressions p
                  where p.user_id = p_user and p.kind = 'step' and p.created_at >= f.repaid_at and p.to_limit > p.from_limit), 0)
      - coalesce((select sum(e.amount) from public.limit_budget_extras e
                  where e.user_id = p_user and e.created_at >= f.repaid_at
                    and (e.kind in ('game', 'admin')
                         or (e.kind = 'repay' and not exists (select 1 from public.pace_quest_completions q where q.proof = e.id)))), 0),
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


-- ── 7. The every-3rd extra ("streak") with the switch on ──────────────────────────────────────────────────
-- The live body; the every-3rd on-time repayment (reason 'repaid') is granted with source 'streak' instead of
-- 'sure' once the switch is on (the Messenger text and the admin label tell the two apart). Every other reason
-- (a full notch bar, a Pandesal dollar: app_private.pandesal_earn_dollar_at looks for its 'sure' claim) keeps 'sure'.
create or replace function app_private.sure_bump_at(p_user uuid, p_reason text, p_ref uuid, p_now timestamptz, p_bank boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  select app_private.effective_limit(u.cs) + app_private.pending_claims(u.id) into v_cs from public.users u where u.id = p_user for update;
  if not found or not app_private.grows_on_tier(app_private.limit_ceiling(p_user)) then
    return null;
  end if;
  if not coalesce(p_bank, false) and p_now >= app_private.ladder5_from() and app_private.sure_room_at(p_user, p_now) then
    insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'sure', 1, p_ref, p_now);
    insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'bump', p_ref, p_reason, 1, p_now);
    return jsonb_build_object('status', 'applied', 'from', v_cs, 'to', v_cs + 1,
      'claim', app_private.grant_raise_at(p_user, 1,
                 case when p_reason = 'repaid' and p_now >= app_private.repay_plus_one_from() then 'streak' else 'sure' end,
                 p_ref, p_now, true) is not null);
  end if;
  if not app_private.bank_put_one(p_user) then
    insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'bank_full', p_ref, p_reason, 0, p_now);
    return jsonb_build_object('status', 'bank_full');
  end if;
  insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'banked', p_ref, p_reason, 1, p_now);
  return jsonb_build_object('status', 'banked');
end;
$function$;

-- ── 8. The borrower's side of the +$1 (shared by the grant and the app's read, so they cannot drift) ───────
-- reason: null = room for +$1 now; else no_tier, not_verified, not_approved, paused, overdue, at_ceiling, month.
-- (no_tier answers carry no numbers; every other answer carries them, so the app can show a tier that cannot
-- grow right now.) p_except_loan: a loan left out of "overdue on another loan" (the app's open loan: a loan
-- that is itself past due is its own phase, not a block).
-- at: the limit they have earned (stored + waiting claims). paced: the paced limit when it is below the stored
-- limit (the +$1 goes there), else null. ceiling: never above 135. left: what is left of the 30 days (raises
-- earned and not yet claimed are in "used" already: each one is written with its loan_progressions /
-- limit_boost_spins / limit_budget_extras row, which app_private.spin_budget_used sums).
create or replace function app_private.repay_plus_one_room(p_user uuid, p_now timestamptz, p_except_loan uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  u record;
  v_info jsonb;
  v_budget numeric;
  v_step numeric;
  v_early_max numeric;
  v_odds text;
  v_at numeric;
  v_paced numeric;
  v_ceiling numeric;
  v_used numeric;
  v_left numeric;
  v_base numeric;
  v_overdue boolean;
begin
  select x.cs, x.created_at, x.market, x.loan_access_status::text as status,
         coalesce(x.credit_progression_paused, false) as paused,
         (x.is_world_id::text = 'ACTIVE' or x.is_didit::text = 'ACTIVE') as verified
  into u from public.users x where x.id = p_user;
  if not found then
    return jsonb_build_object('reason', 'no_tier');
  end if;
  -- No tier budget: legacy joiners, Indonesia, tier 1.
  if (u.created_at is not null and u.created_at < app_private.ladder_legacy_before()) or u.market is not distinct from 'ID' then
    return jsonb_build_object('reason', 'no_tier');
  end if;
  v_info := app_private.limit_ceiling(p_user);
  select b.budget_usd, b.step_usd, b.early_max, b.odds_group into v_budget, v_step, v_early_max, v_odds
  from app_private.growth_budget(v_info) b limit 1;
  if v_info->>'group' is null or v_info->>'group' = 'g1' or v_budget is null or v_budget <= 0 then
    return jsonb_build_object('reason', 'no_tier');
  end if;
  v_at := app_private.effective_limit(u.cs) + app_private.pending_claims(p_user);
  v_paced := app_private.paced_limit_at(p_user, p_now, false);
  if v_paced is null or v_paced >= app_private.effective_limit(u.cs) then
    v_paced := null;
  end if;
  v_ceiling := least(coalesce(floor(app_private.safe_num(v_info->>'ceiling')), 0), 135);
  v_used := app_private.spin_budget_used(p_user, p_now, null, true);
  v_left := greatest(floor(v_budget - v_used), 0);
  v_base := coalesce(v_paced, v_at);
  if p_except_loan is null then
    v_overdue := app_private.overdue_at(p_user, p_now);
  else
    -- (app_private.overdue_at, without one loan)
    v_overdue := exists (
      select 1 from public.loans l
      where l.borrower_user_id = p_user and l.id <> p_except_loan and l.loan_status::text = 'Lent' and l.funded_at is not null
        and l.refunded_at is null and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
        and p_now >= app_private.loan_past_due_at(l));
  end if;
  return jsonb_build_object(
    'reason', case
      when not coalesce(u.verified, false) then 'not_verified'
      when u.status is distinct from 'approved' then 'not_approved'
      when u.paused then 'paused'
      when v_overdue then 'overdue'
      when v_base + 1 > v_ceiling then 'at_ceiling'
      when v_left < 1 then 'month'
    end,
    'group', v_info->>'group', 'tier', (v_info->>'tier')::integer,
    'budget', v_budget, 'step', v_step, 'early_max', v_early_max, 'odds_group', v_odds,
    'used', v_used, 'left', v_left, 'at', v_at, 'paced', v_paced, 'ceiling', v_ceiling);
end;
$function$;

revoke all on function app_private.repay_plus_one_room(uuid, timestamptz, uuid) from public, anon, authenticated;

-- ── 9. The +$1 ─────────────────────────────────────────────────────────────────────────────────────────
-- {status: 'applied', from, to, claim, paced} or {status: 'none', reason}. Reasons: off, not_counted,
-- not_full_limit, late, already_raised, no_tier, not_verified, not_approved, paused, overdue, at_ceiling, month.
create or replace function app_private.repay_plus_one_at(p_loan uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l public.loans%rowtype;
  v_cs numeric;
  v_deployed timestamptz;
  v_room jsonb;
  v_extra uuid;
  v_paced numeric;
  v_at numeric;
  v_claim uuid;
begin
  if p_loan is null or p_now is null then
    return jsonb_build_object('status', 'none', 'reason', 'not_counted');
  end if;
  -- The switch: on, and this loan repaid from it.
  if p_now < app_private.repay_plus_one_from() then
    return jsonb_build_object('status', 'none', 'reason', 'off');
  end if;
  select * into l from public.loans x where x.id = p_loan;
  if not found or l.borrower_user_id is null then
    return jsonb_build_object('status', 'none', 'reason', 'not_counted');
  end if;
  if l.repaid_at is null or l.repaid_at < app_private.repay_plus_one_from() then
    return jsonb_build_object('status', 'none', 'reason', 'off');
  end if;
  -- Never for a loan the old growth code may have handled (repaid before the ladder's functions took over).
  select d.functions_deployed_at into v_deployed from public.ladder_deploy_state d;
  if v_deployed is null or l.repaid_at < v_deployed then
    return jsonb_build_object('status', 'none', 'reason', 'off');
  end if;

  -- The borrower's row, locked like every other growth writer.
  select u.cs into v_cs from public.users u where u.id = l.borrower_user_id for update;
  if not found then
    return jsonb_build_object('status', 'none', 'reason', 'no_tier');
  end if;

  if l.repayment_status::text is distinct from 'Paid' or l.funded_at is null then
    return jsonb_build_object('status', 'none', 'reason', 'not_counted');
  end if;
  -- On time (a grace repayment is late here).
  if not coalesce(app_private.is_loan_repaid_on_time(l), false) then
    return jsonb_build_object('status', 'none', 'reason', 'late');
  end if;
  -- A counted repayment, with no 7-day floor.
  if not app_private.loan_repay_counts_after(l, v_cs, 0) then
    return jsonb_build_object('status', 'none', 'reason',
      case when not app_private.loan_is_full_limit(l, v_cs) then 'not_full_limit' else 'not_counted' end);
  end if;
  -- This loan already raised the limit (or already had its +$1). The every-3rd extra (limit_claims 'sure' /
  -- 'streak') does not count.
  if exists (select 1 from public.loan_progressions p where p.loan_id = p_loan and p.to_limit > p.from_limit)
     or exists (select 1 from public.limit_boost_spins s where s.loan_id = p_loan and s.to_limit > s.from_limit)
     or exists (select 1 from public.limit_claims c where c.ref = p_loan and c.user_id = l.borrower_user_id
                and c.source in ('step', 'spin', 'grace', 'repay'))
     or exists (select 1 from public.pace_quest_completions q where q.proof = p_loan and q.bump > 0)
     or exists (select 1 from public.limit_budget_extras e where e.ref = p_loan and e.kind = 'repay') then
    return jsonb_build_object('status', 'none', 'reason', 'already_raised');
  end if;

  v_room := app_private.repay_plus_one_room(l.borrower_user_id, p_now);
  if v_room->>'reason' is not null then
    return jsonb_build_object('status', 'none', 'reason', v_room->>'reason');
  end if;

  -- Charged to the 30-day budget, once per loan.
  insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at)
  values (l.borrower_user_id, 'repay', 1, p_loan, p_now)
  on conflict (ref) where kind = 'repay' do nothing
  returning id into v_extra;
  if v_extra is null then
    return jsonb_build_object('status', 'none', 'reason', 'already_raised');
  end if;

  v_paced := app_private.safe_num(v_room->>'paced');
  if v_paced is not null then
    -- Paced: +$1 on what they can borrow now, like the daily spin's limit slice. (Dated no earlier than the
    -- repayment: app_private.paced_limit_at only adds completions from the last repayment on.)
    insert into public.pace_quest_completions (user_id, quest, proof, level, bump, limit_from, limit_to, note, created_at)
    values (l.borrower_user_id, 'repay_plus_one', v_extra,
            greatest(app_private.pace_level_at(l.borrower_user_id, p_now, false), 1), 1, v_paced, v_paced + 1,
            'repay_plus_one', greatest(p_now, l.repaid_at));
    return jsonb_build_object('status', 'applied', 'from', v_paced, 'to', v_paced + 1, 'claim', false, 'paced', true);
  end if;
  v_at := app_private.safe_num(v_room->>'at');
  v_claim := app_private.grant_raise_at(l.borrower_user_id, 1, 'repay', p_loan, p_now, true);
  return jsonb_build_object('status', 'applied', 'from', v_at, 'to', v_at + 1, 'claim', v_claim is not null, 'paced', false);
end;
$function$;

revoke all on function app_private.repay_plus_one_at(uuid, timestamptz) from public, anon, authenticated;

-- Service role only (the edge functions), like public.apply_loan_progression. Every answer carries "on" (the
-- switch, now). p_apply = false only asks (the growth step already decided this repayment: a raise, a hold):
-- nothing is written, {status: 'none', reason: 'not_asked', on}.
create or replace function public.apply_repay_plus_one(p_loan uuid, p_apply boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_on boolean := now() >= app_private.repay_plus_one_from();
begin
  if not coalesce(p_apply, true) then
    return jsonb_build_object('status', 'none', 'reason', 'not_asked', 'on', v_on);
  end if;
  return app_private.repay_plus_one_at(p_loan, now()) || jsonb_build_object('on', v_on);
end;
$function$;

revoke all on function public.apply_repay_plus_one(uuid, boolean) from public, anon, authenticated;
grant execute on function public.apply_repay_plus_one(uuid, boolean) to service_role;

-- ── 10. The early spin's wheel: 8 slices, in order ─────────────────────────────────────────────────────
-- Each prize of the tier's odds takes round(pct × 8 / 100) slices (capped by the tier's early_max), spread round
-- the wheel; every other slice is what a lost spin gets: +$1 with the switch on (the floor), else 0. Null when the
-- tier has no early spin.
create or replace function app_private.spin_slices(p_odds_group text, p_early_max numeric, p_on boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_odds jsonb := app_private.ladder_rules()->'spin'->p_odds_group;
  v_prizes numeric[] := '{}';
  v_out numeric[];
  v_n integer;
  v_usd numeric;
  o jsonb;
  k integer;
begin
  if p_odds_group is null or coalesce(p_early_max, 0) <= 0 or v_odds is null or jsonb_typeof(v_odds) <> 'array' then
    return null;
  end if;
  for o in select * from jsonb_array_elements(v_odds) loop
    v_usd := least(floor(coalesce(app_private.safe_num(o->>'usd'), 0)), p_early_max);
    v_n := round(greatest(coalesce(app_private.safe_num(o->>'pct'), 0), 0) * 8 / 100.0)::integer;
    if v_usd >= 1 and v_n > 0 then
      v_prizes := v_prizes || array_fill(v_usd, array[v_n]);
    end if;
  end loop;
  if coalesce(array_length(v_prizes, 1), 0) = 0 then
    return null;
  end if;
  v_prizes := (select array_agg(x order by x desc) from unnest(v_prizes) x);
  v_prizes := v_prizes[1:8];
  v_out := array_fill(case when coalesce(p_on, false) then 1 else 0 end::numeric, array[8]);
  v_n := array_length(v_prizes, 1);
  for k in 0 .. v_n - 1 loop
    v_out[1 + (k * 8) / v_n] := v_prizes[k + 1];
  end loop;
  return to_jsonb(v_out);
end;
$function$;

revoke all on function app_private.spin_slices(text, numeric, boolean) from public, anon, authenticated;

-- ── 11. What the app shows ─────────────────────────────────────────────────────────────────────────────
-- public.my_limit_growth(p_loan default null) →
--   { on, tier, budget, used, left, resets_at, limit, usable_limit, ceiling, spin_slices,
--     streak: { count, every, amount },
--     open_loan: null | { loan_id, phase, early_amount, early_spin, full_amount, full_from, grace_amount, grace_until,
--                         none_reason, due_date, zone } }
-- Tier 1, legacy joiners and Indonesia: { on: false, tier: null }. on = the switch.
--   used: what the last 30 days used, raises earned and not yet claimed included. left: budget − used (whole $).
--   resets_at: the first moment "left" goes up (app_private.budget_frees_at), null when nothing is used.
--   limit: the stored limit + raises waiting to be claimed. usable_limit: what they can borrow now: the pace
--   engine's limit (public.my_pace / app_private.paced_limit_at) + the waiting claims, never above limit.
--   streak.amount: the every-3rd on-time extra (+$1). early_amount, full_amount and grace_amount NEVER include it.
-- open_loan: the loan passed (it must be the caller's own unpaid funded loan, else null), or the one due first.
--   phase (server clock): early (before full_from), full (from full_from to the end of the due day), grace (48
--   hours after that), late. A two-payment loan with a part already paid late is 'late' (no promise).
--   early_amount: paying in full now, before full_from, on time: the +$1 (0 when the switch is off or it cannot
--   be given). early_spin: paying now also earns the tier's early spin (tier rule, 7+ days after funding).
--   full_amount: paying from full_from, on time: the tier's step (a paced loan: the pace engine's catch-up; a
--   loan on the first spin ladder: the least that spin gives, $2, capped).
--   grace_amount: paying in grace: half the step with the saved half (app_private.limit_half_steps), as the
--   growth step pays it (tier rule only; 0 for older loans and paced ones). grace_until: the end of grace.
--   Every amount is capped by "left" and the ceiling. none_reason (only when early, full and grace are all 0):
--   not_full_limit | at_top | month_used, else null. zone: the IANA zone the loan's dates are in.
create or replace function public.my_limit_growth(p_loan uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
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
