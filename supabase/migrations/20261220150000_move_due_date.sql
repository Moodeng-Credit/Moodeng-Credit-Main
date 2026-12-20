-- Apply 20261220140000_call_queue.sql first (this file re-creates reminder_answer_state from it).
do $$
begin
  if to_regprocedure('app_private.call_queue_on()') is null
     or to_regprocedure('app_private.call_number_wrong_at(uuid)') is null
     or to_regprocedure('app_private.loan_past_due_at(public.loans)') is null
     or to_regclass('public.loan_extensions') is null then
    raise exception 'Apply 20261220140000 first';
  end if;
end $$;

-- "Move my due date" (George 2026-12-20, after Skyro Flexi): asked BEFORE the loan is late, a borrower moves their own
-- due date at once, instead of "I need more days" only sending the team a request. One payment loans in the
-- Philippines only; free; the amount to pay does not change. The server decides everything: the app sends the loan,
-- the day and a reason.
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   move_due_date                  off | test | on      test = users.is_test only
--   move_due_date_max_moves        default 2            moves by the borrower per loan (0..10)
--   move_due_date_max_days         default 7            days one move may add (1..30)
--   move_due_date_max_total_days   default 14           days all of their moves may add on one loan (1..60)
-- A number above its range = the default, below it = the lowest.
--
-- A move is allowed when ALL hold (app_private.due_move_offer):
--   their own loan, Lent, Unpaid/Partial, something left to pay, not refunded or settled off the platform, not
--   Indonesia (loan or person), one payment (no repayment_schedule) and no hand-set plan (repayment_plan_note);
--   not late: now is before the end of the due day on the borrower's clock (app_private.loan_past_due_at);
--   their moves on this loan < max_moves, and the days they added < max_total_days;
--   the new day is 1..least(max_days, max_total_days - days already added) after the current due day.
-- The due day is the UTC date of loans.due_date, as loan_past_due_at reads it; a move adds whole days to due_date, so
-- the time of day (and due_timezone) the loan already has stays.
--
-- The write is admin_extend_loan's: one loan_extensions row (now with source = 'borrower') and loans.due_date, under
-- a row lock. The live trigger trg_reset_due_reminders_on_extension then clears the "due soon / due today / overdue"
-- reminders sent for the old date, and Messenger reminders are keyed by (loan, due day, kind), so they go again for
-- the new day. Open "I need more days" requests on that loan are closed (the date moved).
-- The reason goes to loan_due_moves, team only: a person lender can read loan_extensions rows of their loans.
-- The credit line (vault) keeps the due date it was given on chain: nothing on chain is called.
--
-- Pieces:
--   loan_extensions.source (table column)       'team' (every row before this file) | 'borrower'
--   loan_due_moves (table)                      a borrower's move: reason, days. Team only (RLS on, no policy)
--   app_private.move_due_date_on(uuid)          the switch for one person
--   app_private.move_due_date_rule(...)         one number setting
--   app_private.due_move_offer(uuid, uuid)      can they move this loan now: {loan_id, due_on, from, to, left, owed,
--                                               payday} or null
--   move_my_due_date(uuid, date, text)          the app's move: {status, due_on, days, moves_left, owed}
--   due_move_card(uuid)                         service role: the team line's facts
--   private.due_move_notify (trigger)           the team line through loan-request-telegram-notification (pg_net)
--   reminder_answer_state()                     + moves: {loan_id: offer} while the switch is on for them
--   answer_reminder_from_chat()                 + can_move: true when the chat's loan can be moved
--   my_extension_warning()                      a team "one-time warning" card stops once the borrower moved the date
--
-- Re-created here, each copied from its current definition with only the changes listed above:
--   reminder_answer_state       from 20261220140000_call_queue.sql
--   answer_reminder_from_chat   from 20261220130000_reminder_answers.sql
--   my_extension_warning        from 20261130190000_loan_extension_warning_card.sql
-- Running one of those files again later puts the old definition back: run this one again after it.
-- With the switch off or missing every re-created function returns exactly what it returned before.
--
-- Safe to run twice. ROLLBACK (then re-run the three definitions above from their files):
--   drop trigger if exists trg_due_move_notify on public.loan_due_moves;
--   drop function if exists public.move_my_due_date(uuid, date, text), public.due_move_card(uuid),
--     private.due_move_notify(), app_private.due_move_offer(uuid, uuid), app_private.move_due_date_rule(text, int, int, int),
--     app_private.move_due_date_on(uuid);
--   drop table if exists public.loan_due_moves;
--   alter table public.loan_extensions drop column if exists source;

-- ── What moved ──────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.loan_extensions add column if not exists source text not null default 'team';
do $$
begin
  alter table public.loan_extensions add constraint loan_extensions_source_check check (source in ('team', 'borrower'));
exception when duplicate_object then null;
end $$;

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

