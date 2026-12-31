-- When a loan is due (George, 2026-12-31):
--   * 2 days after their payday, not 1 ("automatically pushes it +2"): salaries sometimes come in late.
--   * Never on a bank holiday of their country, nor on their own birthday ("if it hits on a holiday or their birthday it
--     goes past that as well"). On a holiday the banks and GCrypto can be down and nobody can help.
--
-- app_private.bank_holidays is the ONE list, by country. The country is the one on their verified ID (kyc_identities.
-- issuing_state); no ID country, or a country without a list, = the Philippines. 2027 is Proclamation No. 1427 of
-- 2026-09-08 (BPI's calendar and two newspapers list the same days). 2028 to 2030 follow the yearly pattern: correct
-- them when the proclamation is out. Eid'l Fitr and Eid'l Adha are proclaimed a few weeks before: add a row then.
--
--   * A filled-in day on one of those days moves to the next free day, so it can be a few days past the usual 31.
--     The first of 2 parts moves the same way.
--   * A new request, or an edited one, on such a day is refused, for borrowers only. Requests and loans already on
--     file keep their date, and the team can still set any day. Indonesia keeps its own rules.
--
-- The website reads the days through my_payday_due -> no_days; the payday sums are mirrored in src/lib/paydayDates.ts.
-- Apply AFTER the website is live: an old page does not know the days yet. Tests: supabase/tests/no_due_on_holidays.sh.
-- Safe to run twice.

-- The live functions must be the ones this file was written against (live read 2026-12-31) or its own versions.
do $$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ' order by x.fn) into v_bad
    from (values
      ('app_private.payday_due_at(uuid, timestamptz)', '36ffcf7a2c0dfb5087f518c578950129', 'f5701426966dbf081ddd21aff2cf42ff'),
      ('app_private.payday_split_first(uuid, date, date)', '9f0929daae53e452634cc4e76701f47d', 'ec5fb4ec5bcbc8815591dae2ca11c0f6'),
      ('public.my_payday_due()', 'c1476ea7821a3f9f6b57511474ab452f', 'f63b2ebfe14f81fd1c8590c3480327d2')
    ) as x (fn, was, ours)
   where coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(x.fn)), '-') not in (x.was, x.ours);
  if v_bad is not null then
    raise exception 'Live differs from what 20261231233000 was written against: %. Diff it first.', v_bad;
  end if;
end $$;

-- Easter Sunday of a year (the usual Gregorian sum; checked against known dates in the test).
create or replace function app_private.easter_sunday(p_year int)
 returns date
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare
  a int := p_year % 19;
  b int := p_year / 100;
  c int := p_year % 100;
  h int;
  l int;
  m int;
  n int;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  n := h + l - 7 * m + 114;
  return make_date(p_year, n / 31, n % 31 + 1);
end;
$function$;

create table if not exists app_private.bank_holidays (
  country text not null check (country ~ '^[A-Z]{3}$'), -- as on the ID: PHL
  day date not null,
  name text not null,
  primary key (country, day)
);
alter table app_private.bank_holidays enable row level security;
revoke all on app_private.bank_holidays from public, anon, authenticated;
comment on table app_private.bank_holidays is 'Days no loan can be due, by the country on the verified ID. Add Eid''l Fitr and Eid''l Adha when they are proclaimed (20261231233000).';

