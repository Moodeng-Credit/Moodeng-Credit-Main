-- Apply 20261220210000_move_due_date.sql first (this file builds on its check and re-creates three of its functions).
do $$
begin
  if to_regprocedure('app_private.due_move_check(uuid, uuid)') is null
     or to_regprocedure('app_private.move_due_date_rule(text, integer, integer)') is null
     or to_regclass('public.loan_due_moves') is null then
    raise exception 'Apply 20261220210000 first';
  end if;
end $$;

-- The three live functions this file replaces must be the ones it was written against (their definitions in
-- 20261220210000_move_due_date.sql, the latest file that creates each, checked over every branch 2026-12-21), or this
-- file's own versions (a second run). Anything else means live carries a change this file would overwrite: it stops,
-- nothing is changed. md5 of pg_proc.prosrc.
do $$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ' order by x.fn) into v_bad
    from (values
      ('public.reminder_answer_state()',              '052463620383597c4716028d5557b245', 'f4e3266e3a468a694a57436f427a9423'),
      ('app_private.keep_borrower_extensions()',      'b28d1db6911869151e8d2bdac37127d7', '2bf3c687c8b4a93cc28b4e509a6d1e63'),
      ('public.admin_loan_due_moves(uuid)',           'e61fb76dc6917a0e15c7ae4fbfc9c5ea', '312dc0dac222afd19c0956dacd16e915')
    ) as x (fn, was, ours)
   where coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(x.fn)), '-') not in (x.was, x.ours);
  if v_bad is not null then
    raise exception 'Live differs from what 20261221220000 was written against: %. Diff it first.', v_bad;
  end if;
end $$;

-- Apply safety: as 20261220210000. The check constraint and the new table's foreign keys take ACCESS EXCLUSIVE on
-- public.loan_extensions (~20 rows) and SHARE ROW EXCLUSIVE on loans / users / loan_extensions. A lock not granted in
-- 3 s stops the file (nothing changes; run it again). Reset at the end.
set lock_timeout = '3s';