create or replace function app_private.move_due_date_rule(p_key text, p_default int, p_min int, p_max int)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.rule_int((select s.value from public.telegram_bot_settings s where s.key = p_key), p_default, p_min, p_max);
$$;
revoke all on function app_private.move_due_date_rule(text, int, int, int) from public, anon, authenticated;

-- ── Can they move it now ────────────────────────────────────────────────────────────────────────────────────────────
-- Null = no (any rule above fails). Does not read the switch: callers check app_private.move_due_date_on first.
-- payday = the first day in from..to that is one of their paydays (app_private.payday_days; 31 = the month's last day).
create or replace function app_private.due_move_offer(p_user uuid, p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with l as (
    select l.id, (l.due_date at time zone 'UTC')::date due_on,
           greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0)
                    - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0), 0) owed
      from public.loans l
      join public.users u on u.id = l.borrower_user_id
     where l.id = p_loan and l.borrower_user_id = p_user
       and l.loan_status::text = 'Lent' and l.repayment_status::text in ('Unpaid', 'Partial')
       and coalesce(l.total_repayment_amount, 0) > coalesce(l.repaid_amount, 0)
       and l.due_date is not null and l.refunded_at is null and l.offplatform_settled_at is null
       and l.market is distinct from 'ID' and u.market is distinct from 'ID'
       and (l.repayment_schedule is null or jsonb_typeof(l.repayment_schedule) <> 'array' or jsonb_array_length(l.repayment_schedule) = 0)
       and nullif(btrim(coalesce(l.repayment_plan_note, '')), '') is null
       and now() < app_private.loan_past_due_at(l)
  ),
  used as (
    select count(*)::int n, coalesce(sum(e.days_extended), 0)::int days
      from public.loan_extensions e where e.loan_id = p_loan and e.source = 'borrower'
  ),
  r as (
    select app_private.move_due_date_rule('move_due_date_max_moves', 2, 0, 10) max_moves,
           app_private.move_due_date_rule('move_due_date_max_days', 7, 1, 30) max_days,
           app_private.move_due_date_rule('move_due_date_max_total_days', 14, 1, 60) max_total
  ),
  o as (
    select l.id, l.due_on, l.owed, r.max_moves - used.n moves_left, least(r.max_days, r.max_total - used.days) span
      from l, used, r
  )
  select jsonb_build_object(
           'loan_id', o.id, 'due_on', o.due_on, 'from', o.due_on + 1, 'to', o.due_on + o.span, 'left', o.moves_left,
           'owed', round(o.owed, 2),
           'payday', (select min(g.d)::date
                        from generate_series(o.due_on + 1, o.due_on + o.span, interval '1 day') g(d)
                       where exists (select 1 from unnest(app_private.payday_days(p_user)) p
                                      where least(p, extract(day from date_trunc('month', g.d) + interval '1 month - 1 day')::int)
                                            = extract(day from g.d)::int)))
    from o
   where o.moves_left > 0 and o.span >= 1;
$$;
revoke all on function app_private.due_move_offer(uuid, uuid) from public, anon, authenticated;

