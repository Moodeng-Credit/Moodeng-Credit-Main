-- Needs 20261220110000_reach_card.sql first (reads users.reach, redefines admin_user_reach). Run alone, stop here.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'users' and column_name = 'reach')
     or to_regprocedure('public.reach_state()') is null then
    raise exception 'Apply 20261220110000_reach_card.sql first';
  end if;
end $$;

-- Reminders people can answer (George 2026-12-20: "people are ghosting us"). A reminder only offers "pay now"; someone
-- who can't pay has no easy answer, so they go silent. This gives them two: "I need more days" and "Call me", on the
-- Repay page, the dashboard's loan card and (inside Messenger's 24 h window) as taps under the reminder. The team hears
-- each one at once, night-shift people get their Messenger reminder in the evening, and 3 days of silence puts a late
-- loan on the morning "📞 Call today" list. Nothing moves the due date: an extension is still given by a person.
--
-- Pieces:
--   reminder_answers (table)                  what they asked; team only (RLS on, no policy; lenders never see it)
--   app_private.reminder_answers_on(uuid)     the switch, for this person
--   app_private.loan_next_due_on(uuid)        the day the loan (or its next unpaid part) is due
--   reminder_answer_state() / answer_reminder()   the borrower's card: what is open + save an answer
--   answer_reminder_from_chat()               a tap in Messenger (service role, sendpulse-events)
--   private.reminder_answer_notify (trigger)  posts the team card through loan-request-telegram-notification (pg_net)
--   reminder_answer_card() / reminder_answer_done()   the card's facts + its ✅ Done (service role)
--   messenger_reminder_candidates()           night shift: their Messenger reminder waits until 17:00 Manila
--   private.messenger_reminder_night_check()  21:15 Manila: night-shift Messenger reminders that never went out → team
--   whatsapp_contact_events + log_whatsapp_contact()  WhatsApp in/out times, NO text (switch whatsapp_reply_log)
--   admin_user_reach()                        + whatsapp_last_in for the team's Reach block
--   private.silent_late_borrowers() + call_today_list() / call_today_mark()   the morning call list (again after 7 days)
--
-- Switches (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   reminder_answers     off | test | on     test = only accounts with users.is_test
--   whatsapp_reply_log   off | on
--
-- Safe to run twice. ROLLBACK (then re-run the messenger_reminder_candidates and admin_user_reach definitions from
-- 20261125120000_meta_messenger_reminders.sql / its later copies and 20261220110000_reach_card.sql):
--   drop trigger if exists trg_reminder_answer_notify on public.reminder_answers;
--   drop trigger if exists whatsapp_reply_log_stamp on public.telegram_bot_settings;
--   drop function if exists public.reminder_answer_state(), public.answer_reminder(uuid, text, int, text),
--     public.answer_reminder_from_chat(uuid, text, text), public.reminder_answer_card(uuid), public.reminder_answer_done(uuid, text),
--     public.log_whatsapp_contact(text, text, text, text, timestamptz), public.call_today_list(), public.call_today_mark(uuid[]),
--     private.silent_late_borrowers(), private.reminder_answer_notify(), app_private.record_reminder_answer(uuid, uuid, text, int, text, text),
--     app_private.reminder_answers_on(uuid), app_private.loan_next_due_on(uuid), app_private.reminder_name(uuid),
--     app_private.whatsapp_reply_log_stamp(), app_private.whatsapp_reply_log_since(),
--     private.messenger_reminder_night_check(timestamptz);
--   select cron.unschedule('messenger-reminder-night-check');
--   drop table if exists public.reminder_answers, public.whatsapp_contact_events, public.call_today_listed;

-- ── The switch ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- 'on' = everyone, 'test' = test accounts only. Never throws.
create or replace function app_private.reminder_answers_on(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'reminder_answers'), 'off');
begin
  if p_user is null then return false; end if;
  if v = 'on' then return true; end if;
  if v = 'test' then return coalesce((select u.is_test from public.users u where u.id = p_user), false); end if;
  return false;
exception when others then
  return false;
end;
$$;
revoke all on function app_private.reminder_answers_on(uuid) from public, anon, authenticated;

