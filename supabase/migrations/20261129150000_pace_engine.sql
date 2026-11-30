-- Pace engine (George, 2026-11-29; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md section 6f).
-- Borrowers who repay very fast and ask again at once get a usable limit ("paced limit") held near their
-- last loan, and EARN a slightly higher one by doing something (a quest). No person tells them anything;
-- the stored limit (users.cs) is never lowered.
--
-- APPLY ORDER: after 20261129100000_ladder_five_groups.sql (groups, spin_budget_used, limit_budget_extras)
-- and 20261129110000_game_lucky_try.sql; needs chomp_sessions (20261128200000_chomp_bonus_proof.sql).
-- Safe to run more than once. SWITCHED OFF by this migration (pace_settings.mode = 'off'): with the switch
-- off every function below answers "level 0" at once and both triggers return without reading anything
-- else, so nothing changes for anyone. 'test' = only the users listed in pace_settings.test_users.
--   update public.pace_settings set mode = 'test', test_users = array['<user id>']::uuid[];
--   update public.pace_settings set mode = 'all';     -- or 'off'
--
-- JUNK IN THE SETTINGS ROW NEVER BREAKS A LOAN REQUEST (2026-11-30, like the ladder's settings row): every
-- function here reads the row through app_private.pace_mode() and app_private.pace_rules(). A mode that is
-- not exactly 'test' or 'all' (or a missing row) reads as 'off'; a test_users that cannot be read lists
-- nobody; a rules value that is not an object, or a number in it that is text, a list, NaN, Infinity or
-- absurdly large, reads as the default; a number below its floor reads as the floor. Nothing raises. On top
-- of that the two loan triggers catch whatever else could go wrong in the pace sums: the request goes
-- through unpaced and a warning is logged (the ordinary credit-limit gate still applies).
--
-- THE RULES (numbers live in pace_settings.rules, so they can be tuned without a deploy)
--   Pace level, from the loans repaid in the last 30 days, in the order they were repaid:
--     an EARLY repayment (repaid before the loan's second half, app_private.loan_reward_from_at) counts +1;
--     a loan HELD into its second half takes one early repayment off again (the level drops by one);
--     count 1 = level 1, but only with a new request within 24 hours of that early repayment. Asking, or
--       OPENING THE REQUEST FORM (public.my_pace(true)), inside those 24 hours ESTABLISHES it (pace_state
--       .established_early_at); once established it stays until a loan is held into its second half or
--       that early repayment leaves the 30-day window. Waiting a day does not bring the stored limit back.
--       Merely looking at the app (public.my_pace() with no argument: dashboard, repay screen) writes
--       nothing and establishes nothing. A borrower who does not open the form within those 24 hours stays
--       at level 0;
--     count 2 = level 2;  count 3 or more = level 3.
--   Level 0 for: the switch off, borrowers who joined before 2026-09-01, Indonesia (users.market = 'ID'),
--   borrowers with a team-set top (borrower_limit_ceilings row), refunded and test loans never count.
--   Paced limit (level 1+) = the lower of the stored limit and (amount of their last repaid loan + bumps
--   earned since that repayment). Enforced when a borrower asks for a loan (trigger trg_pace_request,
--   beside the existing gate, same error wording as the gate).
--   Quests: one per cooldown (level 1: 48 hours, levels 2 and 3: 72 hours), never the same quest twice in a
--   row. Bump on completion: level 1 +$2, level 2 +$1, level 3 +$0 (level 3 instead adds one game day to the
--   luck meter and, where Moo-Spin allows it, its one game ticket). A bump never lifts the paced limit past
--   the stored limit or the ceiling. Bumps COUNT toward the tier's 30-day number and never pass what is
--   left of it (spec 6f; fix round 2026-11-30, review; limit_budget_extras kind 'quest'), although they
--   never raise the stored limit. The catch-up after a held loan (quest 'held') is not counted (owner question).
--   A loan repaid under 7 days after funding or after its due day gets NO catch-up: the growth step checks
--   that before it asks this engine (fix round 2026-11-30).
--   Claimed raises (spec 6p): the paced limit and the catch-up read the STORED limit (users.cs) as before. A
--   raise that is earned but not yet claimed is not part of what they may ask for, paced or not.
--   Growth while paced (review 5): the insert trigger saves the PACED limit as the loan's limit at request,
--   so a loan at the paced limit is a full-limit loan. When such a loan earns growth:
--     no gap (paced = stored)  -> the stored limit grows exactly as for anyone;
--     a gap (stored > paced)   -> the stored limit is NOT raised. If the loan was held into its second half
--                                 the borrower gets a catch-up of up to +$10 on the paced limit (recorded
--                                 like a bump, quest 'held', capped at the stored limit). That is how "the
--                                 limit moves again after a loan held into its second half".
--   Rule switch (spec 6j, the five tiers of 2026-11-30): from pace level 2 the borrower is treated with
--   TIER 2's step (+$1), spin (+$1 only, tier 2's chances) and monthly cap ($3) whatever their own tier, and
--   stays so UNTIL THEY ARE BACK AT LEVEL 0 (level 1 on the way down keeps it: pace_state.rule_switched).
--   Tier, limit cap and stored limit are unchanged, and the numbers are never more generous than their own
--   tier's (app_private.growth_budget takes the lower of the two). A team pin (pace_rule_pins) forces either
--   rule. Not for legacy joiners or team-set tops (the engine does not apply to them).
--   v1 quests: 'chomp3' (Shark Chomp level 3 in a checked play session) and 'quiz' (3 questions, all right,
--   answers checked here; at most 3 tries in any 24 hours; a wrong answer is only told "wrong").
--   The borrower's app (public.my_pace) gets: the paced limit, and the quest (which, available or when it
--   opens). Never the level, never a word about being slowed.
--
-- KNOWN LIMITS (v1)
--   * Only the borrower's own insert is paced (like the existing gate). Requests written by the server are
--     not: app_private / public bot_request_id_loan (the Indonesia Telegram bot) and the admin refund
--     re-request (admin-refund-loan).
--   * A request that is REFUSED cannot record anything itself (the insert and everything in it roll back;
--     Postgres has no autonomous transaction here). It is not needed: the app calls public.my_pace before
--     the request form, and that call establishes the level in its own transaction. Only a borrower whose
--     app never called my_pace inside the 24 hours (an old cached copy that posts a request directly, is
--     refused, and tries again a day later) is missed.
--   * Since the five tiers there is one rule for everyone: an early repayment (before the second half)
--     raises the pace level in every tier.
--   * "Back at level 0" is seen when the level is next saved (a repayment, opening the request form, a
--     quest). A level that fell to 0 only because the 30 days ran out, with nothing saved in between, is
--     not seen: if the next early repayment lifts them to level 1 they are still on tier 2's numbers (the
--     stricter side).
--
-- BEFORE SWITCHING ON (test or all)
--   1. Replace the three PLACEHOLDER quiz questions (public.pace_quiz_questions, placeholder = true): they
--      are active and would be shown as they are.
--   2. This migration adds a trigger inside borrowers' own loan inserts (trg_pace_request). Before applying
--      it live, run the rolled-back borrower insert test of the loans triggers (spec section 5), once with
--      the switch off and once with a test user on the list.
--
-- ROLLBACK: update public.pace_settings set mode = 'off';  (instant, complete). To remove:
--   drop trigger trg_pace_request on public.loans; drop trigger trg_pace_repaid on public.loans;
--   the functions and tables can stay.
-- Tests: supabase/tests/pace_engine.test.sql.

