-- Follow-up page (/follow-up) for a team helper: who to contact today, with their contacts, what she logged
-- and what she has earned this month.
--
-- A trusted borrower the team hires to follow up by phone / WhatsApp / Facebook gets one page with three lists.
-- She is NOT an admin: she only gets this page, through a row in app_private.followup_helpers.
--
--   overdue    → borrowers whose payment deadline has passed (most days late first)
--   due_soon   → borrowers with a payment deadline in the next 10 days (soonest first)
--   new_funded → borrowers funded in the last 14 days who have not cashed out yet (newest first)
--   done       → loans fully repaid since she started, this month and last month (Manila), on time vs late,
--                and how many of those she can claim (contacted_on_time / contacted_late, rule below).
--   log        → her 30 latest contacts (names only), with "repaid after" when that contact counts for pay
--                (same rule as below).
--   pay        → her pay this month (so far) and last month, from her settings below.
--
-- Lists are computed live, so a row closes by itself. A repaid loan leaves overdue / due soon; a cash-out
-- (public.withdrawals row after the funding) or a repayment takes someone off new_funded.
--
-- Shared rules (same as the affiliate due-soon / overdue lists, 20261211120000 / 20261211140000):
--   Lent, not Paid, not refunded, not a test loan or test user, not Indonesia (loans.market / users.market),
--   never the helper's own loans. Deadline = app_private.loan_past_due_at(l) (next unpaid part for two-part
--   loans, else the end of the due day in the loan's zone).
-- Each row also has a short summary: earlier loans fully repaid (and how many late), when the loan that sets
-- the row was funded and for how much, what was paid so far, how often the due day was moved, and HER newest
-- note about that person. Never income, job, papers, answers, team notes. Rows carry names, username, Facebook, WhatsApp / phone (digits only, with whatsapp_verified = they confirmed
-- it), the payment due (owed), all that is left (total_left, more than owed only on a two-part loan), the
-- dates, and HER OWN latest contact with that person (never another helper's). Never an email, wallet, user
-- id, loan id, other phone numbers or ID papers. 'key' is an opaque md5 for the page's lists; the page sends it
-- back to log a contact and the server finds the person again from the lists.
--
-- Contacts (app_private.followup_contacts): she taps WhatsApp / Call / Facebook or "Log a contact" on a card →
-- public.log_followup_contact(key, channel, list); then "what happened?" → public.save_followup_result.
-- We cannot prove a call happened, so pay follows results:
--   A repaid loan is hers ("credited") when she logged a contact with that borrower from the Overdue or Due
--   soon list, before the loan was fully repaid, at most 10 days before it, and after the loan was funded
--   (app_private.followup_credited). A contact with someone who is ONLY on New (cash-out help) never earns
--   pay. Someone on New who is also due within 10 days is on Due soon too, and counts as that.
--   On trust, not closed by code: logging contacts that never happened, contacts with her own relatives, and a
--   payment the team records late (repaid_at is when we mark it Paid). Set cap_usd, and spot-check.
--
-- Pay (all settings default 0 = that part is off; months are calendar months in Asia/Manila):
--   fixed_usd          → paid every month from her start (this month: the full amount, not prorated)
--   per_loan_usd       → per credited repaid loan in that month
--   on_time_bonus_usd  → when at least on_time_bonus_pct % of loans whose due day fell in that month (from
--                        her start, already past) were fully repaid on time. Added to the total only when
--                        the month is over. A due day moved after it passed stays a miss in its own month.
--   backlog_pct        → % of what was still owed, at her first contact, on loans that were ALREADY overdue
--                        when she started and were fully repaid that month, credited to her. (There is no
--                        per-payment ledger with amounts for every repay path, so only fully repaid loans
--                        count.) Such a loan also earns the per-loan amount.
--   cap_usd            → most she can earn in a month (0 = no cap)
--   Nothing is stored per month: "last month" is worked out again on every load, so read it and pay in the
--   first days of the new month, before changing her settings.
--
--   app_private.followup_helpers        → who may open the page + her pay settings (added by hand)
--   app_private.followup_contacts       → her logged contacts (only through the two functions below)
--   app_private.followup_board_for(v_me) → the board for that person (jsonb object)
--   public.my_followup_board()          → signed in: {allowed:false} or the board with allowed:true.
--                                         Admins may open it too (no row needed; pay is off for them).
--   public.admin_followup_board(p_who)  → admin only: a helper's board (read-only, @username or id).
--   public.log_followup_contact / public.save_followup_result → helper (or admin) logs a contact / its result.
--
-- Turn on for one person (run by hand, not part of this file):
--   insert into app_private.followup_helpers (user_id, note) values ('<user id>', '<why>');
-- Set her pay, e.g. $40 a month + $0.75 per repaid loan + $15 at 95% on time + 10% of old overdue loans,
-- at most $100 a month:
--   update app_private.followup_helpers
--      set fixed_usd = 40, per_loan_usd = 0.75, on_time_bonus_usd = 15, on_time_bonus_pct = 95,
--          backlog_pct = 10, cap_usd = 100
--    where user_id = '<user id>';
-- Turn off:
--   delete from app_private.followup_helpers where user_id = '<user id>';
-- Rollback: drop function public.admin_followup_board(text); drop function public.save_followup_result(bigint, text, date, text);
--           drop function public.log_followup_contact(text, text, text); drop function public.my_followup_board();
--           drop function app_private.followup_board_for(uuid); drop function app_private.followup_pay_month(uuid, timestamptz, timestamptz, integer);
--           drop function app_private.followup_credited(uuid, uuid, timestamptz, timestamptz);
--           drop function app_private.followup_open_loans(uuid); drop function app_private.followup_repaid_late(public.loans); drop function app_private.followup_next_payment(public.loans);
--           drop table app_private.followup_contacts; drop table app_private.followup_helpers;

create table if not exists app_private.followup_helpers (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- Repaid loans count toward her "done" numbers and pay from here on.
  since timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);
alter table app_private.followup_helpers add column if not exists fixed_usd numeric not null default 0;
alter table app_private.followup_helpers add column if not exists per_loan_usd numeric not null default 0;
alter table app_private.followup_helpers add column if not exists on_time_bonus_usd numeric not null default 0;
alter table app_private.followup_helpers add column if not exists on_time_bonus_pct numeric not null default 95;
alter table app_private.followup_helpers add column if not exists backlog_pct numeric not null default 0;
alter table app_private.followup_helpers add column if not exists cap_usd numeric not null default 0;
revoke all on app_private.followup_helpers from public, anon, authenticated;

comment on table app_private.followup_helpers is
  'People who may open /follow-up (overdue, due soon and new borrowers with contacts) and their pay settings (0 = off). Added and removed by hand.';

create table if not exists app_private.followup_contacts (
  id bigint generated always as identity primary key,
  helper_user_id uuid not null references public.users(id) on delete cascade,
  borrower_user_id uuid not null references public.users(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'call', 'facebook', 'logged')),
  list text not null check (list in ('overdue', 'soon', 'new')),
  result text check (result in ('no_answer', 'will_pay', 'cant_pay', 'wrong_number', 'talked')),
  promise_date date,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  result_at timestamptz
);
-- What that person still owed in all when she logged the contact. Pay for old overdue loans is a share of
-- this, so money paid back before her first contact never earns her anything.
alter table app_private.followup_contacts add column if not exists left_then numeric;
create index if not exists followup_contacts_helper_borrower_idx
  on app_private.followup_contacts (helper_user_id, borrower_user_id, created_at desc);
