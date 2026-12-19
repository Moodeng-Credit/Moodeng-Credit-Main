-- Follow-up page (/follow-up) for a team helper: who to message today, with their contacts.
--
-- A trusted borrower the team hires to follow up by WhatsApp / Facebook gets one page with three lists.
-- She is NOT an admin: she only gets this page, through a row in app_private.followup_helpers.
--
--   overdue    → borrowers whose payment deadline has passed (most days late first)
--   due_soon   → borrowers with a payment deadline in the next 10 days (soonest first)
--   new_funded → borrowers funded in the last 14 days who have not cashed out yet (newest first)
--   done       → loans fully repaid since she started, this month and last month (Manila), on time vs late,
--                so her pay can be worked out per repaid loan.
--
-- Nothing is stored: every list is computed live, so a row closes by itself. A repaid loan leaves overdue /
-- due soon; a cash-out (public.withdrawals row after the funding) or a repayment takes someone off new_funded.
--
-- Shared rules (same as the affiliate due-soon / overdue lists, 20261211120000 / 20261211140000):
--   Lent, not Paid, not refunded, not a test loan or test user, not Indonesia (loans.market / users.market),
--   never the helper's own loans. Deadline = app_private.loan_past_due_at(l) (next unpaid part for two-part
--   loans, else the end of the due day in the loan's zone).
-- Rows carry names, username, Facebook, WhatsApp (digits only, with whatsapp_verified = they confirmed it), the payment due (owed), all that is left
-- (total_left, more than owed only on a two-part loan) and the dates. Never an email,
-- wallet, user id, loan id, other phone numbers or ID papers. 'key' is an opaque md5 for the page's lists.
--
--   app_private.followup_helpers      → who may open the page (one row per person, added by hand)
--   app_private.followup_board_for(v_me) → the board for that person (jsonb object)
--   public.my_followup_board()        → signed in: {allowed:false} or the board with allowed:true.
--                                        Admins may open it too (no row needed).
--
-- Turn on for one person (run by hand, not part of this file):
--   insert into app_private.followup_helpers (user_id, note) values ('<user id>', '<why>');
-- Turn off:
--   delete from app_private.followup_helpers where user_id = '<user id>';
-- Rollback: drop function public.my_followup_board(); drop function app_private.followup_board_for(uuid);
--           drop function app_private.followup_next_payment(public.loans);
--           drop table app_private.followup_helpers;

create table if not exists app_private.followup_helpers (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- Repaid loans count toward her "done" numbers from here on.
  since timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);
revoke all on app_private.followup_helpers from public, anon, authenticated;

comment on table app_private.followup_helpers is
  'People who may open /follow-up (overdue, due soon and new borrowers with contacts). Added and removed by hand.';

-- What the next payment is. A two-part loan (loans.repayment_schedule): the unpaid rest of the first part
-- that is not covered yet, so the amount matches the day loan_past_due_at gives. Otherwise: all that is left.
create or replace function app_private.followup_next_payment(p_loan public.loans)
returns numeric
language plpgsql
stable
set search_path to ''
as $$
declare
  part jsonb;
  cumulative numeric := 0;
  v_repaid numeric := coalesce(p_loan.repaid_amount, 0);
  v_left numeric := greatest(coalesce(p_loan.total_repayment_amount, 0) - coalesce(p_loan.repaid_amount, 0), 0);
begin
  if p_loan.repayment_schedule is null or jsonb_typeof(p_loan.repayment_schedule) <> 'array' then
    return v_left;
  end if;
  for part in select value from jsonb_array_elements(p_loan.repayment_schedule) loop
    cumulative := cumulative + coalesce((part ->> 'amount')::numeric, 0);
    if v_repaid + 0.005 < cumulative then
      return least(greatest(cumulative - v_repaid, 0), v_left);
    end if;
  end loop;
  return v_left;
exception when others then
  return v_left;
end;
$$;

revoke all on function app_private.followup_next_payment(public.loans) from public, anon, authenticated;