-- GUARD: this file needs the checked play sessions of 20261128200000_chomp_bonus_proof.sql.
do $guard$
begin
  if to_regclass('public.chomp_sessions') is null then
    raise exception 'pace_engine: public.chomp_sessions is missing. Apply 20261128200000_chomp_bonus_proof.sql first. Nothing was changed.'
      using errcode = '55000';
  end if;
end
$guard$;

-- ── tables ──────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.pace_settings (
  id boolean primary key default true check (id),
  mode text not null default 'off' check (mode in ('off', 'test', 'all')),
  test_users uuid[] not null default '{}',
  rules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.pace_settings (id, mode, rules) values (true, 'off', jsonb_build_object(
  'window_days', 30,
  'rerequest_hours', 24,
  'level2_early', 2,
  'level3_early', 3,
  'cooldown_hours', jsonb_build_object('1', 48, '2', 72, '3', 72),
  'bump_usd', jsonb_build_object('1', 2, '2', 1, '3', 0),
  'quiz_tries_per_day', 3))
on conflict (id) do nothing;

-- The tables below reference public.users (and one column is added to public.loans): brief locks, given up
-- after 5 seconds (run the migration again).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
create table if not exists public.pace_state (
  user_id uuid primary key references public.users(id) on delete cascade,
  level integer not null default 0,
  level_since timestamptz,
  last_quest text,
  last_quest_at timestamptz,
  first_level2_at timestamptz,
  updated_at timestamptz not null default now()
);
-- The early repayment for which level 1 was ESTABLISHED: they asked for a loan, or looked at the app, within
-- 24 hours of it. From then on level 1 holds for as long as that repayment is the one that counts: until a
-- loan held into its second half takes it off, or it leaves the 30-day window.
alter table public.pace_state add column if not exists established_early_at timestamptz;
-- Spec 6j: set when the saved level reaches 2 or more, cleared when it is saved as 0. While it is set, level
-- 1 still means "tier 2's numbers" (app_private.growth_rule_override).
alter table public.pace_state add column if not exists rule_switched boolean not null default false;

create table if not exists public.pace_level_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  from_level integer not null,
  to_level integer not null,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists pace_level_history_user_idx on public.pace_level_history (user_id, created_at desc);

create table if not exists public.pace_quests (
  id text primary key,
  kind text not null check (kind in ('chomp', 'quiz', 'other')),
  title text not null,
  active boolean not null default true,
  sort integer not null default 0
);
insert into public.pace_quests (id, kind, title, active, sort) values
  ('chomp3', 'chomp', 'Clear level 3 of Shark Chomp', true, 1),
  ('quiz', 'quiz', 'Money quiz: 3 questions', true, 2),
  -- not a quest anyone is offered: the name under which a catch-up after a held loan is recorded
  ('held', 'other', 'Catch-up after a loan held into its second half', false, 99)
on conflict (id) do nothing;

create table if not exists public.pace_quest_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  quest text not null references public.pace_quests(id),
  proof uuid not null unique,
  level integer not null,
  bump numeric not null default 0,
  limit_from numeric not null,
  limit_to numeric not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists pace_quest_completions_user_idx on public.pace_quest_completions (user_id, created_at desc);

-- correct = position of the right option, counted from 0. Never sent to the app.
create table if not exists public.pace_quiz_questions (
  id integer generated by default as identity primary key,
  question text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array'),
  correct integer not null,
  active boolean not null default true,
  placeholder boolean not null default false,
  lang text not null default 'en'
);
-- The language a question is written in ('en' | 'fil'). pace_quiz_start() serves the caller's account
-- language (users.preferred_locale) and falls back to English when that language has fewer than three
-- active questions. Added here for a table created by an earlier run of this file.
alter table public.pace_quiz_questions add column if not exists lang text not null default 'en';
do $lang$
begin
  if not exists (select 1 from pg_constraint where conname = 'pace_quiz_questions_lang_check' and conrelid = 'public.pace_quiz_questions'::regclass) then
    alter table public.pace_quiz_questions add constraint pace_quiz_questions_lang_check check (lang in ('en', 'fil'));
  end if;
end
$lang$;
create index if not exists pace_quiz_questions_lang_idx on public.pace_quiz_questions (lang) where active;
-- Three PLACEHOLDER questions so the flow can be tested. The real twelve are written separately (HANDOFF).
insert into public.pace_quiz_questions (question, options, correct, placeholder)
select q.question, q.options, q.correct, true
from (values
  ('PLACEHOLDER 1: When is the best time to pay your loan?', '["On or before the due date", "A week after the due date", "Never"]'::jsonb, 0),
  ('PLACEHOLDER 2: Which network must your USDC be on?', '["Base", "Any network", "It does not matter"]'::jsonb, 0),
  ('PLACEHOLDER 3: What is a budget?', '["A plan for your money", "A kind of loan", "A bank fee"]'::jsonb, 0)
) q(question, options, correct)
where not exists (select 1 from public.pace_quiz_questions);

create table if not exists public.pace_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  question_ids integer[] not null,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  passed boolean
);
create index if not exists pace_quiz_attempts_user_idx on public.pace_quiz_attempts (user_id, created_at desc);

