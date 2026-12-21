-- Apply 20261220200000_call_queue.sql first (this file re-creates reminder_answer_state from it).
do $$
begin
  if to_regprocedure('app_private.call_queue_on()') is null
     or to_regprocedure('app_private.call_number_wrong_at(uuid)') is null
     or to_regprocedure('app_private.loan_past_due_at(public.loans)') is null
     or to_regclass('public.loan_extensions') is null then
    raise exception 'Apply 20261220200000 first';
  end if;
end $$;

-- The six live functions this file replaces must be the ones it was written against (live read 2026-12-20, equal to
-- their files: 20261220200000 for reminder_answer_state, 20261220130000 for the other three reminder functions,
-- 20261118170000 / 20261119170000 for the two reward functions), or this file's own versions (a second run). Anything
-- else means live carries a change this file would overwrite: it stops, nothing is changed. md5 of pg_proc.prosrc.
do $$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ' order by x.fn) into v_bad
    from (values
      ('public.reminder_answer_state()',                        'e4c6dabc948fe711177588411506327c', '052463620383597c4716028d5557b245'),
      ('public.answer_reminder_from_chat(uuid, text, text)',    'e486a920fb92f36d64fdf5ea2d7ae863', 'b47fd4e599f329009cf481f00aa4b35c'),
      ('private.reminder_answer_notify()',                      'ac1c4948eb7d8cb6eaa911df874b12de', 'a8caaa90ccb8b2e9c6740c468677037b'),
      ('public.reminder_answer_card(uuid)',                     '80458cb9b38c993cfb35783be2bccbe8', 'ca8880a05d84ba9ff9d006e26789d5a9'),
      ('app_private.loan_reward_from_at(public.loans)',         'e8dd2fef698e7a2ce6c20cde758a072a', '99bcc236cabaaab985927765821f0ad2'),
      ('app_private.loan_counts_for_affiliate(public.loans)',   'f0beb3138b98e13b307d493cd3474d37', '933facf3217ddff21b95750cd2ce11fb')
    ) as x (fn, was, ours)
   where coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(x.fn)), '-') not in (x.was, x.ours);
  if v_bad is not null then
    raise exception 'Live differs from what 20261220210000 was written against: %. Diff it first.', v_bad;
  end if;
end $$;

-- Apply safety (live: loans ~170 rows, loan_extensions ~20, 2026-12-20). The column, check and trigger statements
-- below take ACCESS EXCLUSIVE on public.loans and public.loan_extensions, and the new loan_due_moves foreign key takes
-- SHARE ROW EXCLUSIVE on public.users; in one transaction they are held until it commits (the whole file runs in about
-- 15 ms on a copy; the two checks scan tables of a few hundred rows). The danger is waiting: an ALTER queued behind a
-- long reader makes every later query on loans queue behind it. So a lock not granted in 3 s stops the file instead
-- (it changes nothing then; run it again). Session-level, not SET LOCAL: SET LOCAL does nothing when the file is run
-- statement by statement. No statement_timeout: it could cut the file's own work. Reset at the end.
set lock_timeout = '3s';

