-- Needs 20261220130000_reminder_answers.sql first (reads reminder_answers, re-creates its functions). Run alone, stop here.
do $$
begin
  if to_regclass('public.reminder_answers') is null
     or to_regprocedure('private.silent_late_borrowers()') is null
     or to_regprocedure('app_private.reminder_answers_on(uuid)') is null then
    raise exception 'Apply 20261220130000_reminder_answers.sql first';
  end if;
end $$;

-- "Call today" as a page someone works through (George 2026-12-20: borrowers ghost us, a Telegram list is easy to
-- ignore). A phone-first team page, /admin/call-today, one row per borrower:
--   1. asked for a call  an open "Call me" answer (needs reminder_answers on for them too)
--   2. promised {date}   reached on an earlier call, promised a day, that day passed and the loan is still open
--   3. late 3+ days and silent on every line we can see (private.silent_late_borrowers, the morning list's rule)
-- After the call, one tap: reached (+ "will pay on" + a short note) · no answer · wrong number. Each tap is one row in
-- call_outcomes. Nothing here moves a due date or sends a borrower anything.
--   reached       the row leaves until the promised day has passed unpaid; their open "Call me" answer is closed
--   no_answer     the row leaves for today (Manila) and is back tomorrow, "tried N times"
--   wrong_number  the row leaves, the Reach block says "number is wrong", one line goes to the team chat
-- 15:00 Manila: if rows are still on the page, one line to the team chat (loan-due-notifications calls
-- call_queue_nudge once an hour from 15:00 to 17:59; the first call of the day decides).
--
-- Pieces:
--   app_private.call_queue_on()               the switch
--   app_private.call_page_allowed()           who may use the page: admins (one line lets the follow-up helper in)
--   call_outcomes (table)                     every tap; team only (RLS on, no policy, no grant to the app's users)
--   app_private.call_number_wrong_at(uuid)    when their number was marked wrong (null = not wrong)
--   private.call_queue_rows()                 the page's rows
--   call_queue_list() / call_queue_mark()     the page (signed in + allowed)
--   call_queue_count() / call_queue_nudge()   the morning line and the 15:00 nudge (service role)
--   private.call_queue_post(text)             one Telegram line to the team chat (pg_net)
--   reach_state() / save_reach()              + call_promise: the deal's 4th line ("we call you") only while on
--   admin_user_reach()                        + phone_wrong_at
--   reminder_answer_state() / record_reminder_answer()   test mode: the card on any open loan, test accounts only
--   private.silent_late_borrowers()           while call_queue is on the 7-day "already listed" pause is skipped
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   call_queue   off | on
--
-- Re-created here, each copied from its current definition with one change (keep them in this order):
--   reach_state, save_reach                      from 20261220110000_reach_card.sql
--   admin_user_reach, reminder_answer_state, record_reminder_answer, silent_late_borrowers
--                                                from 20261220130000_reminder_answers.sql
-- Running either of those files again later puts the old definitions back: run this one again after it.
--
-- Safe to run twice. ROLLBACK (then re-run the six definitions above from their files):
--   drop function if exists public.call_queue_list(), public.call_queue_mark(uuid, text, date, text),
--     public.call_queue_count(), public.call_queue_nudge(timestamptz), private.call_queue_rows(), private.call_queue_post(text),
--     app_private.call_page_allowed(), app_private.call_number_wrong_at(uuid), app_private.call_phone(uuid),
--     app_private.reminder_answers_any_day(uuid);
--   drop table if exists public.call_outcomes, public.call_queue_nudges;
--   drop function if exists app_private.call_queue_on();   (after the six definitions are back)

-- ── The switch ──────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.call_queue_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'call_queue'), false);
$$;
revoke all on function app_private.call_queue_on() from public, anon, authenticated;

-- ── Who may use the page ────────────────────────────────────────────────────────────────────────────────────────────
-- Admins now. Every page RPC asks this and nothing else, so letting the follow-up helper of /follow-up (PR #2396,
-- app_private.followup_helpers) in later is one line here:
--     or exists (select 1 from app_private.followup_helpers h where h.user_id = auth.uid())
create or replace function app_private.call_page_allowed()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return auth.uid() is not null
     and (app_private.is_moodeng_admin());
