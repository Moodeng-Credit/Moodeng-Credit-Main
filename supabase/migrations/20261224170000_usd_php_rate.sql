-- The peso rate borrowers see (George, 2026-12-24: "Fix the rate").
-- Each phone used to ask a free outside service. When that service refused, Repay fell back to a fixed ₱58.50 while a
-- dollar cost about ₱64: "Pay ₱2,896" instead of about ₱3,175, so people could buy too little USDC.
-- Now phones ask us: the middle of the day's saved rates (fx-daily, three sources each morning), from the newest day where
-- at least two sources agree within 2%. No age limit on purpose: an older real rate beats a made-up one, and rateOn says
-- how old it is. Only a public market rate, no personal data, so signed-out people may ask too.
-- Named get_*: src/lib/supabase/earlyAnswers.ts treats those as plain reads.
create or replace function public.get_usd_php_rate()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select jsonb_build_object(
              'rate', round((percentile_cont(0.5) within group (order by s.mid::double precision))::numeric, 2),
              'rateOn', s.snapshot_date)
       from public.fx_daily_snapshots s
      where s.currency = 'PHP' and s.mid between 40 and 90
        and s.snapshot_date <= (now() at time zone 'Asia/Manila')::date
      group by s.snapshot_date
     having count(*) >= 2 and max(s.mid) <= min(s.mid) * 1.02
      order by s.snapshot_date desc
      limit 1),
    jsonb_build_object('rate', null, 'rateOn', null));
$$;

revoke execute on function public.get_usd_php_rate() from public;
grant execute on function public.get_usd_php_rate() to anon, authenticated, service_role;

comment on function public.get_usd_php_rate() is
  'Pesos for one US dollar, for the amounts borrowers see: { rate, rateOn } from fx_daily_snapshots. Both null when no day has two sources that agree.';
