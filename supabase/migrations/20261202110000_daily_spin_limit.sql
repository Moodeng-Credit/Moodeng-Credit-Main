-- Daily spin: a "+$1 limit" slice beside the Pandesal slices (owner, 2026-12-01: "the spin should offer both points
-- and limit raises", paced so nobody passes $2 a week or their monthly allowance).
--
-- SWITCH: telegram_bot_settings 'daily_spin_limit' (JSON). Created here OFF; nothing changes for anyone until it is
-- turned on. Every number lives in it (read through app_private.dsl_cfg, junk reads as the default):
--   mode        'off' | 'test' (only test_users) | 'on'
--   test_users  ["<user id>", ...]
--   week_cap    most $ of limit from daily spins in any rolling 7 days (default 2)
--   max_chance  highest chance per spin, 0..1 (default 0.35)
--   min_days    the pacing never divides by fewer days than this (default 10)
--   turn on for the owner:  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{mode}', '"test"')
--                            || jsonb_build_object('test_users', jsonb_build_array('<id>')) where key = 'daily_spin_limit';
--   on for everyone:        ... set value = jsonb_set(value::jsonb, '{mode}', '"on"') ...
--   ROLLBACK:               ... '{mode}', '"off"'  (wins already given stay given)
--
-- THE CHANCE (per spin, daily or the early extra one), app_private.dsl_view:
--   left      = the tier's 30-day number - what is already used of it (app_private.spin_budget_used: steps, limit
--               spins, lucky tries, bakery, quests, waiting claims; the same sum every other raise checks)
--   days_left = days until the oldest use in the 30 days frees up (app_private.budget_frees_at); 30 if nothing is used
--   chance    = least(max_chance, floor(left) / greatest(days_left, min_days))
--   so on average the allowance is used up across the 30 days, not in the first week; a lucky early win lowers the
--   odds for the rest of the window. Tier 3 with nothing used: 5 / 30 = 1 in 6.
--   Hard caps on top: never past the month (left < 1 = locked until budget_frees_at), never more than week_cap from
--   daily spins in any 7 days (locked until the oldest of those wins is 7 days old), never past the limit ceiling.
--
-- WHO CAN WIN (else the slice shows locked, with the reason and, where there is one, the date it opens):
--   the ladder gate open, not Indonesia, approved, growth not paused, joined from 2026-09-01, tiers 2-5 (tier 1 never
--   grows: 'tier1', no date), a loan repaid on time in the last 30 days ('needs_repay': games alone do not climb;
--   an EARLY repayment counts here, that is the point), room under the ceiling ('at_ceiling').
--
-- WHAT A WIN DOES (+$1, charged to the month once: limit_budget_extras kind 'game', ref = the daily_spins row):
--   paced after repaying early (pace level 1+ and the paced limit below the stored one): +$1 on the PACED limit, i.e.
--     what they can borrow now (a pace_quest_completions row, quest 'daily_spin', like a quest bump). No claim.
--   everyone else: app_private.grant_raise_at(..., 'game', ...) exactly like a lucky-try win: a limit_claims row
--     they tap Claim on (limit_claims is on), with the usual "your +$1 is waiting" notice.
--   A limit win pays no Pandesal (the slice is the prize).
--
-- CHANGES: daily_spins gets limit_usd (default 0) and its prize check allows 0 when limit_usd > 0; pace_quests gets
-- an inactive 'daily_spin' row (never offered as a quest). Re-created: app_private.daily_spin_at (the live body plus
-- the limit branch; with the switch off it is the same function), public.today_state (adds spin.limit and
-- spin.last_limit only while the switch is on for that person). New: app_private.dsl_cfg, dsl_on, dsl_view.
-- No edge functions. Safe to run more than once. Simulation: scripts/sim/daily_spin_limit_sim.py.

-- ── schema ─────────────────────────────────────────────────────────────────────────────────────────────
alter table public.daily_spins add column if not exists limit_usd numeric not null default 0;
alter table public.daily_spins drop constraint if exists daily_spins_prize_check;
alter table public.daily_spins drop constraint if exists daily_spins_prize_or_limit;
alter table public.daily_spins add constraint daily_spins_prize_or_limit
  check (prize >= 0 and limit_usd >= 0 and (prize > 0 or limit_usd > 0));