-- "Move my due date" (George 2026-12-20, after Skyro Flexi): asked BEFORE the loan is late, a borrower moves their own
-- due date at once, instead of "I need more days" only sending the team a request. One payment loans in the
-- Philippines only; free; the amount to pay does not change. The server decides everything: the app sends the loan,
-- the day and a reason.
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   move_due_date                  off | test | on      test = users.is_test only
--   move_due_date_max_moves        default 2   (at most 10)   moves by the borrower per loan
--   move_due_date_max_days         default 7   (at most 30)   days one move may add
--   move_due_date_max_total_days   default 14  (at most 60)   days ALL extensions of one loan may add (the team's too)
--   move_due_date_open_days        default 5   (at most 30)   a move can be asked from this many days before the due day
-- A MISSING number setting = its default. A number setting that is present but empty, not a whole number, 0 or below =
-- moves are refused ('off') for everyone: never a silent default. Above its ceiling = the ceiling.
--
-- A move is allowed when ALL hold (app_private.due_move_check; else the status in brackets):
--   their own loan, Lent, Unpaid/Partial, something left to pay, not refunded or settled off the platform, not
--   Indonesia (loan or person), one payment (no repayment_schedule), no hand-set plan (repayment_plan_note), and no
--   team rescue: no team extension with the one-time warning card, and none made after the end of the due day it
--   moved (on either calendar below)                                                                       [closed]
--   not late: the due day is not over on EITHER calendar: app_private.loan_past_due_at (the UTC date of due_date,
--   ended in the loan's zone: "late" for money) and the reminders' (the date of due_date in the loan's zone,
--   loan_next_due_on; the day after it is "overdue")                                                          [late]
--   at most open_days days before the due day (the reminders' calendar)                                  [too_early]
--   their moves on this loan < max_moves, and all days added to it (team + borrower) < max_total_days      [used_up]
--   the new day is 1..least(max_days, max_total_days - days added) after the due day                      [too_far]
-- Days are counted, and shown, on the reminders' calendar: the day on the picker, the Moved screen and the team line
-- is the day the reminders name for the new date. A move adds whole days on the loan's own clock (its due_timezone,
-- so a daylight-saving change in between never makes it a day off), and the time of day and due_timezone stay.
-- The app sends the due day it was showing: when the loan's due day is no longer that one, nothing moves and the answer
-- is 'already' (their own move: a second tap, or two taps at once) or 'changed' (the team moved it meanwhile), with
-- the loan's real due day. A loan zone Postgres does not know reads as Manila (is_usable_timezone), as elsewhere.
--
-- The write is admin_extend_loan's: one loan_extensions row (now with source = 'borrower') and loans.due_date, under
-- a row lock on the caller's own loan. The live trigger trg_reset_due_reminders_on_extension then clears the "due
-- soon / due today / overdue" reminders sent for the old date, and Messenger reminders are keyed by (loan, due day,
-- kind), so they go again for the new day. Open "I need more days" requests on that loan are closed (the date moved)
-- and their team cards are stamped "moved the due date themselves" (loan-request-telegram-notification, due_moved).
-- The reason goes to loan_due_moves, team only. What others can read (live policies, not changed here): a person
-- lender can read the loan_extensions rows of their loans (source = 'borrower' shows the borrower moved it) and
-- loans.due_moved_days of their loans; for a loan that is_sellable, anyone, signed out included, can read
-- loans.due_moved_days (the public listings policy). Neither says why.
-- The credit line (vault) keeps the due date it was given on chain: nothing on chain is called.
--
-- Rewards: a borrower's own move changes nothing about them. loans.due_moved_days counts the days the borrower moved;
-- app_private.loan_reward_from_at (the "2nd half": the limit step, the early rule, the jar, vouchers…) and
-- app_private.loan_counts_for_affiliate (paid at most 14 days before the due day) read due_date minus those days
-- (app_private.loan_reward_due_date, whole days on the loan's clock: the exact undo of the moves). The app and the
-- functions mirror it (src/lib/rewardDueDate.ts, supabase/functions/_shared/rewardDueDate.ts).
-- Only move_my_due_date writes due_moved_days: from the app (authenticated / anon) a new loan gets 0 and an update keeps
-- the old value (trg_keep_loan_due_moved_days, like trg_keep_loan_hold). From the app, loan_extensions rows written by a
-- borrower's move cannot be added, changed or deleted (trg_keep_borrower_extensions; admins keep adding team rows).
-- Team extensions keep today's behaviour exactly (their days stay in due_date). "On time" and "late" still read the
-- moved date (the point of a move): see the PR.
--
-- Pieces:
--   loan_extensions.source (table column)       'team' (every row before this file) | 'borrower'
--   loans.due_moved_days (table column)         days the borrower moved the due date (0 = never)
--   app_private.keep_due_moved_days (trigger)   only the server writes due_moved_days (insert = 0, update = kept)
--   app_private.keep_borrower_extensions (trg)  the app cannot write or delete a borrower's extension rows
--   app_private.loan_reward_due_date(loans)     due_date minus due_moved_days whole days on the loan's clock
--   loan_due_moves (table)                      a borrower's move: reason, days. Team only (RLS on, no policy)
--   app_private.move_due_date_on(uuid)          the switch for one person
--   app_private.move_due_date_rule(...)         one number setting, fail closed (null = refuse)
--   app_private.move_due_rules()                all four numbers, or null when any is unusable
--   app_private.due_move_check(uuid, uuid)      {status: ok|off|closed|late|too_early|used_up, offer…}; null = not theirs
--   app_private.due_move_offer(uuid, uuid)      the offer {loan_id, due_on, from, to, left, owed, payday} or null
--   move_my_due_date(uuid, date, text, date)    the app's move: {status, due_on, days, moves_left, owed}
--   due_move_card(uuid)                         service role: the team line's facts
--   admin_loan_due_moves(uuid)                  admins: a person's moves, for their page
--   private.due_move_notify (trigger)           the team line through loan-request-telegram-notification (pg_net)
--   reminder_answer_state()                     + moves: {loan_id: offer} while the switch is on for them (not Indonesia)
--   answer_reminder_from_chat()                 + can_move: true when the chat's loan can be moved
--   private.reminder_answer_notify()            a chat "I need more days" on a loan they can move: saved and closed at
--                                               once ("sent the link to move the date"), no team card
--   reminder_answer_card()                      + move_on: the card is remembered, so a later move can stamp it
--   app_private.loan_reward_from_at(loans)      loan_reward_due_date instead of due_date
--   app_private.loan_counts_for_affiliate(loans) loan_reward_due_date instead of due_date
--   app_private.loan_full_from_at(loans)        only where it exists (20261215100000, not on live): the same
--
-- Re-created here, each copied from its current definition with only the changes listed above:
--   reminder_answer_state       from 20261220200000_call_queue.sql
--   answer_reminder_from_chat   from 20261220130000_reminder_answers.sql
--   reminder_answer_notify      from 20261220130000_reminder_answers.sql
--   reminder_answer_card        from 20261220130000_reminder_answers.sql
--   loan_reward_from_at         from the live project (pg_get_functiondef, 2026-12-20; last file 20261118170000)
--   loan_counts_for_affiliate   from the live project (pg_get_functiondef, 2026-12-20; last file 20261119170000)
--   loan_full_from_at           from 20261215100000_last_four_days_auto_raise.sql, only if that file was applied
-- Running one of those files again later puts the old definition back: run this one again after it. Never re-run
-- 20261220110000_reach_card.sql or 20261220130000_reminder_answers.sql (both applied on live) after the call queue file
-- and this one: they would put the functions back without the reach / call / move parts. Nor 20261215100000 (the last
-- four days, not on live): applied after this file, its loan_full_from_at reads the moved date again; if it is ever
-- applied, run this file again after it.
-- File number: 20261220210000 (was 20261220150000, which staging's 20261220150000_followup_contract.sql now uses;
-- 170000-190000 belong to other open PRs). It runs after the call queue file.
-- With the switch off or missing every re-created function returns exactly what it returned before, and while no one
-- has moved a date (due_moved_days = 0 everywhere) the two reward functions do too.
--
-- Safe to run twice. ROLLBACK (then re-run the six definitions above from their files / the live copies):
--   drop trigger if exists trg_due_move_notify on public.loan_due_moves;
--   drop trigger if exists trg_keep_loan_due_moved_days on public.loans;
--   drop trigger if exists trg_keep_borrower_extensions on public.loan_extensions;
--   drop function if exists app_private.keep_due_moved_days(), app_private.keep_borrower_extensions();
--   drop function if exists public.move_my_due_date(uuid, date, text, date), public.due_move_card(uuid),
--     public.admin_loan_due_moves(uuid), private.due_move_notify(), app_private.due_move_offer(uuid, uuid),
--     app_private.due_move_check(uuid, uuid), app_private.move_due_rules(), app_private.move_due_date_rule(text, int, int),
--     app_private.move_due_date_on(uuid);
--   drop table if exists public.loan_due_moves;
--   alter table public.loan_extensions drop column if exists source;
--   alter table public.loans drop column if exists due_moved_days;   (after loan_reward_from_at and
--     loan_counts_for_affiliate are back: they read it through app_private.loan_reward_due_date, dropped with it)
--   Deploy order: this file first (George's word), but either order is safe: the app and the functions read the whole
--   loan row (select '*') and a row without due_moved_days counts as 0 (nothing moved).

-- ── What moved ──────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.loan_extensions add column if not exists source text not null default 'team';
do $$
begin
  alter table public.loan_extensions add constraint loan_extensions_source_check check (source in ('team', 'borrower'));
exception when duplicate_object then null;
end $$;

alter table public.loans add column if not exists due_moved_days int not null default 0;
do $$
begin
  alter table public.loans add constraint loans_due_moved_days_check check (due_moved_days >= 0);
exception when duplicate_object then null;
end $$;
comment on column public.loans.due_moved_days is
  'Days the borrower moved the due date themselves (Move my due date). Reward windows read due_date minus these.';

-- Only the server writes it: from the app (authenticated / anon, which have table INSERT and UPDATE on loans) a new loan
-- gets 0 and an update keeps the old value. move_my_due_date is security definer, so it is not the app here.
create or replace function app_private.keep_due_moved_days()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.due_moved_days := 0;
    else
      new.due_moved_days := old.due_moved_days;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_due_moved_days() from public, anon, authenticated;
drop trigger if exists trg_keep_loan_due_moved_days on public.loans;
create trigger trg_keep_loan_due_moved_days
  before insert or update on public.loans
  for each row execute function app_private.keep_due_moved_days();

-- A borrower's move is written only by move_my_due_date: from the app (an admin's own session included) its
-- loan_extensions rows cannot be added, changed or deleted, and a team row cannot become one. Team rows as before.
create or replace function app_private.keep_borrower_extensions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.source = 'borrower')
          or (tg_op = 'UPDATE' and (old.source = 'borrower' or new.source is distinct from old.source))
          or (tg_op = 'DELETE' and old.source = 'borrower')) then
    raise exception 'a borrower''s own move is written by move_my_due_date only' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function app_private.keep_borrower_extensions() from public, anon, authenticated;