-- ── The move ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- {status, ...}:
--   moved    {due_on, days, moves_left, owed}
--   already  the same day was just picked (a second tap, or two at once): nothing new, {due_on, moves_left}
--   off      the switch is off for them
--   late     the due day is over (from here on only "I need more days" / "Call me")
--   used_up  no moves or days left on this loan
--   too_far  the day is outside {from, to}
--   closed   anything else (paid, two payments, a hand-set plan, refunded, Indonesia)
-- Raises 42501 signed out or on someone else's loan, 22023 on a bad day or reason.
create or replace function public.move_my_due_date(p_loan uuid, p_new_due date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_offer jsonb;
  v_days int;
  v_new timestamptz;
  v_ext uuid;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_new_due is null or p_reason is null or p_reason not in ('pay_late', 'emergency', 'lost_job', 'other') then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  -- One move at a time per loan: a second call waits here and then sees the first one's date.
  select * into v_loan from public.loans l where l.id = p_loan for update;
  if not found or v_loan.borrower_user_id is distinct from v_uid then
    raise exception 'not your loan' using errcode = '42501';
  end if;
  if not app_private.move_due_date_on(v_uid) then return jsonb_build_object('status', 'off'); end if;
  if (v_loan.due_date at time zone 'UTC')::date = p_new_due
     and exists (select 1 from public.loan_extensions e
                  where e.loan_id = p_loan and e.source = 'borrower' and e.created_at > now() - interval '10 minutes'
                    and (e.new_due_date at time zone 'UTC')::date = p_new_due) then
    return jsonb_build_object('status', 'already', 'due_on', p_new_due,
      'moves_left', coalesce((app_private.due_move_offer(v_uid, p_loan) ->> 'left')::int, 0));
  end if;
  v_offer := app_private.due_move_offer(v_uid, p_loan);
  if v_offer is null then
    -- Why not: the loan itself (closed), the day (late), or else this loan's moves or days are used up.
    return jsonb_build_object('status',
      case when v_loan.loan_status::text <> 'Lent' or v_loan.repayment_status::text not in ('Unpaid', 'Partial')
                or coalesce(v_loan.total_repayment_amount, 0) <= coalesce(v_loan.repaid_amount, 0)
                or v_loan.due_date is null or v_loan.refunded_at is not null or v_loan.offplatform_settled_at is not null
                or v_loan.market is not distinct from 'ID'
                or exists (select 1 from public.users u where u.id = v_uid and u.market is not distinct from 'ID')
                or not (v_loan.repayment_schedule is null or jsonb_typeof(v_loan.repayment_schedule) <> 'array'
                        or jsonb_array_length(v_loan.repayment_schedule) = 0)
                or nullif(btrim(coalesce(v_loan.repayment_plan_note, '')), '') is not null then 'closed'
           when now() >= app_private.loan_past_due_at(v_loan) then 'late'
           else 'used_up' end);
  end if;
  if p_new_due < (v_offer ->> 'from')::date or p_new_due > (v_offer ->> 'to')::date then
    return jsonb_build_object('status', 'too_far', 'from', v_offer -> 'from', 'to', v_offer -> 'to');
  end if;
  v_days := p_new_due - (v_offer ->> 'due_on')::date;
  v_new := v_loan.due_date + make_interval(days => v_days);

  -- admin_extend_loan's write: the extension row, then the loan's due date.
  insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, source)
  values (p_loan, v_uid, v_loan.due_date, v_new, v_days, null, 'borrower')
  returning id into v_ext;
  insert into public.loan_due_moves (extension_id, loan_id, user_id, reason_code, days)
  values (v_ext, p_loan, v_uid, p_reason, v_days);
  update public.loans set due_date = v_new where id = p_loan;
  -- Their open "I need more days" request on this loan is answered: the date moved.
  update public.reminder_answers
     set handled_at = now(), handled_by = 'the borrower moved the date'
   where loan_id = p_loan and answer = 'more_days' and handled_at is null;

  return jsonb_build_object('status', 'moved', 'due_on', p_new_due, 'days', v_days,
    'moves_left', (v_offer ->> 'left')::int - 1, 'owed', v_offer -> 'owed');
end;
$$;
revoke all on function public.move_my_due_date(uuid, date, text) from public, anon;
grant execute on function public.move_my_due_date(uuid, date, text) to authenticated;

-- ── The team hears it (one line, not a request) ─────────────────────────────────────────────────────────────────────
-- The facts for _shared/dueMove.ts (dueMovedLine). chain_due_on: a credit-line loan's due date on chain, which is the
-- one it was funded with (moves never change it): the earliest previous due date of any extension.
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
    'from', (e.previous_due_date at time zone 'UTC')::date,
    'to', (e.new_due_date at time zone 'UTC')::date,
    'days', e.days_extended,
    'reason', m.reason_code,
    'move_no', (select count(*) from public.loan_extensions x where x.loan_id = m.loan_id and x.source = 'borrower' and x.created_at <= e.created_at),
    'max_moves', app_private.move_due_date_rule('move_due_date_max_moves', 2, 0, 10),
    'credit_line', l.vault_address is not null,
    'chain_due_on', case when l.vault_address is not null
                         then (select (min(x.previous_due_date) at time zone 'UTC')::date from public.loan_extensions x where x.loan_id = m.loan_id) end)
    from public.loan_due_moves m
    join public.loan_extensions e on e.id = m.extension_id
    join public.loans l on l.id = m.loan_id
   where m.extension_id = p_id;
$$;
revoke all on function public.due_move_card(uuid) from public, anon, authenticated;
grant execute on function public.due_move_card(uuid) to service_role;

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

-- ── reminder_answer_state: + moves (everything else as in 20261220140000_call_queue.sql) ───────────────────────────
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
      -- "Move my due date" (switch move_due_date): the loans they can move now, by loan id. Absent while off.
      || case when app_private.move_due_date_on(u.id)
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

-- ── my_extension_warning: not after the borrower moved the date (everything else as in 20261130190000) ────────────
create or replace function public.my_extension_warning()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'show', true,
        'days', e.days_extended,
        -- due_date is the borrower's calendar day at midnight UTC.
        'due_date', to_char(l.due_date at time zone 'UTC', 'YYYY-MM-DD')
      )
      from public.loan_extensions e
      join public.loans l on l.id = e.loan_id
      where l.borrower_user_id = auth.uid()
        and e.borrower_warning
        and l.loan_status = 'Lent'
        and l.repayment_status is distinct from 'Paid'
        and l.repaid_at is null
        and l.refunded_at is null
        and l.offplatform_settled_at is null
        and not exists (select 1 from public.loan_extensions b where b.loan_id = e.loan_id and b.source = 'borrower' and b.created_at > e.created_at)
      order by e.created_at desc
      limit 1
    ),
    jsonb_build_object('show', false)
  );
$$;
