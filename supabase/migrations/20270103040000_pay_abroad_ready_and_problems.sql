-- Repay from abroad: the ready check and the problem state (George, 2027-01-01: "build 1 to 4").
--
-- 1. READY CHECK. The seller gives about 15 minutes from the moment the team buys. A borrower who is at work then loses
--    the order, and an order that runs out counts against the team's Binance account. So the borrower taps "I'm ready now"
--    first (pay_abroad_orders.ready_at), the team is told, and the team buys only then. The tap counts for 20 minutes
--    (supabase/functions/_shared/payAbroadOrders.ts, READY_MINUTES).
-- 2. PROBLEM. After "I sent it" three things go wrong in real life: the seller does not confirm, the amount is not the
--    order's, the receipt cannot be read. Until now the team could only stop the order. Now the order can be in state
--    `problem` with which one it is (pay_abroad_orders.problem), and the borrower's card says what is going on and never
--    "pay again".
-- 3. An order with a problem is still a payment on its way: app_private.pay_abroad_keep_on_time keeps its loan from going
--    late, as for sent / told_seller / arrived. Nothing else in that function changes.
-- 4. The rule for the team post "ready to pay from abroad": a person is at their phone for 20 minutes, so it keeps its sound.
--
-- Safe to run twice. Rollback: put the status check and the index back without 'problem' (no order may be in that state),
-- pay_abroad_keep_on_time from 20270102230000_pay_abroad_on_time.sql, drop the two columns,
-- delete from public.team_post_rules where pattern = '^✋ Ready to pay from abroad · ';
set lock_timeout = '5s';

alter table public.pay_abroad_orders add column if not exists ready_at timestamptz;
alter table public.pay_abroad_orders add column if not exists problem text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.pay_abroad_orders'::regclass and conname = 'pay_abroad_orders_problem_check') then
    alter table public.pay_abroad_orders
      add constraint pay_abroad_orders_problem_check check (problem is null or problem in ('seller_waits', 'amount', 'receipt'));
  end if;
end $$;

alter table public.pay_abroad_orders drop constraint if exists pay_abroad_orders_status_check;
alter table public.pay_abroad_orders
  add constraint pay_abroad_orders_status_check
  check (status in ('picked', 'open', 'sent', 'told_seller', 'arrived', 'problem', 'done', 'cancelled', 'expired'));

-- One live order a loan: an order with a problem is live too.
drop index if exists public.pay_abroad_orders_one_live_per_loan;
create unique index pay_abroad_orders_one_live_per_loan
  on public.pay_abroad_orders (loan_id)
  where status in ('picked', 'open', 'sent', 'told_seller', 'arrived', 'problem');

comment on column public.pay_abroad_orders.ready_at is
  'When the borrower last tapped "I''m ready now". The team buys only while it is fresh (20 minutes).';
comment on column public.pay_abroad_orders.problem is
  'With status problem: seller_waits, amount or receipt. Null in every other state.';

-- The same function as in 20270102230000_pay_abroad_on_time.sql, with ONE change: an order in state `problem` counts too.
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
     where x.status in ('sent', 'told_seller', 'arrived', 'problem')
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

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 143, '^✋ Ready to pay from abroad · ', 'act', 'ready to pay from abroad', true, true, 'money_in',
       'payAbroadOrdersRun.ts. A borrower abroad said they are at their phone for the next 20 minutes: buy on Binance now'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^✋ Ready to pay from abroad · ');