drop trigger if exists trg_keep_borrower_extensions on public.loan_extensions;
create trigger trg_keep_borrower_extensions
  before insert or update or delete on public.loan_extensions
  for each row execute function app_private.keep_borrower_extensions();

-- The due date the reward windows use: due_date minus the days the borrower moved it, as whole days on the loan's clock
-- (the exact undo of move_my_due_date). Nothing moved = due_date itself.
create or replace function app_private.loan_reward_due_date(p_loan public.loans)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when coalesce(p_loan.due_moved_days, 0) <= 0 or p_loan.due_date is null then p_loan.due_date
              else ((p_loan.due_date at time zone case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end)
                    - make_interval(days => p_loan.due_moved_days))
                   at time zone case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end end;
$$;
revoke all on function app_private.loan_reward_due_date(public.loans) from public, anon, authenticated;

create table if not exists public.loan_due_moves (
  extension_id uuid primary key references public.loan_extensions (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  reason_code text not null check (reason_code in ('pay_late', 'emergency', 'lost_job', 'other')),
  days int not null check (days between 1 and 60),
  created_at timestamptz not null default now()
);
create index if not exists loan_due_moves_loan on public.loan_due_moves (loan_id);
alter table public.loan_due_moves enable row level security;
revoke all on table public.loan_due_moves from public, anon, authenticated;

-- ── The switch and its numbers ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.move_due_date_on(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'move_due_date'), 'off')
           when 'on' then true
           when 'test' then coalesce((select u.is_test from public.users u where u.id = p_user), false)
           else false
         end;
