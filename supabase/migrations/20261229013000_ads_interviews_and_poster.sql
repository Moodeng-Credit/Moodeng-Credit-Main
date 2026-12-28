-- Facebook ads, part 2 (George 2026-12-29): what an interview and a funded person cost, what the daily budget gets us,
-- how many different people saw the ads, and the ad itself: its poster and its text.
--
--   ad_items.poster_path/headline/words/button   the ad as people see it. The picture is in the private bucket spend-posters.
--   ad_read_state.reach                          different people who saw the ads: last 7 days, last 30, all.
--   meta_ads_extras_save(posters, reach)         saves both, apart from the numbers: a poster that fails never stops them.
--   app_private.ads_report                       the same report, with interviews, hours, dollars lent, reach, posters, everything also
--                                                counted for people who came from Facebook, and who got a loan.
--
-- ROLLBACK: run app_private.ads_report from 20261229000000_facebook_ads.sql again; drop function
--   app_private.ads_steps(integer[], boolean[], boolean[]); drop function public.meta_ads_extras_save(jsonb, jsonb); drop policy "spend posters: admins read" on storage.objects;
--   alter table public.ad_items drop column poster_path, drop column headline, drop column words, drop column button;
--   alter table public.ad_read_state drop column reach.

alter table public.ad_items
  add column if not exists poster_path text null,
  add column if not exists headline text null,
  add column if not exists words text null,
  add column if not exists button text null;
alter table public.ad_read_state add column if not exists reach jsonb not null default '{}'::jsonb;