exception when others then
  return false;
end;
$$;
revoke all on function app_private.call_page_allowed() from public, anon, authenticated;

-- ── Every tap ───────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.call_outcomes (
  id bigint generated always as identity primary key,
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  called_by uuid,
  outcome text not null check (outcome in ('reached', 'no_answer', 'wrong_number')),
  promised_on date,
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now(),
  check ((outcome = 'reached') = (promised_on is not null))
);
create index if not exists call_outcomes_loan_time on public.call_outcomes (loan_id, created_at desc);
create index if not exists call_outcomes_user_time on public.call_outcomes (user_id, created_at desc);
alter table public.call_outcomes enable row level security;
revoke all on table public.call_outcomes from public, anon, authenticated;

-- Once a day: the 15:00 nudge.
create table if not exists public.call_queue_nudges (
  day date primary key,
  rows int,
  created_at timestamptz not null default now()
);
alter table public.call_queue_nudges enable row level security;
revoke all on table public.call_queue_nudges from public, anon, authenticated;

-- Their number was marked wrong after they last gave us one (the reach card): when, else null.
create or replace function app_private.call_number_wrong_at(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(o.created_at) from public.call_outcomes o
   where o.user_id = p_user and o.outcome = 'wrong_number'
     and o.created_at > coalesce((select u.reach_at from public.users u where u.id = p_user), '-infinity'::timestamptz);
$$;
revoke all on function app_private.call_number_wrong_at(uuid) from public, anon, authenticated;

-- The number to call: the reach card's, else their WhatsApp number, else their confirmed sign-in phone (the same order
-- as the morning list).
create or replace function app_private.call_phone(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(u.reach ->> 'phone', ''),
                  case when regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$'
                       then '+' || regexp_replace(u.whatsapp_number, '\D', '', 'g') end,
                  (select '+' || regexp_replace(a.phone, '\D', '', 'g') from auth.users a
                    where a.id = u.id and a.phone_confirmed_at is not null and coalesce(a.phone, '') <> ''))
    from public.users u where u.id = p_user;
$$;
revoke all on function app_private.call_phone(uuid) from public, anon, authenticated;

-- Test mode (reminder_answers = 'test'): a test account sees the "Can't pay on time?" card on any open loan, whatever
-- its due day, so one person can try it with their own loan. Never true for anyone else, never in 'on'.
create or replace function app_private.reminder_answers_any_day(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select lower(btrim(s.value)) = 'test' from public.telegram_bot_settings s where s.key = 'reminder_answers'), false)
     and coalesce((select u.is_test from public.users u where u.id = p_user), false);
$$;
revoke all on function app_private.reminder_answers_any_day(uuid) from public, anon, authenticated;

-- ── The deal's 4th line only while someone makes the calls ──────────────────────────────────────────────────────────
-- reach_state: + call_promise (everything else as in 20261220110000_reach_card.sql). save_reach keeps what was shown.
create or replace function public.reach_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'show', app_private.reach_card_on(u.id) and u.reach_at is null and u.market is distinct from 'ID',
      'messenger', u.messenger_verified_at is not null,
      'whatsapp', u.whatsapp_verified_at is not null,
      'call_promise', app_private.call_queue_on(),
      'phone', (select '+' || regexp_replace(a.phone, '\D', '', 'g') from auth.users a
                where a.id = u.id and a.phone_confirmed_at is not null and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') ~ '^639[0-9]{9}$'))
    from public.users u where u.id = auth.uid()), jsonb_build_object('show', false));