revoke all on app_private.followup_contacts from public, anon, authenticated;

comment on table app_private.followup_contacts is
  'Contacts a follow-up helper logged from /follow-up (tap on WhatsApp / Call / Facebook or "Log a contact") and what happened.';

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

-- Late for a fully repaid loan: paid at or after the deadline, or a part of a two-part loan was paid late, or
-- the due day was moved (loan_extensions) after the old one had already passed. One place for the rule: the
-- board's "done" numbers and the "repaid N loans before, M late" line both use it.
create or replace function app_private.followup_repaid_late(p_loan public.loans)
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select p_loan.repayment_schedule_late_at is not null
      or p_loan.repaid_at >= app_private.loan_past_due_at(p_loan)
      or exists (
        select 1 from public.loan_extensions e
        where e.loan_id = p_loan.id
          and e.created_at >= app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, p_loan.due_timezone)
      );
$$;

revoke all on function app_private.followup_repaid_late(public.loans) from public, anon, authenticated;

-- Every open loan that may show up for v_me, with the person's contacts and which lists it puts them on.
-- One place for the list rules: the board and log_followup_contact both read it.
-- Dropped first: its columns changed while this file was being written (create or replace cannot change them).
drop function if exists app_private.followup_open_loans(uuid);
create or replace function app_private.followup_open_loans(v_me uuid)
returns table (
  user_id uuid, first_name text, full_name text, username text, facebook_name text, facebook_url text,
  whatsapp text, whatsapp_verified boolean, past_due_at timestamptz, tz text, repaid numeric,
  funded_at timestamptz, amount numeric, owed numeric, total_left numeric, extensions integer,
  is_overdue boolean, is_soon boolean, is_new boolean
)
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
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
  ) o;