-- "Paid extension" (George 2026-12-21): more time for a fee, a penalty-priced choice beside the free short move. Two
-- kinds, always whole dollars: a paid WEEK or the paid MONTH. For borrowers in the app ("Can't pay on time?" sheet) and
-- for the team in admin. The server decides everything: the app sends the loan, the kind, the due day it showed, the
-- fee it showed and a reason. Nothing here assumes free moves exist (they may be switched off and the week replace them).
--
-- Switch and numbers (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   paid_extension                 off | test | on   test = users.is_test only. Borrowers only: the team's actions work
--                                                    whatever the switch says.
--   paid_extension_week_days       default 7   (at most 30)    days a paid week adds
--   paid_extension_week_fee_pct    default 5   (at most 50)    fee = greatest(min fee, round(loan_amount * pct / 100))
--   paid_extension_week_min_fee    default 1   (at most 100)   dollars
--   paid_extension_week_max        default 3   (at most 10)    paid weeks per loan
--   paid_extension_month_days      default 30  (at most 60)
--   paid_extension_month_fee_pct   default 15  (at most 50)
--   paid_extension_month_min_fee   default 3   (at most 100)
--   paid_extension_month_max       default 1   (at most 3)
--   paid_extension_max_total_days  default 30  (at most 60)    a borrower's choice never puts the due day more than
--                                                              this many days past the loan's FIRST due day
-- A MISSING number = its default; present but empty, not a whole number, 0 or below = refused ('off'); above its ceiling
-- = the ceiling (app_private.move_due_date_rule, as the move's numbers). Fees are whole dollars (round() on numeric
-- rounds half away from zero: 2.5 -> 3, 1.25 -> 1); expected week / month: $10 1/3, $20 1/3, $25 1/4, $30 2/5,
-- $40 2/6, $50 3/8, $60 3/9, $100 5/15.
--
-- A borrower may buy one when ALL hold (app_private.paid_extension_check; else the status in brackets):
--   every "closed" and "late" rule of app_private.due_move_check, and inside its open window (move_due_date_open_days):
--   that is, due_move_check says 'ok' or 'used_up' (used_up is decided after closed, late and too_early). The free
--   move's own limits (moves, days) do not matter, nor does the move_due_date switch. A move number setting that is
--   unusable makes due_move_check say 'off', which refuses this too (fail closed)          [off|closed|late|too_early]
--   loans.loan_amount is above 0                                                                              [closed]
--   weeks OR the month, never both: a week while no month was bought and weeks < week_max; the month while no week
--   and no month was bought (month_max); the team's paid rows count too;
--   and (new due day - first due day) <= max_total_days, counting every earlier extension of any kind. First due day =
--   the earliest loan_extensions.previous_due_date of the loan, else its due date, on the reminders' calendar (as the
--   move). Why: the credit line (vault) keeps the ORIGINAL due date on chain, and its write-off point is 30 days after
--   it. So a loan already moved by any day cannot buy the month, and a week that would pass 30 is not offered.
--   Neither kind left                                                                                        [used_up]
-- The check runs again inside the write, under the loan's row lock: two taps at once end with exactly one applied.
--
-- The write (app_private.paid_extension_write, one transaction, under the row lock the caller took):
--   one loan_extensions row, source 'borrower_paid' (the app) or 'team_paid' (admin_extend_loan_paid). Its days count
--   in the move's "all days added" total but not as a move;
--   loans.due_date + N whole days on the loan's clock (as a move), loans.total_repayment_amount + fee,
--   loans.due_moved_days + N (rewards, the "2nd half" and auto-pay timing still read the old date; "late" and "on
--   time" read the new one, as for a move);
--   one loan_paid_extensions row (team only, with its kind); open "I need more days" requests on the loan are closed.
--   The app sends the due day AND the fee it showed: when either no longer matches, nothing changes and the answer is
--   'already' (their own paid extension: a second tap) or 'changed', with the values as they are now.
-- The credit line (vault) keeps its total and due date on chain: nothing on chain is called. After a paid extension
-- the database owes the fee on top of what the vault owes (auto-pay pays the vault part only; the borrower pays the
-- rest with Repay, which goes to the lending wallet when the amount is more than the vault still owes).
--
-- Pieces:
--   loan_extensions_source_check          + 'borrower_paid', 'team_paid'
--   app_private.keep_borrower_extensions  re-created: the app cannot write any row that is not 'team' (from 20261220210000)
--   loan_paid_extensions (table)          a paid extension: kind, days, fee, totals, who. Team only (RLS on, no policy)
--   app_private.paid_extension_on(uuid)   the switch for one person
--   app_private.paid_extension_rules()    {week: {days, fee_pct, min_fee, max}, month: {…}, max_total} or null
--   app_private.paid_extension_fee(numeric, int, int)  greatest(min, round(amount * pct / 100)): whole dollars
--   app_private.paid_extension_check(uuid, uuid)  {status: ok|off|closed|late|too_early|used_up, offer…}; null = not theirs
--   app_private.paid_extension_offer(uuid, uuid)  {loan_id, due_on, week: {days, fee, new_due_on, owed_after} | null, month}
--   app_private.paid_extension_write(...) the write, shared by the two callers below
--   extend_my_loan_paid(uuid, text, date, numeric, text)  the app's: {status, due_on, days, fee, owed}
--   admin_extend_loan_paid(uuid, text, numeric, text)     admins: the same write, allowed when late and past the cap,
--                                                         fee = given (as typed) or the rule
--   admin_paid_extension_quote(uuid)                      admins: what "Paid week" / "Paid month" would do now
--   paid_extension_card(uuid)             service role: the team line's facts
--   private.paid_extension_notify (trg)   the team line through loan-request-telegram-notification ('paid_extended')
--   reminder_answer_state()               + paid: {loan_id: offer} while the switch is on for them (not Indonesia)
--   admin_loan_due_moves(uuid)            + the person's paid extensions (paid: true, kind, fee, by_team)
--
-- Re-created here, each copied from its current definition with only the changes listed above:
--   reminder_answer_state, keep_borrower_extensions, admin_loan_due_moves   from 20261220210000_move_due_date.sql
-- Running 20261220210000 again later puts them back without the paid parts: run this file again after it.
-- File number: 20261221220000 (asked for as 20261221140000, which live already uses for another feature).
-- With the switch off or missing every re-created function returns exactly what it returned before (admin_loan_due_moves
-- too while no paid extension exists), and the move behaves exactly as before.
--
-- Safe to run twice. ROLLBACK (then re-run the three definitions above from 20261220210000):
--   drop trigger if exists trg_paid_extension_notify on public.loan_paid_extensions;
--   drop function if exists public.extend_my_loan_paid(uuid, text, date, numeric, text),
--     public.admin_extend_loan_paid(uuid, text, numeric, text), public.admin_paid_extension_quote(uuid),
--     public.paid_extension_card(uuid), private.paid_extension_notify(),
--     app_private.paid_extension_write(public.loans, uuid, text, int, numeric, numeric, boolean, text, text),
--     app_private.paid_extension_offer(uuid, uuid), app_private.paid_extension_check(uuid, uuid),
--     app_private.paid_extension_fee(numeric, int, int), app_private.paid_extension_rules(), app_private.paid_extension_on(uuid);
--   drop table if exists public.loan_paid_extensions;
--   (only once no row uses them) alter table public.loan_extensions drop constraint loan_extensions_source_check,
--     add constraint loan_extensions_source_check check (source in ('team', 'borrower'));

-- ── Who extended ────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'loan_extensions_source_check'
                    and conrelid = 'public.loan_extensions'::regclass
                    and pg_get_constraintdef(oid) like '%borrower_paid%') then
    alter table public.loan_extensions drop constraint if exists loan_extensions_source_check;
    alter table public.loan_extensions add constraint loan_extensions_source_check
      check (source in ('team', 'borrower', 'borrower_paid', 'team_paid'));
  end if;