$$;
create or replace function public.save_reach(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_prefer text := p ->> 'prefer';
  v_awake text := p ->> 'awake';
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_digits text;
  v_verified boolean := false;
  v_taken boolean := false;
  v_user public.users%rowtype;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into v_user from public.users u where u.id = v_uid;
  if not found or not app_private.reach_card_on(v_uid) or v_user.market = 'ID' then return false; end if;
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 500
     or v_prefer is null or v_prefer not in ('messenger', 'whatsapp', 'call')
     or v_awake is null or v_awake not in ('day', 'night')
     or (p ? 'phone' and jsonb_typeof(p -> 'phone') not in ('string', 'null'))
     or (p ? 'phone_taken' and jsonb_typeof(p -> 'phone_taken') <> 'boolean')
     or (p ? 'phone_verified' and jsonb_typeof(p -> 'phone_verified') <> 'boolean')
     or (p ? 'network' and jsonb_typeof(p -> 'network') <> 'null' and p ->> 'network' is distinct from 'smart')
     or (p ->> 'network' = 'smart' and v_phone is null) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if v_phone is not null then
    v_digits := regexp_replace(v_phone, '\D', '', 'g');
    if v_phone !~ '^\+?[0-9 ]+$' or v_digits !~ '^639[0-9]{9}$' then raise exception 'bad answer' using errcode = '22023'; end if;
    v_phone := '+' || v_digits;
    v_verified := exists (select 1 from auth.users a where a.id = v_uid and a.phone_confirmed_at is not null
                          and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') = v_digits);
    v_taken := not v_verified and (coalesce((p ->> 'phone_taken')::boolean, false)
               or exists (select 1 from auth.users a where a.id <> v_uid and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') = v_digits));
  end if;
  -- Only a line they have.
  if (v_prefer = 'messenger' and v_user.messenger_verified_at is null)
     or (v_prefer = 'whatsapp' and v_user.whatsapp_verified_at is null)
     or (v_prefer = 'call' and v_phone is null) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  update public.users
     set reach = jsonb_build_object('prefer', v_prefer, 'awake', v_awake, 'phone', v_phone, 'phone_verified', v_verified,
                                    'phone_taken', v_taken, 'network', case when p ->> 'network' = 'smart' and not v_verified then 'smart' end,
                                    'deal_at', now(), 'call_promise', app_private.call_queue_on()),
         reach_at = now()
   where id = v_uid;
  return found;
end;
$$;

-- ── The Reach block: + phone_wrong_at ───────────────────────────────────────────────────────────────────────────────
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
      'phone_wrong_at', app_private.call_number_wrong_at(u.id),
      'sign_in_phone', exists (select 1 from auth.users a where a.id = u.id and a.phone_confirmed_at is not null and coalesce(a.phone, '') <> ''))
    from public.users u where u.id = p_user);
end;
$$;

-- ── Test mode for the card ──────────────────────────────────────────────────────────────────────────────────────────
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
      || case when app_private.reminder_answers_any_day(u.id) and u.market is distinct from 'ID' then jsonb_build_object('any_day', true) else '{}'::jsonb end
    from public.users u where u.id = auth.uid()), jsonb_build_object('on', false, 'phone', null, 'open', '[]'::jsonb));
$$;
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
  if v_due is null or (v_due - (now() at time zone v_tz)::date > 3 and not app_private.reminder_answers_any_day(p_user)) then return 'closed'; end if;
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

-- ── The silent list: no 7-day pause while the page is on (the page has its own "tried today") ──────────────────────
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
       and (app_private.call_queue_on() or not exists (select 1 from public.call_today_listed c
                        where c.loan_id = l.id and c.listed_at > now() - interval '7 days'))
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