$$;
revoke all on function app_private.move_due_date_on(uuid) from public, anon, authenticated;

-- One number setting. Missing = p_default; a whole number from 1 = itself, at most p_max; anything else (empty, text,
-- 0, below 0, a fraction) = null, which refuses every move.
drop function if exists app_private.move_due_date_rule(text, int, int, int);
create or replace function app_private.move_due_date_rule(p_key text, p_default int, p_max int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when s.v is null then p_default
           when s.v ~ '^[0-9]{1,6}$' and s.v::int >= 1 then least(s.v::int, p_max)
         end
    from (select (select coalesce(btrim(x.value), '') from public.telegram_bot_settings x where x.key = p_key) v) s;
$$;
revoke all on function app_private.move_due_date_rule(text, int, int) from public, anon, authenticated;

-- All the numbers, or null when any is unusable (moves are then refused as 'off').
create or replace function app_private.move_due_rules()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when r.max_moves is null or r.max_days is null or r.max_total is null or r.open_days is null then null
              else jsonb_build_object('max_moves', r.max_moves, 'max_days', r.max_days, 'max_total', r.max_total, 'open_days', r.open_days) end
    from (select app_private.move_due_date_rule('move_due_date_max_moves', 2, 10) max_moves,
                 app_private.move_due_date_rule('move_due_date_max_days', 7, 30) max_days,
                 app_private.move_due_date_rule('move_due_date_max_total_days', 14, 60) max_total,
                 app_private.move_due_date_rule('move_due_date_open_days', 5, 30) open_days) r;
$$;
revoke all on function app_private.move_due_rules() from public, anon, authenticated;

-- ── Can they move it now ────────────────────────────────────────────────────────────────────────────────────────────
-- Null = not their loan. Else {status} or, when they can, {status: 'ok', loan_id, due_on, from, to, left, owed,
-- payday}. Does not read the switch: callers check app_private.move_due_date_on first.
-- payday = the first day in from..to that is one of their paydays (app_private.payday_days; 31 = the month's last day).
create or replace function app_private.due_move_check(p_user uuid, p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_rules jsonb := app_private.move_due_rules();
  v_tz text;
  v_due date;
  v_today date;
  v_moves int;
  v_added int;
  v_left int;
  v_span int;
  v_owed numeric;
begin
  select * into l from public.loans x where x.id = p_loan and x.borrower_user_id = p_user;
  if not found then return null; end if;
  if v_rules is null then return jsonb_build_object('status', 'off'); end if;
  -- The reminders' zone (loan_next_due_on, the Meta reminders, the chat tap); a zone Postgres does not know = Manila,
  -- as everywhere else (is_usable_timezone), never an error that hides the card.
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  if l.loan_status::text <> 'Lent' or l.repayment_status::text not in ('Unpaid', 'Partial')
     or coalesce(l.total_repayment_amount, 0) <= coalesce(l.repaid_amount, 0)
     or l.due_date is null or l.refunded_at is not null or l.offplatform_settled_at is not null
     or l.market is not distinct from 'ID'
     or not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID')
     or not (l.repayment_schedule is null or jsonb_typeof(l.repayment_schedule) <> 'array' or jsonb_array_length(l.repayment_schedule) = 0)
     or nullif(btrim(coalesce(l.repayment_plan_note, '')), '') is not null
     -- The team already rescued this loan: its one-time warning card, or an extension made once the day it moved was
     -- over (on either calendar).
     or exists (select 1 from public.loan_extensions e
                 where e.loan_id = l.id and e.source = 'team'
                   and (e.borrower_warning
                        or e.created_at >= least(app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, l.due_timezone),
                                                 (((e.previous_due_date at time zone v_tz)::date + 1)::timestamp at time zone v_tz)))) then
    return jsonb_build_object('status', 'closed');
  end if;
  v_due := (l.due_date at time zone v_tz)::date;
  v_today := (now() at time zone v_tz)::date;
  if now() >= app_private.loan_past_due_at(l) or v_today > v_due then return jsonb_build_object('status', 'late'); end if;
  if v_due - v_today > (v_rules ->> 'open_days')::int then return jsonb_build_object('status', 'too_early'); end if;
  select count(*) filter (where e.source = 'borrower')::int, coalesce(sum(e.days_extended), 0)::int
    into v_moves, v_added
    from public.loan_extensions e where e.loan_id = l.id;
  v_left := (v_rules ->> 'max_moves')::int - v_moves;
  v_span := least((v_rules ->> 'max_days')::int, (v_rules ->> 'max_total')::int - v_added);
  if v_left < 1 or v_span < 1 then return jsonb_build_object('status', 'used_up'); end if;
  v_owed := greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0)
                     - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0), 0);
  return jsonb_build_object(
    'status', 'ok', 'loan_id', l.id, 'due_on', v_due, 'from', v_due + 1, 'to', v_due + v_span, 'left', v_left,
    'owed', round(v_owed, 2),
    'payday', (select min(g.d)::date
                 from generate_series(v_due + 1, v_due + v_span, interval '1 day') g(d)
                where exists (select 1 from unnest(app_private.payday_days(p_user)) p
                               where least(p, extract(day from date_trunc('month', g.d) + interval '1 month - 1 day')::int)
                                     = extract(day from g.d)::int)));
