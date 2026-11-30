-- The daily Pandesal loop (owner, 2026-12-01; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 6x, 6t, 0 addendum):
-- "they might come back each day, they should play, spin each day, play games, earn points". Builds on the
-- Pandesal economy (20261130150500..153000) and the ladder (20261129100000). Pandesal ONLY: nothing here moves a
-- credit limit, writes a raise, a spin of the limit wheel, a notch or a bank row. The limit still grows only
-- through the existing earned / claimed rules (the bakery +$1 needs a counted repayment and the month's cap).
--
-- SWITCH: telegram_bot_settings 'pandesal_spend' (off | test | on), the existing one. Off for a person (or
-- Indonesia, users.market = 'ID', whatever the switch says: app_private.pe_on) = every function below answers
-- {"ok": true, "on": false} or {"ok": false, "reason": "off"} and writes NOTHING. A kill switch inside the JSON:
-- pandesal_economy.daily.on = false does the same while spending stays on.
--
-- WHAT A BORROWER GETS (all numbers in telegram_bot_settings 'pandesal_economy' -> 'daily', clamped; defaults in
-- app_private.daily_defaults):
--   DAILY SPIN    one a Manila day for a borrower in good standing (approved, active, not ghosted / blocked:
--                 app_private.pandesal_ok; nothing overdue: app_private.overdue_at). Server-drawn from
--                 daily.prizes [[amount, weight], ...] (default 2/35, 3/30, 5/20, 8/10, 10/5: mean 3.7), always a
--                 prize. Overdue: "Pay first to spin again", nothing earned.
--   EXTRA SPIN    a repayment within 7 days of funding (ladder_rules().early_min_days) adds ONE more spin, usable
--                 on the repayment's Manila day and the next (daily.early_valid_days, 2). One per loan (unique).
--                 The loan must otherwise count, by the existing rules: Paid, not refunded, not a test loan, on
--                 time, at the full limit (app_private.loan_repay_counts' own check), lender not the borrower and
--                 not a linked account, and held for app_private.loan_counts_for_rewards (48 hours today: the
--                 fast-repay rule of 2026-11-18). GATE: only where the release's rules are live for that loan
--                 (app_private.ladder_live(), funded from app_private.ladder5_from(), tiers 2-5:
--                 app_private.grows_on_tier). Gate closed, legacy joiners, Indonesia: no extra spin (they still
--                 get the daily spin, which is Pandesal only and never touches the limit).
--   COME-BACK STREAK  consecutive Manila days with at least one daily action (a daily/extra spin, a feed of
--                 Moodeng: public.moodeng_feeds, a finished fiesta game: public.game_plays status 'done'). Bonus on
--                 day 3 / 7 / 14 of a run (daily.streak, default 3 / 6 / 10), once per run and milestone (reward
--                 ref = '<run start>:<day>'), paid lazily when the borrower next opens the Today card or spins
--                 (feed and games do not call this file). A missed day starts a new run.
--   WAIT IT OUT   a borrower whose previous loan was repaid within 7 days of funding, who then repays the next
--                 loan in its second half (app_private.loan_reward_from_at) and on time, as a counted repayment
--                 (app_private.loan_repay_counts), on the tier rule from ladder5_from: ONE bonus, once per person
--                 (daily.waited_out, default 50). Paid INSIDE the day's guard: what fits today now, the rest on the
--                 next days (rewards ref '<loan>:<day>'), never more than the bonus in all. Gate-open only.
--   WEEKLY MISSION  played on daily.mission_days (5) different days of one Manila week (Mon-Sun), counted by the
--                 hub's own rule (app_private.play_days_week: a checked Shark Chomp session, a finished fiesta
--                 game, a Base game played again) -> ONE free lucky try, played through
--                 app_private.game_lucky_try_at with every one of its rules
--                 (app_private.pandesal_lucky_block_at first: one a day, nothing overdue, a whole dollar of the
--                 month left, a counted repayment in the last 30 days, two wins in 30 days at most). Usable until
--                 the end of the next week. Gate-open only (the lucky try itself does nothing while the gate is
--                 closed). A lucky try's win is the existing +$1 inside the tier's monthly cap.
--   NEXT GOAL     today_state().goal: the open loan's second-half window in Manila dates ("Repay from Dec 18 for
--                 a sure +$1"), or {"kind": "next"} with no open loan; only where the tier rule applies, a +$1
--                 could land (app_private.pandesal_dollar_block_at null or needs_repay) and the open loan is at the
--                 full limit (the growth step's own check: a smaller loan never grows). Read only.
--
-- ECONOMY GUARD (daily.ceiling, default 25 whole Pandesal a Manila day). Spins, come-back bonuses and the
-- wait-it-out bonus are counted together with what games and feeding can give that day. Games and feeding pay
-- in their own functions (not changed here), so their most is RESERVED up front: games' daily_net_cap (10) when
-- the games switch is on (else what they really paid today), and the 7-day feed reward (5) on a day whose feed
-- would reach it (or did). Room for this file = ceiling - reserved - what this file already gave today.
--   A spin pays least(drawn, room); with no room left at all the spin is not used ("Full today") and stays for
--   tomorrow (the daily one is simply that day's; an extra spin keeps its two days).
--   A come-back bonus pays least(bonus, room) and waits while the room is 0 (same run, same key: never twice).
--   The wait-it-out bonus is paid first, least(what is left of it, room), the rest on the next days.
--   Worst day with the defaults, whatever happens: 25 (10 games + 15 for this file; 10 on a 7th feeding day).
--
-- CREDIT: every Pandesal amount is a public.pandesal_rewards row (kinds daily_spin, come_back, waited_out) that is
-- claimed in the same call (the same ledger posting as app_private.claim_pandesal_at: kind 'claim', ref the
-- reward). Nothing waits in "to claim", so nothing can be claimed later past the guard.
--
-- New: tables public.daily_spins, public.daily_missions; reward kinds (the CHECK is rebuilt from the kinds it
-- already allows, so a kind another migration added stays); functions app_private.daily_*, public.today_state(),
-- public.daily_spin(), public.daily_mission_use(). No existing function, trigger, column or setting row changes.
-- Edge functions: none. Safe to run more than once.
-- ROLLBACK: pandesal_economy.daily.on = false (or pandesal_spend off). Tables can stay.
-- Tests: supabase/tests/daily_pandesal_loop.test.sql (+ .unchanged_schema.sql).

-- ── tables ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.daily_spins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('daily', 'early')),
  loan_id uuid,
  drawn integer not null,
  prize integer not null check (prize > 0),
  reward_id uuid,
  created_at timestamptz not null default now(),
  check ((kind = 'early') = (loan_id is not null))
);
create unique index if not exists daily_spins_one_a_day on public.daily_spins (user_id, day) where kind = 'daily';
create unique index if not exists daily_spins_one_a_loan on public.daily_spins (loan_id) where kind = 'early';
create index if not exists daily_spins_user_day_idx on public.daily_spins (user_id, day);

create table if not exists public.daily_missions (
  user_id uuid not null references public.users(id) on delete cascade,
  week date not null,
  days integer not null,
  done_at timestamptz not null default now(),
  used_at timestamptz,
  result jsonb,
  primary key (user_id, week)
);

alter table public.daily_spins enable row level security;
alter table public.daily_missions enable row level security;
revoke all on public.daily_spins, public.daily_missions from public, anon, authenticated;

-- ── the reward kinds: every kind already allowed, plus three ───────────────────────────────────────────
do $kinds$
declare
  v_def text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c where c.conrelid = 'public.pandesal_rewards'::regclass and c.conname = 'pandesal_rewards_kind_check';
  select coalesce(array_agg(m[1]), '{}') into v_kinds from regexp_matches(coalesce(v_def, ''), '''([a-z0-9_]+)''', 'g') m;
  if v_def is not null and array['daily_spin', 'come_back', 'waited_out'] <@ v_kinds then
    return;   -- already there (a second run)
  end if;
  select array_agg(distinct k order by k) into v_kinds
  from unnest(v_kinds || array['first_on_time', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex', 'spin_prize', 'feed_7',
                               'invite_friend', 'invite_card', 'daily_spin', 'come_back', 'waited_out']) k;
  alter table public.pandesal_rewards drop constraint if exists pandesal_rewards_kind_check;
  execute format('alter table public.pandesal_rewards add constraint pandesal_rewards_kind_check check (kind = any (%L::text[]))', v_kinds);
end
$kinds$;

-- ── settings ───────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.daily_defaults()
returns jsonb language sql immutable set search_path to '' as $function$
  select jsonb_build_object(
    'on', true,
    'prizes', '[[2, 35], [3, 30], [5, 20], [8, 10], [10, 5]]'::jsonb,
    'streak', '{"3": 3, "7": 6, "14": 10}'::jsonb,
    'ceiling', 25,
    'early_valid_days', 2,
    'waited_out', 50,
    'mission_days', 5);
$function$;

create or replace function app_private.daily_cfg()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select app_private.pe_merge(app_private.daily_defaults(),
    case when jsonb_typeof(app_private.pe_cfg()->'daily') = 'object' then app_private.pe_cfg()->'daily' else '{}'::jsonb end);
$function$;

-- The prize table, cleaned: [[amount 1..100, weight 1..1000], ...] (at most 12), sorted by amount. Anything
-- unreadable -> the defaults.
create or replace function app_private.daily_prizes()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v jsonb := app_private.daily_cfg()->'prizes';
  v_out jsonb;
begin
  if jsonb_typeof(v) = 'array' then
    select jsonb_agg(jsonb_build_array(a, w) order by a, w) into v_out
    from (select app_private.pe_int(e->>0, 0, 0, 100) as a, app_private.pe_int(e->>1, 0, 0, 1000) as w
          from jsonb_array_elements(v) with ordinality x(e, ord)
          where jsonb_typeof(e) = 'array' and ord <= 12) p
    where a >= 1 and w >= 1;
  end if;
  return coalesce(v_out, app_private.daily_defaults()->'prizes');
end;
$function$;

-- A prize from a roll in [0, 1): weighted by the table.
create or replace function app_private.daily_draw(p_roll numeric)
returns integer language plpgsql stable security definer set search_path to '' as $function$
declare
  v jsonb := app_private.daily_prizes();
  v_total numeric;
  v_at numeric;
  e jsonb;
begin
  select sum((x->>1)::numeric) into v_total from jsonb_array_elements(v) x;
  v_at := least(greatest(coalesce(p_roll, 0), 0), 0.999999) * v_total;
  for e in select x from jsonb_array_elements(v) x loop
    v_at := v_at - (e->>1)::numeric;
    if v_at < 0 then
      return (e->>0)::integer;
    end if;
  end loop;
  return (v->-1->>0)::integer;
end;
$function$;

create or replace function app_private.daily_on(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select app_private.pe_on('pandesal_spend', p_user) and coalesce(app_private.daily_cfg()->>'on', 'true') <> 'false';
$function$;

-- ── days ───────────────────────────────────────────────────────────────────────────────────────────────
-- The Manila days in [p_from, p_to] with at least one daily action: a spin of this file, a feed, a finished game.
create or replace function app_private.daily_active_days(p_user uuid, p_from date, p_to date)
returns setof date language sql stable security definer set search_path to '' as $function$
  select s.day from public.daily_spins s where s.user_id = p_user and s.day between p_from and p_to
  union
  select f.day from public.moodeng_feeds f where f.user_id = p_user and f.day between p_from and p_to
  union
  select p.play_day from public.game_plays p where p.user_id = p_user and p.status = 'done' and p.play_day between p_from and p_to;
$function$;

-- The run as it stands: {"days": n, "start": date, "today": bool}. Alive when active today or yesterday.
create or replace function app_private.daily_streak_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_today date := app_private.pe_day(p_now);
  v_days date[];
  v_d date;
  v_n integer := 0;
  v_active boolean;
begin
  select coalesce(array_agg(d), '{}') into v_days from app_private.daily_active_days(p_user, v_today - 400, v_today) d;
  v_active := v_today = any (v_days);
  v_d := case when v_active then v_today else v_today - 1 end;
  while v_d = any (v_days) loop
    v_n := v_n + 1;
    v_d := v_d - 1;
  end loop;
  return jsonb_build_object('days', v_n, 'start', case when v_n > 0 then v_d + 1 end, 'today', v_active);
end;
$function$;

-- ── the guard ──────────────────────────────────────────────────────────────────────────────────────────
-- What this file may still give today (whole Pandesal), after reserving games and feeding (see the header).
create or replace function app_private.daily_room(p_user uuid, p_now timestamptz)
returns integer language plpgsql stable security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_ceiling integer := app_private.pe_int(app_private.daily_cfg()->>'ceiling', 25, 0, 1000);
  v_given numeric;
  v_games integer;
  v_feed numeric;
  v_every integer := app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365);
begin
  select coalesce(sum(w.amount), 0) / 1000000.0 into v_given from public.pandesal_rewards w
  where w.user_id = p_user and w.kind in ('daily_spin', 'come_back', 'waited_out') and app_private.pe_day(w.created_at) = v_day;
  v_games := greatest(app_private.game_net_today(p_user, p_now), 0);
  if app_private.pe_on('games', p_user) then
    v_games := greatest(v_games, coalesce((app_private.games_cfg()->>'daily_net_cap')::integer, 0));
  end if;
  select coalesce(sum(w.amount), 0) / 1000000.0 into v_feed from public.pandesal_rewards w
  where w.user_id = p_user and w.kind = 'feed_7' and w.ref = v_day::text;
  if v_feed = 0 and app_private.pe_on('hub', p_user)
     and not exists (select 1 from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day)
     and (coalesce((select f.streak from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day - 1), 0) + 1) % v_every = 0 then
    v_feed := app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500);
  end if;
  return greatest(floor(v_ceiling - v_given - v_games - v_feed), 0)::integer;
