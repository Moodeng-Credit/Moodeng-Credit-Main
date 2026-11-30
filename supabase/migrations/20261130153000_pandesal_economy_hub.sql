-- Pandesal economy, part 4 of 4: the hub (feed Moodeng, repay jar, lesson of the week, luck, streak board),
-- bottle caps, the "Moodeng is hungry" reminder list, measurement, and the admin read. Spec 6q, 6r, 6m.
-- APPLY ORDER: after parts 1 to 3 (20261130150500, 20261130151000, 20261130152000) and the whole of
-- release/tiers-data-games. Safe to run again. New tables only.
--
-- Pandesal still comes from repaying on time. THE AGREED EXCEPTION: milestones may give Pandesal (the 7-day
-- feeding milestone gives a reward to claim), single game plays never do beyond the game payouts of part 3.
-- Feeding on an ordinary day, the repay jar, the lesson and playing Shark Chomp give NO Pandesal: they give
-- luck, and luck is never shown as a percentage.
--
-- Switches (off | test | on, default off): 'hub' (feed, jar, lesson, hub_state), 'caps' (+ pandesal_spend),
-- 'feed_reminder' (+ hub).
--
-- FEED  one feed a Manila day (public.moodeng_feeds, one row per person per day). The streak is the run of
--       days in a row. Every milestone_every-th day (7) writes a Pandesal reward to claim (kind 'feed_7',
--       amount pandesal_economy.rewards.feed_7, default 5 = half an on-time repayment's worth).
-- JAR   a plan for the open loan: the day they mean to repay (must be in the loan's second half,
--       app_private.loan_reward_from_at, and on or before the due day) and one "I set money aside" tick a
--       week. A self-report: it moves no money and gives no Pandesal; it is measured.
-- LESSON three questions a week from the existing public.pace_quiz_questions, in the account's language with
--       the English fallback (app_private.pace_quiz_pick / pace_quiz_lang: their functions). Passing raises
--       luck for the rest of the week. tries_per_week (3).
-- LUCK  1 to 3: 1 + (played on luck.play_days (3) or more days this week: a checked Shark Chomp session or a
--       finished fiesta game) + (this week's lesson passed). What it does: a higher level makes a BIG bottle
--       cap a little more likely (caps.luck_big_pct, +0 / +4 / +8 points). It changes no chance in the limit
--       spin or the lucky try (those are the ladder's and stay untouched).
-- BOARD rank among people whose feeding streak is alive (fed today or yesterday), by streak: a rank and a
--       count. No names, no ids.
--
-- BOTTLE CAPS (spec 6r). One cap per repaid loan that got an early-repayment spin (public.limit_boost_spins,
-- kind 'early', win or miss) or that was a counted repayment (public.limit_sure_events, kind 'repaid'). A loan
-- that is both gives ONE cap. Caps are written when the borrower's caps are next read
-- (app_private.caps_sync), from those two tables: no trigger on them, none on loans, and the growth
-- functions are not touched. Only events after the caps start (telegram_bot_settings 'caps_since', stamped
-- the first time anyone is seen with the switch on) count.
--   The value is drawn on the server when the cap is written, and stored: kind small / big / gold, the
--   points under it, the design. The client never sends or chooses a value.
--   gold  (gold_pct, 4%) only when a +$1 could land for them at that moment (the ladder's own checks through
--         app_private.pandesal_dollar_block_at). Peeling it EARNS the +$1 through the same function as the
--         bakery (app_private.pandesal_earn_dollar_at -> their sure_bump_at): inside the month's cap and the
--         limit cap, left for the borrower to claim. If it cannot land any more when peeled, the cap pays its
--         stored big-cap points instead: never empty, never past a cap.
--   peel_cap is idempotent and credits "to spend" only.
--
-- REMINDER  public.feed_reminder_candidates() / public.feed_reminder_claim(): service role, for the hourly
--   loan-access book_nudge run (_shared/feedReminder.ts). Once a Manila day at most, only for a streak of
--   remind_min_streak (2) or more that has not been fed by remind_hour (18:00 Manila), only inside the 24h
--   Messenger window, only while 'feed_reminder' is on.
--
-- MEASUREMENT (spec 6m)  every cap, peel, game start / finish, feed, jar tick, lesson, trade and claim is a
--   row. public.user_engagement: one row per person. public.loan_engagement: one row per loan (what they did
--   between funding and repayment). The loan behaviour dataset joins them:
--     select b.*, e.*, u.* from public.loan_behaviour b
--     left join public.loan_engagement e using (loan_id) left join public.user_engagement u using (user_id);
--   public.loan_engagement works one loan at a time (seven small indexed lookups per loan): an export must
--   PAGE BY DATE (join it to loans filtered on funded_at, a month at a time), never select the whole view.
--   20261130120500_data_first_capture.sql (the view file) is not edited. Both views are security_invoker with
--   no grants: the service role and the SQL editor only.
-- ROLLBACK: switches off. Tables and views can stay.

-- ── tables ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.moodeng_feeds (
  user_id uuid not null references public.users(id) on delete cascade,
  day date not null,
  streak integer not null check (streak >= 1),
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists moodeng_feeds_day_idx on public.moodeng_feeds (day, streak);

create table if not exists public.repay_jars (
  loan_id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  planned_day date not null,
  weeks integer not null check (weeks >= 1),
  set_at timestamptz not null default now(),
  changed integer not null default 0
);
create index if not exists repay_jars_user_idx on public.repay_jars (user_id);
create table if not exists public.repay_jar_ticks (
  loan_id uuid not null,
  user_id uuid not null references public.users(id) on delete cascade,
  week date not null,
  created_at timestamptz not null default now(),
  primary key (loan_id, week)
);
create index if not exists repay_jar_ticks_user_idx on public.repay_jar_ticks (user_id, created_at);

create table if not exists public.lesson_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  week date not null,
  question_ids integer[] not null,
  lang text,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  answers integer[],
  right_count integer,
  passed boolean
);
create index if not exists lesson_attempts_user_idx on public.lesson_attempts (user_id, week);

create table if not exists public.bottle_caps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid not null,
  source text not null check (source in ('spin', 'repaid')),
  kind text not null check (kind in ('small', 'big', 'gold')),
  points integer not null check (points > 0),
  design integer not null,
  luck integer,
  created_at timestamptz not null default now(),
  peeled_at timestamptz,
  paid_kind text,
  paid_points integer,
  golden jsonb,
  unique (user_id, loan_id)
);
create index if not exists bottle_caps_user_idx on public.bottle_caps (user_id, created_at desc);

create table if not exists public.feed_reminders (
  user_id uuid not null references public.users(id) on delete cascade,
  day date not null,
  streak integer,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.moodeng_feeds enable row level security;
alter table public.repay_jars enable row level security;
alter table public.repay_jar_ticks enable row level security;
alter table public.lesson_attempts enable row level security;
alter table public.bottle_caps enable row level security;
alter table public.feed_reminders enable row level security;
revoke all on public.moodeng_feeds, public.repay_jars, public.repay_jar_ticks, public.lesson_attempts,
  public.bottle_caps, public.feed_reminders from public, anon, authenticated;

-- ── days and weeks (Manila) ────────────────────────────────────────────────────────────────────────────
create or replace function app_private.pe_day(p_now timestamptz)
returns date language sql immutable set search_path to '' as $function$
  select (p_now at time zone 'Asia/Manila')::date;
$function$;
create or replace function app_private.pe_week(p_now timestamptz)
returns date language sql immutable set search_path to '' as $function$
  select date_trunc('week', p_now at time zone 'Asia/Manila')::date;      -- the Monday
$function$;

-- ── feed ───────────────────────────────────────────────────────────────────────────────────────────────
-- Their streak as it stands: alive when they fed today or yesterday, else 0.
create or replace function app_private.feed_streak_at(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select coalesce((select f.streak from public.moodeng_feeds f
                   where f.user_id = p_user and f.day >= app_private.pe_day(p_now) - 1 and f.day <= app_private.pe_day(p_now)
                   order by f.day desc limit 1), 0);
$function$;

create or replace function app_private.feed_moodeng_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_streak integer;
  v_every integer := app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365);
  v_amt integer := app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500);
  v_best integer;
  v_reward uuid;
  v_rows integer;
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if not app_private.pandesal_ok(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  select f.streak into v_streak from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day;
  if found then
    return jsonb_build_object('ok', true, 'already', true, 'streak', v_streak,
      'best', (select max(f.streak) from public.moodeng_feeds f where f.user_id = p_user), 'milestone', null);
  end if;
  v_streak := coalesce((select f.streak from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day - 1), 0) + 1;
  insert into public.moodeng_feeds (user_id, day, streak, created_at) values (p_user, v_day, v_streak, p_now)
  on conflict (user_id, day) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 and v_streak % v_every = 0 and v_amt > 0 then
    insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at)
    values (p_user, 'feed_7', v_day::text, app_private.pe_units(v_amt), p_now)
    on conflict (user_id, kind, ref) do nothing
    returning id into v_reward;
  end if;
  select max(f.streak) into v_best from public.moodeng_feeds f where f.user_id = p_user;
  return jsonb_build_object('ok', true, 'already', false, 'streak', v_streak, 'best', v_best,
    'milestone', case when v_reward is not null then jsonb_build_object('claim_id', v_reward, 'amount', v_amt) end);
end;
$function$;

-- ── repay jar ──────────────────────────────────────────────────────────────────────────────────────────
-- The loan the jar is for: their open (funded, unpaid) loan, the latest one.
create or replace function app_private.jar_loan(p_user uuid)
returns public.loans language sql stable security definer set search_path to '' as $function$
  select l.* from public.loans l
  where l.borrower_user_id = p_user and l.loan_status::text = 'Lent' and l.funded_at is not null and l.refunded_at is null
    and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid' and not coalesce(l.is_test, false)
  order by l.funded_at desc limit 1;
$function$;

create or replace function app_private.jar_view_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  l public.loans;
  j public.repay_jars;
  v_first date;
  v_due date;
  v_ticks integer;
begin
  l := app_private.jar_loan(p_user);
  if l.id is null or l.due_date is null then
    return null;
  end if;
  v_due := (l.due_date at time zone 'UTC')::date;
  v_first := least(app_private.pe_day(app_private.loan_reward_from_at(l)), v_due);
  select * into j from public.repay_jars x where x.loan_id = l.id;
  select count(*) into v_ticks from public.repay_jar_ticks t where t.loan_id = l.id;
  return jsonb_build_object('loan_id', l.id, 'due_day', v_due, 'first_day', v_first, 'total', l.total_repayment_amount,
    'planned_day', j.planned_day, 'weeks', j.weeks, 'ticks', v_ticks,
    'ticked_this_week', exists (select 1 from public.repay_jar_ticks t where t.loan_id = l.id and t.week = app_private.pe_week(p_now)),
    'full', j.loan_id is not null and v_ticks >= j.weeks);
end;
$function$;

create or replace function app_private.repay_jar_set_at(p_user uuid, p_day date, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  l public.loans;
  v_first date;
  v_due date;
  v_today date := app_private.pe_day(p_now);
  v_ticks integer;
  v_weeks integer;
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  l := app_private.jar_loan(p_user);
  if l.id is null or l.due_date is null then
    return jsonb_build_object('ok', false, 'reason', 'no_loan');
  end if;
  v_due := (l.due_date at time zone 'UTC')::date;
  v_first := least(app_private.pe_day(app_private.loan_reward_from_at(l)), v_due);
  -- In the loan's second half and on or before the due day.
  if p_day is null or p_day < v_first or p_day > v_due then
    return jsonb_build_object('ok', false, 'reason', 'bad_day');
  end if;
  select count(*) into v_ticks from public.repay_jar_ticks t where t.loan_id = l.id;
  v_weeks := greatest(v_ticks + ceil(greatest(p_day - v_today, 0) / 7.0)::integer, 1);
  insert into public.repay_jars (loan_id, user_id, planned_day, weeks, set_at) values (l.id, p_user, p_day, v_weeks, p_now)
  on conflict (loan_id) do update set planned_day = excluded.planned_day, weeks = excluded.weeks, changed = public.repay_jars.changed + 1;
  return jsonb_build_object('ok', true, 'jar', app_private.jar_view_at(p_user, p_now));
end;
$function$;

create or replace function app_private.repay_jar_tick_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  l public.loans;
  j public.repay_jars;
  v_ticks integer;
  v_rows integer := 0;
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  l := app_private.jar_loan(p_user);
  if l.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_loan');
  end if;
  select * into j from public.repay_jars x where x.loan_id = l.id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_plan');
  end if;
  select count(*) into v_ticks from public.repay_jar_ticks t where t.loan_id = l.id;
  if v_ticks < j.weeks then
    insert into public.repay_jar_ticks (loan_id, user_id, week, created_at) values (l.id, p_user, app_private.pe_week(p_now), p_now)
    on conflict (loan_id, week) do nothing;
    get diagnostics v_rows = row_count;
  end if;
  v_ticks := v_ticks + v_rows;
  return jsonb_build_object('ok', true, 'already', v_rows = 0, 'ticks', v_ticks, 'weeks', j.weeks, 'full', v_ticks >= j.weeks);
end;
$function$;

-- ── lesson of the week ─────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.lesson_tries_left(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select greatest(app_private.pe_int(app_private.pe_cfg()->'lesson'->>'tries_per_week', 3, 1, 20)
    - (select count(*)::integer from public.lesson_attempts a
       where a.user_id = p_user and a.week = app_private.pe_week(p_now) and a.answered_at is not null), 0);
$function$;

create or replace function app_private.lesson_passed(p_user uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (select 1 from public.lesson_attempts a where a.user_id = p_user and a.week = app_private.pe_week(p_now) and a.passed);
$function$;

-- THE one definition of a "play day": a Manila day (this week, from Monday) on which they played ANY of the
-- games they can play: a Shark Chomp session that cleared a level, a finished fiesta game (the four points
-- games), or one of the three Base games played again for fun (public.base_lesson_attempts: pinball, basket
-- or toss, replay, finished). The first, required run of a Base game is a lesson, not play.
create or replace function app_private.play_days_week(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select count(distinct d.day)::integer from (
    select app_private.pe_day(s.started_at) as day from public.chomp_sessions s
    where s.user_id = p_user and s.last_level >= 1 and s.started_at >= p_now - interval '8 days' and s.started_at <= p_now
    union all
    select p.play_day from public.game_plays p
    where p.user_id = p_user and p.status = 'done' and p.started_at >= p_now - interval '8 days' and p.started_at <= p_now
    union all
    select app_private.pe_day(a.started_at) from public.base_lesson_attempts a
    where a.user_id = p_user and a.replay and a.status = 'finished' and a.kind in ('pinball', 'basket', 'toss')
      and a.started_at >= p_now - interval '8 days' and a.started_at <= p_now
  ) d
  where d.day >= app_private.pe_week(p_now) and d.day <= app_private.pe_day(p_now);
$function$;

-- Luck 1..3 (never a percentage).
create or replace function app_private.hub_luck_at(p_user uuid, p_now timestamptz)
returns integer language sql stable security definer set search_path to '' as $function$
  select 1
    + case when app_private.play_days_week(p_user, p_now) >= app_private.pe_int(app_private.pe_cfg()->'luck'->>'play_days', 3, 1, 7) then 1 else 0 end
    + case when app_private.lesson_passed(p_user, p_now) then 1 else 0 end;
$function$;

create or replace function app_private.lesson_week_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_week date := app_private.pe_week(p_now);
  v_ids integer[];
  v_attempt uuid;
  v_lang text;
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  if app_private.lesson_passed(p_user, p_now) then
    return jsonb_build_object('ok', true, 'done', true, 'passed', true);
  end if;
  -- An open attempt (not answered, under 30 minutes old): the same one again, so a reload burns nothing.
  select a.id, a.question_ids into v_attempt, v_ids from public.lesson_attempts a
  where a.user_id = p_user and a.week = v_week and a.answered_at is null and a.created_at > p_now - interval '30 minutes'
  order by a.created_at desc limit 1;
  if v_attempt is null then
    if app_private.lesson_tries_left(p_user, p_now) <= 0 then
      return jsonb_build_object('ok', false, 'reason', 'tries_used');
    end if;
    if (select count(*) from public.lesson_attempts a where a.user_id = p_user and a.created_at > p_now - interval '1 hour') >= 10 then
      return jsonb_build_object('ok', false, 'reason', 'too_fast');
    end if;
    v_lang := app_private.pace_quiz_lang(p_user);
    v_ids := app_private.pace_quiz_pick(v_lang);
    if v_ids is null or cardinality(v_ids) < 3 then
      return jsonb_build_object('ok', false, 'reason', 'not_available');
    end if;
    insert into public.lesson_attempts (user_id, week, question_ids, lang, created_at) values (p_user, v_week, v_ids, v_lang, p_now)
    returning id into v_attempt;
  end if;
  return jsonb_build_object('ok', true, 'done', false, 'attempt', v_attempt, 'questions', (
    select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'options', q.options) order by o.ord)
    from unnest(v_ids) with ordinality o(id, ord) join public.pace_quiz_questions q on q.id = o.id));
end;
$function$;

create or replace function app_private.lesson_answer_at(p_user uuid, p_attempt uuid, p_answers integer[], p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_ids integer[];
  v_right integer;
  v_pass boolean;
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  select a.question_ids into v_ids from public.lesson_attempts a
  where a.id = p_attempt and a.user_id = p_user and a.answered_at is null and a.created_at > p_now - interval '30 minutes'
  for update;
  if v_ids is null or p_answers is null or cardinality(p_answers) <> cardinality(v_ids) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  -- Only passed or not (review SHOULD 3): never which answer was right or wrong, never how many. The
  -- questions are the release's pace quiz bank, whose own check says no more than "wrong"; the lesson keeps
  -- that secrecy (how many were right is stored for the team only).
  select count(*) filter (where q.correct = p_answers[o.ord]) into v_right
  from unnest(v_ids) with ordinality o(id, ord)
  join public.pace_quiz_questions q on q.id = o.id;
  v_pass := v_right = cardinality(v_ids);
  update public.lesson_attempts set answered_at = p_now, answers = p_answers, right_count = v_right, passed = v_pass where id = p_attempt;
  return jsonb_build_object('ok', true, 'passed', v_pass, 'luck', app_private.hub_luck_at(p_user, p_now),
    'tries_left', app_private.lesson_tries_left(p_user, p_now));
end;
$function$;

-- ── bottle caps ────────────────────────────────────────────────────────────────────────────────────────
-- When caps started (stamped once, the first time anyone is seen with the switch on).
create or replace function app_private.caps_since(p_now timestamptz)
returns timestamptz language plpgsql security definer set search_path to '' as $function$
declare
  v text;
begin
  select s.value into v from public.telegram_bot_settings s where s.key = 'caps_since';
  if v is not null and btrim(v) <> '' then
    begin
      return btrim(v)::timestamptz;
    exception when others then
      null;
    end;
  end if;
  insert into public.telegram_bot_settings (key, value) values ('caps_since', p_now::text)
  on conflict (key) do update set value = excluded.value;
  return p_now;
end;
$function$;

-- Writes the caps this borrower has earned and does not have yet. The value is drawn HERE, once.
create or replace function app_private.caps_sync(p_user uuid, p_now timestamptz)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb := app_private.pe_cfg()->'caps';
  v_since timestamptz;
  v_luck integer;
  v_gold numeric := app_private.pe_int(c->>'gold_pct', 4, 0, 20) / 100.0;
  v_big numeric;
  v_album integer := app_private.pe_int(c->>'album', 20, 1, 200);
  v_roll numeric;
  v_kind text;
  v_lo integer;
  v_hi integer;
  v_points integer;
  v_room boolean;
  r record;
begin
  if not app_private.pe_on('caps', p_user) then
    return;
  end if;
  v_since := app_private.caps_since(p_now);
  if not exists (
      select 1 from public.limit_boost_spins s
      where s.user_id = p_user and s.kind = 'early' and s.loan_id is not null and coalesce(s.unlocks_at, s.created_at) >= v_since
        and not exists (select 1 from public.bottle_caps b where b.user_id = p_user and b.loan_id = s.loan_id)
      union all
      select 1 from public.limit_sure_events e
      where e.user_id = p_user and e.kind = 'repaid' and e.ref is not null and e.created_at >= v_since
        and not exists (select 1 from public.bottle_caps b where b.user_id = p_user and b.loan_id = e.ref)) then
    return;
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  v_luck := app_private.hub_luck_at(p_user, p_now);
  v_big := (app_private.pe_int(c->>'big_pct', 18, 0, 60) + app_private.pe_int(c->'luck_big_pct'->>(v_luck - 1), 0, 0, 20)) / 100.0;
  v_room := app_private.pandesal_dollar_block_at(p_user, p_now) is null;
  for r in
    select x.loan_id, min(x.source) as source, min(x.at) as at from (
      select s.loan_id, 'spin'::text as source, coalesce(s.unlocks_at, s.created_at) as at from public.limit_boost_spins s
      where s.user_id = p_user and s.kind = 'early' and s.loan_id is not null and coalesce(s.unlocks_at, s.created_at) >= v_since
      union all
      select e.ref, 'repaid', e.created_at from public.limit_sure_events e
      where e.user_id = p_user and e.kind = 'repaid' and e.ref is not null and e.created_at >= v_since) x
    where not exists (select 1 from public.bottle_caps b where b.user_id = p_user and b.loan_id = x.loan_id)
    group by x.loan_id order by min(x.at)
  loop
    v_roll := app_private.random_unit();
    -- (no room for a +$1: the golden share is not there at all, the cap is drawn as an ordinary one)
    v_kind := case when v_room and v_roll < v_gold then 'gold'
                   when v_roll < (case when v_room then v_gold else 0 end) + v_big then 'big' else 'small' end;
    v_lo := app_private.pe_int(c->(case when v_kind = 'small' then 'small' else 'big' end)->>0, 1, 1, 1000);
    v_hi := greatest(app_private.pe_int(c->(case when v_kind = 'small' then 'small' else 'big' end)->>1, v_lo, 1, 1000), v_lo);
    v_points := v_lo + floor(app_private.random_unit() * (v_hi - v_lo + 1))::integer;
    insert into public.bottle_caps (user_id, loan_id, source, kind, points, design, luck, created_at)
    values (p_user, r.loan_id, r.source, v_kind, v_points, 1 + floor(app_private.random_unit() * v_album)::integer, v_luck, p_now)
    on conflict (user_id, loan_id) do nothing;
    if v_kind = 'gold' then
      v_room := false;      -- one golden cap at a time: the next one checks the month again when it is written
    end if;
  end loop;
exception when others then
  raise warning 'caps_sync: %', sqlerrm;
end;
$function$;

create or replace function app_private.my_caps_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_bal bigint;
begin
  if not app_private.pe_on('caps', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);
  perform app_private.caps_sync(p_user, p_now);
  return jsonb_build_object('ok', true, 'to_spend', floor(v_bal / 1000000.0),
    'unpeeled', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'design', b.design, 'created_at', b.created_at) order by b.created_at, b.id), '[]'::jsonb)
                 from public.bottle_caps b where b.user_id = p_user and b.peeled_at is null),
    'collection', (select coalesce(jsonb_agg(jsonb_build_object('design', x.design, 'count', x.n) order by x.design), '[]'::jsonb)
                   from (select b.design, count(*) as n from public.bottle_caps b
                         where b.user_id = p_user and b.peeled_at is not null group by b.design) x),
    'album_size', app_private.pe_int(app_private.pe_cfg()->'caps'->>'album', 20, 1, 200),
    'peeled', (select count(*) from public.bottle_caps b where b.user_id = p_user and b.peeled_at is not null));
end;
$function$;

create or replace function app_private.peel_cap_at(p_user uuid, p_id uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  b public.bottle_caps%rowtype;
  v_bal bigint;
  v_kind text;
  v_points integer;
  v_gold jsonb;
  v_res jsonb;
begin
  if not app_private.pe_on('caps', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);       -- the borrower's row lock
  select * into b from public.bottle_caps x where x.id = p_id and x.user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if b.peeled_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'kind', b.paid_kind, 'points', b.paid_points, 'design', b.design,
      'to_spend', floor(v_bal / 1000000.0), 'golden', b.golden);
  end if;
  if exists (select 1 from public.bottle_caps x where x.user_id = p_user and x.peeled_at > p_now - interval '1 second' and x.peeled_at <= p_now) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  v_kind := b.kind;
  v_points := b.points;
  if b.kind = 'gold' then
    v_res := app_private.pandesal_earn_dollar_at(p_user, 'cap', b.id, p_now, false);
    if (v_res->>'ok')::boolean then
      v_points := 0;
      v_gold := jsonb_build_object('amount', 1)
        || case when v_res->>'claim_id' is not null then jsonb_build_object('claim_id', v_res->'claim_id')
                else jsonb_build_object('new_limit', v_res->'new_limit') end;
    else
      v_kind := 'big';        -- it cannot land any more: an ordinary (big) cap with its stored points
    end if;
  end if;
  if v_points > 0 then
    v_bal := app_private.pandesal_post(p_user, 'cap', app_private.pe_units(v_points), 'bottle_cap', b.id, v_kind, p_now);
  end if;
  update public.bottle_caps set peeled_at = p_now, paid_kind = v_kind, paid_points = v_points, golden = v_gold where id = b.id;
  return jsonb_build_object('ok', true, 'already', false, 'kind', v_kind, 'points', v_points, 'design', b.design,
    'to_spend', floor(v_bal / 1000000.0), 'golden', v_gold);
end;
$function$;

-- ── the hub in one call ────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.hub_state_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_day date := app_private.pe_day(p_now);
  v_streak integer;
  v_every integer := app_private.pe_int(app_private.pe_cfg()->'feed'->>'milestone_every', 7, 2, 365);
  v_spend boolean := app_private.pe_on('pandesal_spend', p_user);
  v_view jsonb;
  v_sure jsonb;
  v_bal bigint;
  v_block text;
  v_waiting numeric;
  v_notches integer;
  v_feed_amt integer := app_private.pe_int(app_private.pe_cfg()->'rewards'->>'feed_7', 5, 0, 500);
begin
  if not app_private.pe_on('hub', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if v_spend then
    v_bal := app_private.pandesal_sync(p_user, p_now);
  end if;
  perform app_private.pandesal_sync_rewards(p_user, p_now);
  perform app_private.caps_sync(p_user, p_now);
  v_streak := app_private.feed_streak_at(p_user, p_now);
  -- The sure path, from the ladder's own view of this borrower (nothing about tiers in it).
  begin
    v_view := app_private.borrower_ceiling_view(p_user);
    if v_view ? 'notches_for' then
      v_notches := (v_view->>'notches')::integer;
      v_waiting := app_private.pending_claims(p_user);
      v_block := app_private.pandesal_dollar_block_at(p_user, p_now);
      -- state: what the bar should say. waiting = a +$1 (or more) is theirs to claim now; needs_repay = the
      -- bar is full and pays out at their next on-time repayment that counts; at_top / month_full = a +$1
      -- cannot land right now for that reason; filling = keep going. sources: where each filled notch came
      -- from, oldest first ('spin' = a spin that missed, 'try' = a lucky try that missed). saved = +$1s
      -- kept for later (they land by themselves when there is room).
      v_sure := jsonb_build_object('notches', v_notches, 'notches_for', v_view->'notches_for', 'amount', 1,
        'needs_repay', coalesce((v_view->>'sure_needs_repay')::boolean, false),
        'state', case when v_waiting > 0 then 'waiting'
                      when v_notches >= (v_view->>'notches_for')::integer and coalesce((v_view->>'sure_needs_repay')::boolean, false) then 'needs_repay'
                      when v_block in ('at_top', 'month_full') then v_block
                      else 'filling' end,
        'sources', (select coalesce(jsonb_agg(x.src order by x.created_at, x.id), '[]'::jsonb)
                    from (select e.id, e.created_at, case e.kind when 'notch_spin' then 'spin' else 'try' end as src
                          from public.limit_sure_events e
                          where e.user_id = p_user and e.kind in ('notch_spin', 'notch_game')
                          order by e.created_at desc, e.id desc limit greatest(v_notches, 0)) x),
        'saved', coalesce((select b.amount from public.limit_spin_bonus_bank b where b.user_id = p_user), 0),
        'month', app_private.pandesal_month_at(p_user, p_now));
    end if;
  exception when others then
    v_sure := null;
  end;
  return jsonb_build_object('ok', true,
    'feed', jsonb_build_object('streak', v_streak,
      'best', coalesce((select max(f.streak) from public.moodeng_feeds f where f.user_id = p_user), 0),
      'fed_today', exists (select 1 from public.moodeng_feeds f where f.user_id = p_user and f.day = v_day),
      'week', (select jsonb_agg(jsonb_build_object('day', d::date, 'fed',
                 exists (select 1 from public.moodeng_feeds f where f.user_id = p_user and f.day = d::date)) order by d)
               from generate_series(v_day - 6, v_day, interval '1 day') d),
      'milestone_every', v_every, 'to_milestone', v_every - (v_streak % v_every), 'milestone_amount', v_feed_amt),
    'limit', (select jsonb_build_object('now', app_private.effective_limit(u.cs),
                'top', case when v_view ? 'budget' then v_view->'ceiling' end) from public.users u where u.id = p_user),
    'sure', v_sure,
    'limit_claims', jsonb_build_object(
      'count', (select count(*) from public.limit_claims c where c.user_id = p_user and c.claimed_at is null),
      'total', app_private.pending_claims(p_user)),
    'pandesal', jsonb_build_object(
      'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0),
      'to_spend', case when v_spend then floor(v_bal / 1000000.0) end,
      'claims', (select count(*) from public.pandesal_rewards w where w.user_id = p_user and w.claimed_at is null),
      'claims_total', (select coalesce(floor(sum(w.amount) / 1000000.0), 0) from public.pandesal_rewards w where w.user_id = p_user and w.claimed_at is null)),
    'caps', jsonb_build_object('unpeeled', (select count(*) from public.bottle_caps b where b.user_id = p_user and b.peeled_at is null)),
    'jar', app_private.jar_view_at(p_user, p_now),
    'lesson', jsonb_build_object(
      'done_this_week', exists (select 1 from public.lesson_attempts a where a.user_id = p_user and a.week = app_private.pe_week(p_now) and a.answered_at is not null),
      'passed_this_week', app_private.lesson_passed(p_user, p_now),
      'tries_left', app_private.lesson_tries_left(p_user, p_now)),
    'play', jsonb_build_object('days_this_week', app_private.play_days_week(p_user, p_now),
      'target', app_private.pe_int(app_private.pe_cfg()->'luck'->>'play_days', 3, 1, 7),
      'plays_left_today', app_private.game_plays_left(p_user, p_now)),
    'luck', app_private.hub_luck_at(p_user, p_now),
    'board', case when v_streak > 0 then (
        select jsonb_build_object('rank', 1 + count(*) filter (where x.streak > v_streak), 'of', count(*))
        from (select distinct on (f.user_id) f.user_id, f.streak from public.moodeng_feeds f
              where f.day >= v_day - 1 and f.day <= v_day order by f.user_id, f.day desc) x) end,
    'on', app_private.pe_on_view(p_user));
end;
$function$;

-- ── "Moodeng is hungry" (service role: the hourly loan-access book_nudge run) ──────────────────────────
-- Who to remind right now. Empty unless the switch is on. One row per person: a streak of at least
-- remind_min_streak that is still alive (fed yesterday), not fed today, at or after remind_hour Manila,
-- inside the 24-hour Messenger window, not reminded today.
-- (p_now: the clock, for tests; the job passes nothing.)
create or replace function public.feed_reminder_candidates(p_limit integer default 50, p_now timestamptz default now())
returns table (user_id uuid, streak integer, messenger_psid text, locale text)
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_day date := app_private.pe_day(v_now);
  c jsonb := app_private.pe_cfg()->'feed';
begin
  if app_private.pe_setting('feed_reminder') not in ('on', 'test') or app_private.pe_setting('hub') not in ('on', 'test') then
    return;
  end if;
  if extract(hour from v_now at time zone 'Asia/Manila') < app_private.pe_int(c->>'remind_hour', 18, 6, 22)
     or extract(hour from v_now at time zone 'Asia/Manila') >= 22 then
    return;
  end if;
  return query
  select u.id, f.streak, u.messenger_psid::text, u.preferred_locale::text
  from public.moodeng_feeds f
  join public.users u on u.id = f.user_id
  where f.day = v_day - 1
    and f.streak >= app_private.pe_int(c->>'remind_min_streak', 2, 2, 365)
    and not exists (select 1 from public.moodeng_feeds t where t.user_id = f.user_id and t.day = v_day)
    and not exists (select 1 from public.feed_reminders r where r.user_id = f.user_id and r.day = v_day)
    and u.messenger_psid is not null
    and exists (select 1 from public.messenger_contacts mc where mc.contact_id = u.messenger_psid and mc.last_seen_at > v_now - interval '23 hours')
    and app_private.pandesal_ok(u.id)
    and not coalesce(u.is_test, false)
    and app_private.pe_on('feed_reminder', u.id) and app_private.pe_on('hub', u.id)
  order by f.streak desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$function$;

-- Claims today's reminder for one person BEFORE it is sent (true = this run may send it). An overlapping
-- run gets false, so nobody is reminded twice.
create or replace function public.feed_reminder_claim(p_user uuid, p_streak integer default null, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path to '' as $function$
declare
  v_rows integer;
begin
  insert into public.feed_reminders (user_id, day, streak, created_at) values (p_user, app_private.pe_day(coalesce(p_now, now())), p_streak, coalesce(p_now, now()))
  on conflict (user_id, day) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$function$;

-- ── measurement (spec 6m) ──────────────────────────────────────────────────────────────────────────────
-- What one person did between two moments, as one JSON row. to_regclass-safe: a table that is not there
-- reads as zeros, so this works on a database that has only some of the four parts.
create or replace function app_private.engagement_signals(p_user uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v jsonb := '{}'::jsonb;
  x jsonb;
begin
  if p_user is null or p_from is null then
    return null;
  end if;
  p_to := coalesce(p_to, 'infinity'::timestamptz);     -- an open loan / the whole history: up to now
  if to_regclass('public.game_plays') is not null then
    execute $q$select jsonb_build_object(
        'game_starts', count(*), 'game_finishes', count(*) filter (where status = 'done'),
        'game_rejected', count(*) filter (where status = 'rejected'), 'game_abandoned', count(*) filter (where status in ('open', 'abandoned', 'expired')),
        'game_days', count(distinct play_day), 'game_firsts', count(*) filter (where status = 'done' and place = 1),
        'game_avg_place', round(avg(place) filter (where status = 'done'), 2),
        'game_points_in', coalesce(sum(entry), 0) / 1000000, 'game_points_out', coalesce(sum(payout + premium), 0) / 1000000)
      from public.game_plays where user_id = $1 and started_at >= $2 and started_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.bottle_caps') is not null then
    execute $q$select jsonb_build_object(
        'caps', count(*), 'caps_peeled', count(*) filter (where peeled_at is not null),
        'caps_golden', count(*) filter (where paid_kind = 'gold'),
        'cap_points', coalesce(sum(paid_points), 0),
        'cap_hours_to_peel', round((avg(extract(epoch from peeled_at - created_at)) filter (where peeled_at is not null) / 3600)::numeric, 1))
      from public.bottle_caps where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.moodeng_feeds') is not null then
    execute $q$select jsonb_build_object('feed_days', count(*), 'feed_best_streak', coalesce(max(streak), 0))
      from public.moodeng_feeds where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.repay_jar_ticks') is not null then
    execute $q$select jsonb_build_object('jar_ticks', count(*))
      from public.repay_jar_ticks where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.lesson_attempts') is not null then
    execute $q$select jsonb_build_object('lesson_tries', count(*) filter (where answered_at is not null),
        'lessons_passed', count(*) filter (where passed), 'lesson_wrong_answers', coalesce(sum(cardinality(question_ids) - right_count) filter (where answered_at is not null), 0))
      from public.lesson_attempts where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.bakery_trades') is not null then
    execute $q$select jsonb_build_object('trades', count(*) filter (where ok), 'trades_refused', count(*) filter (where not ok),
        'trades_limit', count(*) filter (where ok and item = 'limit'), 'trade_points', coalesce(sum(price) filter (where ok), 0) / 1000000)
      from public.bakery_trades where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  if to_regclass('public.pandesal_rewards') is not null then
    execute $q$select jsonb_build_object('pandesal_claims', count(*) filter (where claimed_at is not null),
        'pandesal_claims_waiting', count(*) filter (where claimed_at is null),
        'pandesal_hours_to_claim', round((avg(extract(epoch from claimed_at - created_at)) filter (where claimed_at is not null) / 3600)::numeric, 1))
      from public.pandesal_rewards where user_id = $1 and created_at >= $2 and created_at < $3$q$ into x using p_user, p_from, p_to;
    v := v || x;
  end if;
  return v;
end;
$function$;

drop view if exists public.loan_engagement;
create view public.loan_engagement with (security_invoker = true) as
select l.id as loan_id, l.borrower_user_id as user_id, e.*
from public.loans l
cross join lateral jsonb_to_record(coalesce(app_private.engagement_signals(l.borrower_user_id, l.funded_at, l.repaid_at), '{}'::jsonb)) as e(
  game_starts integer, game_finishes integer, game_rejected integer, game_abandoned integer, game_days integer, game_firsts integer,
  game_avg_place numeric, game_points_in numeric, game_points_out numeric,
  caps integer, caps_peeled integer, caps_golden integer, cap_points integer, cap_hours_to_peel numeric,
  feed_days integer, feed_best_streak integer, jar_ticks integer,
  lesson_tries integer, lessons_passed integer, lesson_wrong_answers integer,
  trades integer, trades_refused integer, trades_limit integer, trade_points numeric,
  pandesal_claims integer, pandesal_claims_waiting integer, pandesal_hours_to_claim numeric)
where l.funded_at is not null;

drop view if exists public.user_engagement;
create view public.user_engagement with (security_invoker = true) as
select u.id as user_id,
  coalesce((select t.points_total from public.user_trust_points t where t.user_id = u.id), 0) / 1000000 as pandesal_earned,
  (select w.balance / 1000000 from public.pandesal_wallets w where w.user_id = u.id) as pandesal_to_spend,
  (select coalesce(sum(-g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = u.id and g.kind in ('spend', 'game_entry')) as pandesal_spent,
  e.*
from public.users u
cross join lateral jsonb_to_record(coalesce(app_private.engagement_signals(u.id, timestamptz '2026-01-01', null), '{}'::jsonb)) as e(
  game_starts integer, game_finishes integer, game_rejected integer, game_abandoned integer, game_days integer, game_firsts integer,
  game_avg_place numeric, game_points_in numeric, game_points_out numeric,
  caps integer, caps_peeled integer, caps_golden integer, cap_points integer, cap_hours_to_peel numeric,
  feed_days integer, feed_best_streak integer, jar_ticks integer,
  lesson_tries integer, lessons_passed integer, lesson_wrong_answers integer,
  trades integer, trades_refused integer, trades_limit integer, trade_points numeric,
  pandesal_claims integer, pandesal_claims_waiting integer, pandesal_hours_to_claim numeric);

revoke all on public.loan_engagement, public.user_engagement from public, anon, authenticated;

-- ── admin (read only) ──────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_pandesal(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not coalesce(app_private.is_moodeng_admin(), false) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0),
    'to_spend', floor(app_private.pandesal_balance(p_user) / 1000000.0),
    'opening', (select jsonb_build_object('at', w.opened_at, 'amount', floor(w.opening / 1000000.0)) from public.pandesal_wallets w where w.user_id = p_user),
    'ledger', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb)
               from (select g.id, g.kind, g.delta / 1000000.0 as delta, g.balance_after / 1000000.0 as balance_after, g.ref_type, g.ref_id, g.note, g.created_at
                     from public.pandesal_ledger g where g.user_id = p_user order by g.id desc limit 50) x),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'kind', w.kind, 'ref', w.ref, 'amount', w.amount / 1000000.0,
                 'created_at', w.created_at, 'claimed_at', w.claimed_at) order by w.created_at desc), '[]'::jsonb)
               from public.pandesal_rewards w where w.user_id = p_user),
    'caps', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
             from (select b.id, b.loan_id, b.source, b.kind, b.points, b.design, b.luck, b.created_at, b.peeled_at, b.paid_kind, b.paid_points, b.golden
                   from public.bottle_caps b where b.user_id = p_user order by b.created_at desc limit 50) x),
    'plays', (select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc), '[]'::jsonb)
              from (select p.id, p.game, p.started_at, p.status, p.score, p.place, p.elapsed_ms, p.payout / 1000000.0 as payout,
                           p.premium / 1000000.0 as premium, p.rivals, p.rivals_source, p.device, p.reject_reason
                    from public.game_plays p where p.user_id = p_user order by p.started_at desc limit 50) x),
    'trades', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
               from (select t.id, t.item, t.price / 1000000.0 as price, t.ok, t.reason, t.result, t.created_at
                     from public.bakery_trades t where t.user_id = p_user order by t.created_at desc limit 50) x),
    'feed', jsonb_build_object('streak', app_private.feed_streak_at(p_user, now()),
      'best', (select max(f.streak) from public.moodeng_feeds f where f.user_id = p_user),
      'days', (select count(*) from public.moodeng_feeds f where f.user_id = p_user),
      'last', (select max(f.day) from public.moodeng_feeds f where f.user_id = p_user)),
    'jar', (select coalesce(jsonb_agg(jsonb_build_object('loan_id', j.loan_id, 'planned_day', j.planned_day, 'weeks', j.weeks, 'changed', j.changed,
              'ticks', (select count(*) from public.repay_jar_ticks t where t.loan_id = j.loan_id)) order by j.set_at desc), '[]'::jsonb)
            from public.repay_jars j where j.user_id = p_user),
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object('week', a.week, 'lang', a.lang, 'answered_at', a.answered_at, 'right', a.right_count,
                  'passed', a.passed) order by a.created_at desc), '[]'::jsonb)
                from public.lesson_attempts a where a.user_id = p_user),
    'luck', app_private.hub_luck_at(p_user, now()),
    'rewards_mode', app_private.voucher_mode_for(p_user),
    'vouchers_left', app_private.vouchers_left(p_user),
    'switches', app_private.pe_on_view(p_user));