insert into app_private.bank_holidays (country, day, name)
select 'PHL', d, n
from generate_series(2027, 2030) y
cross join lateral (values
  (make_date(y, 1, 1), 'New Year''s Day'),
  (app_private.easter_sunday(y) - 3, 'Maundy Thursday'),
  (app_private.easter_sunday(y) - 2, 'Good Friday'),
  (app_private.easter_sunday(y) - 1, 'Black Saturday'),
  (app_private.easter_sunday(y), 'Easter Sunday'),
  (make_date(y, 4, 9), 'Araw ng Kagitingan'),
  (make_date(y, 5, 1), 'Labor Day'),
  (make_date(y, 6, 12), 'Independence Day'),
  (make_date(y, 8, 21), 'Ninoy Aquino Day'),
  (make_date(y, 8, 31) - (extract(isodow from make_date(y, 8, 31))::int - 1), 'National Heroes Day'),
  (make_date(y, 11, 1), 'All Saints'' Day'),
  (make_date(y, 11, 2), 'All Souls'' Day'),
  (make_date(y, 11, 30), 'Bonifacio Day'),
  (make_date(y, 12, 8), 'Immaculate Conception'),
  (make_date(y, 12, 24), 'Christmas Eve'),
  (make_date(y, 12, 25), 'Christmas Day'),
  (make_date(y, 12, 30), 'Rizal Day'),
  (make_date(y, 12, 31), 'New Year''s Eve')
) h (d, n)
on conflict (country, day) do nothing;
insert into app_private.bank_holidays (country, day, name) values
  ('PHL', '2026-12-31', 'New Year''s Eve'),
  ('PHL', '2027-02-06', 'Chinese New Year')
on conflict (country, day) do nothing;

-- The days between p_from and p_to on which this person can't be due, and why ('holiday' | 'birthday').
create or replace function app_private.no_due_days(p_user uuid, p_from date, p_to date)
 returns table (day date, why text, name text)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with id as (
    select to_char(k.date_of_birth, 'MM-DD') as md, upper(k.issuing_state) as country
    from public.kyc_identities k
    where k.user_id = p_user
    order by (lower(coalesce(k.session_status, '')) = 'approved') desc, (k.date_of_birth is not null) desc, k.session_created_at desc nulls last
    limit 1
  ), land as (
    select case when exists (select 1 from app_private.bank_holidays b where b.country = (select i.country from id i))
                then (select i.country from id i) else 'PHL' end as code
  )
  select g.d::date,
         case when born.yes then 'birthday' else 'holiday' end,
         case when born.yes then null else h.name end
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g (d)
  left join app_private.bank_holidays h on h.day = g.d::date and h.country = (select l.code from land l)
  cross join lateral (select coalesce(to_char(g.d, 'MM-DD') = (select i.md from id i), false) as yes) born
  where (h.day is not null or born.yes)
    and not exists (select 1 from public.users u where u.id = p_user and u.market is not distinct from 'ID')
  order by 1
$function$;

-- p_day itself, or the first day after it that is free.
create or replace function app_private.next_due_day(p_user uuid, p_day date)
 returns date
 language sql
 stable security definer
 set search_path to ''
as $function$
  select min(g::date)
  from generate_series(p_day::timestamp, p_day::timestamp + interval '10 days', interval '1 day') g
  where g::date not in (select n.day from app_private.no_due_days(p_user, p_day, p_day + 10) n)
$function$;