-- ── What they asked ─────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.reminder_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  answer text not null check (answer in ('more_days', 'call', 'will_pay')),
  days int check (days in (2, 5, 7)),
  reason text check (reason in ('pay_late', 'emergency', 'lost_job', 'other')),
  source text not null default 'app' check (source in ('app', 'messenger', 'whatsapp')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by text
);
-- One open answer per loan and kind.
create unique index if not exists reminder_answers_one_open on public.reminder_answers (loan_id, answer) where handled_at is null;
create index if not exists reminder_answers_user_time on public.reminder_answers (user_id, created_at desc);
alter table public.reminder_answers enable row level security;
revoke all on table public.reminder_answers from public, anon, authenticated;

-- The day the loan is due: its due day in its own zone, or for a two-payment loan the first part their repayments
-- don't cover yet (the same rule as private.messenger_reminder_candidates). Null when it is not open.
create or replace function app_private.loan_next_due_on(p_loan uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select l.id, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz, coalesce(l.repaid_amount, 0) repaid, l.due_date, l.repayment_schedule
      from public.loans l
     where l.id = p_loan and l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')
       and l.total_repayment_amount > coalesce(l.repaid_amount, 0) and l.due_date is not null
  )
  select case
           when o.repayment_schedule is null or jsonb_typeof(o.repayment_schedule) <> 'array' or jsonb_array_length(o.repayment_schedule) = 0
             then (o.due_date at time zone o.tz)::date
           else (select (p.part ->> 'due')::date
                   from (select s.part, sum((s.part ->> 'amount')::numeric) over (order by s.n) cum
                           from jsonb_array_elements(o.repayment_schedule) with ordinality s (part, n)) p
                  where p.cum > o.repaid
                  order by (p.part ->> 'due')::date
                  limit 1)
         end
    from o;
$$;
revoke all on function app_private.loan_next_due_on(uuid) from public, anon, authenticated;

-- "Ana R.": first name + last initial, for the team's cards (no surname in team posts).
create or replace function app_private.reminder_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when array_length(w, 1) > 1 then w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' else coalesce(w[1], 'Someone') end
    from (select regexp_split_to_array(btrim(coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username, 'Someone')), '\s+') w
            from public.users u where u.id = p_user) x;
$$;
revoke all on function app_private.reminder_name(uuid) from public, anon, authenticated;

-- The one place an answer is saved (the app and the chat taps). Returns
--   'saved'    new answer
--   'already'  the same kind is still open for this loan (nothing new; not counted against the limit)
--   'limit'    3 answers in the last 24 h already
--   'closed'   the loan is not theirs, not open, or not due within 3 days / late
create or replace function app_private.record_reminder_answer(p_user uuid, p_loan uuid, p_answer text, p_days int, p_reason text, p_source text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due date;
  v_tz text;
begin
  if p_loan is null or not exists (select 1 from public.loans l where l.id = p_loan and l.borrower_user_id = p_user) then
    return 'closed';
  end if;
  v_due := app_private.loan_next_due_on(p_loan);
  select coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') into v_tz from public.loans l where l.id = p_loan;
  if v_due is null or v_due - (now() at time zone v_tz)::date > 3 then return 'closed'; end if;
  if exists (select 1 from public.reminder_answers a where a.loan_id = p_loan and a.answer = p_answer and a.handled_at is null) then
    return 'already';
  end if;
  if (select count(*) from public.reminder_answers a where a.user_id = p_user and a.created_at > now() - interval '24 hours') >= 3 then
    return 'limit';
  end if;
  insert into public.reminder_answers (user_id, loan_id, answer, days, reason, source)
  values (p_user, p_loan, p_answer, case when p_answer = 'more_days' then p_days end, case when p_answer = 'more_days' then p_reason end, p_source)
  on conflict do nothing;
  return case when found then 'saved' else 'already' end;
end;
$$;
revoke all on function app_private.record_reminder_answer(uuid, uuid, text, int, text, text) from public, anon, authenticated;

-- ── The borrower's card ─────────────────────────────────────────────────────────────────────────────────────────────
-- {on, phone, open: [{loan_id, answer, days, reason, created_at}]}. on = the switch is on for them (and not Indonesia);
-- phone = the number "Call me" confirms: their reach-card phone, else their WhatsApp number. Signed out = {on: false}.
create or replace function public.reminder_answer_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'on', app_private.reminder_answers_on(u.id) and u.market is distinct from 'ID',
      'phone', coalesce(nullif(u.reach ->> 'phone', ''),
                        case when regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$'
                             then '+' || regexp_replace(u.whatsapp_number, '\D', '', 'g') end),
      'open', coalesce((select jsonb_agg(jsonb_build_object('loan_id', a.loan_id, 'answer', a.answer, 'days', a.days, 'reason', a.reason, 'created_at', a.created_at)
                                         order by a.created_at)
                          from public.reminder_answers a where a.user_id = u.id and a.handled_at is null and a.answer <> 'will_pay'), '[]'::jsonb))
    from public.users u where u.id = auth.uid()), jsonb_build_object('on', false, 'phone', null, 'open', '[]'::jsonb));