-- A team pin on the growth rule: 'budget' = the lower bracket's rule whatever the pace level; 'own' = their
-- own group's rule whatever the pace level. No row = automatic (pace level 2+ switches to 'budget').
create table if not exists public.pace_rule_pins (
  user_id uuid primary key references public.users(id) on delete cascade,
  rule text not null check (rule in ('budget', 'own')),
  note text,
  set_by uuid,
  set_at timestamptz not null default now()
);
-- The paced limit a loan was asked at, when it was below the stored limit (set by the insert trigger). No row =
-- not paced, or no gap: the loan grows the stored limit like anyone's. TEAM ONLY (fix round 2026-11-30,
-- review): NOT a column on public.loans, which anyone may read ("Anyone can read loans"); a borrower is
-- never told they were paced. No foreign key, like loan_request_tiers: it is written from the BEFORE
-- INSERT trigger, before the loan row exists.
create table if not exists public.loan_pace_requests (
  loan_id uuid primary key,
  user_id uuid not null,
  paced_limit numeric not null,
  created_at timestamptz not null default now()
);
create index if not exists loan_pace_requests_user_idx on public.loan_pace_requests (user_id);
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

alter table public.pace_settings enable row level security;
alter table public.pace_state enable row level security;
alter table public.pace_level_history enable row level security;
alter table public.pace_quests enable row level security;
alter table public.pace_quest_completions enable row level security;
alter table public.pace_quiz_questions enable row level security;
alter table public.pace_quiz_attempts enable row level security;
alter table public.pace_rule_pins enable row level security;
revoke all on public.pace_rule_pins from anon, authenticated;
alter table public.loan_pace_requests enable row level security;
revoke all on public.loan_pace_requests from public, anon, authenticated;
revoke all on public.pace_settings, public.pace_state, public.pace_level_history, public.pace_quests,
  public.pace_quest_completions, public.pace_quiz_questions, public.pace_quiz_attempts from anon, authenticated;

-- ── the settings row, read safely ───────────────────────────────────────────────────────────────────────
-- The switch as every function here reads it: 'off' | 'test' | 'all'. Anything else (another word, null, a
-- missing row) is 'off'. Never raises.
create or replace function app_private.pace_mode()
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select case when s.mode in ('test', 'all') then s.mode end from public.pace_settings s limit 1), 'off');
$function$;

-- The rules as every function here reads them: always the same seven keys, always whole numbers inside
-- their limits (app_private.rule_int: unreadable or absurdly large = the default, below the floor = the
-- floor). Never raises. Defaults = the row this migration writes.
--   window_days         30  (1 to 365)    how far back repaid loans are looked at
--   rerequest_hours     24  (0 to 720)    a request this soon after an early repayment establishes level 1
--   level2_early         2  (2 to 100)    early repayments for level 2 (one early repayment is level 1, so
--                                         never under 2: a 0 here would put everyone at level 2)
--   level3_early         3  (3 to 101)    early repayments for level 3; always at least one more than level 2
--   cooldown_hours      {"1": 48, "2": 72, "3": 72}  (each 0 to 720)   hours between quests, by level
--   bump_usd            {"1": 2, "2": 1, "3": 0}     (each 0 to 20)    dollars a quest adds to the paced limit
--   quiz_tries_per_day   3  (0 to 100)
create or replace function app_private.pace_rules()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with s as (
    select coalesce((select case when jsonb_typeof(x.rules) = 'object' then x.rules end from public.pace_settings x limit 1), '{}'::jsonb) as r
  ),
  p as (
    select s.r,
      case when jsonb_typeof(s.r->'cooldown_hours') = 'object' then s.r->'cooldown_hours' else '{}'::jsonb end as c,
      case when jsonb_typeof(s.r->'bump_usd') = 'object' then s.r->'bump_usd' else '{}'::jsonb end as b,
      app_private.rule_int(s.r->>'level2_early', 2, 2, 100) as l2
    from s
  )
  select jsonb_build_object(
    'window_days', app_private.rule_int(p.r->>'window_days', 30, 1, 365),
    'rerequest_hours', app_private.rule_int(p.r->>'rerequest_hours', 24, 0, 720),
    'level2_early', p.l2,
    'level3_early', greatest(app_private.rule_int(p.r->>'level3_early', 3, 3, 100), p.l2 + 1),
    'cooldown_hours', jsonb_build_object(
      '1', app_private.rule_int(p.c->>'1', 48, 0, 720),
      '2', app_private.rule_int(p.c->>'2', 72, 0, 720),
      '3', app_private.rule_int(p.c->>'3', 72, 0, 720)),
    'bump_usd', jsonb_build_object(
      '1', app_private.rule_int(p.b->>'1', 2, 0, 20),
      '2', app_private.rule_int(p.b->>'2', 1, 0, 20),
      '3', app_private.rule_int(p.b->>'3', 0, 0, 20)),
    'quiz_tries_per_day', app_private.rule_int(p.r->>'quiz_tries_per_day', 3, 0, 100))
  from p;
$function$;

revoke all on function app_private.pace_mode() from public, anon, authenticated;
revoke all on function app_private.pace_rules() from public, anon, authenticated;

-- ── the level ───────────────────────────────────────────────────────────────────────────────────────────
-- Is the engine on for this borrower at all? Off, not on the test list, a pre-September-2026 member, an
-- Indonesian borrower (users.market = 'ID': Indonesia is exempt from everything new in this release, owner
-- 2026-11-30), or a team-set top: no. (A test list that cannot be read lists nobody.)
create or replace function app_private.pace_applies(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    (app_private.pace_mode() = 'all'
      or (app_private.pace_mode() = 'test'
          and coalesce((select p_user = any(s.test_users) from public.pace_settings s limit 1), false)))
    and exists (select 1 from public.users u where u.id = p_user and u.created_at >= app_private.ladder_legacy_before()
                and not (u.market is not distinct from 'ID' and app_private.is_id_exempt(u.id)))
    and not exists (select 1 from public.borrower_limit_ceilings c where c.user_id = p_user), false);
$function$;