end;
$$;
revoke all on function app_private.due_move_check(uuid, uuid) from public, anon, authenticated;

-- The offer (the check without its status), or null when they can't move it now.
create or replace function app_private.due_move_offer(p_user uuid, p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when c ->> 'status' = 'ok' then c - 'status' end from (select app_private.due_move_check(p_user, p_loan) c) x;
$$;
revoke all on function app_private.due_move_offer(uuid, uuid) from public, anon, authenticated;

-- ── The move ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- {status, ...}:
--   moved      {due_on, days, moves_left, owed}; due_on = the day the reminders now name (loan_next_due_on)
--   already    the loan's due day is no longer the one the app showed (p_seen_due) and the last change was their own
--              move (a second tap, two at once): nothing new, {due_on: the loan's due day now, moves_left}
--   changed    the same, but the last change was not theirs (the team moved it meanwhile): {due_on, moves_left}
--   off        the switch is off for them, or a number setting is unusable
--   closed     paid, two payments, a hand-set plan, refunded, Indonesia, or already rescued by the team
--   late       the due day is over on either calendar (from here on only "I need more days" / "Call me")
--   too_early  more than open_days days before the due day
--   used_up    no moves or days left on this loan
--   too_far    the day is outside {from, to}
-- Raises 42501 signed out or on someone else's loan (no row is locked then), 22023 on a bad day or reason.
drop function if exists public.move_my_due_date(uuid, date, text);
create or replace function public.move_my_due_date(p_loan uuid, p_new_due date, p_reason text, p_seen_due date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_tz text;
  v_check jsonb;
  v_days int;
  v_new timestamptz;
  v_ext uuid;
  v_due_now date;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_new_due is null or p_seen_due is null or p_reason is null or p_reason not in ('pay_late', 'emergency', 'lost_job', 'other') then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  -- One move at a time per loan: a second call waits here and then sees the first one's date. Only their own loan is
  -- ever locked.
  select * into v_loan from public.loans l where l.id = p_loan and l.borrower_user_id = v_uid for update;
  if not found then raise exception 'not your loan' using errcode = '42501'; end if;
  if not app_private.move_due_date_on(v_uid) then return jsonb_build_object('status', 'off'); end if;
  v_tz := case when app_private.is_usable_timezone(v_loan.due_timezone) then v_loan.due_timezone else 'Asia/Manila' end;
  v_due_now := (v_loan.due_date at time zone v_tz)::date;
  -- The app was showing another due day (it changed meanwhile): nothing moves. 'already' when the last change was
  -- their own move (a second tap, two taps at once), 'changed' when it was not (the team moved it, or anything else).
  if v_due_now <> p_seen_due then
    return jsonb_build_object(
      'status', case when exists (select 1 from (select e.source, e.new_due_date from public.loan_extensions e
                                                  where e.loan_id = p_loan order by e.created_at desc, e.id desc limit 1) last
                                   where last.source = 'borrower' and last.new_due_date = v_loan.due_date)
                     then 'already' else 'changed' end,
      'due_on', v_due_now,
      'moves_left', coalesce((app_private.due_move_offer(v_uid, p_loan) ->> 'left')::int, 0));
  end if;
  v_check := app_private.due_move_check(v_uid, p_loan);
  if v_check ->> 'status' is distinct from 'ok' then return jsonb_build_object('status', coalesce(v_check ->> 'status', 'closed')); end if;
  if p_new_due < (v_check ->> 'from')::date or p_new_due > (v_check ->> 'to')::date then
    return jsonb_build_object('status', 'too_far', 'from', v_check -> 'from', 'to', v_check -> 'to');
  end if;
  v_days := p_new_due - (v_check ->> 'due_on')::date;
  -- Whole days on the loan's clock: the new due day is exactly v_days after the old one in its zone.
  v_new := ((v_loan.due_date at time zone v_tz) + make_interval(days => v_days)) at time zone v_tz;

  -- admin_extend_loan's write: the extension row, then the loan's due date (and the days rewards leave out).
  insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, source)
  values (p_loan, v_uid, v_loan.due_date, v_new, v_days, null, 'borrower')
  returning id into v_ext;
  insert into public.loan_due_moves (extension_id, loan_id, user_id, reason_code, days)
  values (v_ext, p_loan, v_uid, p_reason, v_days);
  update public.loans set due_date = v_new, due_moved_days = due_moved_days + v_days where id = p_loan;
  -- Their open "I need more days" request on this loan is answered: the date moved (its team card is stamped by the
  -- team line, due_move_card.closed_answers).
  update public.reminder_answers
     set handled_at = now(), handled_by = 'the borrower moved the date'
   where loan_id = p_loan and answer = 'more_days' and handled_at is null;

  return jsonb_build_object('status', 'moved', 'due_on', p_new_due, 'days', v_days,
    'moves_left', (v_check ->> 'left')::int - 1, 'owed', v_check -> 'owed');
end;
$$;
revoke all on function public.move_my_due_date(uuid, date, text, date) from public, anon;
grant execute on function public.move_my_due_date(uuid, date, text, date) to authenticated;

-- ── The team hears it (one line, not a request) ─────────────────────────────────────────────────────────────────────
-- The facts for _shared/dueMove.ts (dueMovedLine). from / to: the days the reminders named and now name.
-- chain_due_on: a credit-line loan's due date on chain, which is the one it was funded with (moves never change it):
-- the earliest previous due date of any extension. moved_last_loan: they also moved the date of their previous loan.
-- closed_answers: their "I need more days" requests this move closed (their cards get stamped).
create or replace function public.due_move_card(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.extension_id, 'user_id', m.user_id, 'loan_id', m.loan_id,
    'name', app_private.reminder_name(m.user_id),
    'from', (e.previous_due_date at time zone z.tz)::date,
    'to', (e.new_due_date at time zone z.tz)::date,
    'days', e.days_extended,
    'reason', m.reason_code,
    'move_no', (select count(*) from public.loan_extensions x where x.loan_id = m.loan_id and x.source = 'borrower' and x.created_at <= e.created_at),
    'max_moves', (app_private.move_due_rules() ->> 'max_moves')::int,
    'credit_line', l.vault_address is not null,
    'chain_due_on', case when l.vault_address is not null
                         then (select (min(x.previous_due_date) at time zone 'UTC')::date from public.loan_extensions x where x.loan_id = m.loan_id) end,
    'moved_last_loan', exists (select 1 from public.loan_extensions x
                                where x.source = 'borrower'
                                  and x.loan_id = (select p.id from public.loans p
                                                    where p.borrower_user_id = m.user_id and p.id <> m.loan_id and p.loan_status::text = 'Lent'
                                                      and p.funded_at < coalesce(l.funded_at, e.created_at)
                                                    order by p.funded_at desc limit 1)),
    'closed_answers', coalesce((select jsonb_agg(a.id order by a.created_at) from public.reminder_answers a
                                 where a.loan_id = m.loan_id and a.answer = 'more_days'
                                   and a.handled_by = 'the borrower moved the date' and a.handled_at = e.created_at), '[]'::jsonb))
    from public.loan_due_moves m
    join public.loan_extensions e on e.id = m.extension_id
    join public.loans l on l.id = m.loan_id
    cross join lateral (select case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end tz) z
   where m.extension_id = p_id;
$$;
revoke all on function public.due_move_card(uuid) from public, anon, authenticated;
grant execute on function public.due_move_card(uuid) to service_role;

-- A person's moves, for their page (admins only): one entry per move, oldest first.
create or replace function public.admin_loan_due_moves(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'loan_id', m.loan_id, 'days', m.days, 'reason', m.reason_code,
             'to', (e.new_due_date at time zone case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end)::date,
             'move_no', (select count(*) from public.loan_extensions x where x.loan_id = m.loan_id and x.source = 'borrower' and x.created_at <= e.created_at),
             'max_moves', (app_private.move_due_rules() ->> 'max_moves')::int,
             'created_at', m.created_at)
           order by m.created_at)
      from public.loan_due_moves m
      join public.loan_extensions e on e.id = m.extension_id
      join public.loans l on l.id = m.loan_id
     where m.user_id = p_user), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_loan_due_moves(uuid) from public, anon;