$$;

-- Save their own answer from the app: 'more_days' (days 2 / 5 / 7 + a reason) or 'call'. Returns the status of
-- record_reminder_answer, or 'off' when the switch is off for them. Raises 42501 signed out or on someone else's
-- loan, 22023 on a bad answer.
create or replace function public.answer_reminder(p_loan uuid, p_answer text, p_days int default null, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not app_private.reminder_answers_on(v_uid) or exists (select 1 from public.users u where u.id = v_uid and u.market = 'ID') then
    return 'off';
  end if;
  if p_answer is null or p_answer not in ('more_days', 'call')
     or (p_answer = 'more_days' and (p_days is null or p_days not in (2, 5, 7) or p_reason is null or p_reason not in ('pay_late', 'emergency', 'lost_job', 'other'))) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if not exists (select 1 from public.loans l where l.id = p_loan and l.borrower_user_id = v_uid) then
    raise exception 'not your loan' using errcode = '42501';
  end if;
  return app_private.record_reminder_answer(v_uid, p_loan, p_answer, p_days, p_reason, 'app');
end;
$$;

revoke all on function public.reminder_answer_state() from public, anon;
revoke all on function public.answer_reminder(uuid, text, int, text) from public, anon;
grant execute on function public.reminder_answer_state() to authenticated;
grant execute on function public.answer_reminder(uuid, text, int, text) to authenticated;

-- A tap under the Messenger reminder ("I'll pay on time" / "I need more days" / "Call me"), from sendpulse-events.
-- The loan is their open one due soonest within 3 days or already late. {status, loan_id, due_on, late_days}; status
-- 'off' when the switch is off for them, 'closed' when no loan is in the window.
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
    'late_days', greatest((now() at time zone v_tz)::date - v_due, 0));
end;
$$;
revoke all on function public.answer_reminder_from_chat(uuid, text, text) from public, anon, authenticated;
grant execute on function public.answer_reminder_from_chat(uuid, text, text) to service_role;

-- ── The team hears it at once ───────────────────────────────────────────────────────────────────────────────────────
-- After a new 'more_days' / 'call': pg_net to loan-request-telegram-notification (action 'reminder_answer'), the
-- function that posts the loan-request cards to kyc_alert_chat_id. Asynchronous, and any failure is swallowed: the
-- borrower's save never waits on it or fails because of it.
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
revoke all on function private.reminder_answer_notify() from public, anon, authenticated;
drop trigger if exists trg_reminder_answer_notify on public.reminder_answers;
--   drop trigger if exists whatsapp_reply_log_stamp on public.telegram_bot_settings;
create trigger trg_reminder_answer_notify
  after insert on public.reminder_answers
  for each row execute function private.reminder_answer_notify();

-- The team card's facts (service role). Built into text by _shared/reminderAnswers.ts (reminderAnswerCard).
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
    from public.reminder_answers a
    join public.loans l on l.id = a.loan_id
    join public.users u on u.id = a.user_id
   where a.id = p_id;
$$;
revoke all on function public.reminder_answer_card(uuid) from public, anon, authenticated;
grant execute on function public.reminder_answer_card(uuid) to service_role;