-- The pace level right now (0 to 3), worked out from the loans; nothing is written.
-- p_requesting: they are asking for a loan at this moment, or looking at what they could ask for (the app,
-- a quest): that counts as the "new request" of level 1 while it is within 24 hours of the early repayment.
-- So for 24 hours after one early repayment the app already shows the paced limit and the quest (they never
-- see a higher number and then get refused); with no request in those 24 hours they are back at level 0.
create or replace function app_private.pace_level_at(p_user uuid, p_now timestamptz, p_requesting boolean default false)
returns integer
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_rules jsonb;
  v_window interval;
  v_hours interval;
  r record;
  v_early integer := 0;
  v_last_early timestamptz;
begin
  if not app_private.pace_applies(p_user) then
    return 0;
  end if;
  -- (the rules read safely: whole numbers inside their limits, whatever is in the settings row)
  v_rules := app_private.pace_rules();
  v_window := make_interval(days => (v_rules->>'window_days')::integer);
  v_hours := make_interval(hours => (v_rules->>'rerequest_hours')::integer);
  for r in
    select l.repaid_at, (l.repaid_at < app_private.loan_reward_from_at(l)) as early
    from public.loans l
    where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
      and not coalesce(l.is_test, false) and l.funded_at is not null and l.repaid_at is not null
      and l.repaid_at >= p_now - v_window and l.repaid_at <= p_now
    order by l.repaid_at
  loop
    if r.early then
      v_early := v_early + 1;
      v_last_early := r.repaid_at;
    elsif r.early is false and v_early > 0 then
      v_early := v_early - 1;        -- a loan held into its second half: one level down
    end if;
  end loop;
  if v_early >= (v_rules->>'level3_early')::integer then
    return 3;
  elsif v_early >= (v_rules->>'level2_early')::integer then
    return 2;
  elsif v_early >= 1 then
    if (p_requesting and p_now <= v_last_early + v_hours)
       or exists (select 1 from public.loans n where n.borrower_user_id = p_user
                  and n.created_at > v_last_early and n.created_at <= v_last_early + v_hours)
       -- established for this early repayment (they asked or looked inside its 24 hours): it stays
       or exists (select 1 from public.pace_state st where st.user_id = p_user and st.established_early_at = v_last_early)
       -- a quest done since that repayment keeps them at level 1 too
       or exists (select 1 from public.pace_quest_completions c where c.user_id = p_user
                  and c.created_at > v_last_early and c.created_at <= p_now) then
      return 1;
    end if;
  end if;
  return 0;
end;
$function$;

-- Saves the level when it changed (state + one history row). Returns the level. Writes nothing when the
-- engine does not apply to this borrower and they have no state yet.
create or replace function app_private.pace_refresh_at(p_user uuid, p_now timestamptz, p_requesting boolean, p_reason text)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_level integer := app_private.pace_level_at(p_user, p_now, p_requesting);
  v_old integer;
  v_est timestamptz;
  v_early timestamptz;
begin
  select s.level, s.established_early_at into v_old, v_est from public.pace_state s where s.user_id = p_user for update;
  if v_old is null and v_level = 0 then
    return 0;
  end if;
  -- Asking or looking while at level 1+: remember the early repayment it rests on, so the level does not
  -- lapse when the 24 hours are over.
  if p_requesting and v_level >= 1 then
    select max(l.repaid_at) into v_early
    from public.loans l
    where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
      and not coalesce(l.is_test, false) and l.funded_at is not null
      and l.repaid_at <= p_now and l.repaid_at < app_private.loan_reward_from_at(l);
    if v_early is not null and v_est is distinct from v_early then
      insert into public.pace_state (user_id, level, level_since, established_early_at, updated_at)
      values (p_user, coalesce(v_old, 0), p_now, v_early, p_now)
      on conflict (user_id) do update set established_early_at = excluded.established_early_at, updated_at = excluded.updated_at;
      v_old := coalesce(v_old, 0);
    end if;
  end if;
  if v_old is distinct from v_level then
    insert into public.pace_state (user_id, level, level_since, first_level2_at, rule_switched, updated_at)
    values (p_user, v_level, p_now, case when v_level >= 2 then p_now end, v_level >= 2, p_now)
    on conflict (user_id) do update
      set level = excluded.level, level_since = excluded.level_since, updated_at = excluded.updated_at,
          first_level2_at = coalesce(public.pace_state.first_level2_at, excluded.first_level2_at),
          rule_switched = case when excluded.level >= 2 then true when excluded.level = 0 then false else public.pace_state.rule_switched end;
    insert into public.pace_level_history (user_id, from_level, to_level, reason, created_at)
    values (p_user, coalesce(v_old, 0), v_level, p_reason, p_now);
  end if;
  return v_level;
end;
$function$;

-- ── the paced limit ─────────────────────────────────────────────────────────────────────────────────────
-- What they may ask for right now. Level 0: the stored limit as every rule reads it. Level 1+: the lower of
-- the stored limit and (their last repaid loan + bumps earned since that repayment).
create or replace function app_private.paced_limit_at(p_user uuid, p_now timestamptz, p_requesting boolean default false)
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_amount numeric;
  v_repaid timestamptz;
  v_bumps numeric;
begin
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if v_cs is null or app_private.pace_level_at(p_user, p_now, p_requesting) = 0 then
    return v_cs;
  end if;
  select l.loan_amount, l.repaid_at into v_amount, v_repaid
  from public.loans l
  where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
    and not coalesce(l.is_test, false) and l.repaid_at is not null and l.repaid_at <= p_now
  order by l.repaid_at desc
  limit 1;
  if v_amount is null then
    return v_cs;
  end if;
  select coalesce(sum(c.bump), 0) into v_bumps
  from public.pace_quest_completions c where c.user_id = p_user and c.created_at >= v_repaid and c.created_at <= p_now;
  return least(v_cs, greatest(floor(v_amount), 10) + v_bumps);
end;
$function$;