end;
$function$;

-- What the day's total stands at (for the card): this file's rewards + games' net (when positive) + feed reward.
create or replace function app_private.daily_earned_today(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select (floor(coalesce((select sum(w.amount) from public.pandesal_rewards w
                          where w.user_id = p_user and (w.kind in ('daily_spin', 'come_back', 'waited_out') and app_private.pe_day(w.created_at) = app_private.pe_day(p_now)
                                                      or w.kind = 'feed_7' and w.ref = app_private.pe_day(p_now)::text)), 0) / 1000000.0)
          + greatest(app_private.game_net_today(p_user, p_now), 0))::integer;
$function$;

-- One reward, claimed in the same call (the ledger posting of claim_pandesal_at). The caller holds the borrower's
-- row lock and has synced the wallet. Null = already there (same kind and ref) or nothing to give.
create or replace function app_private.daily_grant(p_user uuid, p_kind text, p_ref text, p_amount integer, p_now timestamptz)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare
  v_id uuid;
  v_ledger bigint;
begin
  if coalesce(p_amount, 0) < 1 then
    return null;
  end if;
  insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at)
  values (p_user, p_kind, p_ref, app_private.pe_units(p_amount), p_now)
  on conflict (user_id, kind, ref) do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;
  perform app_private.pandesal_post(p_user, 'claim', app_private.pe_units(p_amount), 'pandesal_reward', v_id, p_kind, p_now);
  select max(g.id) into v_ledger from public.pandesal_ledger g where g.user_id = p_user and g.ref_id = v_id and g.kind = 'claim';
  update public.pandesal_rewards set claimed_at = p_now, ledger_id = v_ledger where id = v_id;
  return v_id;