end;
$function$;

-- ── what the screens did (spec 6m): tap-version switches, drag or tap to peel, sound, abandons, time on a screen ──
create table if not exists public.tansan_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists tansan_events_user_idx on public.tansan_events (user_id, created_at desc);
create index if not exists tansan_events_created_idx on public.tansan_events (created_at);
alter table public.tansan_events enable row level security;
revoke all on public.tansan_events from public, anon, authenticated;

-- What may be stored of an event (review M4): only known keys, each a short scalar. A string is at most 40
-- characters of letters, digits and _ . : - (an id fits; free text does not); a number at most 1e9 either
-- way; true / false / null. Any other key or value is left out (the rest of the event is kept).
create or replace function app_private.pandesal_event_clean(p jsonb)
returns jsonb language sql immutable set search_path to '' as $function$
  select coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) x
  where x.key in ('game', 'session', 'why', 'cap', 'how', 'on', 'where', 'lost', 'lang', 'view', 'item', 'ok', 'reason',
                  'repeat', 'from_spin', 'streak', 'already', 'milestone', 'amount', 'from', 'badge', 'screen', 'ms',
                  'seconds', 'step', 'count', 'version', 'result', 'design', 'level', 'place', 'score')
    and case jsonb_typeof(x.value)
          when 'boolean' then true when 'null' then true
          when 'number' then abs((x.value #>> '{}')::numeric) <= 1000000000
          when 'string' then (x.value #>> '{}') ~ '^[A-Za-z0-9_.:-]{0,40}$'
          else false end;
$function$;

-- One event: {"kind": "tap_version" | "peel" | "sound" | "abandon" | "screen_time" | any ^[a-z0-9_]{1,40}$, ...}.
-- At most events.max_bytes (500) as sent; only the known keys are kept (pandesal_event_clean). At most
-- events.per_minute (20) a minute and events.per_day (300) a Manila day per person: past either, the event
-- is DROPPED silently (the answer is still {"ok": true}; nothing is written). Stored only; nothing is decided
-- from it. Old events are removed by public.pandesal_retention_sweep.
create or replace function app_private.tansan_event_at(p_user uuid, p jsonb, p_now timestamptz, p_checked boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  c jsonb := app_private.pe_cfg()->'events';
begin
  if not coalesce(p_checked, false)
     and not (app_private.pe_on('games', p_user) or app_private.pe_on('caps', p_user) or app_private.pe_on('hub', p_user)) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'kind') is distinct from 'string'
     or (p->>'kind') !~ '^[a-z0-9_]{1,40}$' or octet_length(p::text) > app_private.pe_int(c->>'max_bytes', 500, 100, 2000) then
    return jsonb_build_object('ok', false, 'reason', 'bad_event');
  end if;
  if (select count(*) from public.tansan_events e where e.user_id = p_user and e.created_at > p_now - interval '1 minute' and e.created_at <= p_now)
       >= app_private.pe_int(c->>'per_minute', 20, 1, 60)
     or (select count(*) from public.tansan_events e where e.user_id = p_user and e.created_at <= p_now
           and e.created_at >= ((p_now at time zone 'Asia/Manila')::date::timestamp at time zone 'Asia/Manila'))
       >= app_private.pe_int(c->>'per_day', 300, 1, 5000) then
    return jsonb_build_object('ok', true);
  end if;
  insert into public.tansan_events (user_id, kind, data, created_at) values (p_user, p->>'kind', app_private.pandesal_event_clean(p - 'kind'), p_now);
  return jsonb_build_object('ok', true);
end;
$function$;

-- Retention (review M4): raw measurement older than pandesal_economy.retention_days (90) goes: the events
-- (tansan_events), the full input logs and traces of game plays (the play row itself stays, with its score,
-- place and seconds), and refused bakery trades (a refusal row is only measurement). At most 5,000 rows of
-- each a call. Service role only; called by the hourly loan-access book_nudge run (_shared/feedReminder.ts),
-- no function or cron of its own. p_now: the clock (tests).
create or replace function public.pandesal_retention_sweep(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_before timestamptz := coalesce(p_now, now()) - make_interval(days => app_private.pe_int(app_private.pe_cfg()->>'retention_days', 90, 7, 3650));
  v_events integer := 0;
  v_logs integer := 0;
  v_trades integer := 0;
begin
  if to_regclass('public.tansan_events') is not null then
    delete from public.tansan_events e where e.id in (select x.id from public.tansan_events x where x.created_at < v_before order by x.created_at limit 5000);
    get diagnostics v_events = row_count;
  end if;
  if to_regclass('public.game_plays') is not null then
    update public.game_plays p set input_log = null, trace = null
    where p.id in (select x.id from public.game_plays x where x.started_at < v_before and (x.input_log is not null or x.trace is not null) limit 5000);
    get diagnostics v_logs = row_count;
  end if;
  if to_regclass('public.bakery_trades') is not null then
    delete from public.bakery_trades t where t.id in (select x.id from public.bakery_trades x where not x.ok and x.created_at < v_before limit 5000);
    get diagnostics v_trades = row_count;
  end if;
  return jsonb_build_object('ok', true, 'events', v_events, 'logs', v_logs, 'trades', v_trades);
end;
$function$;
create or replace function public.tansan_event(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.tansan_event_at(auth.uid(), p, now());
end;
$function$;
-- The same thing under a neutral name for the bakery and the hub (one table, one shape, one limit).
create or replace function public.screen_event(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not (app_private.pe_on('games', auth.uid()) or app_private.pe_on('caps', auth.uid()) or app_private.pe_on('hub', auth.uid())
          or app_private.pe_on('bakery', auth.uid())) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  return app_private.tansan_event_at(auth.uid(), p, now(), true);
end;
$function$;
revoke all on function public.screen_event(jsonb) from public, anon;
grant execute on function public.screen_event(jsonb) to authenticated;
revoke all on function app_private.tansan_event_at(uuid, jsonb, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.pandesal_event_clean(jsonb) from public, anon, authenticated;
revoke all on function public.pandesal_retention_sweep(timestamptz) from public, anon, authenticated;
grant execute on function public.pandesal_retention_sweep(timestamptz) to service_role;
revoke all on function public.tansan_event(jsonb) from public, anon;
grant execute on function public.tansan_event(jsonb) to authenticated;

-- ── what the app calls ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.hub_state()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.hub_state_at(auth.uid(), now());
end;
$function$;
create or replace function public.feed_moodeng()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.feed_moodeng_at(auth.uid(), now());
end;
$function$;
create or replace function public.repay_jar_set(p_day date)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.repay_jar_set_at(auth.uid(), p_day, now());
end;
$function$;
create or replace function public.repay_jar_tick()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.repay_jar_tick_at(auth.uid(), now());
end;
$function$;
create or replace function public.lesson_week()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.lesson_week_at(auth.uid(), now());
end;
$function$;
create or replace function public.lesson_answer(p_attempt uuid, p_answers integer[])
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.lesson_answer_at(auth.uid(), p_attempt, p_answers, now());
end;
$function$;
create or replace function public.my_caps()
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.my_caps_at(auth.uid(), now());
end;
$function$;
create or replace function public.peel_cap(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return app_private.peel_cap_at(auth.uid(), p_id, now());
end;
$function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
do $grants$
declare
  r record;
begin
  -- Everything of the Pandesal economy in app_private: nobody but the owner.
  for r in
    select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private' and p.proname in (
      'pe_day', 'pe_week', 'feed_streak_at', 'feed_moodeng_at', 'jar_loan', 'jar_view_at', 'repay_jar_set_at', 'repay_jar_tick_at',
      'lesson_tries_left', 'lesson_passed', 'play_days_week', 'hub_luck_at', 'lesson_week_at', 'lesson_answer_at',
      'caps_since', 'caps_sync', 'my_caps_at', 'peel_cap_at', 'hub_state_at', 'engagement_signals')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.fn);
  end loop;
  for r in
    select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('hub_state', 'feed_moodeng', 'repay_jar_set', 'repay_jar_tick', 'lesson_week', 'lesson_answer', 'my_caps', 'peel_cap')
  loop
    execute format('revoke all on function %s from public, anon', r.fn);
    execute format('grant execute on function %s to authenticated', r.fn);
  end loop;
end
$grants$;
revoke all on function public.feed_reminder_candidates(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.feed_reminder_claim(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.feed_reminder_candidates(integer, timestamptz) to service_role;
grant execute on function public.feed_reminder_claim(uuid, integer, timestamptz) to service_role;
revoke all on function public.admin_pandesal(uuid) from public, anon;
grant execute on function public.admin_pandesal(uuid) to authenticated;