-- ── quests ──────────────────────────────────────────────────────────────────────────────────────────────
-- The quest on offer: {"id", "kind", "available", "opens_at"}, or null at level 0. Never the same quest
-- twice in a row; opens one cooldown after their last quest.
create or replace function app_private.pace_quest_at(p_user uuid, p_now timestamptz, p_requesting boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_level integer := app_private.pace_level_at(p_user, p_now, p_requesting);
  v_rules jsonb;
  v_last text;
  v_last_at timestamptz;
  v_quest record;
  v_opens timestamptz;
begin
  if v_level = 0 then
    return null;
  end if;
  v_rules := app_private.pace_rules();
  select st.last_quest, st.last_quest_at into v_last, v_last_at from public.pace_state st where st.user_id = p_user;
  select q.id, q.kind into v_quest from public.pace_quests q
  where q.active and (q.id is distinct from v_last or (select count(*) from public.pace_quests a where a.active) = 1)
  order by q.sort, q.id limit 1;
  if v_quest.id is null then
    return null;
  end if;
  v_opens := v_last_at + make_interval(hours => coalesce((v_rules->'cooldown_hours'->>(v_level::text))::integer, 72));
  return jsonb_build_object('id', v_quest.id, 'kind', v_quest.kind,
    'available', v_opens is null or v_opens <= p_now, 'opens_at', case when v_opens > p_now then v_opens end);
end;
$function$;

-- A quest was really done (the callers checked the proof): the bump, capped, written, and the cooldown
-- started. {"ok": true, "earned": 2, "limit": 27, "next_opens_at": ...} or {"ok": false, "reason": ...}.
create or replace function app_private.pace_complete_at(p_user uuid, p_quest text, p_proof uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_level integer;
  v_offer jsonb;
  v_rules jsonb;
  v_from numeric;
  v_bump numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_budget numeric;
  v_note text;
  v_id uuid;
  v_spin jsonb;
begin
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user for update;
  if not found or p_proof is null then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  v_level := app_private.pace_refresh_at(p_user, p_now, false, 'quest');
  v_offer := app_private.pace_quest_at(p_user, p_now, false);
  if v_level = 0 or v_offer is null or not (v_offer->>'available')::boolean then
    return jsonb_build_object('ok', false, 'reason', 'not_available', 'opens_at', v_offer->'opens_at');
  end if;
  if v_offer->>'id' is distinct from p_quest then
    return jsonb_build_object('ok', false, 'reason', 'wrong_quest');
  end if;
  if exists (select 1 from public.pace_quest_completions c where c.proof = p_proof) then
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;
  v_rules := app_private.pace_rules();
  v_from := app_private.paced_limit_at(p_user, p_now, false);
  v_bump := greatest(coalesce((v_rules->'bump_usd'->>(v_level::text))::integer, 0), 0);
  -- Never past the stored limit, never past the ceiling.
  v_info := app_private.limit_ceiling(p_user);
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  if v_bump > greatest(least(v_cs, coalesce(v_ceiling, v_cs)) - v_from, 0) then
    v_bump := greatest(least(v_cs, coalesce(v_ceiling, v_cs)) - v_from, 0);
    v_note := 'at_limit';
  end if;
  -- Spec 6f (fix round 2026-11-30, review): a bump never exceeds what is left of the tier's 30-day number,
  -- and it COUNTS as used (limit_budget_extras, kind 'quest'), although it moves only the paced limit,
  -- never users.cs. (The catch-up after a held loan, quest 'held', is not counted: an owner question.)
  select b.budget_usd into v_budget from app_private.growth_budget(v_info) b limit 1;
  if v_budget is not null and v_bump > greatest(floor(v_budget - app_private.spin_budget_used(p_user, p_now, null, true)), 0) then
    v_bump := greatest(floor(v_budget - app_private.spin_budget_used(p_user, p_now, null, true)), 0);
    v_note := 'month';
  end if;
  insert into public.pace_quest_completions (user_id, quest, proof, level, bump, limit_from, limit_to, note, created_at)
  values (p_user, p_quest, p_proof, v_level, v_bump, v_from, v_from + v_bump, v_note, p_now)
  returning id into v_id;
  if v_budget is not null and v_bump > 0 then
    insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'quest', v_bump, v_id, p_now);
  end if;
  -- Level 3: no limit, but the quest counts as a game day for the luck meter (a checked session row for
  -- today) and earns the Moo-Spin game ticket where that system allows it (public.earn_game_spin: one game
  -- ticket per person, its own rules; it reads the signed-in borrower, so it only runs for their own call).
  if v_level >= 3 then
    insert into public.chomp_sessions (user_id, started_at, last_level, last_level_at) values (p_user, p_now, 1, p_now);
    begin
      if to_regprocedure('public.earn_game_spin()') is not null and auth.uid() = p_user then
        execute 'select public.earn_game_spin()' into v_spin;
      end if;
    exception when others then
      v_spin := null;
    end;
  end if;
  insert into public.pace_state (user_id, level, level_since, last_quest, last_quest_at, updated_at)
  values (p_user, v_level, p_now, p_quest, p_now, p_now)
  on conflict (user_id) do update set last_quest = excluded.last_quest, last_quest_at = excluded.last_quest_at, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'earned', v_bump, 'limit', v_from + v_bump,
    'next_opens_at', app_private.pace_quest_at(p_user, p_now, false)->'opens_at')
    || case when v_level >= 3 then jsonb_build_object('luck_day', true, 'spin_ticket', coalesce((v_spin->>'saved')::boolean, false)) else '{}'::jsonb end;
end;
$function$;