-- ── The page's rows ─────────────────────────────────────────────────────────────────────────────────────────────────
-- One row per borrower (their highest kind, then most days late). Hidden: a "no answer" today (Manila), a promise not
-- yet passed (silent rows only: a new "Call me" after a promise still shows), a number marked wrong.
-- tried = every tap on that loan so far. days_late is negative before the due day ("asked for a call" rows).
create or replace function private.call_queue_rows()
returns table(kind int, loan_id uuid, user_id uuid, name text, username text, owed numeric, days_late int, phone text,
              night boolean, prefer text, messenger boolean, whatsapp boolean, tried int, promised_on date)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (now() at time zone 'Asia/Manila')::date d),
  open_loans as (
    select l.id, l.borrower_user_id uid, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz,
           greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) owed,
           app_private.loan_next_due_on(l.id) due_on
      from public.loans l
     where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial') and coalesce(l.is_test, false) = false
  ),
  taps as (
    select o.loan_id, count(*)::int tried,
           (array_agg(o.outcome order by o.created_at desc))[1] last_outcome,
           max(o.created_at) last_at,
           (array_agg(o.promised_on order by o.created_at desc) filter (where o.outcome = 'reached'))[1] promised_on
      from public.call_outcomes o
     group by o.loan_id
  ),
  asked as (select distinct a.loan_id from public.reminder_answers a where a.answer = 'call' and a.handled_at is null),
  silent as (select s.loan_id from private.silent_late_borrowers() s),
  c as (
    select ol.*, coalesce(tp.tried, 0) tried, tp.last_outcome, tp.last_at, tp.promised_on,
           case when ak.loan_id is not null then 1
                when tp.promised_on is not null and tp.promised_on < t.d then 2
                when si.loan_id is not null then 3 end kind,
           t.d today
      from open_loans ol
      cross join t
      left join taps tp on tp.loan_id = ol.id
      left join asked ak on ak.loan_id = ol.id
      left join silent si on si.loan_id = ol.id
  ),
  one as (
    select distinct on (c.uid) c.*
      from c
      join public.users u on u.id = c.uid
     where c.kind is not null and c.owed > 0 and c.due_on is not null
       and coalesce(u.market, '') <> 'ID'
       and (c.kind <> 1 or app_private.reminder_answers_on(c.uid))
       and not coalesce(c.last_outcome = 'no_answer' and (c.last_at at time zone 'Asia/Manila')::date = c.today, false)
       and not coalesce(c.kind = 3 and c.promised_on >= c.today, false)
       and app_private.call_number_wrong_at(c.uid) is null
     order by c.uid, c.kind, (now() at time zone c.tz)::date - c.due_on desc, c.owed desc
  )
  select o.kind, o.id, o.uid, app_private.reminder_name(o.uid), u.username, o.owed, ((now() at time zone o.tz)::date - o.due_on)::int,
         app_private.call_phone(o.uid), coalesce(u.reach ->> 'awake' = 'night', false), u.reach ->> 'prefer',
         u.messenger_verified_at is not null and u.messenger_psid is not null, u.whatsapp_verified_at is not null,
         o.tried, case when o.kind = 2 then o.promised_on end
    from one o
    join public.users u on u.id = o.uid
   order by o.kind, 7 desc, o.owed desc;
$$;
revoke all on function private.call_queue_rows() from public, anon, authenticated;

-- One line to the team chat (the morning list's chat, loans_due_chat_id; else team_group_chat_id). Never throws.
create or replace function private.call_queue_post(p_text text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_chat text;
begin
  select s.decrypted_secret into v_token from vault.decrypted_secrets s where s.name = 'TELEGRAM_API_TOKEN' limit 1;
  v_chat := coalesce((select nullif(btrim(b.value), '') from public.telegram_bot_settings b where b.key = 'loans_due_chat_id'),
                     (select nullif(btrim(b.value), '') from public.telegram_bot_settings b where b.key = 'team_group_chat_id'));
  if nullif(btrim(v_token), '') is null or v_chat is null then return false; end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || btrim(v_token) || '/sendMessage',
    body := jsonb_build_object('chat_id', v_chat, 'text', left(p_text, 3900), 'disable_web_page_preview', true),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 5000);
  return true;
exception when others then
  raise warning 'call_queue_post: %', sqlerrm;
  return false;
end;
$$;
revoke all on function private.call_queue_post(text) from public, anon, authenticated;

-- ── The page ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- {allowed, on, rows}. Not allowed = {allowed: false}. Off = {allowed: true, on: false, rows: []}, nothing listed.
create or replace function public.call_queue_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.call_page_allowed() then return jsonb_build_object('allowed', false, 'on', false, 'rows', '[]'::jsonb); end if;
  if not app_private.call_queue_on() then return jsonb_build_object('allowed', true, 'on', false, 'rows', '[]'::jsonb); end if;
  return jsonb_build_object('allowed', true, 'on', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', case r.kind when 1 then 'asked' when 2 then 'promised' else 'silent' end,
             'loan_id', r.loan_id, 'user_id', r.user_id, 'name', r.name, 'username', r.username, 'owed', r.owed,
             'days_late', r.days_late, 'phone', r.phone, 'night', r.night, 'prefer', r.prefer, 'messenger', r.messenger,
             'whatsapp', r.whatsapp, 'tried', r.tried, 'promised_on', r.promised_on))
      from private.call_queue_rows() r), '[]'::jsonb));
