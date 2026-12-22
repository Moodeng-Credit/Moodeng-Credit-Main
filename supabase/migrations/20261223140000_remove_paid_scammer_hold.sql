-- George 2026-12-22: the hold on loans paid to a scammer (20261223110000) was a mistake, they want to repay. Back to how it
-- was: the borrower repays the loan like any other. The five functions below are the ones from before the hold, without the
-- 'paid_scammer' lines (the two call-list ones had it on the live database only). The nine loans were opened by hand the same
-- day: hold cleared, due 2027-01-21, the old dates are in loan_extensions.
set lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.messenger_reminder_candidates()
 RETURNS TABLE(loan_id uuid, user_id uuid, due_on date, kind text, contact_id text, first_name text, facebook_name text, username text, amount_text text, due_text text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.my_extension_warning()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (
      select jsonb_build_object(
        'show', true,
        'days', e.days_extended,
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
      order by e.created_at desc
      limit 1
    ),
    jsonb_build_object('show', false)
  );
$function$;

CREATE OR REPLACE FUNCTION app_private.followup_open_loans(v_me uuid)
 RETURNS TABLE(user_id uuid, first_name text, full_name text, username text, facebook_name text, facebook_url text, whatsapp text, whatsapp_verified boolean, past_due_at timestamp with time zone, tz text, repaid numeric, funded_at timestamp with time zone, amount numeric, owed numeric, total_left numeric, extensions integer, is_overdue boolean, is_soon boolean, is_new boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select
    o.*,
    o.past_due_at <= now() as is_overdue,
    o.past_due_at > now() and o.past_due_at <= now() + interval '10 days' as is_soon,
    -- Funded in the last 14 days, deadline still ahead, nothing paid back yet, and no cash-out since that funding.
    (o.funded_at >= now() - interval '14 days'
     and o.past_due_at > now()
     and o.repaid < 0.005
     and not exists (
       select 1 from public.withdrawals w
       where w.borrower_user_id = o.user_id and w.created_at >= o.funded_at
     )) as is_new
  from (
    select
      l.borrower_user_id as user_id,
      coalesce(nullif(split_part(trim(u.display_name), ' ', 1), ''), nullif(trim(u.username), ''), 'Friend') as first_name,
      nullif(trim(u.display_name), '') as full_name,
      nullif(trim(u.username), '') as username,
      nullif(trim(u.facebook_name), '') as facebook_name,
      coalesce(
        case when u.facebook_profile_url ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_profile_url end,
        case when u.facebook_contact ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_contact end
      ) as facebook_url,
      -- Digits only, so the page can build a wa.me / tel: link; anything too short to be a number is dropped.
      case when length(regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g')) >= 8
           then regexp_replace(u.whatsapp_number, '\D', '', 'g') end as whatsapp,
      -- Only a confirmed number gets a message that names the debt (the page words it by this flag).
      (u.whatsapp_verified_at is not null) as whatsapp_verified,
      app_private.loan_past_due_at(l) as past_due_at,
      -- The same zone loan_past_due_at uses, so the dates and the deadline agree.
      case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as tz,
      coalesce(l.repaid_amount, 0) as repaid,
      coalesce(l.funded_at, l.created_at) as funded_at,
      coalesce(l.loan_amount, 0) as amount,
      -- owed = the payment due on that deadline (one part of a two-part loan); total_left = everything still owed.
      app_private.followup_next_payment(l) as owed,
      greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) as total_left,
      -- How many times the due day was moved (for the card's short summary).
      (select count(*)::integer from public.loan_extensions e where e.loan_id = l.id) as extensions
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    where v_me is not null
      and l.borrower_user_id <> v_me
      and l.loan_status = 'Lent'
      and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
      -- Taken off her lists by hand (app_private.followup_hidden, 20261220250000).
      and not exists (select 1 from app_private.followup_hidden fh where fh.user_id = l.borrower_user_id)
  ) o;
$function$;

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
           app_private.loan_next_due_on(l.id) due_on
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