create index if not exists daily_spins_limit_idx on public.daily_spins (user_id, created_at) where limit_usd > 0;

insert into public.pace_quests (id, kind, sort, title, active)
values ('daily_spin', 'other', 98, 'Daily spin limit win', false)
on conflict (id) do nothing;

insert into public.telegram_bot_settings (key, value)
values ('daily_spin_limit', '{"mode": "off", "test_users": [], "week_cap": 2, "max_chance": 0.35, "min_days": 10}')
on conflict (key) do nothing;

-- ── settings ───────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.dsl_cfg()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v jsonb;
  n numeric;
  r jsonb := '{"mode": "off", "week_cap": 2, "max_chance": 0.35, "min_days": 10}';
begin
  begin
    select s.value::jsonb into v from public.telegram_bot_settings s where s.key = 'daily_spin_limit';
  exception when others then
    v := null;
  end;
  if v is null or jsonb_typeof(v) <> 'object' then
    return r;
  end if;
  if v->>'mode' in ('off', 'test', 'on') then
    r := r || jsonb_build_object('mode', v->>'mode');
  end if;
  r := r || jsonb_build_object('test_users', case when jsonb_typeof(v->'test_users') = 'array' then v->'test_users' else '[]'::jsonb end);
  begin n := (v->>'week_cap')::numeric; exception when others then n := null; end;
  if n is not null and n >= 0 and n <= 50 then r := r || jsonb_build_object('week_cap', n); end if;
  begin n := (v->>'max_chance')::numeric; exception when others then n := null; end;
  if n is not null and n >= 0 and n <= 1 then r := r || jsonb_build_object('max_chance', n); end if;
  begin n := (v->>'min_days')::numeric; exception when others then n := null; end;
  if n is not null and n >= 1 and n <= 60 then r := r || jsonb_build_object('min_days', n); end if;
  return r;
end;
$function$;