grant execute on function public.admin_loan_due_moves(uuid) to authenticated;

-- After a move: pg_net to loan-request-telegram-notification (action 'due_moved'), which posts to the same chat as the
-- "Can't pay on time?" cards (kyc_alert_chat_id). Asynchronous; any failure is swallowed, the move never waits on it.
create or replace function private.due_move_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  service_key text;
begin
  begin
    select s.decrypted_secret into project_url from vault.decrypted_secrets s where s.name = 'SUPABASE_PROJECT_URL' limit 1;
    select s.decrypted_secret into service_key from vault.decrypted_secrets s where s.name = 'SUPABASE_SECRET_KEY' limit 1;
    if project_url is null or service_key is null then
      raise warning 'Due date move line skipped: Supabase project URL or secret key missing from vault.';
      return new;
    end if;
    perform net.http_post(
      url := project_url || '/functions/v1/loan-request-telegram-notification',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
      body := jsonb_build_object('action', 'due_moved', 'moveId', new.extension_id),
      timeout_milliseconds := 20000
    );
  exception when others then
    raise warning 'Due date move line skipped: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function private.due_move_notify() from public, anon, authenticated;
drop trigger if exists trg_due_move_notify on public.loan_due_moves;
create trigger trg_due_move_notify
  after insert on public.loan_due_moves
  for each row execute function private.due_move_notify();