$$;

revoke all on function app_private.followup_open_loans(uuid) from public, anon, authenticated;

-- The one attribution rule: a loan fully repaid at p_repaid_at is the helper's when she logged a contact with
-- that borrower from Overdue or Due soon, before the repayment, at most 10 days before it, after the funding.
create or replace function app_private.followup_credited(p_helper uuid, p_borrower uuid, p_repaid_at timestamptz, p_funded_at timestamptz)
returns boolean
language sql
stable
set search_path to ''
as $$
  select p_helper is not null and p_repaid_at is not null and exists (
    select 1 from app_private.followup_contacts c
    where c.helper_user_id = p_helper
      and c.borrower_user_id = p_borrower
      and c.list in ('overdue', 'soon')
      and c.created_at < p_repaid_at
      and c.created_at >= p_repaid_at - interval '10 days'
      and (p_funded_at is null or c.created_at >= p_funded_at)
  );
$$;

revoke all on function app_private.followup_credited(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Her pay for one Manila month [p_start, p_end). p_loans = credited repaid loans that month (from the board's
-- repaid list, so it always equals contacted_on_time + contacted_late). No helper row → everything 0.
create or replace function app_private.followup_pay_month(v_me uuid, p_start timestamptz, p_end timestamptz, p_loans integer)
returns jsonb
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $$
declare
  h app_private.followup_helpers%rowtype;
  v_due integer := 0;
  v_ok integer := 0;
  v_pct numeric;
  v_fixed numeric := 0;
  v_per_loan numeric := 0;
  v_bonus numeric := 0;
  v_on_track boolean := false;
  v_recovered numeric := 0;
  v_backlog numeric := 0;
  v_total numeric := 0;
  -- The bonus is added to the total only once the month is over; before that it is shown as "on track".
  v_month_over boolean := p_end <= now();
begin
  select * into h from app_private.followup_helpers where user_id = v_me;
  if not found then
    return jsonb_build_object(
      'fixed', 0, 'per_loan_rate', 0, 'loans', 0, 'per_loan_total', 0, 'on_time_pct', null, 'on_time_target', 0,
      'bonus_rate', 0, 'bonus_on_track', false, 'bonus_counted', false, 'bonus', 0, 'backlog_pct', 0, 'backlog_recovered', 0,
      'backlog_total', 0, 'total', 0, 'cap', 0, 'payable', 0);
  end if;

  -- A month that ended before she started pays no fixed part; this month pays it in full.
  v_fixed := case when p_end <= h.since then 0 else round(coalesce(h.fixed_usd, 0), 2) end;
  v_per_loan := round(coalesce(p_loans, 0) * coalesce(h.per_loan_usd, 0), 2);

  -- On time: loans whose due day ended inside this month, after her start and already past.
  -- A loan whose due day was moved AFTER it had passed stays in the month of the day it missed and counts as
  -- not on time, so a late extension can never take a missed loan out of the month or lift the percentage.
  select count(*), count(*) filter (where x.on_time)
    into v_due, v_ok
  from (
    select
      (l.repayment_status::text = 'Paid'
       and l.repaid_at is not null
       and l.repaid_at < d.deadline
       and l.repayment_schedule_late_at is null
       and m.missed_at is null) as on_time
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    cross join lateral (
      select min(app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, l.due_timezone)) as missed_at
      from public.loan_extensions e
      where e.loan_id = l.id
        and e.created_at >= app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, l.due_timezone)
    ) m
    cross join lateral (
      select coalesce(m.missed_at, app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone)) as deadline
    ) d
    where l.borrower_user_id <> v_me
      and l.loan_status = 'Lent'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
      and d.deadline >= p_start
      and d.deadline < p_end
      and d.deadline >= h.since
      and d.deadline <= now()
  ) x;
  if v_due > 0 then
    v_pct := round(100.0 * v_ok / v_due, 1);
  end if;
  -- Decided on the rounded number the page shows, so "95.0%" never reads "not yet".
  v_on_track := v_pct is not null and v_pct >= coalesce(h.on_time_bonus_pct, 95);
  v_bonus := case when v_on_track and v_month_over then round(coalesce(h.on_time_bonus_usd, 0), 2) else 0 end;

  -- Old overdue loans: already past their last due day and not fully repaid when she started, fully repaid
  -- this month and credited to her. What counts is what the person still owed at her FIRST contact for that
  -- loan (never more than the loan's total), so money paid back before she called earns nothing.
  select coalesce(sum(least(coalesce(l.total_repayment_amount, 0),
                            coalesce(fc.left_then, l.total_repayment_amount, 0))), 0)
    into v_recovered
  from public.loans l
  join public.users u on u.id = l.borrower_user_id
  left join lateral (
    select c.left_then
    from app_private.followup_contacts c
    where c.helper_user_id = v_me
      and c.borrower_user_id = l.borrower_user_id
      and c.created_at < l.repaid_at
      and c.created_at >= coalesce(l.funded_at, l.created_at)
    order by c.created_at asc, c.id asc
    limit 1
  ) fc on true
  where l.borrower_user_id <> v_me
    and l.loan_status = 'Lent'
    and l.refunded_at is null
    and not coalesce(l.is_test, false)
    and not coalesce(u.is_test, false)
    and l.market is distinct from 'ID'
    and u.market is distinct from 'ID'
    and app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) < h.since
    and l.repayment_status::text = 'Paid'
    and l.repaid_at > h.since
    and l.repaid_at >= p_start
    and l.repaid_at < p_end
    and app_private.followup_credited(v_me, l.borrower_user_id, l.repaid_at, coalesce(l.funded_at, l.created_at));
  v_recovered := round(v_recovered, 2);
  v_backlog := round(v_recovered * coalesce(h.backlog_pct, 0) / 100, 2);

  v_total := round(v_fixed + v_per_loan + v_bonus + v_backlog, 2);
  return jsonb_build_object(
    'fixed', v_fixed,
    'per_loan_rate', round(coalesce(h.per_loan_usd, 0), 2),
    'loans', coalesce(p_loans, 0),
    'per_loan_total', v_per_loan,
    'on_time_pct', v_pct,
    'on_time_target', coalesce(h.on_time_bonus_pct, 95),
    'bonus_rate', round(coalesce(h.on_time_bonus_usd, 0), 2),
    'bonus_on_track', v_on_track,
    'bonus_counted', v_month_over,
    'bonus', v_bonus,
    'backlog_pct', coalesce(h.backlog_pct, 0),
    'backlog_recovered', v_recovered,
    'backlog_total', v_backlog,
    'total', v_total,
    'cap', round(coalesce(h.cap_usd, 0), 2),
    'payable', case when coalesce(h.cap_usd, 0) > 0 then least(v_total, round(h.cap_usd, 2)) else v_total end
  );