-- ✅ Done on the card (service role, telegram-webhook). True only for the tap that closed it.
create or replace function public.reminder_answer_done(p_id uuid, p_by text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reminder_answers set handled_at = now(), handled_by = left(coalesce(nullif(btrim(p_by), ''), 'team'), 80)
   where id = p_id and handled_at is null;
  return found;
end;
$$;
revoke all on function public.reminder_answer_done(uuid, text) from public, anon, authenticated;
grant execute on function public.reminder_answer_done(uuid, text) to service_role;

-- ── Night shift: their Messenger reminder waits until 17:00 Manila ──────────────────────────────────────────────────
-- Live definition (md5 5fc709cf… for the claim; this function read from production 2026-12-20), plus one condition at
-- the end. Every reader goes through it (meta_reminder_claim, messenger_relay_claim, the 12:00 watchdog), so a held
-- reminder is neither sent nor handed to the team by hand before 17:00; from 17:00 the 08:00–20:59 claim takes it.
create or replace function private.messenger_reminder_candidates()
returns table(loan_id uuid, user_id uuid, due_on date, kind text, contact_id text, first_name text, facebook_name text, username text, amount_text text, due_text text)
language sql
stable
security definer
set search_path = ''
as $$
   with open_loans as (
      select l.id, l.borrower_user_id, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz,
             coalesce(l.repaid_amount, 0) repaid, l.total_repayment_amount total, l.due_date, l.repayment_schedule,
             -- fee discount: what comes off the borrower's side while it is attached (else 0)
             coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0) discount
        from public.loans l
       where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')
         and l.total_repayment_amount > coalesce(l.repaid_amount, 0)
   ),
   due as (
      -- single-payment loans
      select o.id, o.borrower_user_id, o.tz, (o.due_date at time zone o.tz)::date due_on, greatest(o.total - o.repaid - o.discount, 0) owed
        from open_loans o
       where o.repayment_schedule is null or jsonb_typeof(o.repayment_schedule) <> 'array' or jsonb_array_length(o.repayment_schedule) = 0
      union all
      -- two-payment loans: the first part not yet covered by what they repaid
      (select distinct on (o.id) o.id, o.borrower_user_id, o.tz, (p.part ->> 'due')::date, least(p.cum - o.repaid, greatest(o.total - o.repaid - o.discount, 0))
        from open_loans o
        cross join lateral (
           select s.part, sum((s.part ->> 'amount')::numeric) over (order by s.n) cum
             from jsonb_array_elements(o.repayment_schedule) with ordinality s (part, n)
        ) p
       where jsonb_typeof(o.repayment_schedule) = 'array' and p.cum > o.repaid
       order by o.id, (p.part ->> 'due')::date)
   ),
   kinds as (
      select d.*, case ((d.due_on - (now() at time zone d.tz)::date))
                     when 2 then 'due_2d' when 0 then 'due_today' when -1 then 'overdue_1' end kind
        from due d
   )
   select k.id, u.id, k.due_on, k.kind, u.messenger_psid,
          split_part(trim(coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.facebook_name), ''), u.username, 'there')), ' ', 1),
          u.facebook_name, u.username,
          '$' || rtrim(rtrim(round(k.owed, 2)::text, '0'), '.'),
          to_char(k.due_on, 'Dy FMDD Mon')
     from kinds k
     join public.users u on u.id = k.borrower_user_id
    where k.kind is not null
      and k.owed > 0
      and u.messenger_psid is not null and u.messenger_verified_at is not null
      -- Outside Messenger's 24h window (no message to the Page in the last 23h): Meta refuses the plain
      -- reminder, so the template goes. Inside it, loan-due-notifications' own message still arrives.
      and not exists (
             select 1 from public.messenger_contacts mc
              where mc.contact_id = u.messenger_psid and mc.last_seen_at > now() - interval '23 hours')
      -- Night shift (the reach card's "When are you awake?", switch reminder_answers): not before 17:00 Manila.
      and not coalesce(u.reach ->> 'awake' = 'night'
                       and extract(hour from now() at time zone 'Asia/Manila') < 17
                       and app_private.reminder_answers_on(u.id), false);
$$;

-- ── Night shift: the evening check (21:15 Manila) ───────────────────────────────────────────────────────────────────
-- The 12:00 watchdog (private.messenger_reminder_watchdog, unchanged) cannot see a reminder held until 17:00. This runs
-- after the 08:00–20:59 claim window has closed and hands the team, once, only the night-shift people's reminders that
-- never went out. Same memory as the watchdog: status 'manual' = already handed to the team, 'sent' = it went, so
-- nothing the noon run reported (or anything sent) is reported again, and a second run the same day finds nothing.
-- Switch reminder_answers off or missing: one read, then return (no other query, no post). Like the watchdog it also
-- needs messenger_relay_enabled = 'true'. p_at only moves the "after 21:00" check (tests).
create or replace function private.messenger_reminder_night_check(p_at timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_text text; v_n int;
begin
   if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'reminder_answers'), 'off') not in ('on', 'test') then
      return 0;
   end if;
   if coalesce((select s.value from public.telegram_bot_settings s where s.key = 'messenger_relay_enabled'), '') <> 'true' then
      return 0;
   end if;
   -- Before 21:00 a held reminder may still be claimed and sent; marking it 'manual' then would stop that send.
   if extract(hour from p_at at time zone 'Asia/Manila') < 21 then
      return 0;
   end if;

   insert into public.messenger_reminder_sends (loan_id, user_id, due_on, kind, contact_id, status, attempts)
   select c.loan_id, c.user_id, c.due_on, c.kind, c.contact_id, 'failed', 0
     from private.messenger_reminder_candidates() c
     join public.users u on u.id = c.user_id
    where u.reach ->> 'awake' = 'night' and app_private.reminder_answers_on(u.id)
   on conflict (loan_id, due_on, kind) do nothing;

   with c as (
      select c.* from private.messenger_reminder_candidates() c
        join public.users u on u.id = c.user_id
       where u.reach ->> 'awake' = 'night' and app_private.reminder_answers_on(u.id)
   ),
   handed as (
      update public.messenger_reminder_sends s set status = 'manual'
        from c
       where s.loan_id = c.loan_id and s.due_on = c.due_on and s.kind = c.kind
         and (s.status = 'failed' or (s.status = 'sending' and s.claimed_at < now() - interval '15 minutes'))
      returning c.*
   ),
   msg as (
      select h.*, regexp_replace(h.amount_text, '\$\s*([0-9][0-9.,]*)', '\1 USDC', 'g') as amount_usdc
        from handed h
   )
   select count(*), string_agg(
            '• ' || m.first_name || coalesce(' (👤 ' || m.facebook_name || ')', '') || ' @' || coalesce(m.username, '?')
            || case m.kind when 'due_2d' then ', due in 2 days' when 'due_today' then ', due TODAY' else ', OVERDUE' end
            || E'\n' || '"Hi ' || m.first_name || ', this is Moodeng Credit. Your loan payment of ' || m.amount_usdc
            || case m.kind
                 when 'due_2d' then ' is due on ' || m.due_text || '.'
                 when 'due_today' then ' is due today (' || m.due_text || ').'
                 else ' was due on ' || m.due_text || ' and is now late. Please pay today to keep your credit level.'
               end
            || ' Pay here: https://moodeng.app/repay"',
            E'\n\n')
     into v_n, v_text
     from msg m;
   if coalesce(v_n, 0) = 0 then return 0; end if;
   perform private.viber_team_post(
      '🌙 Night-shift Messenger reminders that did not go out tonight (' || v_n || ')' || E'\n'
      || 'They are awake now. Open the Page inbox, search each name, paste their message:' || E'\n'
      || 'https://business.facebook.com/latest/inbox/messenger?asset_id=1148756028310286&business_id=1338534870504694'
      || E'\n\n' || v_text);
   return v_n;
