-- "Call today" (owner, 2026-12-22): a borrower whose loan is on hold as 'paid_scammer' already paid someone who
-- pretended to be us, and is not asked to pay again (20261223110000). The list still told the team to phone one of them
-- as late and silent. They stay on it only when they asked us for a call themselves (kind 1).
-- The team's morning message (call_today_list) reads silent_late_borrowers directly, so that skips them too.
-- ROLLBACK: re-create both functions from 20261220200000_call_queue.sql.

create or replace function private.call_queue_rows()
returns table(kind int, loan_id uuid, user_id uuid, name text, username text, owed numeric, days_late int, due_on date,
              phone text, phone_wrong boolean, night boolean, prefer text, messenger boolean, whatsapp boolean, tried int,
              promised_on date, total numeric, repaid numeric, schedule jsonb, discount_amount numeric, discount_state text)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (now() at time zone 'Asia/Manila')::date d),
  open_loans as (
    select l.id, l.borrower_user_id uid, coalesce(l.total_repayment_amount, 0) total, coalesce(l.repaid_amount, 0) repaid,
           l.repayment_schedule schedule,
           greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) owed,
           app_private.loan_next_due_on(l.id) due_on,
           l.on_hold_reason is not distinct from 'paid_scammer' paid_scammer
      from public.loans l
     where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial') and coalesce(l.is_test, false) = false
  ),
  taps as (
    select o.user_id uid,
           (count(*) filter (where o.outcome in ('reached', 'no_answer', 'wrong_number')))::int tried,
           bool_or(o.outcome = 'no_answer' and (o.created_at at time zone 'Asia/Manila')::date = (select t.d from t)) no_answer_today,
           (array_agg(o.promised_on order by o.created_at desc, o.id desc) filter (where o.outcome = 'reached'))[1] promised_on
      from public.call_outcomes o
      join open_loans ol on ol.id = o.loan_id
     group by o.user_id
  ),
  asked as (select distinct a.loan_id from public.reminder_answers a where a.answer = 'call' and a.handled_at is null),
  silent as (select s.loan_id, s.days_late from private.silent_late_borrowers() s),
  c as (
    select ol.*, greatest(t.d - ol.due_on, 0) late, coalesce(tp.tried, 0) tried, coalesce(tp.no_answer_today, false) no_answer_today,
           tp.promised_on,
           case when ak.loan_id is not null then 1
                when tp.promised_on < t.d and ol.due_on < t.d then 2
                when si.loan_id is not null and si.days_late <= 30 then 3 end kind,
           t.d today
      from open_loans ol
      cross join t
      left join taps tp on tp.uid = ol.uid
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
       and (c.kind = 1 or not c.paid_scammer)
       and not c.no_answer_today
       and not coalesce(c.kind = 3 and c.promised_on >= c.today, false)
     order by c.uid, c.kind, c.late desc, c.owed desc
  ),
  w as (select o.*, app_private.call_number_wrong_at(o.uid) is not null wrong from one o)
  select o.kind, o.id, o.uid, app_private.reminder_name(o.uid), u.username, o.owed, o.late, o.due_on,
         case when o.wrong then null else app_private.call_phone(o.uid) end, o.wrong,
         coalesce(u.reach ->> 'awake' = 'night', false), u.reach ->> 'prefer',
         u.messenger_verified_at is not null and u.messenger_psid is not null, u.whatsapp_verified_at is not null,
         o.tried, case when o.kind = 2 then o.promised_on end,
         o.total, o.repaid, o.schedule, d.amount, d.state
    from w o
    join public.users u on u.id = o.uid
    left join public.loan_fee_discounts d on d.loan_id = o.id
   order by o.kind, o.late desc, o.owed desc;
$$;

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
       and l.on_hold_reason is distinct from 'paid_scammer'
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
