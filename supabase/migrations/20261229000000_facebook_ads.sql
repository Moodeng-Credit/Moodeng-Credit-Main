-- Facebook ads (George 2026-12-28): what the ads cost, and what one person costs at every step, from the click to the
-- loan that is paid back. Page: Admin → Money → Facebook ads. Reader: the meta-ads function, every hour.
--
--   ad_days         what Meta counted, one row per day and group (all ads, each ad, age, gender, place, phone, spot).
--   ad_items        the ads, with the campaign they belong to. Our ad tag (users.signup_campaign) is that campaign's number.
--   ad_read_state   when Meta was last read, why it failed, the baht rate and the daily budget. One row.
--   admin_ads_report(from, to)   those numbers next to our own people of the same days, step by step.
--
-- Only reads people and loans; decides nothing. This repo is public: the ad account's number is a setting
-- (telegram_bot_settings.meta_ads_account), the key is the function secret META_ADS_TOKEN.
--
-- ROLLBACK: select cron.unschedule('meta-ads-hourly'); drop function public.admin_ads_report(date, date),
--   app_private.ads_report(date, date), app_private.ph_region(double precision, double precision),
--   public.meta_ads_save(date, date, jsonb, jsonb, jsonb, numeric, numeric), public.meta_ads_failed(text);
--   drop table public.ad_days, public.ad_items, public.ad_read_state;

-- ── 1 ── what is saved ───────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.ad_days (
  day date not null,
  kind text not null check (kind in ('total', 'ad', 'age', 'gender', 'place', 'phone', 'where_shown')),
  key text not null,
  label text not null,
  -- in the currency of the ad account: baht
  spend numeric not null check (spend >= 0),
  shown integer not null,
  clicks integer not null,
  -- null = Meta does not tell it for this list
  opened integer null,
  signups integer null,
  chats integer null,
  primary key (day, kind, key)
);
comment on table public.ad_days is 'What Meta counted for our Facebook ads, per Bangkok day and group. Written by meta_ads_save only.';

create table if not exists public.ad_items (
  id text primary key,
  name text not null,
  campaign_id text not null,
  campaign text not null,
  status text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ad_read_state (
  one boolean primary key default true check (one),
  read_at timestamptz null,
  tried_at timestamptz null,
  error text null,
  thb_per_usd numeric null check (thb_per_usd between 20 and 60),
  daily_budget numeric not null default 0
);

alter table public.ad_days enable row level security;
alter table public.ad_items enable row level security;
alter table public.ad_read_state enable row level security;
revoke all on public.ad_days, public.ad_items, public.ad_read_state from public, anon, authenticated;
grant select on public.ad_days, public.ad_items, public.ad_read_state to service_role;

-- ── 2 ── saving a read ───────────────────────────────────────────────────────────────────────────────────────

-- Puts the days p_from..p_to in place of the ones we had (p_from null = every day). All or nothing.
create or replace function public.meta_ads_save(p_from date, p_to date, p_rows jsonb, p_items jsonb, p_statuses jsonb,
                                                p_daily_budget numeric, p_thb_per_usd numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing text;
begin
  -- An answer without the days we already know is a bad answer, not a day without ads.
  if exists (select 1 from public.ad_days d where d.kind = 'total' and d.spend > 0 and d.day <= p_to and (p_from is null or d.day >= p_from)
               and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'total' and (r ->> 'day')::date = d.day)) then
    raise exception 'Meta left out a day we already have';
  end if;
  select k into v_missing from unnest(array['ad', 'age', 'gender', 'place', 'phone', 'where_shown']) k
   where exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'total' and (r ->> 'spend')::numeric > 0)
     and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = k) limit 1;
  if v_missing is not null then raise exception 'Meta sent no list for %', v_missing; end if;
  if p_thb_per_usd is null and not exists (select 1 from public.ad_read_state s where s.thb_per_usd is not null) then
    raise exception 'No baht rate yet';
  end if;

  delete from public.ad_days d where d.day <= p_to and (p_from is null or d.day >= p_from);
  insert into public.ad_days (day, kind, key, label, spend, shown, clicks, opened, signups, chats)
  select r.day, r.kind, r.key, r.label, r.spend, r.shown, r.clicks, r.opened, r.signups, r.chats
    from jsonb_to_recordset(p_rows) r(day date, kind text, key text, label text, spend numeric, shown integer, clicks integer,
                                      opened integer, signups integer, chats integer)
   where r.day <= p_to and (p_from is null or r.day >= p_from);

  insert into public.ad_items (id, name, campaign_id, campaign, status)
  select i.id, i.name, i.campaign_id, i.campaign, coalesce(p_statuses ->> i.id, 'DELETED')
    from jsonb_to_recordset(p_items) i(id text, name text, campaign_id text, campaign text)
  on conflict (id) do update set name = excluded.name, campaign_id = excluded.campaign_id, campaign = excluded.campaign,
                                 status = excluded.status, updated_at = now();
  -- An older ad that ran on none of these days can still have been paused, started or removed since.
  update public.ad_items i set status = coalesce(p_statuses ->> i.id, 'DELETED'), updated_at = now()
   where i.status is distinct from coalesce(p_statuses ->> i.id, 'DELETED');

  insert into public.ad_read_state as s (one, read_at, tried_at, error, thb_per_usd, daily_budget)
  values (true, now(), now(), null, p_thb_per_usd, coalesce(p_daily_budget, 0))
  on conflict (one) do update set read_at = now(), tried_at = now(), error = null, daily_budget = excluded.daily_budget,
                                  thb_per_usd = coalesce(excluded.thb_per_usd, s.thb_per_usd);
