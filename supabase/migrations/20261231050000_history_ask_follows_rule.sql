-- One month of history: the days we ask for are now days of the month the rule looks at.
--
-- WHAT COUNTS CHANGES IN ONE PLACE (history_until, 2026-12-31): the newest day shown is also the end of the month when it is at most 14
-- days before the day it was sent. An account with no rows for some days cannot send those days. Until now that was so only when the
-- newest day was the end of last month or later: fine all through a month, and gone on the 1st. Somebody quiet since the 23rd was
-- done with "24 Nov to 1 Dec" on the 31st, and asked for "24 Dec to today" on the 1st.
-- It only lets more through, never less: the month then ends earlier and keeps every day it had. The two months (history_two_months)
-- end by the same day, so the same goes for them. Nothing else about what counts changes.
--
-- The rule (history_month_ok) takes the 30 days up to the newest day SHOWN, when that is the end of last month or later: a list with
-- nothing since the 23rd is a month up to the 23rd. The card, still_needed and the team's asks (history_month_seen) always took the 30
-- days up to TODAY. So somebody with a quiet account was asked for "24 Dec to today", days that are on no list, while the days
-- before would have made the month.
--
-- 1) history_until: which day the month ends on, with the 14 days. One place, for the rule (history_days_list) and for the ask.
-- 2) history_month_seen: the month as the rule will see it when they send something TODAY.
--    The account with the most days of its own month.
-- 3) still_needed: the missing days end where that month ends, no longer today.
--
-- history_month_ok is not touched. Nothing is sent. Safe to run again.
-- ROLLBACK: history_month_seen and history_days_list from 20261230140000, the two pieces of still_needed back, drop history_until.

create or replace function app_private.history_until(p_shown date, p_sent date)
returns date
language sql
immutable
set search_path = ''
as $$ select case when p_shown >= least(date_trunc('month', p_sent::timestamp)::date - 1, p_sent - 14) then p_shown else p_sent end $$;
revoke all on function app_private.history_until(date, date) from public, anon, authenticated;

-- {"kind", "account", "from", "to", "seen": [{"from","to"}]}: what we have of the month to send. Null = no day of it in an account whose
-- files add up. "to" is a day before today when their list stops there.
create or replace function app_private.history_month_seen(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (select (now() at time zone 'Asia/Manila')::date as today),
  ends as (select f.account, f.kind, app_private.history_until(max(least(coalesce(f.day_to, f.sent), f.sent)), m.today) as until
             from m, app_private.history_files(p_user) f where f.day_from is not null and f.account in (select a from app_private.history_accounts(p_user) a)
            group by f.account, f.kind, m.today),
  l as materialized (select e.account, e.kind, e.until, d.day from ends e
                      cross join lateral app_private.history_days_list(p_user, e.account) d where d.kind = e.kind and d.day > e.until - 30 and d.day <= e.until),
  best as (select l.account, l.kind, l.until from l group by l.account, l.kind, l.until order by count(*) desc, max(l.day) desc, l.account limit 1),
  runs as (select min(x.day) as a, max(x.day) as z
             from (select l.day, l.day - (row_number() over (order by l.day))::int as run from l join best b on b.account = l.account and b.kind = l.kind) x group by x.run)
  select jsonb_build_object('kind', b.kind, 'account', b.account, 'from', b.until - 29, 'to', b.until,
                            'seen', (select jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a) from runs r))
    from best b;
$$;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.history_days_list(uuid,text)', $o$case when max(s.day_to) >= date_trunc('month', max(s.sent))::date - 1 then max(s.day_to) else max(s.sent) end as day$o$,
       $n$app_private.history_until(max(s.day_to), max(s.sent)) as day$n$),
      ('app_private.still_needed(uuid)', $o$generate_series((v_month ->> 'from')::date::timestamp, v_today::timestamp, interval '1 day')$o$,
       $n$generate_series((v_month ->> 'from')::date::timestamp, (v_month ->> 'to')::date::timestamp, interval '1 day')$n$),
      ('app_private.still_needed(uuid)', $o$                   group by m.run) r
           where not (r.z >= v_today and r.z - r.a < 2);$o$, $n$                   group by m.run) r
           where not (r.z >= (v_month ->> 'to')::date and r.z - r.a < 2);$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