revoke all on function app_private.pace_applies(uuid) from public, anon, authenticated;
revoke all on function app_private.pace_level_at(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.pace_refresh_at(uuid, timestamptz, boolean, text) from public, anon, authenticated;
revoke all on function app_private.paced_limit_at(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.pace_quest_at(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.pace_complete_at(uuid, text, uuid, timestamptz) from public, anon, authenticated;

-- ── what the borrower's app calls ───────────────────────────────────────────────────────────────────────
-- {"limit": 25, "quest": null | {"id": "chomp3", "kind": "chomp", "available": true, "opens_at": null}}
-- limit = what they may ask for now. Never the level, never the stored limit when it is higher.
-- p_requesting false (the default: dashboard, repay screen, everywhere): a plain read. Nothing is written,
--   nothing is locked, and looking establishes nothing.
-- p_requesting true (ONLY when the borrower opens the request form): the intent to ask. Inside the 24 hours
--   after an early repayment this establishes level 1 (saved in its own transaction, so it is kept whatever
--   happens to the request). With the switch off, or for someone the engine does not apply to, it writes
--   and locks nothing either.
drop function if exists public.my_pace();
create or replace function public.my_pace(p_requesting boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_req boolean := coalesce(p_requesting, false);
begin
  if v_uid is null then
    return null;
  end if;
  if v_req and app_private.pace_applies(v_uid) then
    perform 1 from public.users u where u.id = v_uid for update;
    perform app_private.pace_refresh_at(v_uid, now(), true, 'request_form');
  end if;
  return jsonb_build_object(
    'limit', app_private.paced_limit_at(v_uid, now(), v_req),
    'quest', app_private.pace_quest_at(v_uid, now(), v_req));
end;
$function$;

-- Quest 'chomp3': level 3 cleared in one of their own checked play sessions, in the last 2 hours and after
-- their last quest. One session proves one quest.
create or replace function public.pace_complete_chomp(p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_ok boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select true into v_ok
  from public.chomp_sessions s
  where s.id = p_session and s.user_id = v_uid and s.last_level >= 3
    and s.last_level_at > now() - interval '2 hours'
    and s.last_level_at > coalesce((select st.last_quest_at from public.pace_state st where st.user_id = v_uid), '-infinity'::timestamptz);
  if not coalesce(v_ok, false) then
    return jsonb_build_object('ok', false, 'reason', 'not_proven');
  end if;
  return app_private.pace_complete_at(v_uid, 'chomp3', p_session, now());
end;
$function$;

-- The quiz's language for one account: 'fil' when their saved language is Filipino, else English.
create or replace function app_private.pace_quiz_lang(p_user uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select case when lower(btrim(coalesce(u.preferred_locale, ''))) = 'fil' then 'fil' else 'en' end
                   from public.users u where u.id = p_user), 'en')
$function$;

-- Three random active questions in one language: p_lang when it has at least three, else English.
-- Null when even English has fewer than three.
create or replace function app_private.pace_quiz_pick(p_lang text)
returns integer[]
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_ids integer[];
begin
  select array_agg(x.id) into v_ids
  from (select q.id from public.pace_quiz_questions q where q.active and q.lang = coalesce(p_lang, 'en') order by random() limit 3) x;
  if (v_ids is null or cardinality(v_ids) < 3) and coalesce(p_lang, 'en') <> 'en' then
    select array_agg(x.id) into v_ids
    from (select q.id from public.pace_quiz_questions q where q.active and q.lang = 'en' order by random() limit 3) x;
  end if;
  if v_ids is null or cardinality(v_ids) < 3 then
    return null;
  end if;
  return v_ids;
end;
$function$;
revoke all on function app_private.pace_quiz_lang(uuid) from public, anon, authenticated;
revoke all on function app_private.pace_quiz_pick(text) from public, anon, authenticated;

-- Quest 'quiz', step 1: three questions. {"ok": true, "attempt": uuid, "questions": [{"id", "question", "options"}]}
-- Never which option is right. At most quiz_tries_per_day tries in any 24 hours. A page reload does not burn a
-- try: while an attempt is unanswered and under 30 minutes old, the same attempt and questions come back.
-- Language: the three questions are drawn from the caller's account language (users.preferred_locale,
-- pace_quiz_questions.lang); when that language has fewer than three active questions (today: every
-- language but English), from the English ones. An attempt is always in one language.
create or replace function public.pace_quiz_start()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_offer jsonb;
  v_max integer;
  v_ids integer[];
  v_attempt uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not app_private.pace_applies(v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  perform 1 from public.users u where u.id = v_uid for update;
  v_offer := app_private.pace_quest_at(v_uid, now(), false);
  if v_offer is null or v_offer->>'id' <> 'quiz' or not (v_offer->>'available')::boolean then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  -- An open attempt (not answered, under 30 minutes old): the same one again.
  select a.id, a.question_ids into v_attempt, v_ids
  from public.pace_quiz_attempts a
  where a.user_id = v_uid and a.answered_at is null and a.created_at > now() - interval '30 minutes'
  order by a.created_at desc
  limit 1;
  if v_attempt is not null then
    return jsonb_build_object('ok', true, 'attempt', v_attempt, 'questions', (
      select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'options', q.options) order by o.ord)
      from unnest(v_ids) with ordinality o(id, ord) join public.pace_quiz_questions q on q.id = o.id));
  end if;
  v_max := (app_private.pace_rules()->>'quiz_tries_per_day')::integer;
  if (select count(*) from public.pace_quiz_attempts a
      where a.user_id = v_uid and a.created_at > now() - interval '24 hours') >= v_max then
    return jsonb_build_object('ok', false, 'reason', 'tries_used');
  end if;
  -- Their language when it has three questions, else English (app_private.pace_quiz_pick).
  v_ids := app_private.pace_quiz_pick(app_private.pace_quiz_lang(v_uid));
  if v_ids is null or cardinality(v_ids) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  insert into public.pace_quiz_attempts (user_id, question_ids) values (v_uid, v_ids) returning id into v_attempt;
  return jsonb_build_object('ok', true, 'attempt', v_attempt, 'questions', (
    select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'options', q.options) order by o.ord)
    from unnest(v_ids) with ordinality o(id, ord) join public.pace_quiz_questions q on q.id = o.id));
end;
$function$;