-- ── reminder_answer_state: + moves (everything else as in 20261220200000_call_queue.sql) ───────────────────────────
create or replace function public.reminder_answer_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'on', (s.v = 'on' or (s.v = 'test' and coalesce(u.is_test, false))) and u.market is distinct from 'ID',
      'phone', coalesce(nullif(u.reach ->> 'phone', ''),
                        case when regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$'
                             then '+' || regexp_replace(u.whatsapp_number, '\D', '', 'g') end),
      'open', coalesce((select jsonb_agg(jsonb_build_object('loan_id', a.loan_id, 'answer', a.answer, 'days', a.days, 'reason', a.reason, 'created_at', a.created_at)
                                         order by a.created_at)
                          from public.reminder_answers a where a.user_id = u.id and a.handled_at is null and a.answer <> 'will_pay'), '[]'::jsonb))
      || case when s.v = 'test' and coalesce(u.is_test, false) and u.market is distinct from 'ID' then jsonb_build_object('any_day', true) else '{}'::jsonb end
      || case when s.v in ('on', 'test') and app_private.call_number_wrong_at(u.id) is not null then jsonb_build_object('number_wrong', true) else '{}'::jsonb end
      -- "Move my due date" (switch move_due_date): the loans they can move now, by loan id. Absent while off, and for
      -- Indonesia.
      || case when app_private.move_due_date_on(u.id) and u.market is distinct from 'ID'
              then jsonb_build_object('moves', coalesce((select jsonb_object_agg(x.id::text, x.o)
                                                           from (select l.id, app_private.due_move_offer(u.id, l.id) o from public.loans l
                                                                  where l.borrower_user_id = u.id and l.loan_status::text = 'Lent'
                                                                    and l.repayment_status::text in ('Unpaid', 'Partial')) x
                                                          where x.o is not null), '{}'::jsonb))
              else '{}'::jsonb end
    from public.users u
    cross join lateral (select coalesce((select lower(btrim(x.value)) from public.telegram_bot_settings x where x.key = 'reminder_answers'), 'off') v) s
   where u.id = auth.uid()), jsonb_build_object('on', false, 'phone', null, 'open', '[]'::jsonb));
$$;

