-- Public, anonymous activity for the home page's "Happening on Moodeng" block (2026-11-29).
-- George: totals like "100+ loans" look small and nobody believes round marketing numbers, so the
-- page shows what just happened instead. Returns no names, no ids, no free text: only the amount,
-- a broad category worked out from the reason, how long funding took, and when. Health-related
-- reasons fall under "Personal need" (the page never shows health examples).
create or replace function public.landing_activity()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
   with real as (
      select loan_amount, lower(coalesce(reason, '')) as r, created_at, funded_at, due_date, repaid_at
      from loans
      where funded_at is not null
        and coalesce(is_test, false) = false
        and refunded_at is null
        and coalesce(reason, '') not ilike 'Payment plan for%'
        and coalesce(reason, '') not ilike 'Paid back in%'
   ), recent as (
      select loan_amount,
             case
                when r ~ '(electric|water bill|wifi|internet|utilit|bills?|rent|dorm|landlord)' then 'Bills and rent'
                when r ~ '(business|store|stock|capital|supply|supplies|goods|sell|restock|client|content)' then 'Business stock'
                when r ~ '(food|grocer|allowance|fare|transport|daily|meals?|rice|milk|diaper)' then 'Food and fare'
                else 'Personal need'
             end as kind,
             greatest(1, round(extract(epoch from (funded_at - created_at)) / 60))::int as minutes_to_fund,
             funded_at
      from real
      order by funded_at desc
      limit 6
   )
   select jsonb_build_object(
      'recent', coalesce((select jsonb_agg(jsonb_build_object(
                   'amount', loan_amount, 'kind', kind, 'minutes_to_fund', minutes_to_fund, 'funded_at', funded_at)
                   order by funded_at desc) from recent), '[]'::jsonb),
      'funded_last_24_hours', (select count(*) from real where funded_at >= now() - interval '24 hours'),
      'funded_last_30_days', (select count(*) from real where funded_at >= now() - interval '30 days'),
      'median_minutes_to_fund', (select round(percentile_cont(0.5) within group (
                   order by extract(epoch from (funded_at - created_at)) / 60))
                   from real where funded_at >= now() - interval '90 days'),
      'due_total', (select count(*) from real where due_date < now()),
      'due_repaid', (select count(*) from real where due_date < now() and repaid_at is not null)
   );
$$;

revoke all on function public.landing_activity() from public;
grant execute on function public.landing_activity() to anon, authenticated;
