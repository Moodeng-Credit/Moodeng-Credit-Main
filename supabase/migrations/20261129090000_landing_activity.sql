-- Public activity for the home page's "Happening on Moodeng" block (2026-11-29).
-- George: totals like "100+ loans" look small and nobody believes round marketing numbers, so the
-- page shows what just happened instead. Returns no full names, no ids, no free text: only two
-- initials ("M. L."), the amount, a broad category worked out from the reason, how long funding
-- took, and when. Health-related
-- reasons fall under "Personal need" (the page never shows health examples).
create or replace function public.landing_activity()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
   with real as (
      select l.loan_amount, lower(coalesce(l.reason, '')) as r, l.created_at, l.funded_at, l.due_date, l.repaid_at,
             regexp_split_to_array(trim(coalesce(nullif(trim(u.facebook_name), ''), u.display_name, '')), '\s+') as name_parts
      from loans l
      left join users u on u.id = l.borrower_user_id
      where l.funded_at is not null
        and coalesce(l.is_test, false) = false
        and l.refunded_at is null
        and coalesce(l.reason, '') not ilike 'Payment plan for%'
        and coalesce(l.reason, '') not ilike 'Paid back in%'
   ), recent as (
      select loan_amount,
             -- First letter of the first and last word of the name, letters only: "M. L."
             case
                when name_parts[1] ~ '^[[:alpha:]]' and array_length(name_parts, 1) > 1
                     and name_parts[array_length(name_parts, 1)] ~ '^[[:alpha:]]'
                   then upper(left(name_parts[1], 1)) || '. ' || upper(left(name_parts[array_length(name_parts, 1)], 1)) || '.'
                when name_parts[1] ~ '^[[:alpha:]]' then upper(left(name_parts[1], 1)) || '.'
             end as initials,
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
                   'initials', initials, 'amount', loan_amount, 'kind', kind, 'minutes_to_fund', minutes_to_fund, 'funded_at', funded_at)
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