end;
$function$;

-- ── loans ──────────────────────────────────────────────────────────────────────────────────────────────
-- A quick repayment that otherwise counts: everything of app_private.loan_repay_counts except its 7-day floor
-- (repaid within early_min_days of funding instead), held for app_private.loan_counts_for_rewards.
create or replace function app_private.daily_quick_repay(l public.loans, p_cs numeric)
returns boolean language sql stable security definer set search_path to '' as $function$
  select coalesce(
    l.borrower_user_id is not null and l.refunded_at is null and not coalesce(l.is_test, false)
    and l.repayment_status::text = 'Paid' and l.repaid_at is not null and l.funded_at is not null
    and l.repaid_at < l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
    and app_private.loan_counts_for_rewards(l)
    and coalesce(app_private.is_loan_repaid_on_time(l), false)
    and coalesce(l.loan_amount, 0) >= least(
          app_private.effective_limit(p_cs),
          app_private.effective_limit(coalesce(nullif(l.limit_when_requested, 0), l.credit_limit_at_repayment, p_cs)))
    and l.lender_user_id is distinct from l.borrower_user_id
    and (l.lender_user_id is null
         or not coalesce(l.lender_user_id = any(app_private.linked_user_ids(l.borrower_user_id)), true)),
    false);
$function$;