-- Quest 'quiz', step 2: p_answers = the chosen option (from 0) for each question, in the order they were
-- given. All three right = done. An attempt is answered once, within 30 minutes.
create or replace function public.pace_quiz_answer(p_attempt uuid, p_answers integer[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_ids integer[];
  v_right integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select a.question_ids into v_ids from public.pace_quiz_attempts a
  where a.id = p_attempt and a.user_id = v_uid and a.answered_at is null and a.created_at > now() - interval '30 minutes'
  for update;
  if v_ids is null or p_answers is null or cardinality(p_answers) <> cardinality(v_ids) then
    return jsonb_build_object('ok', false, 'reason', 'not_proven');
  end if;
  select count(*) into v_right
  from unnest(v_ids) with ordinality o(id, ord)
  join public.pace_quiz_questions q on q.id = o.id
  where q.correct = p_answers[o.ord];
  update public.pace_quiz_attempts set answered_at = now(), passed = (v_right = cardinality(v_ids)) where id = p_attempt;
  if v_right <> cardinality(v_ids) then
    return jsonb_build_object('ok', false, 'reason', 'wrong');      -- never how many were right
  end if;
  return app_private.pace_complete_at(v_uid, 'quiz', p_attempt, now());
end;
$function$;

revoke all on function public.my_pace(boolean) from public, anon;
revoke all on function public.pace_complete_chomp(uuid) from public, anon;
revoke all on function public.pace_quiz_start() from public, anon;
revoke all on function public.pace_quiz_answer(uuid, integer[]) from public, anon;
grant execute on function public.my_pace(boolean) to authenticated;
grant execute on function public.pace_complete_chomp(uuid) to authenticated;
grant execute on function public.pace_quiz_start() to authenticated;
grant execute on function public.pace_quiz_answer(uuid, integer[]) to authenticated;

-- Admin user page: {"mode", "applies", "level", "stored_limit", "paced_limit", "quest", "last_quest",
-- "last_quest_at", "first_level2_at", "quests_done": [...], "history": [...]}
create or replace function public.admin_pace(p_user uuid)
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
    'mode', app_private.pace_mode(),
    'applies', app_private.pace_applies(p_user),
    'level', app_private.pace_level_at(p_user, now(), true),
    'stored_limit', (select app_private.effective_limit(u.cs) from public.users u where u.id = p_user),
    'paced_limit', app_private.paced_limit_at(p_user, now(), true),
    'quest', app_private.pace_quest_at(p_user, now(), true),
    'last_quest', (select st.last_quest from public.pace_state st where st.user_id = p_user),
    'last_quest_at', (select st.last_quest_at from public.pace_state st where st.user_id = p_user),
    'first_level2_at', (select st.first_level2_at from public.pace_state st where st.user_id = p_user),
    'rule', coalesce(app_private.growth_rule_override(p_user), 'own'),
    'rule_pin', (select p.rule from public.pace_rule_pins p where p.user_id = p_user),
    'rule_switched', coalesce((select st.rule_switched from public.pace_state st where st.user_id = p_user), false),
    'quests_done', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc), '[]'::jsonb)
                    from (select x.quest, x.level, x.bump, x.limit_from, x.limit_to, x.note, x.created_at
                          from public.pace_quest_completions x where x.user_id = p_user order by x.created_at desc limit 50) c),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb)
                from (select x.from_level, x.to_level, x.reason, x.created_at
                      from public.pace_level_history x where x.user_id = p_user order by x.created_at desc limit 50) h));
end;
$function$;

revoke all on function public.admin_pace(uuid) from public, anon;
grant execute on function public.admin_pace(uuid) to authenticated;

-- ── growth while paced ──────────────────────────────────────────────────────────────────────────────────
-- The limit saved on a loan when it is asked for (replaces the ladder file's version of this trigger
-- function; same floor and default). For a paced borrower it is the PACED limit, so a loan at the paced
-- limit is a full-limit loan; when that is below the stored limit it is also noted in public.loan_pace_requests
-- (team only; never on the loans row).
-- Switch off: exactly the ladder file's behaviour.
create or replace function app_private.set_loan_limit_when_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cs numeric;
  v_limit numeric;
  v_paced numeric;
begin
  if tg_op = 'INSERT' then
    select u.cs into v_cs from public.users u where u.id = new.borrower_user_id;
    v_limit := case when v_cs is null or v_cs <= 0 then 15 else greatest(v_cs, 10) end;
    -- The paced limit. Whatever goes wrong in here, the loan request goes through with the plain limit.
    if app_private.pace_mode() <> 'off' then
      begin
        if app_private.pace_applies(new.borrower_user_id) then
          v_paced := app_private.paced_limit_at(new.borrower_user_id, now(), true);
        end if;
      exception when others then
        v_paced := null;
        raise warning 'set_loan_limit_when_requested: the paced limit could not be read for %: %', new.borrower_user_id, sqlerrm;
      end;
      if v_paced is not null and v_paced < least(v_limit, 135) then
        v_limit := v_paced;
        begin
          insert into public.loan_pace_requests (loan_id, user_id, paced_limit) values (new.id, new.borrower_user_id, v_paced)
          on conflict (loan_id) do nothing;
        exception when others then
          raise warning 'set_loan_limit_when_requested: the paced limit could not be noted for %: %', new.borrower_user_id, sqlerrm;
        end;
      end if;
    end if;
    new.limit_when_requested := v_limit;
    -- The tier at this moment, as in the ladder file's version: saved in the team-only table
    -- public.loan_request_tiers, never on the loans row (never breaks the request).
    begin
      perform app_private.save_loan_request_tier(new.id, new.borrower_user_id);
    exception when others then
      null;
    end;
  else
    new.limit_when_requested := old.limit_when_requested;
  end if;
  return new;
end;
$function$;

revoke all on function app_private.set_loan_limit_when_requested() from public, anon, authenticated;