create or replace function app_private.dsl_on(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select case app_private.dsl_cfg()->>'mode'
    when 'on' then true
    when 'test' then (app_private.dsl_cfg()->'test_users') ? p_user::text
    else false
  end;
$function$;

-- What the limit slice looks like for this person right now, and the chance it would win. Read only.
--   {"open": true, "amount": 1, "chance": 0.17, "left": 5, "days_left": 30, "paced": false}
--   {"open": false, "reason": "month" | "week" | "tier1" | "needs_repay" | "at_ceiling" | "not_now", "opens_at": ts|null}
create or replace function app_private.dsl_view(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  c jsonb := app_private.dsl_cfg();
  v_cs numeric;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_market text;
  v_info jsonb;
  v_budget numeric;
  v_ceiling numeric;
  v_left numeric;
  v_frees timestamptz;
  v_days numeric;
  v_week numeric;
  v_week_open timestamptz;
  v_paced numeric;
  v_is_paced boolean := false;
  v_target numeric;
  v_chance numeric;
begin
  if not app_private.ladder_live() then
    return jsonb_build_object('open', false, 'reason', 'not_now', 'opens_at', null);
  end if;
  select app_private.effective_limit(u.cs), coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at, u.market
  into v_cs, v_paused, v_status, v_joined, v_market
  from public.users u where u.id = p_user;
  if not found or v_market is not distinct from 'ID' or v_status is distinct from 'approved' or v_paused
     or v_joined is null or v_joined < app_private.ladder_legacy_before() then
    return jsonb_build_object('open', false, 'reason', 'not_now', 'opens_at', null);
  end if;
  v_info := app_private.limit_ceiling(p_user);
  select g.budget_usd into v_budget from app_private.growth_budget(v_info) g limit 1;
  if v_info->>'group' = 'g1' or coalesce(v_budget, 0) <= 0 then
    return jsonb_build_object('open', false, 'reason', 'tier1', 'opens_at', null);
  end if;
  -- Games alone do not climb: a loan repaid on time (early counts) in the last 30 days.
  if not exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
      and not coalesce(l.is_test, false) and l.lender_user_id is distinct from p_user
      and l.repaid_at is not null and l.repaid_at >= p_now - interval '30 days' and l.repaid_at <= p_now
      and l.repaid_at < app_private.loan_past_due_at(l)) then
    return jsonb_build_object('open', false, 'reason', 'needs_repay', 'opens_at', null);
  end if;
  -- The month.
  v_left := floor(v_budget - app_private.spin_budget_used(p_user, p_now, null, true));
  v_frees := app_private.budget_frees_at(p_user, p_now);
  if v_left < 1 then
    return jsonb_build_object('open', false, 'reason', 'month', 'opens_at', v_frees);
  end if;
  -- The week (daily-spin wins only).
  select coalesce(sum(s.limit_usd), 0), min(s.created_at) + interval '7 days' + interval '1 second'
  into v_week, v_week_open
  from public.daily_spins s
  where s.user_id = p_user and s.limit_usd > 0 and s.created_at > p_now - interval '7 days';
  if v_week + 1 > (c->>'week_cap')::numeric then
    return jsonb_build_object('open', false, 'reason', 'week', 'opens_at', v_week_open);
  end if;
  -- The ceiling: the limit they can borrow now must have room for +$1.
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  v_paced := app_private.paced_limit_at(p_user, p_now, false);
  v_is_paced := v_paced is not null and v_paced < v_cs;
  v_target := case when v_is_paced then v_paced else v_cs + app_private.pending_claims(p_user) end;
  if v_ceiling is null or v_ceiling <= 0 or v_target + 1 > least(v_ceiling, 135) then
    return jsonb_build_object('open', false, 'reason', 'at_ceiling', 'opens_at', null);
  end if;
  v_days := case when v_frees is null then 30
                 else least(greatest(ceil(extract(epoch from (v_frees - p_now)) / 86400.0), 0), 30) end;
  v_chance := least((c->>'max_chance')::numeric, v_left / greatest(v_days, (c->>'min_days')::numeric));
  return jsonb_build_object('open', v_chance > 0, 'amount', 1, 'chance', round(v_chance, 4), 'left', v_left,
    'days_left', v_days, 'paced', v_is_paced, 'reason', case when v_chance > 0 then null else 'not_now' end, 'opens_at', null);
end;
$function$;

-- ── the spin (the live body; new lines marked "limit") ─────────────────────────────────────────────────
create or replace function app_private.daily_spin_at(p_user uuid, p_now timestamptz, p_roll numeric)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_kind text;
  v_loan uuid;
  v_room integer;
  v_drawn integer;
  v_prize integer;
  v_id uuid;
  v_reward uuid;
  v_bal bigint;
  v_lim jsonb;                   -- limit
  v_chance numeric := 0;         -- limit
  v_won boolean := false;        -- limit
  v_roll numeric := p_roll;      -- limit: what is left of the roll for the Pandesal slices
  v_claim uuid;                  -- limit
  v_paced numeric;               -- limit
begin
  if p_roll is null or p_roll < 0 or p_roll >= 1 then
    raise exception 'a roll in [0, 1) is required' using errcode = '22023';
  end if;
  if not app_private.daily_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform app_private.pandesal_sync(p_user, p_now);        -- takes the borrower's row lock
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  if app_private.overdue_at(p_user, p_now) then
    return jsonb_build_object('ok', false, 'reason', 'overdue');
  end if;
  if not exists (select 1 from public.daily_spins s where s.user_id = p_user and s.day = v_day and s.kind = 'daily') then
    v_kind := 'daily';
  else
    v_loan := app_private.daily_early_loan(p_user, p_now);
    if v_loan is null then
      return jsonb_build_object('ok', false, 'reason', 'done');
    end if;
    v_kind := 'early';
  end if;
  v_room := app_private.daily_room(p_user, p_now);
  if v_room < 1 then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;
  -- limit: one roll decides both. Below the chance = the limit slice; the rest, stretched back to [0, 1), draws Pandesal.
  if app_private.dsl_on(p_user) then
    v_lim := app_private.dsl_view(p_user, p_now);
    if (v_lim->>'open')::boolean then
      v_chance := least(greatest(coalesce((v_lim->>'chance')::numeric, 0), 0), 0.99);
      v_won := p_roll < v_chance;
      if not v_won and v_chance > 0 then
        v_roll := least((p_roll - v_chance) / (1 - v_chance), 0.999999);
      end if;
    end if;
  end if;
  if v_won then
    insert into public.daily_spins (user_id, day, kind, loan_id, drawn, prize, limit_usd, created_at)
    values (p_user, v_day, v_kind, v_loan, 0, 0, 1, p_now)
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'reason', 'done');
    end if;
    insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'game', 1, v_id, p_now);
    if (v_lim->>'paced')::boolean then
      -- Paced after repaying early: +$1 on what they can borrow now (the paced limit), like a quest bump.
      v_paced := app_private.paced_limit_at(p_user, p_now, false);
      insert into public.pace_quest_completions (user_id, quest, proof, level, bump, limit_from, limit_to, note, created_at)
      values (p_user, 'daily_spin', v_id, greatest(app_private.pace_level_at(p_user, p_now, false), 1), 1, v_paced, v_paced + 1, 'daily_spin', p_now);
    else
      v_claim := app_private.grant_raise_at(p_user, 1, 'game', v_id, p_now, true);
    end if;
    perform app_private.daily_sync(p_user, p_now);
    select w.balance into v_bal from public.pandesal_wallets w where w.user_id = p_user;
    return jsonb_build_object('ok', true, 'prize', 0, 'limit', 1, 'claim', v_claim is not null, 'kind', v_kind,
      'slices', (select jsonb_agg((x->>0)::integer) from jsonb_array_elements(app_private.daily_prizes()) x),
      'left', case when app_private.daily_early_loan(p_user, p_now) is not null then 1 else 0 end,
      'streak', (app_private.daily_streak_at(p_user, p_now)->>'days')::integer,
      'to_spend', floor(coalesce(v_bal, 0) / 1000000.0),
      'limit_slice', app_private.dsl_view(p_user, p_now));
  end if;
  v_drawn := app_private.daily_draw(v_roll);
  v_prize := least(v_drawn, v_room);
  insert into public.daily_spins (user_id, day, kind, loan_id, drawn, prize, created_at)
  values (p_user, v_day, v_kind, v_loan, v_drawn, v_prize, p_now)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('ok', false, 'reason', 'done');
  end if;
  v_reward := app_private.daily_grant(p_user, 'daily_spin', v_id::text, v_prize, p_now);
  update public.daily_spins set reward_id = v_reward where id = v_id;
  perform app_private.daily_sync(p_user, p_now);
  select w.balance into v_bal from public.pandesal_wallets w where w.user_id = p_user;
  return jsonb_build_object('ok', true, 'prize', v_prize, 'kind', v_kind,
    'slices', (select jsonb_agg((x->>0)::integer) from jsonb_array_elements(app_private.daily_prizes()) x),
    'left', case when app_private.daily_early_loan(p_user, p_now) is not null then 1 else 0 end,
    'streak', (app_private.daily_streak_at(p_user, p_now)->>'days')::integer,
    'to_spend', floor(coalesce(v_bal, 0) / 1000000.0))
    || case when v_lim is not null then jsonb_build_object('limit_slice', app_private.dsl_view(p_user, p_now)) else '{}'::jsonb end;
end;
$function$;

-- ── today_state: + spin.limit (the slice) and spin.last_limit, only while the switch is on for them ───────
create or replace function public.today_state()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
  v_lim jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v := app_private.today_at(auth.uid(), now());
  if coalesce((v->>'on')::boolean, false) and jsonb_typeof(v->'spin') = 'object' and app_private.dsl_on(auth.uid()) then
    v_lim := app_private.dsl_view(auth.uid(), now()) - 'chance' - 'left' - 'days_left';   -- never show the odds
    v := jsonb_set(v, '{spin,limit}', v_lim);
    v := jsonb_set(v, '{spin,last_limit}', to_jsonb(exists (
      select 1 from public.daily_spins s where s.user_id = auth.uid() and s.day = app_private.pe_day(now()) and s.limit_usd > 0)));
  end if;
  return v;
end;
$function$;

revoke all on function app_private.dsl_cfg(), app_private.dsl_on(uuid), app_private.dsl_view(uuid, timestamptz) from public, anon, authenticated;