-- ── answer_reminder_from_chat: + can_move (everything else as in 20261220130000_reminder_answers.sql) ─────────────
create or replace function public.answer_reminder_from_chat(p_user uuid, p_answer text, p_source text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan uuid;
  v_due date;
  v_tz text;
begin
  if p_answer is null or p_answer not in ('more_days', 'call', 'will_pay') or p_source is null or p_source not in ('messenger', 'whatsapp') then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if not app_private.reminder_answers_on(p_user) or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('status', 'off');
  end if;
  select x.id, x.due_on, x.tz into v_loan, v_due, v_tz
    from (select l.id, app_private.loan_next_due_on(l.id) due_on, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz
            from public.loans l
           where l.borrower_user_id = p_user and l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')) x
   where x.due_on is not null and x.due_on - (now() at time zone x.tz)::date <= 3
   order by x.due_on
   limit 1;
  if v_loan is null then return jsonb_build_object('status', 'closed'); end if;
  return jsonb_build_object(
    'status', app_private.record_reminder_answer(p_user, v_loan, p_answer, null, null, p_source),
    'loan_id', v_loan,
    'due_on', v_due,
    'late_days', greatest((now() at time zone v_tz)::date - v_due, 0))
    -- "Move my due date" (switch move_due_date): the chat sends them to the app to pick the day. Absent while off.
    || case when app_private.move_due_date_on(p_user) and app_private.due_move_offer(p_user, v_loan) is not null
            then jsonb_build_object('can_move', true) else '{}'::jsonb end;
end;
$$;

-- ── reminder_answer_notify: no card for a chat "I need more days" they can do themselves (as in 20261220130000) ───
create or replace function private.reminder_answer_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  service_key text;
begin
  if new.answer not in ('more_days', 'call') then return new; end if;
  -- "Move my due date" (switch move_due_date): the chat's reply is the link to move the date themselves. The tap is
  -- kept (so we know they answered) and closed at once: no team card, nothing open on their card, no hand extension on
  -- top of their own move. Only BEFORE the due day: they still reach the call page if they go late and silent. From
  -- the due day on, an answer takes them off the call page, so the team card stays (it is stamped if they move).
  if new.answer = 'more_days' and new.source in ('messenger', 'whatsapp') and app_private.move_due_date_on(new.user_id)
     and coalesce((select (o ->> 'due_on')::date
                          > (now() at time zone case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end)::date
                      from public.loans l, app_private.due_move_offer(new.user_id, new.loan_id) o
                     where l.id = new.loan_id), false) then
    update public.reminder_answers set handled_at = now(), handled_by = 'sent the link to move the date' where id = new.id;
    return new;
  end if;
  begin
    select s.decrypted_secret into project_url from vault.decrypted_secrets s where s.name = 'SUPABASE_PROJECT_URL' limit 1;
    select s.decrypted_secret into service_key from vault.decrypted_secrets s where s.name = 'SUPABASE_SECRET_KEY' limit 1;
    if project_url is null or service_key is null then
      raise warning 'Reminder answer card skipped: Supabase project URL or secret key missing from vault.';
      return new;
    end if;
    perform net.http_post(
      url := project_url || '/functions/v1/loan-request-telegram-notification',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
      body := jsonb_build_object('action', 'reminder_answer', 'answerId', new.id),
      timeout_milliseconds := 20000
    );
  exception when others then
    raise warning 'Reminder answer card skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

-- ── reminder_answer_card: + move_on (everything else as in 20261220130000_reminder_answers.sql) ──────────────────
create or replace function public.reminder_answer_card(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'user_id', a.user_id, 'loan_id', a.loan_id, 'answer', a.answer, 'days', a.days, 'reason', a.reason,
    'source', a.source, 'created_at', a.created_at, 'handled_at', a.handled_at, 'handled_by', a.handled_by,
    'name', app_private.reminder_name(a.user_id),
    'owed', greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0),
    'due_on', app_private.loan_next_due_on(a.loan_id),
    'today', (now() at time zone coalesce(nullif(l.due_timezone, ''), 'Asia/Manila'))::date,
    'awake', u.reach ->> 'awake',
    'phone', coalesce(nullif(u.reach ->> 'phone', ''),
                      case when regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$'
                           then '+' || regexp_replace(u.whatsapp_number, '\D', '', 'g') end),
    'repaid_before', (select count(*) from public.loans p where p.borrower_user_id = a.user_id and p.repayment_status = 'Paid'
                        and p.loan_status = 'Lent' and coalesce(p.is_test, false) = false and p.id <> a.loan_id))
    -- "Move my due date" (switch move_due_date): the card is remembered, so a later move can stamp it. Absent while off.
    || case when app_private.move_due_date_on(a.user_id) then jsonb_build_object('move_on', true) else '{}'::jsonb end
    from public.reminder_answers a
    join public.loans l on l.id = a.loan_id
    join public.users u on u.id = a.user_id
   where a.id = p_id;
$$;

-- ── Rewards: the borrower's own moves are left out (live definitions; only the due date read changes) ─────────────
CREATE OR REPLACE FUNCTION app_private.loan_reward_from_at(p_loan loans)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with z as (
    select case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end as zone,
      coalesce(p_loan.funded_at, p_loan.created_at) as funded,
      -- "Move my due date": the due date before the borrower's own moves (team extensions stay in it).
      app_private.loan_day_end((app_private.loan_reward_due_date(p_loan) at time zone 'UTC')::date, p_loan.due_timezone) as final_due
  ),
  h as (
    select z.*, z.funded + (z.final_due - z.funded) / 2 as halfway from z
  )
  select greatest(((h.halfway at time zone h.zone)::date)::timestamp at time zone h.zone, h.funded + interval '48 hours') from h;
$function$;

CREATE OR REPLACE FUNCTION app_private.loan_counts_for_affiliate(p_loan loans)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app_private.loan_counts_for_rewards(p_loan)
    and (
      p_loan.due_date is null
      or coalesce(p_loan.repaid_at, p_loan.updated_at)
         -- "Move my due date": the due date before the borrower's own moves (team extensions stay in it).
         >= app_private.loan_day_end((app_private.loan_reward_due_date(p_loan) at time zone 'UTC')::date, p_loan.due_timezone) - interval '15 days'
    );
$function$;

-- The tiers' "last four days" full step (20261215100000_last_four_days_auto_raise.sql): app_private.loan_full_from_at
-- feeds the growth step's 'full' vs 'early' and my_limit_growth.full_from there. That file is in the repo but not on
-- live (2026-12-20: no loan_full_from_at, no loan_on_last4; live my_limit_growth.full_from comes from
-- early_rule_counts_from / loan_reward_from_at, already the reward date). So: re-created only where it exists, with
-- the same body except the due date read, which leaves the borrower's own moves out (as loan_reward_from_at). If
-- 20261215100000 is applied (or run again) after this file, it puts the moved-date reading back: run this file again
-- after it.
do $do$
begin
  if to_regprocedure('app_private.loan_full_from_at(public.loans)') is not null then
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
end $do$;

reset lock_timeout;