end $$;

-- A borrower's move and every paid extension are written by the server only: from the app (an admin's own session
-- included) a row that is not 'team' cannot be added, changed or deleted, and a team row cannot become one. Team rows
-- as before. (20261220210000's body, with 'borrower' widened to "not 'team'".)
create or replace function app_private.keep_borrower_extensions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.source is distinct from 'team')
          or (tg_op = 'UPDATE' and (old.source is distinct from 'team' or new.source is distinct from old.source))
          or (tg_op = 'DELETE' and old.source is distinct from 'team')) then
    raise exception 'a borrower''s own move or a paid extension is written by the server only' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function app_private.keep_borrower_extensions() from public, anon, authenticated;

create table if not exists public.loan_paid_extensions (
  extension_id uuid primary key references public.loan_extensions (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  kind text not null check (kind in ('week', 'month')),
  days int not null check (days between 1 and 60),
  fee numeric(12, 2) not null check (fee >= 0),
  -- The percent rule used; null when the team typed its own fee.
  fee_pct numeric(6, 2),
  total_before numeric not null,
  total_after numeric not null,
  by_team boolean not null default false,
  -- The borrower's reason (the sheet's chips); null for the team (its reason is loan_extensions.reason).
  reason_code text check (reason_code in ('pay_late', 'emergency', 'lost_job', 'other')),
  created_at timestamptz not null default now()
);
create index if not exists loan_paid_extensions_loan on public.loan_paid_extensions (loan_id);
create index if not exists loan_paid_extensions_user on public.loan_paid_extensions (user_id);
alter table public.loan_paid_extensions enable row level security;
revoke all on table public.loan_paid_extensions from public, anon, authenticated;

-- ── The switch and its numbers ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.paid_extension_on(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'paid_extension'), 'off')
           when 'on' then true
           when 'test' then coalesce((select u.is_test from public.users u where u.id = p_user), false)
           else false
         end;
$$;
revoke all on function app_private.paid_extension_on(uuid) from public, anon, authenticated;