end;
$$;

-- One tap. Returns 'saved', 'off' (switch off), 'closed' (the loan is not open any more). Raises 42501 when not
-- allowed, 22023 on a bad tap. reached needs promised_on from today to 60 days ahead (Manila); the others take none.
create or replace function public.call_queue_mark(p_loan uuid, p_outcome text, p_promised_on date default null, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not app_private.call_page_allowed() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not app_private.call_queue_on() then return 'off'; end if;
  if p_outcome is null or p_outcome not in ('reached', 'no_answer', 'wrong_number')
     or (p_outcome = 'reached' and (p_promised_on is null or p_promised_on < v_today or p_promised_on > v_today + 60))
     or (p_outcome <> 'reached' and p_promised_on is not null) then
    raise exception 'bad tap' using errcode = '22023';
  end if;
  select l.borrower_user_id into v_uid from public.loans l
   where l.id = p_loan and l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial');
  if v_uid is null then return 'closed'; end if;
  insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, note)
  values (p_loan, v_uid, auth.uid(), p_outcome, p_promised_on, v_note);
  if p_outcome = 'reached' then
    update public.reminder_answers set handled_at = now(), handled_by = 'call page'
     where loan_id = p_loan and answer = 'call' and handled_at is null;
  elsif p_outcome = 'wrong_number' then
    perform private.call_queue_post('☎️ Wrong number: ' || app_private.reminder_name(v_uid)
      || '. Ask for a new number on Messenger: https://moodeng.app/admin/user/' || v_uid);
  end if;
  return 'saved';
end;
$$;
revoke all on function public.call_queue_list() from public, anon;
revoke all on function public.call_queue_mark(uuid, text, date, text) from public, anon;
grant execute on function public.call_queue_list() to authenticated;
grant execute on function public.call_queue_mark(uuid, text, date, text) to authenticated;

-- ── The morning line and the 15:00 nudge (service role) ─────────────────────────────────────────────────────────────
-- How many rows the page has now; null while the switch is off.
create or replace function public.call_queue_count()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.call_queue_on() then (select count(*)::int from private.call_queue_rows()) end;
$$;

-- From 15:00 Manila, once a day: "📞 {n} calls not made today" with the page link, when rows are still on the page.
-- Every row on the page is untried today (any tap takes it off for at least today). Returns the rows counted, or null
-- when off, before 15:00, or already done today (0 rows still counts as done).
create or replace function public.call_queue_nudge(p_at timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (p_at at time zone 'Asia/Manila')::date;
  v_n int;
begin
  if not app_private.call_queue_on() then return null; end if;
  if extract(hour from p_at at time zone 'Asia/Manila') < 15 then return null; end if;
  insert into public.call_queue_nudges (day) values (v_day) on conflict (day) do nothing;
  if not found then return null; end if;
  select count(*)::int into v_n from private.call_queue_rows();
  update public.call_queue_nudges set rows = v_n where day = v_day;
  if v_n > 0 then
    perform private.call_queue_post('📞 ' || v_n || case when v_n = 1 then ' call' else ' calls' end
      || ' not made today: https://moodeng.app/admin/call-today');
  end if;
  return v_n;
end;
$$;
revoke all on function public.call_queue_count() from public, anon, authenticated;
revoke all on function public.call_queue_nudge(timestamptz) from public, anon, authenticated;
grant execute on function public.call_queue_count() to service_role;
grant execute on function public.call_queue_nudge(timestamptz) to service_role;
