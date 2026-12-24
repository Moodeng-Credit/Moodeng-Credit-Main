-- New applicants, day by day (George 2026-12-24: "each day we get new users, do a ranking of them, notes on why good or
-- bad, so emma can see who the new applicants are"). Read only: the saved facts about everyone who is new on a day. The
-- order and the notes are written in supabase/functions/_shared/newApplicants.ts, for the admin page
-- (/admin/new-applicants) and the 09:00 Telegram post (loan-weekly-digest {"event": "new_applicants"}).
--
-- A person's day = the day they sent their pre-screening, or the day they signed up while they have not sent one. So
-- everyone is on one day only. Left out: lenders, affiliates, test accounts, and anyone who had already borrowed before that day.
create or replace function app_private.new_applicants(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with people as (
    select u.id, p.id as screen_id, coalesce(p.sent_at, u.created_at) as day_at
      from public.users u
      left join lateral (
        select s.id, s.sent_at from public.pre_screenings s
         where s.user_id = u.id
         order by (s.sent_at is not null) desc, coalesce(s.sent_at, s.created_at) desc
         limit 1
      ) p on true
     where coalesce(p.sent_at, u.created_at) >= p_from
       and coalesce(p.sent_at, u.created_at) < p_to
       and u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (
         select 1 from public.loans l
          where l.borrower_user_id = u.id and l.funded_at < coalesce(p.sent_at, u.created_at)
       )
     order by coalesce(p.sent_at, u.created_at)
     limit 300
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', u.id,
    'name', coalesce(nullif(btrim(p.name), ''), nullif(btrim(u.facebook_name), ''), nullif(btrim(u.display_name), ''), u.username, 'No name yet'),
    'username', u.username,
    'facebook_name', u.facebook_name,
    'signed_up_at', u.created_at,
    'source', u.signup_source,
    'code', (select r.code from public.referral_codes r where r.id = u.redeemed_referral_code_id),
    'messenger', u.messenger_psid is not null,
    'access', u.loan_access_status,
    'access_reason', u.loan_access_reject_reason,
    'blocked', u.blocked_for_good_at is not null or u.account_status::text <> 'active',
    'id_check', u.is_didit = 'ACTIVE',
    'call_at', u.video_call_starts_at,
    'borrowed', exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.funded_at is not null),
    -- Papers on the account itself (a proof link, the app): they often come after the pre-screening.
    'papers', coalesce((
      select jsonb_agg(jsonb_build_object('type', d.doc_type, 'at', d.created_at, 'from', d.extracted ->> 'period_start', 'to', d.extracted ->> 'period_end',
                 'net', d.metrics -> 'net_pay', 'decision', d.decision,
                 'betting', coalesce(d.flags, '[]'::jsonb) @> '[{"code": "gambling"}]'::jsonb) order by d.created_at desc)
        from (select * from public.income_documents i where i.user_id = u.id and i.status = 'done' order by i.created_at desc limit 5) d
    ), '[]'::jsonb),
    -- Another account with the same full name and something shared (phone, device, wallet...): the same test as admin_same_person.
    'twins', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', o.id, 'username', o.username, 'created_at', o.created_at, 'access', o.loan_access_status,
                 'applied', exists (select 1 from public.pre_screenings s where s.user_id = o.id and s.sent_at is not null))
               order by o.created_at)
        from jsonb_array_elements(coalesce(public.linked_accounts(u.id), '[]'::jsonb)) j
        join public.users o on o.id = (j ->> 'user_id')::uuid
       where exists (
         select 1 from unnest(array[u.display_name, u.facebook_name]) mine
          cross join unnest(array[o.display_name, o.facebook_name]) theirs
          where position(' ' in btrim(mine)) > 0
            and lower(regexp_replace(btrim(mine), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(theirs), '\s+', ' ', 'g')))
    ), '[]'::jsonb),
    'screen', case when p.id is null then null else jsonb_build_object(
      'id', p.id,
      'status', p.status,
      'created_at', p.created_at,
      'sent_at', p.sent_at,
      'last_at', coalesce(p.sent_at, p.draft_at, p.created_at),
      'score', p.score,
      'questions', p.questions,
      -- typed answers only: no video or photo paths
      'answers', case when p.sent_at is null then null else (
        select jsonb_agg(jsonb_build_object('q', a ->> 'q', 'text', a ->> 'text')) from jsonb_array_elements(
          case when jsonb_typeof(p.answers) = 'array' then p.answers else '[]'::jsonb end) a) end,
      'draft_job', p.draft_answers -> 'job' ->> 'text',
      'draft_videos', (select count(*) from jsonb_each(case when jsonb_typeof(p.draft_answers) = 'object' then p.draft_answers else '{}'::jsonb end) d
                        where jsonb_typeof(d.value) = 'object' and d.value ->> 'video' is not null),
      'intake', coalesce(p.intake, nullif(p.draft_intake, '{}'::jsonb)),
      'intake_reads', p.intake_reads,
      'intake_result', p.intake_result - 'callLines',
      'grade', p.grade - 'answers',
      'auto_flags', p.auto_check -> 'flags',
      'loop', p.asks -> '_loop',
      'last_ask', p.asks -> '_followups' -> -1,
      'asked_at', p.followup_sent_at,
      'decision', p.team_decision,
      'decided_by', p.team_decided_by,
      'reason', p.team_reason) end
  ) order by people.day_at), '[]'::jsonb)
  from people
  join public.users u on u.id = people.id
  left join public.pre_screenings p on p.id = people.screen_id;
$$;
revoke all on function app_private.new_applicants(timestamptz, timestamptz) from public, anon, authenticated;

-- How many people each of the last days has: for the day buttons.
create or replace function app_private.new_applicant_days(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with people as (
    select (coalesce(p.sent_at, u.created_at) at time zone 'Asia/Bangkok')::date as day, p.sent_at is not null as applied
      from public.users u
      left join lateral (select max(s.sent_at) as sent_at from public.pre_screenings s where s.user_id = u.id) p on true
     where coalesce(p.sent_at, u.created_at) >= now() - make_interval(days => least(greatest(p_days, 1), 60) + 1)
       and u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.funded_at < coalesce(p.sent_at, u.created_at))
  )
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'people', d.people, 'applied', d.applied) order by d.day desc), '[]'::jsonb)
    from (select day, count(*) as people, count(*) filter (where applied) as applied from people group by day order by day desc
           limit least(greatest(p_days, 1), 60)) d;
$$;
revoke all on function app_private.new_applicant_days(integer) from public, anon, authenticated;

-- The admin page and the daily post. p_day = a Bangkok day.
create or replace function public.admin_new_applicants(p_day date, p_days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'day', p_day,
    'people', app_private.new_applicants(p_day::timestamp at time zone 'Asia/Bangkok', (p_day + 1)::timestamp at time zone 'Asia/Bangkok'),
    'days', app_private.new_applicant_days(p_days)
  );
end;
$$;
revoke all on function public.admin_new_applicants(date, integer) from public, anon;
grant execute on function public.admin_new_applicants(date, integer) to authenticated, service_role;

-- Every morning at 09:00 Bangkok: yesterday's new people, ranked, to the pre-screening Telegram group
-- (telegram_bot_settings.new_applicants_chat_id sends it to another chat).
do $$
begin
  perform cron.unschedule('new-applicants-daily');
exception
  when others then null;
end $$;

select cron.schedule(
  'new-applicants-daily',
  '0 2 * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := jsonb_build_object('event', 'new_applicants'),
    timeout_milliseconds := 60000
  )
  $cron$
);