create or replace function app_private.followup_board_for(v_me uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with
  -- Her "done" numbers start when she started; an admin without a row sees this month and last month.
  since as (
    select coalesce(
      (select h.since from app_private.followup_helpers h where h.user_id = v_me),
      (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila'
    ) as at
  ),
  -- Every loan that may show up, with the person's contacts.
  open_loans as (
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
      -- Digits only, so the page can build a wa.me link; anything too short to be a number is dropped.
      case when length(regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g')) >= 8
           then regexp_replace(u.whatsapp_number, '\D', '', 'g') end as whatsapp,
      app_private.loan_past_due_at(l) as past_due_at,
      -- Only a confirmed number gets a message that names the debt (the page words it by this flag).
      (u.whatsapp_verified_at is not null) as whatsapp_verified,
      -- The same zone loan_past_due_at uses, so the dates and the deadline agree.
      case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as tz,
      coalesce(l.repaid_amount, 0) as repaid,
      coalesce(l.funded_at, l.created_at) as funded_at,
      coalesce(l.loan_amount, 0) as amount,
      -- owed = the payment due on that deadline (one part of a two-part loan); total_left = everything still owed.
      app_private.followup_next_payment(l) as owed,
      greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) as total_left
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
  ),
  overdue as (
    -- One row per borrower: their oldest past-due loan sets the days late; owed adds up all their past-due loans.
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans
    from open_loans
    where past_due_at <= now()
    group by user_id
  ),
  due_soon as (
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans
    from open_loans
    where past_due_at > now() and past_due_at <= now() + interval '10 days'
    group by user_id
  ),
  new_funded as (
    -- Funded in the last 14 days, deadline still ahead, nothing paid back yet, and no cash-out since that funding.
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, max(funded_at) as funded_at,
           round(sum(amount)::numeric, 2) as amount, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans
    from open_loans o
    where o.funded_at >= now() - interval '14 days'
      and o.past_due_at > now()
      and o.repaid < 0.005
      and not exists (
        select 1 from public.withdrawals w
        where w.borrower_user_id = o.user_id and w.created_at >= o.funded_at
      )
    group by user_id
  ),
  -- Loans fully repaid since she started, by repaid_at (set by the server when a loan turns Paid).
  -- Only loans that were on her lists: repaid in the 10 days before their (first) deadline, or after it.
  -- A loan paid off earlier than that never showed on Due soon, so it is not her work and is not counted.
  -- Late = paid at or after the deadline, or a part of a two-part loan was paid late, or the due day was
  -- moved (loan_extensions) after the old one had already passed.
  repaid as (
    select
      (l.repaid_at at time zone 'Asia/Manila') as repaid_local,
      (l.repayment_schedule_late_at is not null
       or l.repaid_at >= app_private.loan_past_due_at(l)
       or exists (
         select 1 from public.loan_extensions e
         where e.loan_id = l.id
           and e.created_at >= app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, l.due_timezone)
       )) as late
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    cross join since s
    where v_me is not null
      and l.borrower_user_id <> v_me
      and l.repayment_status::text = 'Paid'
      and l.repaid_at is not null
      and l.repaid_at >= s.at
      and l.repaid_at >= coalesce(app_private.loan_next_part_due_at(l, 0), app_private.loan_past_due_at(l)) - interval '10 days'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
      and l.repaid_at >= (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila'
  ),
  months as (
    select date_trunc('month', now() at time zone 'Asia/Manila') as this_start
  )
  select jsonb_build_object(
    'overdue', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          -- The last day they could pay on time, in the loan's own timezone.
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_late', greatest(1, ((now() at time zone tz)::date - ((past_due_at - interval '1 second') at time zone tz)::date)),
          'owed', owed,
          'total_left', total_left,
          'loans', loans
        ) order by past_due_at asc, owed desc), '[]'::jsonb)
      from overdue
    ),
    'due_soon', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          -- 0 = due today, 1 = tomorrow, ...
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans
        ) order by past_due_at asc, owed desc), '[]'::jsonb)
      from due_soon
    ),
    'new_funded', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'funded_date', (funded_at at time zone tz)::date,
          'amount', amount,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans
        ) order by funded_at desc, amount desc), '[]'::jsonb)
      from new_funded
    ),
    'done', (
      select jsonb_build_object(
        'this_month', jsonb_build_object(
          'on_time', count(*) filter (where r.repaid_local >= m.this_start and not r.late),
          'late', count(*) filter (where r.repaid_local >= m.this_start and r.late)),
        'last_month', jsonb_build_object(
          'on_time', count(*) filter (where r.repaid_local < m.this_start and not r.late),
          'late', count(*) filter (where r.repaid_local < m.this_start and r.late)))
      from months m left join repaid r on true
    )
  );
$$;

revoke all on function app_private.followup_board_for(uuid) from public, anon, authenticated;

create or replace function public.my_followup_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    return jsonb_build_object('allowed', false);
  end if;
  return app_private.followup_board_for(v_me) || jsonb_build_object('allowed', true);
end;
$$;

revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;