-- Called by the growth step (app_private.apply_loan_progression_core_at) for a loan that passed its checks
-- (paid, full-limit, verified ...). Null = grow the stored limit as usual. Not null = this loan was asked
-- for at a paced limit below the stored limit: the stored limit is NOT raised. If it was held into its
-- second half, the paced limit catches up by up to +$10 (never past the stored limit), recorded as a
-- completion of 'held' with the loan as its proof.
--   {"pace": "catch_up", "earned": 8, "limit": 35} | {"pace": "gap"}
create or replace function app_private.pace_growth_hook(p_user uuid, p_loan uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l public.loans%rowtype;
  v_cs numeric;
  v_bump numeric;
  v_paced numeric;
begin
  if not app_private.pace_applies(p_user) then
    return null;
  end if;
  select * into l from public.loans x where x.id = p_loan;
  select r.paced_limit into v_paced from public.loan_pace_requests r where r.loan_id = p_loan;
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if v_paced is null or v_cs is null or v_cs <= v_paced then
    return null;                       -- not paced when asked, or the gap is gone: the usual growth
  end if;
  if l.repaid_at is null or l.repaid_at < coalesce(app_private.loan_reward_from_at(l), 'infinity'::timestamptz) then
    return jsonb_build_object('pace', 'gap');          -- repaid before its second half: nothing moves
  end if;
  v_bump := greatest(least(10, v_cs - greatest(floor(l.loan_amount), 10)), 0);
  insert into public.pace_quest_completions (user_id, quest, proof, level, bump, limit_from, limit_to, note, created_at)
  values (p_user, 'held', p_loan, app_private.pace_level_at(p_user, p_now, false), v_bump,
          greatest(floor(l.loan_amount), 10), greatest(floor(l.loan_amount), 10) + v_bump, 'held_loan', greatest(p_now, l.repaid_at))
  on conflict (proof) do nothing;
  return jsonb_build_object('pace', 'catch_up', 'earned', v_bump, 'limit', greatest(floor(l.loan_amount), 10) + v_bump);
end;
$function$;

revoke all on function app_private.pace_growth_hook(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Spec 6j. 'budget' = treated with tier 2's step, spin and monthly cap for now; null = their own tier's.
-- A team pin wins; otherwise pace level 2 or 3, and level 1 while they have not been back at level 0 since
-- (pace_state.rule_switched). (Legacy joiners and team-set tops: the engine does not apply, the level is 0;
-- and limit_ceiling never asks for legacy joiners at all.)
create or replace function app_private.growth_rule_override(p_user uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when (select p.rule from public.pace_rule_pins p where p.user_id = p_user) = 'budget' then 'budget'
    when (select p.rule from public.pace_rule_pins p where p.user_id = p_user) = 'own' then null
    when app_private.pace_level_at(p_user, now(), false) >= 2 then 'budget'
    when app_private.pace_level_at(p_user, now(), false) = 1
         and coalesce((select st.rule_switched from public.pace_state st where st.user_id = p_user), false) then 'budget'
  end;
$function$;

revoke all on function app_private.growth_rule_override(uuid) from public, anon, authenticated;

-- Admin: pin a borrower's growth rule ('budget' | 'own'), or null to make it automatic again. Audit-logged.
create or replace function public.admin_set_pace_rule_pin(p_user uuid, p_rule text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_rule is not null and p_rule not in ('budget', 'own') then
    raise exception 'rule must be budget, own or null' using errcode = '22023';
  end if;
  if p_rule is null then
    delete from public.pace_rule_pins where user_id = p_user;
  else
    insert into public.pace_rule_pins (user_id, rule, note, set_by) values (p_user, p_rule, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
    on conflict (user_id) do update set rule = excluded.rule, note = excluded.note, set_by = excluded.set_by, set_at = now();
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'pace_rule_pin_set', 'pace_rule_pins', p_user, jsonb_build_object('rule', p_rule, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  return jsonb_build_object('user_id', p_user, 'rule', p_rule);
end;
$function$;

revoke all on function public.admin_set_pace_rule_pin(uuid, text, text) from public, anon;
grant execute on function public.admin_set_pace_rule_pin(uuid, text, text) to authenticated;

-- ── the request gate ────────────────────────────────────────────────────────────────────────────────────
-- Beside public.enforce_borrower_credit_limits (which is not touched): a borrower's own loan request may
-- not take what they have in use past the paced limit. Same caller check, same "in use" sum and the same
-- error wording as that gate. SECURITY DEFINER: it runs inside the borrower's insert and reads app_private.
-- Switch off = returns at once.
-- It may refuse a request for ONE reason only: it would take them past their paced limit. Anything else that
-- goes wrong while that limit is worked out (a broken settings row, a lock that cannot be taken, a bug) is a
-- warning in the log and the request goes through: the ordinary gate still holds it to the stored limit.
create or replace function app_private.pace_enforce_request()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text;
  v_paced numeric;
  v_outstanding numeric;
begin
  if app_private.pace_mode() = 'off' then
    return new;
  end if;
  begin
    v_role := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', current_user::text);
    if v_role not in ('authenticated', 'anon') or new.borrower_user_id is null then
      return new;
    end if;
    -- Test mode (or a legacy / team-top borrower): nobody outside the engine is locked or written.
    if not app_private.pace_applies(new.borrower_user_id) then
      return new;
    end if;
    perform 1 from public.users u where u.id = new.borrower_user_id for update;
    if app_private.pace_refresh_at(new.borrower_user_id, now(), true, 'request') = 0 then
      return new;
    end if;
    v_paced := app_private.paced_limit_at(new.borrower_user_id, now(), true);
    select coalesce(sum(l.loan_amount), 0) into v_outstanding
    from public.loans l
    where l.borrower_user_id = new.borrower_user_id
      and ((l.loan_status::text = 'Requested' and l.created_at > now() - interval '7 days')
        or (l.loan_status::text = 'Lent' and l.repayment_status::text is distinct from 'Paid'));
  exception when others then
    -- Never fail a loan request because the pace sums could not be worked out.
    raise warning 'pace_enforce_request: not checked for % (the request goes through): %', new.borrower_user_id, sqlerrm;
    return new;
  end;
  -- The one refusal (outside the block above, so it is never swallowed).
  if v_paced is not null and v_outstanding + new.loan_amount > v_paced then
    raise exception 'loans: request exceeds available credit ($% requested, $% already in use, $% limit)',
      new.loan_amount, v_outstanding, v_paced;
  end if;
  return new;
end;
$function$;

-- After a loan is fully repaid: save the new level. Never breaks the payment.
create or replace function app_private.pace_after_repaid()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if app_private.pace_mode() = 'off' or new.borrower_user_id is null then
    return null;
  end if;
  begin
    perform app_private.pace_refresh_at(new.borrower_user_id, coalesce(new.repaid_at, now()), false, 'repaid');
  exception when others then
    raise warning 'pace_after_repaid failed for %: %', new.id, sqlerrm;
  end;
  return null;
end;
$function$;

revoke all on function app_private.pace_enforce_request() from public, anon, authenticated;
revoke all on function app_private.pace_after_repaid() from public, anon, authenticated;

-- Two triggers on public.loans: a brief lock, given up after 5 seconds (run the migration again).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to touch public.loans', current_setting('lock_timeout');
  end if;
  drop trigger if exists trg_pace_request on public.loans;
  create trigger trg_pace_request
    before insert on public.loans
    for each row execute function app_private.pace_enforce_request();
  drop trigger if exists trg_pace_repaid on public.loans;
  create trigger trg_pace_repaid
    after update of repayment_status on public.loans
    for each row
    when (new.repayment_status::text = 'Paid' and old.repayment_status::text is distinct from 'Paid')
    execute function app_private.pace_after_repaid();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

notify pgrst, 'reload schema';