create or replace function app_private.paid_extension_rules()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when num_nulls(r.wd, r.wp, r.wm, r.wx, r.md, r.mp, r.mm, r.mx, r.total) > 0 then null
              else jsonb_build_object(
                'week', jsonb_build_object('days', r.wd, 'fee_pct', r.wp, 'min_fee', r.wm, 'max', r.wx),
                'month', jsonb_build_object('days', r.md, 'fee_pct', r.mp, 'min_fee', r.mm, 'max', r.mx),
                'max_total', r.total) end
    from (select app_private.move_due_date_rule('paid_extension_week_days', 7, 30) wd,
                 app_private.move_due_date_rule('paid_extension_week_fee_pct', 5, 50) wp,
                 app_private.move_due_date_rule('paid_extension_week_min_fee', 1, 100) wm,
                 app_private.move_due_date_rule('paid_extension_week_max', 3, 10) wx,
                 app_private.move_due_date_rule('paid_extension_month_days', 30, 60) md,
                 app_private.move_due_date_rule('paid_extension_month_fee_pct', 15, 50) mp,
                 app_private.move_due_date_rule('paid_extension_month_min_fee', 3, 100) mm,
                 app_private.move_due_date_rule('paid_extension_month_max', 1, 3) mx,
                 app_private.move_due_date_rule('paid_extension_max_total_days', 30, 60) total) r;
$$;
revoke all on function app_private.paid_extension_rules() from public, anon, authenticated;

-- Whole dollars: greatest(min fee, round(amount * pct / 100)). Mirrored in src/lib/reminderAnswers.ts (paidFee).
create or replace function app_private.paid_extension_fee(p_amount numeric, p_pct int, p_min int)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select greatest(p_min::numeric, round(coalesce(p_amount, 0) * p_pct / 100));
$$;
revoke all on function app_private.paid_extension_fee(numeric, int, int) from public, anon, authenticated;

-- ── Can they buy one now ────────────────────────────────────────────────────────────────────────────────────────────
-- Null = not their loan. Else {status} or {status: 'ok', loan_id, due_on, week: {days, fee, new_due_on, owed_after} |
-- null, month: … | null} (at least one of the two). Does not read the switch: callers check paid_extension_on first.
create or replace function app_private.paid_extension_check(p_user uuid, p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_move jsonb := app_private.due_move_check(p_user, p_loan);
  v_rules jsonb := app_private.paid_extension_rules();
  v_tz text;
  v_due date;
  v_first date;
  v_weeks int;
  v_months int;
  v_owed numeric;
  v_out jsonb := '{}'::jsonb;
  k text;
  r jsonb;
  v_fee numeric;
  v_ok boolean;
begin
  if v_move is null then return null; end if;
  if v_rules is null then return jsonb_build_object('status', 'off'); end if;
  -- The move's closed / late / too_early (and 'off' when its own numbers are unusable). used_up is the free move's
  -- limits only: it is decided after the others, so here it means "allowed".
  if v_move ->> 'status' not in ('ok', 'used_up') then return jsonb_build_object('status', v_move ->> 'status'); end if;
  select * into l from public.loans x where x.id = p_loan and x.borrower_user_id = p_user;
  if coalesce(l.loan_amount, 0) <= 0 then return jsonb_build_object('status', 'closed'); end if;
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  v_due := (l.due_date at time zone v_tz)::date;
  -- The first due day: before any extension of any kind (team, free move, paid).
  v_first := coalesce((select (min(e.previous_due_date) at time zone v_tz)::date from public.loan_extensions e where e.loan_id = l.id), v_due);
  select count(*) filter (where p.kind = 'week')::int, count(*) filter (where p.kind = 'month')::int
    into v_weeks, v_months
    from public.loan_paid_extensions p where p.loan_id = l.id;
  -- What the Repay screen asks now (an attached fee discount off), as the move's owed.
  v_owed := greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0)
                     - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0), 0);
  foreach k in array array['week', 'month'] loop
    r := v_rules -> k;
    -- Weeks or the month, never both; and never past max_total days from the first due day.
    v_ok := case when k = 'week' then v_months = 0 and v_weeks < (r ->> 'max')::int
                 else v_weeks = 0 and v_months < (r ->> 'max')::int end
            and (v_due + (r ->> 'days')::int) - v_first <= (v_rules ->> 'max_total')::int;
    if v_ok then
      v_fee := app_private.paid_extension_fee(l.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int);
      v_out := v_out || jsonb_build_object(k, jsonb_build_object('days', (r ->> 'days')::int, 'fee', v_fee,
                 'new_due_on', v_due + (r ->> 'days')::int, 'owed_after', round(v_owed + v_fee, 2)));
    else
      v_out := v_out || jsonb_build_object(k, null);
    end if;
  end loop;
  if v_out -> 'week' = 'null'::jsonb and v_out -> 'month' = 'null'::jsonb then return jsonb_build_object('status', 'used_up'); end if;
  return jsonb_build_object('status', 'ok', 'loan_id', l.id, 'due_on', v_due) || v_out;