revoke all on function app_private.easter_sunday(int) from public, anon, authenticated;
revoke all on function app_private.no_due_days(uuid, date, date) from public, anon, authenticated;
revoke all on function app_private.next_due_day(uuid, date) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.payday_due_at(p_user uuid, p_now timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (p_now at time zone 'Asia/Manila')::date;
  v_days int[];
  v_best date;
begin
  if p_user is null or not app_private.payday_due_on(p_user) then
    return null;
  end if;
  if exists (select 1 from public.users u where u.id = p_user and u.market is not distinct from 'ID') then
    return null;
  end if;
  v_days := app_private.payday_days(p_user);
  if coalesce(array_length(v_days, 1), 0) = 0 then
    return null;
  end if;
  -- 2 days after a payday (20261231233000; was 1). The latest one up to 31 days out (George, 2026-12-28; was 40). Paid once a month and the next one is under a week
  -- away: none fits, so the first one after that, 32 to 37 days out. Same as lastPickDay in src/lib/paydayDates.ts.
  select coalesce(max(d) filter (where d <= v_today + 31), min(d)) into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 2) as d
    from generate_series(date_trunc('month', v_today::timestamp) - interval '1 month', date_trunc('month', v_today::timestamp) + interval '2 months', interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between v_today + 7 and v_today + 38;
  -- A holiday or their birthday: the next free day (20261231233000).
  return app_private.next_due_day(p_user, v_best);
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.payday_split_first(p_user uuid, p_today date, p_final date)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_half date := p_today + round((p_final - p_today) / 2.0)::int;
  v_days int[];
  v_best date;
begin
  if p_user is null or not app_private.payday_due_on(p_user)
     or exists (select 1 from public.users u where u.id = p_user and u.market is not distinct from 'ID') then
    return app_private.next_due_day(p_user, v_half);
  end if;
  v_days := app_private.payday_days(p_user);
  if coalesce(array_length(v_days, 1), 0) = 0 then
    return app_private.next_due_day(p_user, v_half);
  end if;
  select d into v_best
  from (
    -- Never on a holiday or their birthday: the next free day (20261231233000).
    select app_private.next_due_day(p_user,
                  least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 2) as d
    from generate_series(date_trunc('month', p_today::timestamp) - interval '1 month', date_trunc('month', p_final::timestamp), interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between p_today + 7 and p_final - 7
  order by abs(d - v_half), d
  limit 1;
  -- NULL = they have a payday, and no payday + 2 fits: no 2 parts.
  return v_best;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_payday_due()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v date;
  v_exact boolean;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if auth.uid() is null or not app_private.payday_due_on(auth.uid()) then
    return jsonb_build_object('on', false);
  end if;
  v := app_private.payday_due_at(auth.uid(), now());
  -- Answered = their exact day(s), or any pre-screening payday answer (15th & 30th, end of month, weekly, daily,
  -- it changes): asked once, never twice.
  select u.payday_days is not null
         or exists (select 1 from public.pre_screenings s where s.user_id = u.id and s.intake ? 'payday')
    into v_exact
  from public.users u where u.id = auth.uid();
  return jsonb_build_object(
    'on', true,
    'due', v,
    'days', case when v is not null then v - v_today end,
    'paydays', to_jsonb(app_private.payday_days(auth.uid())),
    'exact', coalesce(v_exact, false),
    -- The days they can't pick (20261231233000): [{"day": "2027-01-01", "why": "holiday" | "birthday", "name": "New Year's Day" | null}].
    'no_days', coalesce((select jsonb_agg(jsonb_build_object('day', n.day, 'why', n.why, 'name', n.name) order by n.day)
                           from app_private.no_due_days(auth.uid(), v_today, v_today + 60) n), '[]'::jsonb)
  );
end;
$function$;

-- The door itself: a borrower's own new request, or a new date on it (edit_loan_request), never on one of those days.
-- Security definer: borrowers can't call app_private (2026-11-25 outage). The team and the server are not asked.
create or replace function app_private.refuse_no_due_day()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_days date[];
  v_no record;
begin
  if auth.uid() is null or auth.uid() is distinct from new.borrower_user_id or new.due_date is null
     or new.loan_status is distinct from 'Requested'::public.loan_status then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.due_date is not distinct from old.due_date then
    return new;
  end if;
  v_days := array[(new.due_date at time zone 'UTC')::date];
  if jsonb_typeof(new.repayment_schedule) = 'array' then
    select v_days || coalesce(array_agg(left(part ->> 'due', 10)::date), '{}') into v_days
    from jsonb_array_elements(new.repayment_schedule) part
    where part ->> 'due' ~ '^\d{4}-\d{2}-\d{2}';
  end if;
  select n.day, n.why into v_no
  from unnest(v_days) d
  cross join lateral app_private.no_due_days(new.borrower_user_id, d, d) n
  order by n.day limit 1;
  if found then
    raise exception 'loans: % is %, so you can''t repay on that day. Pick another day. If you can''t, refresh the page.',
      to_char(v_no.day, 'FMMonth FMDD'), case v_no.why when 'birthday' then 'your birthday' else 'a holiday' end
      using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function app_private.refuse_no_due_day() from public, anon, authenticated;

drop trigger if exists trg_refuse_no_due_day on public.loans;
create trigger trg_refuse_no_due_day before insert or update of due_date on public.loans
  for each row execute function app_private.refuse_no_due_day();