end;
$$;

revoke all on function app_private.followup_pay_month(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;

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
  open_loans as (
    select * from app_private.followup_open_loans(v_me)
  ),
  overdue as (
    -- One row per borrower: their oldest past-due loan sets the days late; owed adds up all their past-due loans.
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_overdue
    group by user_id
  ),
  due_soon as (
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_soon
    group by user_id
  ),
  new_funded as (
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, max(funded_at) as funded_at,
           round(sum(amount)::numeric, 2) as amount, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_new
    group by user_id
  ),
  -- HER latest contact with each person (never another helper's), how many in the last 30 days, and on how
  -- many Manila days (tries: two calls on one day are one try).
  mine as (
    select
      c.borrower_user_id as user_id,
      jsonb_build_object(
        'last_contact_at', c.created_at,
        'last_channel', c.channel,
        'last_result', c.result,
        'last_promise_date', c.promise_date,
        'last_contact_id', c.id,
        'contacts', c.n30,
        'tries', c.tries,
        'contacted_today', (c.created_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date
      ) as j
    from (
      select distinct on (x.borrower_user_id) x.*
      from (
        select c0.*,
               count(*) filter (where c0.created_at >= now() - interval '30 days')
                 over (partition by c0.borrower_user_id) as n30,
               (select count(distinct (c1.created_at at time zone 'Asia/Manila')::date)
                  from app_private.followup_contacts c1
                 where c1.helper_user_id = v_me and c1.borrower_user_id = c0.borrower_user_id
                   and c1.created_at >= now() - interval '30 days') as tries
        from app_private.followup_contacts c0
        where c0.helper_user_id = v_me
      ) x
      order by x.borrower_user_id, x.created_at desc, x.id desc
    ) c
  ),
  -- A short summary of each person on her lists: their earlier fully repaid loans (how many late, same rule as
  -- "done"), and HER newest note about them (never another helper's).
  -- "Before" = repaid before their oldest open loan was funded (two loans at once do not count each other).
  first_open as (
    select o.user_id, min(o.funded_at) as funded_at from open_loans o group by o.user_id
  ),
  history as (
    select l.borrower_user_id as user_id, count(*)::integer as loans_repaid,
           count(*) filter (where app_private.followup_repaid_late(l))::integer as loans_repaid_late
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    join first_open fo on fo.user_id = l.borrower_user_id
    where (l.repaid_at is null or l.repaid_at <= fo.funded_at)
      and l.loan_status = 'Lent'
      and l.repayment_status::text = 'Paid'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
    group by l.borrower_user_id
  ),
  my_notes as (
    select distinct on (c.borrower_user_id) c.borrower_user_id as user_id, c.note, c.created_at
    from app_private.followup_contacts c
    where v_me is not null and c.helper_user_id = v_me
      and nullif(trim(coalesce(c.note, '')), '') is not null
    order by c.borrower_user_id, c.created_at desc, c.id desc
  ),
  -- A helper (any helper) marked this number as not theirs, and the person has not confirmed a number since.
  -- It stays true after her later contacts, so nothing that names the debt is offered for that number again.
  wrong as (
    select distinct c.borrower_user_id as user_id
    from app_private.followup_contacts c
    join public.users u on u.id = c.borrower_user_id
    where c.result = 'wrong_number'
      and (u.whatsapp_verified_at is null or c.created_at > u.whatsapp_verified_at)
  ),
  summary as (
    select o.user_id, jsonb_build_object(
      'loans_repaid', coalesce(h.loans_repaid, 0),
      'loans_repaid_late', coalesce(h.loans_repaid_late, 0),
      'my_last_note', n.note,
      'my_last_note_at', n.created_at,
      'wrong_number', (w.user_id is not null)
    ) as j
    from (select distinct user_id from open_loans) o
    left join history h on h.user_id = o.user_id
    left join my_notes n on n.user_id = o.user_id
    left join wrong w on w.user_id = o.user_id
  ),
  no_contact as (
    select jsonb_build_object(
      'last_contact_at', null, 'last_channel', null, 'last_result', null, 'last_promise_date', null,
      'last_contact_id', null, 'contacts', 0, 'tries', 0, 'contacted_today', false) as j
  ),
  -- Loans fully repaid since she started, by repaid_at (set by the server when a loan turns Paid).
  -- Only loans that were on her lists: repaid in the 10 days before their (first) deadline, or after it.
  -- A loan paid off earlier than that never showed on Due soon, so it is not her work and is not counted.
  -- Late = paid at or after the deadline, or a part of a two-part loan was paid late, or the due day was
  -- moved (loan_extensions) after the old one had already passed.
  -- contacted = credited to her (app_private.followup_credited); those are the loans her pay counts.
  repaid as (
    select
      (l.repaid_at at time zone 'Asia/Manila') as repaid_local,
      app_private.followup_repaid_late(l) as late,
      app_private.followup_credited(v_me, l.borrower_user_id, l.repaid_at, coalesce(l.funded_at, l.created_at)) as contacted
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
  ),
  counts as (
    select
      count(*) filter (where r.repaid_local >= m.this_start and not r.late) as this_on_time,
      count(*) filter (where r.repaid_local >= m.this_start and r.late) as this_late,
      count(*) filter (where r.repaid_local >= m.this_start and not r.late and r.contacted) as this_c_on_time,
      count(*) filter (where r.repaid_local >= m.this_start and r.late and r.contacted) as this_c_late,
      count(*) filter (where r.repaid_local < m.this_start and not r.late) as last_on_time,
      count(*) filter (where r.repaid_local < m.this_start and r.late) as last_late,
      count(*) filter (where r.repaid_local < m.this_start and not r.late and r.contacted) as last_c_on_time,
      count(*) filter (where r.repaid_local < m.this_start and r.late and r.contacted) as last_c_late,
      min(m.this_start) as this_start
    from months m left join repaid r on true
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
          -- The number she dials: the same digits as whatsapp.
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          -- The last day they could pay on time, in the loan's own timezone.
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_late', greatest(1, ((now() at time zone tz)::date - ((past_due_at - interval '1 second') at time zone tz)::date)),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by past_due_at asc, owed desc), '[]'::jsonb)
      from overdue left join mine c using (user_id) left join summary s using (user_id)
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
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          -- 0 = due today, 1 = tomorrow, ...
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by past_due_at asc, owed desc), '[]'::jsonb)
      from due_soon left join mine c using (user_id) left join summary s using (user_id)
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
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'funded_date', (funded_at at time zone tz)::date,
          'amount', amount,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by funded_at desc, amount desc), '[]'::jsonb)
      from new_funded left join mine c using (user_id) left join summary s using (user_id)
    ),
    'done', (
      select jsonb_build_object(
        'this_month', jsonb_build_object('on_time', this_on_time, 'late', this_late,
                                         'contacted_on_time', this_c_on_time, 'contacted_late', this_c_late),
        'last_month', jsonb_build_object('on_time', last_on_time, 'late', last_late,
                                         'contacted_on_time', last_c_on_time, 'contacted_late', last_c_late))
      from counts
    ),
    'log', (
      select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb)
      from (
        select c.id, c.created_at, jsonb_build_object(
          'id', c.id,
          'name', coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.username), ''), 'Friend'),
          'channel', c.channel,
          'list', c.list,
          'result', c.result,
          'promise_date', c.promise_date,
          'note', c.note,
          'created_at', c.created_at,
          -- Same rule as her pay: an Overdue / Due soon contact, a real (not test, not refunded) loan funded
          -- before it and fully repaid within 10 days after it.
          'repaid_after', c.list in ('overdue', 'soon') and exists (
            select 1 from public.loans l
            where l.borrower_user_id = c.borrower_user_id
              and l.repayment_status::text = 'Paid'
              and l.refunded_at is null
              and not coalesce(l.is_test, false)
              and l.market is distinct from 'ID'
              and coalesce(l.funded_at, l.created_at) <= c.created_at
              and l.repaid_at > c.created_at
              and l.repaid_at <= c.created_at + interval '10 days')
        ) as j
        from app_private.followup_contacts c
        join public.users u on u.id = c.borrower_user_id
        where v_me is not null and c.helper_user_id = v_me
        order by c.created_at desc, c.id desc
        limit 30
      ) x
    ),
    'pay', (
      select jsonb_build_object(
        'enabled', coalesce((
          select h.fixed_usd > 0 or h.per_loan_usd > 0 or h.on_time_bonus_usd > 0 or h.backlog_pct > 0
          from app_private.followup_helpers h where h.user_id = v_me), false),
        'this_month', app_private.followup_pay_month(
          v_me,
          k.this_start at time zone 'Asia/Manila',
          (k.this_start + interval '1 month') at time zone 'Asia/Manila',
          (k.this_c_on_time + k.this_c_late)::integer),
        'last_month', app_private.followup_pay_month(
          v_me,
          (k.this_start - interval '1 month') at time zone 'Asia/Manila',
          k.this_start at time zone 'Asia/Manila',
          (k.last_c_on_time + k.last_c_late)::integer))
      from counts k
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

-- Admin only: a helper's board, read-only (@username or user id). Viewing never logs anything as her.
create or replace function public.admin_followup_board(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
  v_username text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id, username into v_id, v_username from public.users where id = v_who::uuid;
  else
    select id, username into v_id, v_username from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_id) then
    raise exception '% is not a follow-up helper', p_who using errcode = 'P0002';
  end if;
  return app_private.followup_board_for(v_id)
    || jsonb_build_object('allowed', true, 'viewing', coalesce(nullif(trim(v_username), ''), v_who));
end;
$$;

revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;

-- She tapped WhatsApp / Call / Facebook (or "Log a contact") on a card. p_key is the card's key; the person is
-- found again among the people on her lists right now. p_list is what her page showed and is only checked
-- for shape: the list stored is the one the person is on now (overdue, else soon, else new), so a contact
-- can never claim the Overdue / Due soon lists for someone who is only New.
-- The same channel for the same person within 30 minutes is one contact (its id comes back).
create or replace function public.log_followup_contact(p_key text, p_channel text, p_list text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_borrower uuid;
  v_overdue boolean;
  v_soon boolean;
  v_new boolean;
  v_list text;
  v_left numeric;
  v_id bigint;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('whatsapp', 'call', 'facebook', 'logged') then
    raise exception 'bad channel' using errcode = '22023';
  end if;
  if p_list is null or p_list not in ('overdue', 'soon', 'new') then
    raise exception 'bad list' using errcode = '22023';
  end if;

  select o.user_id, bool_or(o.is_overdue), bool_or(o.is_soon), bool_or(o.is_new), round(sum(o.total_left)::numeric, 2)
    into v_borrower, v_overdue, v_soon, v_new, v_left
  from app_private.followup_open_loans(v_me) o
  where (o.is_overdue or o.is_soon or o.is_new)
    and md5(o.user_id::text || 'followup') = p_key
  group by o.user_id
  limit 1;
  if v_borrower is null then
    raise exception 'not on your lists' using errcode = 'P0002';
  end if;

  -- Someone who is on Overdue or Due soon counts as that, whichever tab she tapped from (a person can be on
  -- New and Due soon at once, and her pay must not depend on the tab).
  v_list := case
    when v_overdue then 'overdue'
    when v_soon then 'soon'
    else 'new'
  end;

  select c.id into v_id
  from app_private.followup_contacts c
  where c.helper_user_id = v_me
    and c.borrower_user_id = v_borrower
    and c.channel = p_channel
    and c.created_at >= now() - interval '30 minutes'
  order by c.created_at desc, c.id desc
  limit 1;
  if v_id is null then
    insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list, left_then)
    values (v_me, v_borrower, p_channel, v_list, v_left)
    returning id into v_id;
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.log_followup_contact(text, text, text) from public, anon;
grant execute on function public.log_followup_contact(text, text, text) to authenticated;

-- "What happened?" for one of her own contacts, within 7 days of it. A promise day is kept only for
-- will_pay, from today to 60 days ahead (Manila).
create or replace function public.save_followup_result(p_contact_id bigint, p_result text, p_promise_date date default null, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_created timestamptz;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_promise date;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_result is null or p_result not in ('no_answer', 'will_pay', 'cant_pay', 'wrong_number', 'talked') then
    raise exception 'bad result' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'note too long' using errcode = '22023';
  end if;
  if p_result = 'will_pay' and p_promise_date is not null then
    if p_promise_date < v_today or p_promise_date > v_today + 60 then
      raise exception 'promise day must be from today to 60 days ahead' using errcode = '22023';
    end if;
    v_promise := p_promise_date;
  end if;

  select c.created_at into v_created
  from app_private.followup_contacts c
  where c.id = p_contact_id and c.helper_user_id = v_me
  for update;
  if v_created is null then
    raise exception 'contact not found' using errcode = 'P0002';
  end if;
  if v_created < now() - interval '7 days' then
    raise exception 'too late to change this contact' using errcode = '22023';
  end if;

  update app_private.followup_contacts
     set result = p_result, promise_date = v_promise, note = v_note, result_at = now()
   where id = p_contact_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.save_followup_result(bigint, text, date, text) from public, anon;
grant execute on function public.save_followup_result(bigint, text, date, text) to authenticated;