end;
$$;
revoke all on function app_private.paid_extension_check(uuid, uuid) from public, anon, authenticated;

create or replace function app_private.paid_extension_offer(p_user uuid, p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when c ->> 'status' = 'ok' then c - 'status' end from (select app_private.paid_extension_check(p_user, p_loan) c) x;
$$;
revoke all on function app_private.paid_extension_offer(uuid, uuid) from public, anon, authenticated;

-- ── The write (callers lock the loan row first) ─────────────────────────────────────────────────────────────────────
create or replace function app_private.paid_extension_write(
  p_loan public.loans, p_actor uuid, p_kind text, p_days int, p_fee numeric, p_pct numeric, p_by_team boolean, p_reason_code text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text := case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end;
  -- Whole days on the loan's clock: the new due day is exactly p_days after the old one in its zone.
  v_new timestamptz := ((p_loan.due_date at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz;
  v_before numeric := coalesce(p_loan.total_repayment_amount, 0);
  v_after numeric := coalesce(p_loan.total_repayment_amount, 0) + p_fee;
  v_ext uuid;
begin
  insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, source)
  values (p_loan.id, p_actor, p_loan.due_date, v_new, p_days, nullif(btrim(coalesce(p_reason, '')), ''),
          case when p_by_team then 'team_paid' else 'borrower_paid' end)
  returning id into v_ext;
  update public.loans
     set due_date = v_new, total_repayment_amount = v_after, due_moved_days = due_moved_days + p_days
   where id = p_loan.id;
  -- After the loans update: the team line (its trigger) reads the new total.
  insert into public.loan_paid_extensions (extension_id, loan_id, user_id, kind, days, fee, fee_pct, total_before, total_after, by_team, reason_code)
  values (v_ext, p_loan.id, p_loan.borrower_user_id, p_kind, p_days, p_fee, p_pct, v_before, v_after, p_by_team, p_reason_code);
  -- Their open "I need more days" request on this loan is answered: the date moved (its team card is stamped by the
  -- team line, paid_extension_card.closed_answers).
  update public.reminder_answers
     set handled_at = now(), handled_by = 'the due date was extended (paid)'
   where loan_id = p_loan.id and answer = 'more_days' and handled_at is null;
  return jsonb_build_object('extension_id', v_ext, 'new_due_date', v_new, 'due_on', (v_new at time zone v_tz)::date,
                            'total_before', v_before, 'total_after', v_after);
end;
$$;
revoke all on function app_private.paid_extension_write(public.loans, uuid, text, int, numeric, numeric, boolean, text, text) from public, anon, authenticated;

-- ── The borrower's ──────────────────────────────────────────────────────────────────────────────────────────────────
-- {status, ...}:
--   extended   {due_on, days, fee, owed}; owed = what they pay now (the fee included)
--   already    the due day is no longer the one the app showed and the last change was their own paid extension (a
--              second tap): nothing new, {due_on, fee: that extension's fee, owed}
--   changed    the due day changed otherwise, or this kind's fee is no longer the one shown: nothing changes, {due_on,
--              and the offer as it is now when there is one: week, month}
--   used_up    this kind is not offered now (weeks or the month, the 30 days from the first due day)
--   off | closed | late | too_early   as in paid_extension_check
-- The whole check runs here again, under the loan's row lock. Raises 42501 signed out or on someone else's loan (no row
-- is locked then), 22023 on a bad kind, day, fee or reason.
drop function if exists public.extend_my_loan_paid(uuid, date, numeric, text);
create or replace function public.extend_my_loan_paid(p_loan uuid, p_kind text, p_seen_due date, p_seen_fee numeric, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_tz text;
  v_due_now date;
  v_check jsonb;
  v_pick jsonb;
  v_rules jsonb;
  v_w jsonb;
  v_owed numeric;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('week', 'month') or p_seen_due is null or p_seen_fee is null or p_seen_fee < 0
     or p_reason is null or p_reason not in ('pay_late', 'emergency', 'lost_job', 'other') then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  -- One at a time per loan (moves too): a second call waits here and then sees the first one's date.
  select * into v_loan from public.loans l where l.id = p_loan and l.borrower_user_id = v_uid for update;
  if not found then raise exception 'not your loan' using errcode = '42501'; end if;
  if not app_private.paid_extension_on(v_uid) then return jsonb_build_object('status', 'off'); end if;
  v_tz := case when app_private.is_usable_timezone(v_loan.due_timezone) then v_loan.due_timezone else 'Asia/Manila' end;
  v_due_now := (v_loan.due_date at time zone v_tz)::date;
  v_owed := greatest(coalesce(v_loan.total_repayment_amount, 0) - coalesce(v_loan.repaid_amount, 0)
                     - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = p_loan and d.state = 'attached'), 0), 0);
  if v_due_now <> p_seen_due then
    if exists (select 1 from (select e.source, e.new_due_date from public.loan_extensions e
                               where e.loan_id = p_loan order by e.created_at desc, e.id desc limit 1) last
                where last.source = 'borrower_paid' and last.new_due_date = v_loan.due_date) then
      return jsonb_build_object('status', 'already', 'due_on', v_due_now, 'owed', round(v_owed, 2),
        'fee', (select p.fee from public.loan_paid_extensions p where p.loan_id = p_loan order by p.created_at desc limit 1));
    end if;
    return jsonb_build_object('status', 'changed', 'due_on', v_due_now)
           || coalesce(app_private.paid_extension_offer(v_uid, p_loan) - 'loan_id' - 'due_on', '{}'::jsonb);
  end if;
  v_check := app_private.paid_extension_check(v_uid, p_loan);
  if v_check ->> 'status' is distinct from 'ok' then return jsonb_build_object('status', coalesce(v_check ->> 'status', 'closed')); end if;
  v_pick := v_check -> p_kind;
  if v_pick is null or v_pick = 'null'::jsonb then return jsonb_build_object('status', 'used_up'); end if;
  if round(p_seen_fee, 2) <> (v_pick ->> 'fee')::numeric then
    return jsonb_build_object('status', 'changed', 'due_on', v_due_now) || (v_check - 'status' - 'loan_id' - 'due_on');
  end if;
  v_rules := app_private.paid_extension_rules();
  v_w := app_private.paid_extension_write(v_loan, v_uid, p_kind, (v_pick ->> 'days')::int, (v_pick ->> 'fee')::numeric,
                                          (v_rules -> p_kind ->> 'fee_pct')::numeric, false, p_reason, null);
  return jsonb_build_object('status', 'extended', 'due_on', v_w -> 'due_on', 'days', (v_pick ->> 'days')::int,
    'fee', (v_pick ->> 'fee')::numeric, 'owed', (v_pick ->> 'owed_after')::numeric);
end;
$$;
revoke all on function public.extend_my_loan_paid(uuid, text, date, numeric, text) from public, anon;
grant execute on function public.extend_my_loan_paid(uuid, text, date, numeric, text) to authenticated;

-- ── The team's ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- What "Paid week" / "Paid month" would do now: {loan_id, due_on, first_due_on, max_total, total_before, week: {days,
-- fee_pct, min_fee, fee, new_due_on, total_after, past_days}, month: …}. past_days = new due day - first due day: the
-- form warns above max_total. The numbers come from the settings (their defaults when missing) whatever the switch says
-- and whatever the borrower's limits. Admins only.
create or replace function public.admin_paid_extension_quote(p_loan_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_rules jsonb := app_private.paid_extension_rules();
  v_tz text;
  v_due date;
  v_first date;
  v_out jsonb;
  k text;
  r jsonb;
  v_fee numeric;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if v_rules is null then raise exception 'a paid_extension_* setting is not a whole number above 0' using errcode = '22023'; end if;
  select * into l from public.loans x where x.id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = '22023'; end if;
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  v_due := (l.due_date at time zone v_tz)::date;
  v_first := coalesce((select (min(e.previous_due_date) at time zone v_tz)::date from public.loan_extensions e where e.loan_id = l.id), v_due);
  v_out := jsonb_build_object('loan_id', l.id, 'due_on', v_due, 'first_due_on', v_first, 'max_total', (v_rules ->> 'max_total')::int,
                              'total_before', coalesce(l.total_repayment_amount, 0));
  foreach k in array array['week', 'month'] loop
    r := v_rules -> k;
    v_fee := app_private.paid_extension_fee(l.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int);
    v_out := v_out || jsonb_build_object(k, jsonb_build_object('days', (r ->> 'days')::int, 'fee_pct', (r ->> 'fee_pct')::int,
               'min_fee', (r ->> 'min_fee')::int, 'fee', v_fee, 'new_due_on', v_due + (r ->> 'days')::int,
               'total_after', coalesce(l.total_repayment_amount, 0) + v_fee, 'past_days', v_due + (r ->> 'days')::int - v_first));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.admin_paid_extension_quote(uuid) from public, anon;
grant execute on function public.admin_paid_extension_quote(uuid) to authenticated;

-- The team's paid week or month (admins only): the same write with source 'team_paid'. Allowed when late too, past the
-- borrower's cap and limits (the team decides; the form warns); the loan must be Lent, not Paid, with a due date (as
-- admin_extend_loan). Fee = p_fee as typed (0..loan_amount, cents allowed) or the rule. Its row counts toward the
-- borrower's limits. Returns admin_extend_loan's fields + {kind, fee, total_before, total_after}.
drop function if exists public.admin_extend_loan_paid(uuid, numeric, text);
create or replace function public.admin_extend_loan_paid(p_loan_id uuid, p_kind text, p_fee numeric default null, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans%rowtype;
  v_rules jsonb := app_private.paid_extension_rules();
  r jsonb;
  v_fee numeric;
  v_days int;
  v_w jsonb;
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('week', 'month') then raise exception 'kind must be week or month' using errcode = '22023'; end if;
  if v_rules is null then raise exception 'a paid_extension_* setting is not a whole number above 0' using errcode = '22023'; end if;
  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then raise exception 'loan not found'; end if;
  if v_loan.loan_status::text is distinct from 'Lent' then raise exception 'only funded (Lent) loans can be extended'; end if;
  if v_loan.repayment_status::text = 'Paid' then raise exception 'this loan is already fully repaid'; end if;
  if v_loan.due_date is null then raise exception 'this loan has no due date to extend'; end if;
  if p_fee is not null and (p_fee < 0 or p_fee > coalesce(v_loan.loan_amount, 0)) then
    raise exception 'the fee must be between 0 and the amount borrowed' using errcode = '22023';
  end if;
  r := v_rules -> p_kind;
  v_fee := coalesce(round(p_fee, 2), app_private.paid_extension_fee(v_loan.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int));
  v_days := (r ->> 'days')::int;
  v_w := app_private.paid_extension_write(v_loan, auth.uid(), p_kind, v_days, v_fee,
                                          case when p_fee is null then (r ->> 'fee_pct')::numeric end, true, null, p_reason);
  return jsonb_build_object(
    'extension_id', v_w -> 'extension_id', 'loan_id', v_loan.id, 'tracking_id', v_loan.tracking_id,
    'borrower_user_id', v_loan.borrower_user_id, 'lender_user_id', v_loan.lender_user_id,
    'previous_due_date', v_loan.due_date, 'new_due_date', v_w -> 'new_due_date', 'days_extended', v_days,
    'kind', p_kind, 'fee', v_fee, 'total_before', v_w -> 'total_before', 'total_after', v_w -> 'total_after');
end;
$$;
revoke all on function public.admin_extend_loan_paid(uuid, text, numeric, text) from public, anon;
grant execute on function public.admin_extend_loan_paid(uuid, text, numeric, text) to authenticated;

-- ── The team hears it (one line) ────────────────────────────────────────────────────────────────────────────────────
-- The facts for _shared/paidExtension.ts. from / to: the days the reminders named and now name.
create or replace function public.paid_extension_card(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.extension_id, 'user_id', p.user_id, 'loan_id', p.loan_id,
    'name', app_private.reminder_name(p.user_id),
    'from', (e.previous_due_date at time zone z.tz)::date,
    'to', (e.new_due_date at time zone z.tz)::date,
    'kind', p.kind, 'days', p.days, 'fee', p.fee, 'total_after', p.total_after,
    'owed', greatest(p.total_after - coalesce(l.repaid_amount, 0), 0),
    'by_team', p.by_team, 'reason', p.reason_code,
    'credit_line', l.vault_address is not null,
    'closed_answers', coalesce((select jsonb_agg(a.id order by a.created_at) from public.reminder_answers a
                                 where a.loan_id = p.loan_id and a.answer = 'more_days'
                                   and a.handled_by = 'the due date was extended (paid)' and a.handled_at = e.created_at), '[]'::jsonb))
    from public.loan_paid_extensions p
    join public.loan_extensions e on e.id = p.extension_id
    join public.loans l on l.id = p.loan_id
    cross join lateral (select case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end tz) z
   where p.extension_id = p_id;
$$;
revoke all on function public.paid_extension_card(uuid) from public, anon, authenticated;
grant execute on function public.paid_extension_card(uuid) to service_role;

-- After a paid extension: pg_net to loan-request-telegram-notification (action 'paid_extended'), same chat as the
-- move's line. Asynchronous; any failure is swallowed. A copy of the function older than this file answers 400 (no
-- loanId) and posts nothing.
create or replace function private.paid_extension_notify()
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
      raise warning 'Paid extension line skipped: Supabase project URL or secret key missing from vault.';
      return new;
    end if;
    perform net.http_post(
      url := project_url || '/functions/v1/loan-request-telegram-notification',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
      body := jsonb_build_object('action', 'paid_extended', 'extensionId', new.extension_id),
      timeout_milliseconds := 20000
    );
  exception when others then
    raise warning 'Paid extension line skipped: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function private.paid_extension_notify() from public, anon, authenticated;
