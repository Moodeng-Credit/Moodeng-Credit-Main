-- Repay from abroad: a payment that is on its way does not make the loan late (George, 2027-01-01: "if they choose to send
-- the money a minute before their deadline, we have to extend the grace period until it gets finished. So it has to be
-- automatic").
--
-- From "I sent it" until the USDC is in the borrower's wallet it can take an hour or more: the seller has to release the
-- USDT and the team has to send it on. A borrower who sent the money before the loan was due must not be told "overdue",
-- locked out or counted as late for that wait.
--
-- "Late" is decided in about sixty places (one central SQL function with 45 callers, 18 more that work it out themselves,
-- and the same rule again in the edge functions and the app). So none of them is changed. The loan's DUE DAY moves
-- instead, one day at a time, exactly as the company-pay-day move does it (app_private.agency_move_loans): a row in
-- loan_extensions, due_date + 1 day on the loan's own clock, due_moved_days + 1. Every late check then reads the new day.
--
-- When a day is added, for an order in sent / told_seller / arrived:
--   * the receipt came BEFORE the loan's deadline (sent after it = late, as for everyone),
--   * the deadline is still ahead and less than 26 hours away: a move made after the deadline would not undo "late",
--   * the loan is open, and not a loan paid in parts (its next part's own day counts, which this does not move),
--   * at most 3 days for one order. After that the loan can go late: three days is a stuck payment, and a person looks.
-- It runs at the tap "I sent it" (the server function calls it) and every hour while the order runs.
--
-- What it does not do: it is not taken back when the team stops an order or finds the receipt wrong. Only the team can
-- open an order, and it is capped at 3 days. The vault's own clock on chain does not know about it (as with every move).
--
-- Safe to run twice. Rollback: select cron.unschedule('pay-abroad-on-time-hourly'); delete from private.cron_tasks where
-- jobname = 'pay-abroad-on-time-hourly'; drop function public.pay_abroad_keep_on_time(uuid);
-- drop function app_private.pay_abroad_keep_on_time(uuid, interval); alter table public.pay_abroad_orders drop column due_moved_days;
set lock_timeout = '5s';

alter table public.pay_abroad_orders
  add column if not exists due_moved_days integer not null default 0 check (due_moved_days between 0 and 3);

comment on column public.pay_abroad_orders.due_moved_days is
  'Days this order moved the loan''s due day while the payment was on its way (app_private.pay_abroad_keep_on_time). 3 at most.';

create or replace function app_private.pay_abroad_keep_on_time(p_order uuid default null, p_near interval default interval '26 hours')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
  l public.loans%rowtype;
  v_tz text;
  v_deadline timestamptz;
  v_new timestamptz;
  v_moved integer := 0;
begin
  for o in
    select x.id, x.loan_id, x.sent_at
      from public.pay_abroad_orders x
     where x.status in ('sent', 'told_seller', 'arrived')
       and x.sent_at is not null
       and x.due_moved_days < 3
       and (p_order is null or x.id = p_order)
     order by x.id
  loop
    begin
      select * into l from public.loans y where y.id = o.loan_id for update;
      continue when not found
        or l.loan_status is distinct from 'Lent' or l.repayment_status = 'Paid' or l.refunded_at is not null
        or not (l.repayment_schedule is null or jsonb_typeof(l.repayment_schedule) <> 'array' or jsonb_array_length(l.repayment_schedule) = 0);
      v_deadline := app_private.loan_past_due_at(l);
      -- Sent before the deadline, the deadline still ahead, and near.
      continue when v_deadline is null or o.sent_at >= v_deadline or now() >= v_deadline or v_deadline - now() > p_near;
      v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
      -- A whole day on the loan's clock, exactly as the team's, the borrower's and the company's moves.
      v_new := ((l.due_date at time zone v_tz) + make_interval(days => 1)) at time zone v_tz;
      insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
      values (l.id, null, l.due_date, v_new, 1, 'Payment from abroad on its way');
      update public.loans set due_date = v_new, due_moved_days = due_moved_days + 1 where id = l.id;
      update public.pay_abroad_orders set due_moved_days = due_moved_days + 1, updated_at = now() where id = o.id;
      v_moved := v_moved + 1;
    exception when others then
      -- One loan that cannot be moved never stops the others, and never the borrower's "I sent it".
      raise warning 'pay_abroad_keep_on_time(order %): %', o.id, sqlerrm;
    end;
  end loop;
  return v_moved;
end;
$$;
revoke all on function app_private.pay_abroad_keep_on_time(uuid, interval) from public, anon, authenticated;

-- The server function calls it at "I sent it", through the API, which only sees the public schema.
create or replace function public.pay_abroad_keep_on_time(p_order uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  select app_private.pay_abroad_keep_on_time(p_order);
$$;
revoke all on function public.pay_abroad_keep_on_time(uuid) from public, anon, authenticated;
grant execute on function public.pay_abroad_keep_on_time(uuid) to service_role;

-- Every hour while an order runs. It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pay-abroad-on-time-hourly', '40 * * * *', 'select app_private.pay_abroad_keep_on_time()');
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('pay-abroad-on-time-hourly', 60, 40, null, '40 * * * *', 100)
    on conflict (jobname) do nothing;
    perform private.cron_fold('pay-abroad-on-time-hourly');
  end if;
end
$cron$;