end;
$$;
revoke all on function private.messenger_reminder_night_check(timestamptz) from public, anon, authenticated;

-- 13:15 UTC = 21:15 Manila. Its own daily pg_cron job, like messenger-reminder-watchdog (04:00 UTC): the one-a-minute
-- dispatcher (20261202130000_cron_dispatch.sql) is for the frequent jobs. Re-running this file re-schedules by name.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('messenger-reminder-night-check', '15 13 * * *', $job$select private.messenger_reminder_night_check()$job$);
  end if;
end $$;

-- ── WhatsApp: when they wrote, never what ───────────────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_contact_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.users (id) on delete set null,
  contact_id text not null,
  direction text not null check (direction in ('in', 'out')),
  kind text not null check (kind in ('text', 'image', 'audio', 'template', 'other')),
  occurred_at timestamptz not null default now()
);
create index if not exists whatsapp_contact_events_user_in on public.whatsapp_contact_events (user_id, occurred_at desc) where direction = 'in';
create index if not exists whatsapp_contact_events_contact on public.whatsapp_contact_events (contact_id, occurred_at desc);
alter table public.whatsapp_contact_events enable row level security;
revoke all on table public.whatsapp_contact_events from public, anon, authenticated;

-- One row (service role: whatsapp-webhook, sendpulse-events, the reminder sender). Off unless whatsapp_reply_log = 'on'.
-- The person is found by their SendPulse WhatsApp contact id, else by their number (Meta's wa_id). Never throws.
create or replace function public.log_whatsapp_contact(p_contact_id text, p_phone text, p_direction text, p_kind text, p_at timestamptz default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_contact text := coalesce(nullif(btrim(coalesce(p_contact_id, '')), ''), case when v_digits is not null then 'wa:' || v_digits end);
  v_user uuid;
begin
  if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'whatsapp_reply_log'), 'off') <> 'on' then
    return false;
  end if;
  if v_contact is null or p_direction not in ('in', 'out') then return false; end if;
  select u.id into v_user from public.users u
   where (p_contact_id is not null and u.whatsapp_contact_id = p_contact_id)
      or (v_digits is not null and regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') = v_digits)
   order by (u.whatsapp_contact_id = p_contact_id) desc nulls last
   limit 1;
  insert into public.whatsapp_contact_events (user_id, contact_id, direction, kind, occurred_at)
  values (v_user, left(v_contact, 120), p_direction,
          case when p_kind in ('text', 'image', 'audio', 'template') then p_kind else 'other' end,
          least(coalesce(p_at, now()), now()));
  return true;
exception when others then
  return false;
end;
$$;
revoke all on function public.log_whatsapp_contact(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.log_whatsapp_contact(text, text, text, text, timestamptz) to service_role;

-- The team's "Reach" block (20261220110000_reach_card.sql) + whatsapp_last_in ("WhatsApp — last wrote 9 days ago").
create or replace function public.admin_user_reach(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'on', app_private.reach_card_on(u.id),
      'reach', u.reach,
      'reach_at', u.reach_at,
      'messenger_verified_at', u.messenger_verified_at,
      'messenger_last_seen', (select max(c.last_seen_at) from public.messenger_contacts c where c.user_id = u.id),
      'whatsapp_verified_at', u.whatsapp_verified_at,
      'whatsapp_last_in', (select max(w.occurred_at) from public.whatsapp_contact_events w where w.user_id = u.id and w.direction = 'in'),
      'sign_in_phone', exists (select 1 from auth.users a where a.id = u.id and a.phone_confirmed_at is not null and coalesce(a.phone, '') <> ''))
    from public.users u where u.id = p_user);
end;
$$;
revoke all on function public.admin_user_reach(uuid) from public, anon;
grant execute on function public.admin_user_reach(uuid) to authenticated;

-- ── "3 days of silence: we call you" ────────────────────────────────────────────────────────────────────────────────
create table if not exists public.call_today_listed (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  listed_at timestamptz not null default now()
);
alter table public.call_today_listed enable row level security;
revoke all on table public.call_today_listed from public, anon, authenticated;

-- When whatsapp_reply_log was last switched (telegram_bot_settings.updated_at is not kept up to date by itself): the
-- call list only trusts WhatsApp silence when the log has been on since before the silence started.
create or replace function app_private.whatsapp_reply_log_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.value is distinct from old.value then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists whatsapp_reply_log_stamp on public.telegram_bot_settings;
create trigger whatsapp_reply_log_stamp before insert or update on public.telegram_bot_settings
  for each row when (new.key = 'whatsapp_reply_log') execute function app_private.whatsapp_reply_log_stamp();

-- Since when WhatsApp replies are logged (null = not logged now). Never throws.
create or replace function app_private.whatsapp_reply_log_since()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select s.updated_at from public.telegram_bot_settings s
   where s.key = 'whatsapp_reply_log' and lower(btrim(coalesce(s.value, ''))) = 'on';
$$;
revoke all on function app_private.whatsapp_reply_log_since() from public, anon, authenticated;

-- Loans 3+ days past their due day, unpaid, not Indonesia, switch on for them, whose borrower has not written on any
-- line the database can see since the start of that day:
--   Messenger   messenger_contacts.last_seen_at (by user, or by their Messenger id: the live candidates rule)
--   email/chat  widget_messages from the visitor in a conversation with their email address or Messenger id
--   Telegram    support_sessions opened from their Telegram chat
--   WhatsApp    whatsapp_contact_events 'in' (only seen while whatsapp_reply_log is on: whatsapp_checked says
--               whether it was on for the whole silence)
--   the app     any reminder_answers row
-- Listed again when still late and silent 7+ days after it was last listed. Read-only.
drop function if exists private.silent_late_borrowers();  -- its columns changed while this PR was open
create or replace function private.silent_late_borrowers()
returns table(loan_id uuid, user_id uuid, name text, owed numeric, days_late int, phone text, night boolean, whatsapp_checked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with late as (
    select l.id, l.borrower_user_id uid, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz,
           greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) owed,
           app_private.loan_next_due_on(l.id) due_on
      from public.loans l
     where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial') and coalesce(l.is_test, false) = false
       and not exists (select 1 from public.call_today_listed c
                        where c.loan_id = l.id and c.listed_at > now() - interval '7 days')
  ),
  w as (
    select x.*, (x.due_on::timestamp at time zone x.tz) since from late x
     where x.due_on is not null and x.owed > 0 and (now() at time zone x.tz)::date - x.due_on >= 3
  )
  select x.id, x.uid, app_private.reminder_name(x.uid), x.owed, ((now() at time zone x.tz)::date - x.due_on)::int,
         coalesce(nullif(u.reach ->> 'phone', ''),
                  case when regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$'
                       then '+' || regexp_replace(u.whatsapp_number, '\D', '', 'g') end,
                  (select '+' || regexp_replace(a.phone, '\D', '', 'g') from auth.users a
                    where a.id = x.uid and a.phone_confirmed_at is not null and coalesce(a.phone, '') <> '')),
         coalesce(u.reach ->> 'awake' = 'night', false),
         coalesce(app_private.whatsapp_reply_log_since() <= x.since, false)
    from w x
    join public.users u on u.id = x.uid
   where coalesce(u.market, '') <> 'ID'
     and app_private.reminder_answers_on(x.uid)
     and not exists (select 1 from public.messenger_contacts m
                      where (m.user_id = x.uid or (u.messenger_psid is not null and m.contact_id = u.messenger_psid))
                        and m.last_seen_at >= x.since)
     and not exists (select 1 from public.widget_messages wm
                       join public.widget_conversations wc on wc.id = wm.conversation_id
                      where wm.sender = 'visitor' and wm.created_at >= x.since
                        and ((nullif(btrim(u.email), '') is not null and lower(wc.visitor_email) = lower(btrim(u.email)))
                             or (u.messenger_psid is not null and wc.messenger_contact_id = u.messenger_psid)))
     and not exists (select 1 from public.support_sessions ss
                      where u.chat_id is not null and ss.customer_chat_id = u.chat_id and ss.created_at >= x.since)
     and not exists (select 1 from public.whatsapp_contact_events we
                      where we.user_id = x.uid and we.direction = 'in' and we.occurred_at >= x.since)
     and not exists (select 1 from public.reminder_answers r
                      where r.user_id = x.uid and r.created_at >= x.since)
   order by 5 desc, x.owed desc;
$$;
revoke all on function private.silent_late_borrowers() from public, anon, authenticated;

-- For the morning post (service role, loan-weekly-digest team_due): the list, then call_today_mark with the loans the
-- post carried, only after it was sent (a dry run or a failed send lists them again tomorrow).
create or replace function public.call_today_list()
returns setof jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('loan_id', s.loan_id, 'user_id', s.user_id, 'name', s.name, 'owed', s.owed, 'days_late', s.days_late,
                            'phone', s.phone, 'night', s.night, 'whatsapp_checked', s.whatsapp_checked)
    from private.silent_late_borrowers() s;
$$;
create or replace function public.call_today_mark(p_loans uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare v int;
begin
  insert into public.call_today_listed (loan_id) select distinct x from unnest(coalesce(p_loans, '{}')) x
   where exists (select 1 from public.loans l where l.id = x)
  on conflict (loan_id) do update set listed_at = now();
  get diagnostics v = row_count;
  return v;
end;
$$;
revoke all on function public.call_today_list() from public, anon, authenticated;
revoke all on function public.call_today_mark(uuid[]) from public, anon, authenticated;
grant execute on function public.call_today_list() to service_role;
grant execute on function public.call_today_mark(uuid[]) to service_role;