drop trigger if exists trg_paid_extension_notify on public.loan_paid_extensions;
create trigger trg_paid_extension_notify
  after insert on public.loan_paid_extensions
  for each row execute function private.paid_extension_notify();

-- ── admin_loan_due_moves: + paid extensions (everything else as in 20261220210000_move_due_date.sql) ───────────────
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
     where m.user_id = p_user), '[]'::jsonb)
    -- "Paid extension": one entry per paid week / month (the borrower's or the team's), after the moves. No move_no.
    || coalesce((
    select jsonb_agg(jsonb_build_object(
             'loan_id', p.loan_id, 'days', p.days, 'reason', p.reason_code, 'paid', true, 'kind', p.kind, 'fee', p.fee, 'by_team', p.by_team,
             'to', (e.new_due_date at time zone case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end)::date,
             'created_at', p.created_at)
           order by p.created_at)
      from public.loan_paid_extensions p
      join public.loan_extensions e on e.id = p.extension_id
      join public.loans l on l.id = p.loan_id
     where p.user_id = p_user), '[]'::jsonb);
end;
$$;

-- ── reminder_answer_state: + paid (everything else as in 20261220210000_move_due_date.sql) ──────────────────────────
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
      -- "Paid extension" (switch paid_extension): the loans they can extend by a paid week or month now. Absent while
      -- off, and for Indonesia.
      || case when app_private.paid_extension_on(u.id) and u.market is distinct from 'ID'
              then jsonb_build_object('paid', coalesce((select jsonb_object_agg(x.id::text, x.o - 'loan_id')
                                                          from (select l.id, app_private.paid_extension_offer(u.id, l.id) o from public.loans l
                                                                 where l.borrower_user_id = u.id and l.loan_status::text = 'Lent'
                                                                   and l.repayment_status::text in ('Unpaid', 'Partial')) x
                                                         where x.o is not null), '{}'::jsonb))
              else '{}'::jsonb end
    from public.users u
    cross join lateral (select coalesce((select lower(btrim(x.value)) from public.telegram_bot_settings x where x.key = 'reminder_answers'), 'off') v) s
   where u.id = auth.uid()), jsonb_build_object('on', false, 'phone', null, 'open', '[]'::jsonb));
$$;

reset lock_timeout;