-- No name with "ad" in front: ad blockers stop those addresses.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('spend-posters', 'spend-posters', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "spend posters: admins read" on storage.objects;
create policy "spend posters: admins read" on storage.objects
  for select to authenticated
  using (bucket_id = 'spend-posters' and app_private.is_moodeng_admin());

-- What Meta did not tell this time keeps the value it had.
create or replace function public.meta_ads_extras_save(p_posters jsonb, p_reach jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ad_items i
     set poster_path = coalesce(x.poster_path, i.poster_path), headline = coalesce(x.headline, i.headline),
         words = coalesce(x.words, i.words), button = coalesce(x.button, i.button)
    from jsonb_to_recordset(coalesce(p_posters, '[]'::jsonb)) x(id text, poster_path text, headline text, words text, button text)
   where i.id = x.id;
  update public.ad_read_state set reach = p_reach where one and jsonb_typeof(p_reach) = 'object';
$$;
revoke all on function public.meta_ads_extras_save(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.meta_ads_extras_save(jsonb, jsonb) to service_role;

-- The steps of one group of people, as counts. Someone who got further counts at every step before it; the two interview steps
-- count what really happened. The three lists have one entry per person, in the same order (null = nobody).
create or replace function app_private.ads_steps(p_step integer[], p_booked boolean[], p_held boolean[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('account', count(*), 'messenger', count(*) filter (where x.step >= 2), 'finished', count(*) filter (where x.step >= 3),
           'booked', count(*) filter (where x.booked), 'interview', count(*) filter (where x.held),
           'approved', count(*) filter (where x.step >= 4), 'request', count(*) filter (where x.step >= 5),
           'funded', count(*) filter (where x.step >= 6), 'repaid', count(*) filter (where x.step >= 7))
    from unnest(p_step, p_booked, p_held) as x(step, booked, held);
$$;
revoke all on function app_private.ads_steps(integer[], boolean[], boolean[]) from public, anon, authenticated;

-- The people are the accounts made on those days, and how far each has come BY NOW. A step someone skipped counts as
-- reached when they got further, so a step never has more people than the one before it. Only the two interview counts
-- are apart from that: they say what really happened.
-- Everything is counted three ways: all = everyone who joined; facebook = Facebook or Instagram sent them; tagged = with our ad tag.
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
  -- What Meta was asked for: the last 7 days, the last 30, or all of it. How many different people saw the ads cannot
  -- be added up from days, so it is known for these three only.
  v_reach text := case when coalesce(p_to, v_today) < v_today then null
                       when p_from is null or p_from <= coalesce(v_started, p_from) then 'all'
                       when v_today - p_from = 6 then '7' when v_today - p_from = 29 then '30' end;
  v_none jsonb := '{"account":0,"messenger":0,"finished":0,"booked":0,"interview":0,"approved":0,"request":0,"funded":0,"repaid":0}'::jsonb;
  s public.ad_read_state;
  v jsonb;
begin
  -- Never before the first ad: people from before would make every cost look lower than it is.
  v_from := least(greatest(coalesce(p_from, v_started, v_today), coalesce(v_started, p_from, v_today)), v_to);
  select * into s from public.ad_read_state x where x.one;

  with who as materialized (
    select u.id, u.created_at, (u.created_at at time zone 'Asia/Bangkok')::date as day, u.messenger_psid, c.held, c.held_at,
           -- The interview is not a step everyone takes (clean papers get a yes without one), so it is counted as it was:
           -- booked = they ever had a time, held = they were there.
           c.held or u.video_call_scheduled_at is not null
             or exists (select 1 from public.call_events e where e.user_id = u.id and e.kind = 'booked') as booked,
           not c.held and u.video_call_starts_at > now() as ahead,
           -- Where they came from (src/lib/attribution.ts). ad = our ad tag, so surely the ad. facebook = Facebook or Instagram
           -- sent them, but the tag got lost on the way: nearly always the ad, never proven. other = somewhere else.
           case when u.signup_campaign in (select i.campaign_id from public.ad_items i) then 'ad'
                when u.signup_referrer ~ '(^|\.)(facebook|instagram|messenger)\.com$' or u.signup_source ~ '^(fb|ig|an|msg|facebook|instagram|messenger)(-|$)'
                  or u.signup_browser in ('Facebook app', 'Instagram app', 'Messenger app') then 'facebook'
                when coalesce(u.signup_source, u.signup_referrer) is not null or u.redeemed_referral_code_id is not null then 'other'
                else 'unknown' end as source,
           coalesce(nullif(btrim(u.facebook_name), ''), nullif(btrim(u.display_name), ''), u.username, 'No name yet') as name,
           case when u.about_age between 18 and 24 then '18-24' when u.about_age between 25 and 34 then '25-34' when u.about_age between 35 and 44 then '35-44'
                when u.about_age between 45 and 54 then '45-54' when u.about_age between 55 and 64 then '55-64' when u.about_age >= 65 then '65+' else 'unknown' end as age,
           case when u.about_gender in ('female', 'male') then u.about_gender else 'unknown' end as gender,
           case when u.signup_os in ('android', 'ios', 'desktop') then u.signup_os else 'unknown' end as phone,
           u.messenger_verified_at is not null as on_messenger,
           u.loan_access_status::text = 'approved' or u.loan_access_approved_at is not null as approved,
           u.loan_access_status::text = 'rejected' or u.account_status::text <> 'active' or u.blocked_for_good_at is not null as said_no
      from public.users u
      cross join lateral (
        select count(*) > 0 or coalesce(u.video_call_outcome::text = 'attended', false) as held, min(e.created_at) as held_at
          from public.state_events e where e.user_id = u.id and e.kind = 'video_call' and e.to_state = 'attended'
      ) c
     where u.created_at >= v_from::timestamp at time zone 'Asia/Bangkok'
       and u.created_at < (v_to + 1)::timestamp at time zone 'Asia/Bangkok'
       and not coalesce(u.is_test, false)
       and coalesce(u.user_role::text, 'borrower') <> 'lender'
       -- our own team (isRealAccount in peopleChartsModel.ts)
       and left(u.id::text, 8) not in ('56c16e1c', '57c83280', '866534c9')
  ), p as materialized (
    select w.*, coalesce(pl.region, 'Not known') as place, l.late, l.due_at, l.lent, l.first_loan_at,
           (select min(x.sent_at) from public.pre_screenings x where x.user_id = w.id) as finished_at,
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
               coalesce(sum(x.loan_amount) filter (where x.funded_at is not null and x.refunded_at is null), 0) as lent,
               min(x.funded_at) filter (where x.refunded_at is null) as first_loan_at,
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
           jsonb_build_object('all', app_private.ads_steps(array_agg(g.step), array_agg(g.booked), array_agg(g.held)),
             'facebook', app_private.ads_steps(array_agg(g.step) filter (where g.source in ('ad', 'facebook')),
               array_agg(g.booked) filter (where g.source in ('ad', 'facebook')), array_agg(g.held) filter (where g.source in ('ad', 'facebook'))),
             'tagged', app_private.ads_steps(array_agg(g.step) filter (where g.source = 'ad'),
               array_agg(g.booked) filter (where g.source = 'ad'), array_agg(g.held) filter (where g.source = 'ad'))) as steps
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
                'all', v_none, 'facebook', v_none, 'tagged', v_none)) end,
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
       'all', v_none, 'facebook', v_none, 'tagged', v_none)),
    'notDueYet', (select count(*) from p where p.step = 6 and p.due_at is not null and not coalesce(p.late, false)),
    'firstDueOn', (select (min(p.due_at) at time zone 'Asia/Manila')::date from p where p.step = 6 and not coalesce(p.late, false)),
    'late', (select count(*) from p where p.late),
    -- Interviews that are still to come, and booked ones whose time went by without the person.
    'interviewsAhead', (select count(*) from p where p.ahead),
    'interviewsMissed', (select count(*) from p where p.booked and not p.held and not coalesce(p.ahead, false)),
    -- In dollars: loans are in USDC.
    'lentUsd', (select coalesce(sum(p.lent), 0) from p),
    -- Half of those who got there were faster than this. In hours after the account was made.
    'hoursTo', (select jsonb_build_object(
        'finished', round((percentile_cont(0.5) within group (order by extract(epoch from p.finished_at - p.created_at)) / 3600)::numeric, 1),
        'interview', round((percentile_cont(0.5) within group (order by extract(epoch from p.held_at - p.created_at)) / 3600)::numeric, 1),
        'funded', round((percentile_cont(0.5) within group (order by extract(epoch from p.first_loan_at - p.created_at)) / 3600)::numeric, 1)) from p),
    'reach', s.reach -> v_reach,
    'days', (select jsonb_agg(jsonb_build_object('day', x.day, 'spend', coalesce(d.spend, 0), 'shown', coalesce(d.shown, 0), 'clicks', coalesce(d.clicks, 0),
                      'opened', coalesce(d.opened, 0), 'signups', coalesce(d.signups, 0), 'chats', coalesce(d.chats, 0),
                      'accounts', (select count(*) from p where p.day = x.day), 'tagged', (select count(*) from p where p.day = x.day and p.source = 'ad'),
                      'facebook', (select count(*) from p where p.day = x.day and p.source in ('ad', 'facebook'))) order by x.day)
               from (select t::date as day from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') t) x
               left join public.ad_days d on d.kind = 'total' and d.day = x.day),
    'slices', (select jsonb_object_agg(k.kind, coalesce(
                 (select jsonb_agg(z.row order by z.key = 'unknown', case when k.kind = 'age' then z.key end, z.spend desc nulls last, z.key)
                    from slices z where z.kind = k.kind), '[]'::jsonb))
                 from unnest(array['age', 'gender', 'place', 'phone', 'where_shown']) k(kind)),
    'ads', coalesce((select jsonb_agg(m.n || jsonb_build_object('id', m.key, 'name', coalesce(i.name, m.label), 'campaign', coalesce(i.campaign, ''),
                        'status', coalesce(i.status, ''), 'poster', i.poster_path, 'headline', i.headline, 'words', i.words, 'button', i.button) order by m.spend desc)
                       from m left join public.ad_items i on i.id = m.key where m.kind = 'ad'), '[]'::jsonb),
    'stopped', (select jsonb_agg(jsonb_build_object('step', k.step,
                   'people', jsonb_build_object('all', (select count(*) from p where p.step = k.n and not p.said_no),
                                                'facebook', (select count(*) from p where p.step = k.n and not p.said_no and p.source in ('ad', 'facebook')),
                                                'tagged', (select count(*) from p where p.step = k.n and not p.said_no and p.source = 'ad')),
                   'reachable', (select count(*) from p where p.step = k.n and not p.said_no and p.reachable)) order by k.n)
                  from unnest(array['account', 'messenger', 'finished', 'approved', 'request', 'funded']) with ordinality k(step, n)),
    'saidNo', jsonb_build_object('all', (select count(*) from p where p.said_no),
                                 'facebook', (select count(*) from p where p.said_no and p.source in ('ad', 'facebook')),
                                 'tagged', (select count(*) from p where p.said_no and p.source = 'ad')),
    -- Who got a loan, and where each of them came from. Newest first.
    'borrowers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'source', b.source, 'joined', b.day,
                               'loanOn', (b.first_loan_at at time zone 'Asia/Bangkok')::date, 'lent', b.lent, 'paidBack', b.step = 7, 'late', coalesce(b.late, false))
                             order by b.first_loan_at desc)
                             from (select * from p where p.step >= 6 order by p.first_loan_at desc limit 50) b), '[]'::jsonb))
    into v;
  return v;
end;
$$;
revoke all on function app_private.ads_report(date, date) from public, anon, authenticated;

notify pgrst, 'reload schema';
