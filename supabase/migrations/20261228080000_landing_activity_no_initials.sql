-- The public feed behind the home page and /funded says nothing that leads to one person.
--
-- George, 28 December 2026: "Fix both" (the recent loans feed and the partner email).
--
-- The rows give the amount, a broad group, the DAY it was funded (Philippine date) and a rounded wait.
-- No initials, no clock time. The wait is rounded because an exact one, added to the time a request was
-- posted, gives the clock time back: up to 90 minutes in steps of 5, then whole hours, then whole days.
--
-- The rows are called "latest" now, not "recent": a page someone still has open or saved finds no "recent"
-- and keeps the example day written in it.
-- Tests: supabase/tests/landing_activity.sh. Safe to run twice.
create or replace function public.landing_activity()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
   with real as (
      select l.loan_amount, lower(coalesce(l.reason, '')) as r, l.funded_at,
             extract(epoch from (l.funded_at - l.created_at)) / 60 as waited
      from loans l
      where l.funded_at is not null
        and coalesce(l.is_test, false) = false
        and l.refunded_at is null
        and coalesce(l.reason, '') not ilike 'Payment plan for%'
        and coalesce(l.reason, '') not ilike 'Paid back in%'
   ), latest as (
      select loan_amount,
             case
                when r ~ '(electric|water bill|wifi|internet|utilit|bills?|rent|dorm|landlord)' then 'Bills and rent'
                when r ~ '(business|store|stock|capital|supply|supplies|goods|sell|restock|client|content)' then 'Business stock'
                when r ~ '(food|grocer|allowance|fare|transport|daily|meals?|rice|milk|diaper)' then 'Food and fare'
                else 'Personal need'
             end as kind,
             (case
                when waited <= 90 then greatest(5, ceil(waited / 5) * 5)
                when waited < 36 * 60 then round(waited / 60) * 60
                else round(waited / 1440) * 1440
             end)::int as about_minutes,
             (funded_at at time zone 'Asia/Manila')::date as funded_on,
             funded_at
      from real
      order by funded_at desc
      limit 6
   )
   select jsonb_build_object(
      'latest', coalesce((select jsonb_agg(jsonb_build_object(
                   'amount', loan_amount, 'kind', kind, 'about_minutes', about_minutes, 'funded_on', funded_on)
                   order by funded_at desc) from latest), '[]'::jsonb),
      'median_minutes_to_fund', (select round(percentile_cont(0.5) within group (order by waited))
                   from real where funded_at >= now() - interval '90 days')
   );
$$;
comment on function public.landing_activity() is
  'Public: the last six funded loans as amount, broad group, day and rounded wait. Never a name, initials, a clock time or an id.';