-- Does the release's tier rule apply to this borrower right now (gate open, tiers 2-5)?
create or replace function app_private.daily_tier_rule(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
begin
  return app_private.ladder_live() and coalesce(app_private.grows_on_tier(app_private.limit_ceiling(p_user)), false);
exception when others then
  return false;
end;
$function$;

-- The loan whose quick repayment gives an extra spin right now (null = none).
create or replace function app_private.daily_early_loan(p_user uuid, p_now timestamptz)
returns uuid language plpgsql stable security definer set search_path to '' as $function$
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
    and app_private.daily_quick_repay(l, u.cs)
    and not exists (select 1 from public.daily_spins s where s.loan_id = l.id)
  order by l.repaid_at, l.id
  limit 1;
  if v_id is null or not app_private.daily_tier_rule(p_user) then
    return null;
  end if;
  return v_id;
end;
$function$;

-- The loan that earns the wait-it-out bonus (null = none). Once one has started paying, it is that loan for good.
create or replace function app_private.daily_waited_loan(p_user uuid, p_now timestamptz)
returns uuid language plpgsql stable security definer set search_path to '' as $function$
declare
  v_id uuid;
  v_ref text;
begin
  select split_part(w.ref, ':', 1) into v_ref from public.pandesal_rewards w
  where w.user_id = p_user and w.kind = 'waited_out' order by w.created_at, w.id limit 1;
  if v_ref is not null then
    return v_ref::uuid;
  end if;
  if not app_private.ladder_live() then
    return null;
  end if;
  select l2.id into v_id
  from public.loans l2 join public.users u on u.id = l2.borrower_user_id
  where l2.borrower_user_id = p_user
    and l2.funded_at >= app_private.ladder5_from()
    and l2.repaid_at <= p_now
    and app_private.loan_repay_counts(l2, u.cs)
    and l2.repaid_at >= coalesce(app_private.loan_reward_from_at(l2), l2.funded_at + interval '48 hours')
    -- the loan just before it (by funding) was a quick repayment that otherwise counted
    and coalesce(app_private.daily_quick_repay((
        select p from public.loans p
        where p.borrower_user_id = p_user and p.id <> l2.id and p.funded_at < l2.funded_at
          and p.refunded_at is null and not coalesce(p.is_test, false) and p.repayment_status::text = 'Paid'
        order by p.funded_at desc, p.id desc limit 1), u.cs), false)
  order by l2.repaid_at desc, l2.id
  limit 1;
  if v_id is null or not app_private.daily_tier_rule(p_user) then
    return null;
  end if;
  return v_id;
end;
$function$;

-- ── the weekly mission ─────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.daily_mission_view(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_week date := app_private.pe_week(p_now);
  v_need integer := app_private.pe_int(app_private.daily_cfg()->>'mission_days', 5, 2, 7);
  v_days integer;
  m record;
begin
  if not app_private.ladder_live() or not app_private.pe_on('games', p_user) then
    return null;
  end if;
  v_days := app_private.play_days_week(p_user, p_now);
  select x.week, x.used_at into m from public.daily_missions x
  where x.user_id = p_user and x.week >= v_week - 7 and x.used_at is null order by x.week desc limit 1;
  return jsonb_build_object('days', least(v_days, v_need), 'need', v_need,
    'done', exists (select 1 from public.daily_missions x where x.user_id = p_user and x.week = v_week),
    'ready', m.week is not null,
    'used', exists (select 1 from public.daily_missions x where x.user_id = p_user and x.week = v_week and x.used_at is not null));
end;
$function$;

-- ── the sync: come-back bonuses, the wait-it-out bonus, this week's mission ────────────────────────────
-- Caller: holds the row lock, wallet synced, the borrower is in good standing and not overdue.
create or replace function app_private.daily_sync(p_user uuid, p_now timestamptz)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  v_streak jsonb := app_private.daily_streak_at(p_user, p_now);
  v_days integer := (v_streak->>'days')::integer;
  v_room integer;
  v_amt integer;
  v_loan uuid;
  v_week date := app_private.pe_week(p_now);
  v_need integer := app_private.pe_int(app_private.daily_cfg()->>'mission_days', 5, 2, 7);
  v_n integer;
  m record;
begin
  v_loan := app_private.daily_waited_loan(p_user, p_now);
  if v_loan is not null then
    v_amt := app_private.pe_int(app_private.daily_cfg()->>'waited_out', 50, 0, 500)
             - floor(coalesce((select sum(w.amount) from public.pandesal_rewards w
                               where w.user_id = p_user and w.kind = 'waited_out'), 0) / 1000000.0)::integer;
    v_amt := least(v_amt, app_private.daily_room(p_user, p_now));
    if v_amt >= 1 then
      perform app_private.daily_grant(p_user, 'waited_out', v_loan::text || ':' || app_private.pe_day(p_now), v_amt, p_now);
    end if;
  end if;
  if v_days > 0 and jsonb_typeof(app_private.daily_cfg()->'streak') = 'object' then
    for m in
      select app_private.pe_int(k, 0, 0, 365) as at, app_private.pe_int(v #>> '{}', 0, 0, 200) as amount
      from jsonb_each(app_private.daily_cfg()->'streak') e(k, v)
      order by 1
    loop
      continue when m.at < 2 or m.at > v_days or m.amount < 1;
      continue when exists (select 1 from public.pandesal_rewards w
                            where w.user_id = p_user and w.kind = 'come_back' and w.ref = (v_streak->>'start') || ':' || m.at);
      v_room := app_private.daily_room(p_user, p_now);
      v_amt := least(m.amount, v_room);
      exit when v_amt < 1;
      perform app_private.daily_grant(p_user, 'come_back', (v_streak->>'start') || ':' || m.at, v_amt, p_now);
    end loop;
  end if;
  -- (last week too: a fifth day on Sunday night first seen on Monday still counts for that week)
  if app_private.ladder_live() and app_private.pe_on('games', p_user) then
    for m in select x.wk, x.at from (values (v_week, p_now), (v_week - 7, (v_week::timestamp at time zone 'Asia/Manila') - interval '1 second')) x(wk, at) loop
      v_n := app_private.play_days_week(p_user, m.at);
      if v_n >= v_need then
        insert into public.daily_missions (user_id, week, days, done_at) values (p_user, m.wk, v_n, p_now)
        on conflict (user_id, week) do nothing;
      end if;
    end loop;
  end if;
end;
$function$;

-- ── the next goal ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.daily_goal(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  l public.loans%rowtype;
  v_block text;
  v_from date;
  v_due date;
begin
  if not app_private.daily_tier_rule(p_user) then
    return null;
  end if;
  v_block := app_private.pandesal_dollar_block_at(p_user, p_now);
  if v_block is not null and v_block <> 'needs_repay' then
    return null;
  end if;
  select x.* into l from public.loans x
  where x.borrower_user_id = p_user and x.loan_status::text = 'Lent' and x.funded_at is not null and x.refunded_at is null
    and coalesce(x.repayment_status::text, 'Unpaid') <> 'Paid'
  order by x.funded_at desc limit 1;
  if l.id is null then
    return jsonb_build_object('kind', 'next', 'amount', 1);
  end if;
  if l.funded_at < app_private.ladder5_from() or p_now >= app_private.loan_past_due_at(l) then
    return null;
  end if;
  -- the growth step's own full-limit check (app_private.loan_repay_counts): a smaller loan never grows
  if coalesce(l.loan_amount, 0) < (select least(app_private.effective_limit(u.cs),
                                                app_private.effective_limit(coalesce(nullif(l.limit_when_requested, 0), u.cs)))
                                   from public.users u where u.id = p_user) then
    return null;
  end if;
  v_from := (coalesce(app_private.loan_reward_from_at(l), l.funded_at + interval '48 hours') at time zone 'Asia/Manila')::date;
  v_due := ((app_private.loan_past_due_at(l) - interval '1 second') at time zone 'Asia/Manila')::date;
  return jsonb_build_object('kind', 'loan', 'amount', 1, 'from', v_from, 'due', v_due,
    'now', app_private.pe_day(p_now) >= v_from, 'days_left', greatest(v_from - app_private.pe_day(p_now), 0));
exception when others then
  return null;
end;
$function$;

-- ── what the Today card reads ──────────────────────────────────────────────────────────────────────────
create or replace function app_private.today_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_bal bigint;
  v_ok boolean;
  v_over boolean;
  v_daily boolean;
  v_extra boolean;
  v_room integer;
  v_streak jsonb;
  v_next record;
  v_waited record;
  v_hub boolean := app_private.pe_on('hub', p_user);
  v_games boolean := app_private.pe_on('games', p_user);
begin
  if not app_private.daily_on(p_user) then
    return jsonb_build_object('ok', true, 'on', false);
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- takes the borrower's row lock
  v_ok := app_private.pandesal_ok(p_user);
  v_over := app_private.overdue_at(p_user, p_now);
  if v_ok and not v_over then
    perform app_private.daily_sync(p_user, p_now);
  end if;
  v_daily := not exists (select 1 from public.daily_spins s where s.user_id = p_user and s.day = v_day and s.kind = 'daily');
  v_extra := app_private.daily_early_loan(p_user, p_now) is not null;
  v_room := app_private.daily_room(p_user, p_now);
  v_streak := app_private.daily_streak_at(p_user, p_now);
  select app_private.pe_int(k, 0, 0, 365) as at, app_private.pe_int(v #>> '{}', 0, 0, 200) as amount into v_next
  from jsonb_each(case when jsonb_typeof(app_private.daily_cfg()->'streak') = 'object' then app_private.daily_cfg()->'streak' else '{}'::jsonb end) e(k, v)
  where app_private.pe_int(k, 0, 0, 365) > (v_streak->>'days')::integer and app_private.pe_int(v #>> '{}', 0, 0, 200) > 0
  order by 1 limit 1;
  select app_private.pe_int(app_private.daily_cfg()->>'waited_out', 50, 0, 500) as amount, min(w.created_at) as created_at into v_waited
  from public.pandesal_rewards w where w.user_id = p_user and w.kind = 'waited_out'
  having min(w.created_at) > p_now - interval '3 days';
  return jsonb_build_object('ok', true, 'on', true, 'day', v_day,
    'overdue', v_over, 'not_now', not v_ok,
    'spin', jsonb_build_object('daily', v_daily, 'extra', v_extra,
      'left', (case when v_daily then 1 else 0 end) + (case when v_extra then 1 else 0 end),
      'full', v_room < 1, 'done_today', not v_daily,
      'slices', (select jsonb_agg((x->>0)::integer) from jsonb_array_elements(app_private.daily_prizes()) x),
      'last', (select jsonb_build_object('prize', s.prize, 'kind', s.kind) from public.daily_spins s
               where s.user_id = p_user and s.day = v_day order by s.created_at desc limit 1)),
    'feed', jsonb_build_object('on', v_hub, 'done', exists (select 1 from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day),
      'streak', app_private.feed_streak_at(p_user, p_now)),
    'play', jsonb_build_object('on', v_games,
      'done', exists (select 1 from public.game_plays p where p.user_id = p_user and p.play_day = v_day and p.status = 'done'),
      'left', case when v_games then app_private.game_plays_left(p_user, p_now) end),
    'streak', jsonb_build_object('days', (v_streak->>'days')::integer, 'today', (v_streak->>'today')::boolean,
      'next', case when v_next.at is not null then jsonb_build_object('at', v_next.at, 'amount', v_next.amount) end),
    'mission', app_private.daily_mission_view(p_user, p_now),
    'goal', case when v_over then null else app_private.daily_goal(p_user, p_now) end,
    'waited_out', case when v_waited.amount is not null then jsonb_build_object('amount', v_waited.amount, 'at', v_waited.created_at) end,
    'earned_today', app_private.daily_earned_today(p_user, p_now),
    'ceiling', app_private.pe_int(app_private.daily_cfg()->>'ceiling', 25, 0, 1000),
    'to_spend', floor(coalesce(v_bal, 0) / 1000000.0));
end;
$function$;

-- ── the spin ───────────────────────────────────────────────────────────────────────────────────────────
-- p_roll: the draw, 0 <= roll < 1 (the public function passes a random one; the client never sends it).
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
  v_drawn := app_private.daily_draw(p_roll);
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
    'to_spend', floor(coalesce(v_bal, 0) / 1000000.0));
end;
$function$;

-- The weekly mission's lucky try: played now through the lucky try's own function and rules.
create or replace function app_private.daily_mission_use_at(p_user uuid, p_now timestamptz, p_roll numeric)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  m record;
  v_block text;
  v_try jsonb;
  v_view jsonb;
begin
  if not app_private.daily_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform app_private.pandesal_sync(p_user, p_now);        -- takes the borrower's row lock
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  select x.week into m from public.daily_missions x
  where x.user_id = p_user and x.week >= app_private.pe_week(p_now) - 7 and x.used_at is null
  order by x.week desc limit 1 for update;
  if m.week is null then
    return jsonb_build_object('ok', false, 'reason', 'none');
  end if;
  v_block := app_private.pandesal_lucky_block_at(p_user, p_now);
  if v_block is not null then
    return jsonb_build_object('ok', false, 'reason', v_block);
  end if;
  v_try := app_private.game_lucky_try_at(p_user, null, p_now, p_roll);
  if v_try is null then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  v_view := app_private.lucky_try_view(v_try);
  update public.daily_missions set used_at = p_now, result = v_view where user_id = p_user and week = m.week;
  return jsonb_build_object('ok', true, 'try', v_view);
end;
$function$;

-- ── public ─────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.today_state()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.today_at(auth.uid(), now());
end;
$function$;

create or replace function public.daily_spin()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.daily_spin_at(auth.uid(), now(), app_private.random_unit());
end;
$function$;

create or replace function public.daily_mission_use()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.daily_mission_use_at(auth.uid(), now(), app_private.random_unit());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.daily_defaults() from public, anon, authenticated;
revoke all on function app_private.daily_cfg() from public, anon, authenticated;
revoke all on function app_private.daily_prizes() from public, anon, authenticated;
revoke all on function app_private.daily_draw(numeric) from public, anon, authenticated;
revoke all on function app_private.daily_on(uuid) from public, anon, authenticated;
revoke all on function app_private.daily_active_days(uuid, date, date) from public, anon, authenticated;
revoke all on function app_private.daily_streak_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_room(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_earned_today(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_grant(uuid, text, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_quick_repay(public.loans, numeric) from public, anon, authenticated;
revoke all on function app_private.daily_tier_rule(uuid) from public, anon, authenticated;
revoke all on function app_private.daily_early_loan(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_waited_loan(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_mission_view(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_sync(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_goal(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.today_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.daily_spin_at(uuid, timestamptz, numeric) from public, anon, authenticated;
revoke all on function app_private.daily_mission_use_at(uuid, timestamptz, numeric) from public, anon, authenticated;
revoke all on function public.today_state() from public, anon;
revoke all on function public.daily_spin() from public, anon;
revoke all on function public.daily_mission_use() from public, anon;
grant execute on function public.today_state() to authenticated;
grant execute on function public.daily_spin() to authenticated;
grant execute on function public.daily_mission_use() to authenticated;