end;
$$;
revoke all on function public.meta_ads_save(date, date, jsonb, jsonb, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.meta_ads_save(date, date, jsonb, jsonb, jsonb, numeric, numeric) to service_role;

create or replace function public.meta_ads_failed(p_words text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ad_read_state (one, tried_at, error) values (true, now(), left(p_words, 200))
  on conflict (one) do update set tried_at = now(), error = excluded.error;
$$;
revoke all on function public.meta_ads_failed(text) from public, anon, authenticated;
grant execute on function public.meta_ads_failed(text) to service_role;

-- ── 3 ── which region a place is in ──────────────────────────────────────────────────────────────────────────

-- The region of the nearest known town. Our people's places come from their internet address, so they are rough anyway.
-- The names are Meta's, shortened the same way as placeOf in _shared/metaAds.ts.
create or replace function app_private.ph_region(p_lat double precision, p_lng double precision)
returns text
language sql
immutable
set search_path = ''
as $$
  select t.region from (values
    ('Metro Manila', 14.5995, 120.9842), ('Metro Manila', 14.676, 121.0437), ('Metro Manila', 14.7566, 121.0450), ('Metro Manila', 14.5547, 121.0244),
    ('Metro Manila', 14.5176, 121.0509), ('Metro Manila', 14.5764, 121.0851), ('Metro Manila', 14.4793, 121.0198), ('Metro Manila', 14.4445, 120.9939),
    ('Metro Manila', 14.4081, 121.0415), ('Metro Manila', 14.7011, 120.9830), ('Metro Manila', 14.6507, 121.1029),
    ('Calabarzon', 14.5862, 121.1754), ('Calabarzon', 14.5786, 121.1222), ('Calabarzon', 14.6969, 121.1219), ('Calabarzon', 14.4590, 120.9290),
    ('Calabarzon', 14.4297, 120.9367), ('Calabarzon', 14.3294, 120.9367), ('Calabarzon', 14.3869, 120.8817), ('Calabarzon', 14.4791, 120.8970),
    ('Calabarzon', 14.1153, 120.9621), ('Calabarzon', 14.3583, 121.0583), ('Calabarzon', 14.3122, 121.1114), ('Calabarzon', 14.2117, 121.1653),
    ('Calabarzon', 14.2814, 121.4167), ('Calabarzon', 13.7565, 121.0583), ('Calabarzon', 13.9411, 121.1631), ('Calabarzon', 13.9314, 121.6172),
    ('Calabarzon', 14.7426, 121.6494), ('Calabarzon', 13.9210, 122.1002), ('Calabarzon', 14.0700, 120.6300),
    ('Central Luzon', 14.7369, 120.9603), ('Central Luzon', 14.7581, 120.9481), ('Central Luzon', 14.8139, 121.0453), ('Central Luzon', 14.8433, 120.8114),
    ('Central Luzon', 15.1450, 120.5887), ('Central Luzon', 15.0286, 120.6898), ('Central Luzon', 15.4755, 120.5963), ('Central Luzon', 15.4865, 120.9734),
    ('Central Luzon', 14.8292, 120.2828), ('Central Luzon', 14.6761, 120.5439), ('Central Luzon', 15.3276, 119.9781), ('Central Luzon', 15.7583, 121.5625),
    ('Ilocos', 18.1978, 120.5936), ('Ilocos', 17.5747, 120.3869), ('Ilocos', 16.6159, 120.3209), ('Ilocos', 16.0433, 120.3333),
    ('Ilocos', 15.9761, 120.5711), ('Ilocos', 16.1553, 119.9808),
    ('Cordillera', 16.4023, 120.5960), ('Cordillera', 17.4189, 121.4443), ('Cordillera', 17.0872, 120.9774), ('Cordillera', 17.5965, 120.6179),
    ('Cagayan Valley', 17.6132, 121.7270), ('Cagayan Valley', 16.9272, 121.7708), ('Cagayan Valley', 16.6877, 121.5487), ('Cagayan Valley', 16.4812, 121.1497),
    ('Cagayan Valley', 18.3566, 121.6406),
    ('Mimaropa', 13.4117, 121.1803), ('Mimaropa', 9.7392, 118.7353), ('Mimaropa', 13.2236, 120.5960), ('Mimaropa', 12.3528, 121.0676),
    ('Mimaropa', 13.4500, 121.8400), ('Mimaropa', 12.5778, 122.2691), ('Mimaropa', 11.9986, 120.2043),
    ('Bicol', 13.6218, 123.1948), ('Bicol', 13.1391, 123.7438), ('Bicol', 14.1122, 122.9553), ('Bicol', 12.9742, 124.0058),
    ('Bicol', 12.3686, 123.6219), ('Bicol', 13.5848, 124.2374),
    ('Western Visayas', 10.7202, 122.5621), ('Western Visayas', 11.5853, 122.7511), ('Western Visayas', 11.7061, 122.3648), ('Western Visayas', 10.7431, 121.9411),
    ('Western Visayas', 10.6765, 122.9509), ('Western Visayas', 9.9867, 122.8142), ('Western Visayas', 10.4929, 123.4095),
    ('Central Visayas', 10.3157, 123.8854), ('Central Visayas', 10.3773, 123.6386), ('Central Visayas', 11.0517, 124.0055), ('Central Visayas', 9.6500, 123.8500),
    ('Central Visayas', 9.3068, 123.3054), ('Central Visayas', 9.2150, 123.5150),
    ('Eastern Visayas', 11.2433, 125.0044), ('Eastern Visayas', 11.0064, 124.6075), ('Eastern Visayas', 12.0668, 124.5959), ('Eastern Visayas', 12.4989, 124.6377),
    ('Eastern Visayas', 11.6081, 125.4319), ('Eastern Visayas', 10.1336, 124.8447), ('Eastern Visayas', 11.5614, 124.3967),
    ('Zamboanga Peninsula', 6.9214, 122.0790), ('Zamboanga Peninsula', 7.8257, 123.4370), ('Zamboanga Peninsula', 8.5883, 123.3409), ('Zamboanga Peninsula', 7.7822, 122.5867),
    ('Northern Mindanao', 8.4542, 124.6319), ('Northern Mindanao', 8.2280, 124.2452), ('Northern Mindanao', 8.1575, 125.1278), ('Northern Mindanao', 7.9064, 125.0942),
    ('Northern Mindanao', 7.7617, 125.0053), ('Northern Mindanao', 8.1481, 123.8405), ('Northern Mindanao', 9.2500, 124.7167),
    ('Davao', 7.1907, 125.4553), ('Davao', 7.4478, 125.8078), ('Davao', 6.7497, 125.3572), ('Davao', 6.9551, 126.2166), ('Davao', 6.4150, 125.6117),
    ('Soccsksargen', 6.1164, 125.1716), ('Soccsksargen', 6.5031, 124.8469), ('Soccsksargen', 7.0083, 125.0894), ('Soccsksargen', 6.6928, 124.6764),
    ('Caraga', 8.9475, 125.5406), ('Caraga', 9.7839, 125.4889), ('Caraga', 9.0783, 126.1986), ('Caraga', 8.2117, 126.3164), ('Caraga', 8.7142, 125.7481),
    ('Bangsamoro', 7.2236, 124.2464), ('Bangsamoro', 8.0034, 124.2839), ('Bangsamoro', 6.0522, 121.0022), ('Bangsamoro', 5.0292, 119.7731), ('Bangsamoro', 6.6500, 122.1333)
  ) t(region, lat, lng)
  where p_lat is not null and p_lng is not null
  order by (t.lat - p_lat) ^ 2 + (t.lng - p_lng) ^ 2
  limit 1;
$$;
revoke all on function app_private.ph_region(double precision, double precision) from public, anon, authenticated;

-- ── 4 ── the report ──────────────────────────────────────────────────────────────────────────────────────────

-- The people are the accounts made on those days, and how far each has come BY NOW. A step someone skipped counts as
-- reached when they got further, so a step never has more people than the one before it.
create or replace function app_private.ads_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_started date := (select min(d.day) from public.ad_days d where d.kind = 'total' and d.spend > 0);
  v_from date;
  v_to date := least(coalesce(p_to, (now() at time zone 'Asia/Bangkok')::date), (now() at time zone 'Asia/Bangkok')::date);
  s public.ad_read_state;
  v jsonb;
begin
  -- Never before the first ad: people from before would make every cost look lower than it is.
  v_from := least(greatest(coalesce(p_from, v_started, v_today), coalesce(v_started, p_from, v_today)), v_to);
  select * into s from public.ad_read_state x where x.one;

  with who as materialized (
    select u.id, (u.created_at at time zone 'Asia/Bangkok')::date as day, u.messenger_psid,
           coalesce(u.signup_campaign in (select i.campaign_id from public.ad_items i), false) as tagged,
           case when u.about_age between 18 and 24 then '18-24' when u.about_age between 25 and 34 then '25-34' when u.about_age between 35 and 44 then '35-44'
                when u.about_age between 45 and 54 then '45-54' when u.about_age between 55 and 64 then '55-64' when u.about_age >= 65 then '65+' else 'unknown' end as age,
           case when u.about_gender in ('female', 'male') then u.about_gender else 'unknown' end as gender,
           case when u.signup_os in ('android', 'ios', 'desktop') then u.signup_os else 'unknown' end as phone,
           u.messenger_verified_at is not null as on_messenger,
           u.loan_access_status::text = 'approved' or u.loan_access_approved_at is not null as approved,
           u.loan_access_status::text = 'rejected' or u.account_status::text <> 'active' or u.blocked_for_good_at is not null as said_no
      from public.users u
     where u.created_at >= v_from::timestamp at time zone 'Asia/Bangkok'
       and u.created_at < (v_to + 1)::timestamp at time zone 'Asia/Bangkok'
       and not coalesce(u.is_test, false)
       and coalesce(u.user_role::text, 'borrower') <> 'lender'
       -- our own team (isRealAccount in peopleChartsModel.ts)
       and left(u.id::text, 8) not in ('56c16e1c', '57c83280', '866534c9')
  ), p as materialized (
    select w.*, coalesce(pl.region, 'Not known') as place, l.late, l.due_at,
           -- 1 account, 2 Messenger, 3 finished sign-up, 4 our yes, 5 asked for a loan, 6 got it, 7 paid it back
           case when l.paid then 7 when l.funded then 6
                when l.asked or exists (select 1 from public.state_events e where e.user_id = w.id and e.kind = 'loan' and e.from_state = 'requested' and e.to_state = 'deleted') then 5
                when w.approved then 4
                when exists (select 1 from public.pre_screenings x where x.user_id = w.id and x.sent_at is not null) then 3
                when w.on_messenger then 2 else 1 end as step,
           -- Facebook lets one of us write for 7 days after their last message.
           w.messenger_psid is not null and exists (select 1 from public.messenger_contact_events e
             where (e.user_id = w.id or e.contact_id = w.messenger_psid) and e.kind = 'message' and e.occurred_at > now() - interval '7 days') as reachable
      from who w
      left join lateral (
        select count(*) > 0 as asked,
               bool_or(x.funded_at is not null and x.refunded_at is null) as funded,
               bool_or(x.funded_at is not null and x.refunded_at is null and x.repayment_status::text = 'Paid' and x.offplatform_settled_at is null) as paid,
               bool_or(o.open and now() >= app_private.loan_past_due_at(x)) as late,
               min(x.due_date) filter (where o.open and now() < app_private.loan_past_due_at(x)) as due_at
          from public.loans x
          cross join lateral (select x.funded_at is not null and x.refunded_at is null and x.repayment_status::text <> 'Paid' and x.offplatform_settled_at is null
                                and not exists (select 1 from public.loan_not_counted n where n.loan_id = x.id) as open) o
         where x.borrower_user_id = w.id and not coalesce(x.is_test, false)
      ) l on true
      left join lateral (
        select case when a.country_iso = 'PH' then app_private.ph_region(a.lat, a.lng) else 'Outside the Philippines' end as region
          from (select i.country_iso, avg(i.latitude) as lat, avg(i.longitude) as lng, count(*) as n, max(i.last_seen_at) as seen
                  from public.auth_ip_log i
                 where i.user_id = w.id and not coalesce(i.is_hosting, false) and i.country_iso is not null
                 group by i.country_iso, i.city_name) a
         order by a.n desc, a.seen desc limit 1
      ) pl on true
  ), g as (
    -- everyone, then each list: the same counts for all of them
    select 'all' as kind, 'all' as key, p.* from p
    union all select 'age', p.age, p.* from p
    union all select 'gender', p.gender, p.* from p
    union all select 'phone', p.phone, p.* from p
    union all select 'place', case p.place when 'Not known' then 'unknown' else lower(p.place) end, p.* from p
  ), people as (
    select g.kind, g.key, max(g.place) as place, count(*) filter (where g.late) as late,
           jsonb_build_object(
             'all', jsonb_build_object('account', count(*), 'messenger', count(*) filter (where g.step >= 2), 'finished', count(*) filter (where g.step >= 3),
               'approved', count(*) filter (where g.step >= 4), 'request', count(*) filter (where g.step >= 5), 'funded', count(*) filter (where g.step >= 6),
               'repaid', count(*) filter (where g.step >= 7)),
             'tagged', jsonb_build_object('account', count(*) filter (where g.tagged), 'messenger', count(*) filter (where g.tagged and g.step >= 2),
               'finished', count(*) filter (where g.tagged and g.step >= 3), 'approved', count(*) filter (where g.tagged and g.step >= 4),
               'request', count(*) filter (where g.tagged and g.step >= 5), 'funded', count(*) filter (where g.tagged and g.step >= 6),
               'repaid', count(*) filter (where g.tagged and g.step >= 7))) as steps
      from g group by g.kind, g.key
  ), m as (
    select d.kind, d.key, (array_agg(d.label order by d.day desc))[1] as label, sum(d.spend) as spend,
           jsonb_build_object('spend', sum(d.spend), 'shown', sum(d.shown), 'clicks', sum(d.clicks), 'opened', sum(d.opened), 'signups', sum(d.signups), 'chats', sum(d.chats)) as n
      from public.ad_days d where d.day between v_from and v_to group by d.kind, d.key
  ), slices as (
    select coalesce(m.kind, q.kind) as kind, coalesce(m.key, q.key) as key, m.spend,
           jsonb_build_object(
             'key', coalesce(m.key, q.key),
             'label', case when coalesce(m.key, q.key) = 'unknown' then 'Not known' else coalesce(m.label, case q.kind
                when 'age' then case q.key when '65+' then '65 and over' else replace(q.key, '-', ' to ') end
                when 'gender' then case q.key when 'female' then 'Women' else 'Men' end
                when 'phone' then case q.key when 'ios' then 'iPhone' when 'android' then 'Android' else 'Computer' end
                else q.place end) end,
             'meta', m.n,
             'people', case when m.kind = 'where_shown' then null else coalesce(q.steps, jsonb_build_object(
                'all', '{"account":0,"messenger":0,"finished":0,"approved":0,"request":0,"funded":0,"repaid":0}'::jsonb,
                'tagged', '{"account":0,"messenger":0,"finished":0,"approved":0,"request":0,"funded":0,"repaid":0}'::jsonb)) end,
             'late', coalesce(q.late, 0)) as row
      from (select * from m where m.kind not in ('total', 'ad')) m
      full join (select * from people where people.kind <> 'all') q on q.kind = m.kind and q.key = m.key
  )
  select jsonb_build_object(
    'from', v_from, 'to', v_to, 'adsStarted', v_started,
    'readAt', s.read_at, 'readError', s.error, 'thbPerUsd', s.thb_per_usd, 'dailyBudget', coalesce(s.daily_budget, 0),
    -- The target of the Marketing page, with its own default (DEFAULT_GOALS in adminFinance.ts).
    'targetUsd', coalesce((select t.target from public.monthly_goals t where t.metric = 'cac_target_usd'
                              and t.month = date_trunc('month', now() at time zone 'Asia/Manila')::date), 5),
    'meta', coalesce((select m.n from m where m.kind = 'total'), '{"spend":0,"shown":0,"clicks":0,"opened":0,"signups":0,"chats":0}'::jsonb),
    'people', coalesce((select q.steps from people q where q.kind = 'all'), jsonb_build_object(
       'all', '{"account":0,"messenger":0,"finished":0,"approved":0,"request":0,"funded":0,"repaid":0}'::jsonb,
       'tagged', '{"account":0,"messenger":0,"finished":0,"approved":0,"request":0,"funded":0,"repaid":0}'::jsonb)),
    'notDueYet', (select count(*) from p where p.step = 6 and p.due_at is not null and not coalesce(p.late, false)),
    'firstDueOn', (select (min(p.due_at) at time zone 'Asia/Manila')::date from p where p.step = 6 and not coalesce(p.late, false)),
    'late', (select count(*) from p where p.late),
    'days', (select jsonb_agg(jsonb_build_object('day', x.day, 'spend', coalesce(d.spend, 0), 'shown', coalesce(d.shown, 0), 'clicks', coalesce(d.clicks, 0),
                      'opened', coalesce(d.opened, 0), 'signups', coalesce(d.signups, 0), 'chats', coalesce(d.chats, 0),
                      'accounts', (select count(*) from p where p.day = x.day), 'tagged', (select count(*) from p where p.day = x.day and p.tagged)) order by x.day)
               from (select t::date as day from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') t) x
               left join public.ad_days d on d.kind = 'total' and d.day = x.day),
    'slices', (select jsonb_object_agg(k.kind, coalesce(
                 (select jsonb_agg(z.row order by z.key = 'unknown', case when k.kind = 'age' then z.key end, z.spend desc nulls last, z.key)
                    from slices z where z.kind = k.kind), '[]'::jsonb))
                 from unnest(array['age', 'gender', 'place', 'phone', 'where_shown']) k(kind)),
    'ads', coalesce((select jsonb_agg(m.n || jsonb_build_object('id', m.key, 'name', coalesce(i.name, m.label), 'campaign', coalesce(i.campaign, ''),
                        'status', coalesce(i.status, '')) order by m.spend desc)
                       from m left join public.ad_items i on i.id = m.key where m.kind = 'ad'), '[]'::jsonb),
    'stopped', (select jsonb_agg(jsonb_build_object('step', k.step,
                   'people', jsonb_build_object('all', (select count(*) from p where p.step = k.n and not p.said_no),
                                                'tagged', (select count(*) from p where p.step = k.n and not p.said_no and p.tagged)),
                   'reachable', (select count(*) from p where p.step = k.n and not p.said_no and p.reachable)) order by k.n)
                  from unnest(array['account', 'messenger', 'finished', 'approved', 'request', 'funded']) with ordinality k(step, n)),
    'saidNo', jsonb_build_object('all', (select count(*) from p where p.said_no), 'tagged', (select count(*) from p where p.said_no and p.tagged)))
    into v;
  return v;
end;
$$;
revoke all on function app_private.ads_report(date, date) from public, anon, authenticated;

create or replace function public.admin_ads_report(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '20s'
as $$
begin
  if app_private.is_moodeng_admin() is not true then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return app_private.ads_report(p_from, p_to);
end;
$$;
revoke all on function public.admin_ads_report(date, date) from public, anon;
grant execute on function public.admin_ads_report(date, date) to authenticated;
comment on function public.admin_ads_report(date, date) is 'Admin → Money → Facebook ads: spend, and our people of the same days step by step. Admins only.';

-- ── 5 ── every hour, on the shared connection (docs/SCHEDULED_JOBS.md) ───────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('meta-ads-hourly', '52 * * * *', $job$
  select net.http_post(timeout_milliseconds := 60000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/meta-ads',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := '{}'::jsonb);
$job$);
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('meta-ads-hourly', 60, 52, null, '52 * * * *', 70)
    on conflict (jobname) do nothing;
    perform private.cron_fold('meta-ads-hourly');
  end if;
end;
$$;

notify pgrst, 'reload schema';
