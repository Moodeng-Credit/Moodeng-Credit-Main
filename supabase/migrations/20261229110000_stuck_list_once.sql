-- Stuck people: every person is worked out once.
-- RUN AFTER 20261229100000_admin_people_standing.sql.
--
-- 1. The risk group is only worked out for who is read: they stopped in the last 8 days, or they wait for our yes or no
--    however long ago. For everybody else "risk" is empty. It is the only thing that changes in public.admin_stuck_people.
-- 2. public.admin_stuck_page(p_days): the same list with the facts behind the dots ("path") of those people. Until now the
--    page read the list and then asked for the dots, and the database worked out each person's step and papers again.
--    Who is off the page (we checked in, no answer for a day) has no dots there; the page asks for the dots of anybody who
--    came without.
-- 3. The list is written once: app_private.stuck_people_rows is now app_private.stuck_rows for everybody.
--    A later change of the list goes into app_private.stuck_rows.
--
-- person_gaps and person_path_facts have a second form that takes the step and the papers somebody already worked out. The
-- old forms stay and give the same answers. admin_stuck_people and admin_people_paths are not written again: they keep
-- their 25 seconds.
--
-- ROLLBACK: the steps at the end of this file bring back the texts of before. The page then reads the list and the dots
-- apart again, by itself. supabase/tests/stuck_list_once.sh runs them.

-- What is replaced below must be what this was written from. Somebody changed it since: stop, take their change along.
do $do$
declare
  v record;
begin
  if to_regprocedure('app_private.stuck_rows(integer, uuid[], text)') is null then raise exception 'Run 20261229100000 first'; end if;
  for v in select f.fn, md5(p.prosrc) = f.was or position('20261229110000' in p.prosrc) > 0 as ok
             from (values ('app_private.stuck_people_rows(integer)', '5123eb0fba99ff05fe4cd443c074e829'),
                          ('app_private.person_gaps(uuid, jsonb)', '10f1d736e59a1e2ab836c82017a14164'),
                          ('app_private.person_path_facts(uuid)', 'a9f3033150110309ce9d6aedac99e75b')) f(fn, was)
             join pg_proc p on p.oid = f.fn::regprocedure loop
    if not v.ok then raise exception '% is not the version this was written for', v.fn; end if;
  end loop;
end
$do$;

-- One person's papers. null = they could not be read; no papers = an empty object.
create or replace function app_private.person_papers_or_null(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(app_private.person_papers(p_user), '{}'::jsonb);
exception when others then
  raise warning 'person_papers(%): %', p_user, sqlerrm;
  return null;
end;
$$;

-- What is missing, from papers that are read already.
create or replace function app_private.person_gaps(p_user uuid, p_stage jsonb, p_papers jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rows jsonb;
  v_asked text[];
  v_extra text[];
begin
  -- null = the papers could not be read: better nothing than a wrong list.
  if p_papers is null or coalesce(p_stage ->> 'stage', '') not in ('decision', 'asked', 'papers', 'book_call', 'call', 'team_check') then return null; end if;
  v_rows := p_papers -> 'rows';
  -- Asked: on any link of the last 30 days (a send-back asks again), or in the chat.
  select coalesce(array_agg(distinct q.id), '{}') into v_asked from (
    select r ->> 'id' as id
      from jsonb_array_elements(case when jsonb_typeof(v_rows) = 'array' then v_rows else '[]'::jsonb end) r,
           public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.created_at > now() - interval '30 days' and i ->> 'id' = any (app_private.paper_link_items(r ->> 'id'))
    union all
    select x.id from public.stuck_chats c, unnest(c.asked) a, lateral (select unnest(case a when 'history' then array['papers_history', 'papers_pay_lands']
        when 'payslip' then array['papers_payslips'] when 'work' then array['papers_payslips'] when 'bill' then array['papers_bill', 'papers_electric'] end) as id) x
     where c.user_id = p_user and c.asked_at > now() - interval '30 days') q;
  -- What else an open link asks for: never its own words (a question can hold anything).
  select coalesce(array_agg(distinct z.w), '{}') into v_extra from (
    select case when i ->> 'id' = 'address' then 'proof of address'
                when i ->> 'kind' = 'question' or i ->> 'id' like 'q\_%' or i ->> 'id' = 'applicant_ask' then 'an answer to our question'
                else 'something else we asked for (see their page)' end as w
      from public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.status = 'open' and k.declined_at is null and k.expires_at > now() and jsonb_typeof(i) = 'object'
       and app_private.paper_of_item(i) is null and coalesce(i ->> 'id', '') <> 'work') z;
  return app_private.stuck_gaps(p_stage, v_rows, v_asked, v_extra, jsonb_build_object(
    'locked', exists (select 1 from public.proof_requests k where k.user_id = p_user and k.status in ('open', 'submitted') and app_private.link_pdf_waits(k.id) is not null),
    'slips', app_private.payslips_cover_month(p_user),
    'wrong', jsonb_strip_nulls(jsonb_build_object('papers_history', app_private.paper_came_wrong(p_user, 'papers_history'),
                                                  'papers_payslips', app_private.paper_came_wrong(p_user, 'papers_payslips')))));
exception when others then
  raise warning 'person_gaps(%): %', p_user, sqlerrm;
  return null;
end;
$$;
create or replace function app_private.person_gaps(p_user uuid, p_stage jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  -- 20261229110000: these steps have no list of papers, so nothing is read.
  if coalesce(p_stage ->> 'stage', '') not in ('decision', 'asked', 'papers', 'book_call', 'call', 'team_check') then return null; end if;
  return app_private.person_gaps(p_user, p_stage, app_private.person_papers_or_null(p_user));
end;
$$;

-- The facts behind the dots, from a step and papers that are worked out already.
create or replace function app_private.person_path_facts(p_user uuid, p_stage jsonb, p_papers jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u public.users;
  s jsonb := p_stage;
  p record;
  pp jsonb := p_papers;
  v_papers jsonb := '[]'::jsonb;
  v_up public.person_updates;
begin
  select * into u from public.users x where x.id = p_user;
  if not found then return null; end if;
  if s is null or jsonb_typeof(s) <> 'object' then return null; end if;

  -- The same interview person_stage reads: a sent one before an open one, then the newest.
  select x.sent_at, x.graded_at, x.team_decision into p from public.pre_screenings x
   where x.user_id = p_user order by (x.status <> 'open') desc, x.created_at desc limit 1;

  -- The papers: name, whose move, and a few words. The name goes through stage_list, which never spells out health.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', x ->> 'id', 'tone', x ->> 'tone',
             'name', app_private.stage_list(jsonb_build_array(x ->> 'label')), 'words', app_private.paper_words(x),
             -- asked for, or something they sent did not count: theirs to send whatever the step
             'asked', x ? 'asked_at' or x ? 'code') order by o), '[]'::jsonb)
      into v_papers
      from jsonb_array_elements(case when jsonb_typeof(pp -> 'rows') = 'array' then pp -> 'rows' else '[]'::jsonb end) with ordinality t(x, o);
  exception when others then
    raise warning 'person_path_facts(%) papers: %', p_user, sqlerrm;
    pp := null; v_papers := '[]'::jsonb;
  end;

  select * into v_up from public.person_updates x where x.user_id = p_user order by x.created_at desc limit 1;

  return jsonb_strip_nulls(jsonb_build_object(
    'user_id', p_user,
    'stage', s ->> 'stage', 'blocker', s ->> 'blocker', 'whose', s ->> 'whose',
    'contact', case when u.messenger_verified_at is not null then 'messenger' when u.whatsapp_verified_at is not null then 'whatsapp' end,
    'interview_sent', p.sent_at is not null,
    'interview_graded', p.graded_at is not null,
    'answered', case when s -> 'detail' ->> 'part' = 'questions' then s -> 'detail' -> 'answered' end,
    'total', case when s -> 'detail' ->> 'part' = 'questions' then s -> 'detail' -> 'total' end,
    'papers_known', pp is not null and coalesce((pp ->> 'on')::boolean, false),
    'papers_pass', coalesce((pp ->> 'pass')::boolean, false),
    'papers', v_papers,
    'yes', u.loan_access_status::text = 'approved' or coalesce(p.team_decision = 'good', false),
    'call_at', u.video_call_starts_at,
    'call_outcome', u.video_call_outcome,
    'id_ok', coalesce(u.is_didit::text = 'ACTIVE' or u.is_world_id::text = 'ACTIVE', false),
    'request', s -> 'detail' ? 'request_id' and s ->> 'blocker' is distinct from 'request_expired',
    'had_loan', exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null and not coalesce(l.is_test, false)),
    -- Facebook lets a person of the team answer for 7 days after their last message.
    'wrote_at', case when u.messenger_psid is not null then (select max(e.occurred_at) from public.messenger_contact_events e
                  where e.kind = 'message' and (e.user_id = u.id or e.contact_id = u.messenger_psid)) end,
    'update', case when v_up.id is not null then jsonb_build_object('at', v_up.created_at, 'by', v_up.sent_by_name, 'ways', to_jsonb(v_up.ways)) end));
end;
$$;
create or replace function app_private.person_path_facts(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s jsonb := app_private.person_stage(p_user); -- 20261229110000
begin
  if s is null or jsonb_typeof(s) <> 'object' then return null; end if;
  return app_private.person_path_facts(p_user, s, app_private.person_papers_or_null(p_user));
end;
$$;

-- p_what: 'step' = the step and its sentence; 'row' = also what is missing; 'list' = also the risk group; 'page' = also the dots.
create or replace function app_private.stuck_rows(p_days integer, p_only uuid[], p_what text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with span as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_days, 45), 120))) as since
  ),
  who as (
    select u.id
      from public.users u, span
     where (p_only is null or u.id = any (p_only))
       and u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (select 1 from public.admin_users a where a.user_id = u.id and a.active)
       and (u.created_at >= span.since
            -- something open keeps a person on the list whatever their join date:
            -- a request waiting (any hold), or one that ran out in the window
            or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested'
                         and l.funded_at is null and not coalesce(l.is_test, false)
                         and (l.created_at > span.since - interval '7 days' or l.on_hold_reason = 'id_payout_in_progress'))
            -- a loan form they started and never sent
            or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null
                         and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= d.updated_at))
            -- an approval they never used
            or (u.loan_access_status::text = 'approved'
                and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null))
            -- a call booked, or a call nobody decided on
            or u.video_call_starts_at > now() - interval '1 hour'
            or (u.video_call_starts_at is not null and u.video_call_outcome is distinct from 'no_show'
                and u.loan_access_status::text is distinct from 'approved')
            -- and anything that moved in the window: a missed call, an interview, a question of ours
            or u.video_call_starts_at >= span.since
            or exists (select 1 from public.pre_screenings s where s.user_id = u.id
                         and (coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since
                              -- 20261228130000: graded and no yes or no yet, whatever its age
                              or (s.status = 'graded' and s.team_decision is null and u.loan_access_status::text = 'none')))
            -- a booking, a slot given up or a call cancelled: the call fields on the account are empty after that
            or exists (select 1 from public.loan_access_requests r where r.user_id = u.id and r.kind = 'call'
                         and (r.created_at >= span.since or (r.decided_at >= span.since and r.decided_by is distinct from 'cron')))
            or exists (select 1 from public.call_events e where e.user_id = u.id and e.recorded_at >= span.since)
            or exists (select 1 from public.proof_requests k where k.user_id = u.id
                         and ((k.status in ('open', 'submitted') and k.created_at >= span.since)
                              -- whatever its age: nobody has looked at what they sent back
                              or (k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)))))
     limit 2000
  ),
  staged as materialized (
    select w.id, app_private.person_stage(w.id) as st from who w
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', u.id,
      'username', u.username,
      'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''),
                (select nullif(btrim(s.name), '') from public.pre_screenings s where s.user_id = u.id order by s.created_at desc limit 1)),
      'joined_at', u.created_at,
      'market', coalesce(u.market, 'PH'),
      'stage', g.st -> 'stage',
      'since', g.st -> 'since',
      'whose', g.st -> 'whose',
      'blocker', g.st -> 'blocker',
      'detail', g.st -> 'detail',
      'reach', g.st -> 'reach',
      'last_seen_at', g.st -> 'last_seen_at',
      'last_told_at', g.st -> 'last_told_at',
      'last_told_via', g.st -> 'last_told_via',
      'team_line', app_private.stage_team_line(g.st) || case when h.by_hand then ' Our reminders cannot reach them: write to them by hand.' else '' end,
      'request', case when g.st -> 'detail' ? 'request_id'
                      then jsonb_build_object('amount', g.st -> 'detail' -> 'amount', 'hold', g.st -> 'detail' -> 'hold') end)
      -- RISK HOOK (docs/RISK_GROUPS.md): for reading only. Never use it for the order, the stage or who is listed.
      -- Only for who is read: they stopped lately, or wait for our yes or no (Stuck people, and Claude's notes in closeBoard.ts).
      || case when p_what in ('list', 'page') then jsonb_build_object('risk', case when w.lately or w.waits then app_private.stage_risk(u.id) end) else '{}'::jsonb end
      -- the facts behind the dots, so that nobody's papers are read twice for one page
      || jsonb_strip_nulls(jsonb_build_object('path', w.path))
      -- for the daily post; only on the people it is about
      || jsonb_strip_nulls(jsonb_build_object('gaps', w.gaps, 'missing', w.missing, 'chat', w.chat, 'check_in_at', w.check_in_at))
      || case when h.by_hand then '{"write_by_hand": true}'::jsonb else '{}'::jsonb end
    order by case g.st ->> 'whose' when 'us' then 0 when 'system' then 1 when 'them' then 2 else 3 end,
             (g.st ->> 'since')::timestamptz nulls last), '[]'::jsonb)
    from span, staged g
    join public.users u on u.id = g.id
    -- their newest link is open and not answered a day after our last word, and none of the ways our reminders use is there
    cross join lateral (
      select g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('asked', 'papers')
         and not coalesce((g.st -> 'reach' ->> 'push')::boolean, false)
         and not coalesce((g.st -> 'reach' ->> 'messenger_open')::boolean, false)
         and not (coalesce((g.st -> 'reach' ->> 'telegram')::boolean, false) and u.notif_account_activity is distinct from false)
         and not coalesce((g.st -> 'reach' ->> 'email')::boolean, false)
         and coalesce((select k.status = 'open' and k.sent_at is not null and k.declined_at is null and k.expires_at > now()
                              and greatest(k.sent_at, k.reminded_at, k.last_call_at) <= now() - interval '24 hours'
                         from public.proof_requests k where k.user_id = u.id order by k.created_at desc limit 1), false) as by_hand) h
    -- 20261227140000: what is missing and what the chat says, for who stopped lately (the page shows the last 7 days).
    -- Each "offset 0" keeps what is worked out inside from being worked out again for every use.
    cross join lateral (
      select n.lately, n.waits, n.gaps, n.check_in_at,
             case when g.st ->> 'blocker' is distinct from 'paper_missing' then app_private.stuck_missing_words(n.gaps) end as missing,
             case when n.lately then app_private.stuck_chat_line(u.id) end as chat,
             case when n.dots then app_private.person_path_facts(u.id, g.st, n.papers) end as path
        from (select z.*, case when z.lately and z.dots then app_private.person_gaps(u.id, g.st, z.papers)
                               when z.lately then app_private.person_gaps(u.id, g.st) end as gaps
                from (select y.*, case when y.dots then app_private.person_papers_or_null(u.id) end as papers
                        from (select c.*, p_what = 'page' and (c.lately or c.waits)
                                          -- quietAtBottom in stuckList.ts: they are off the page, so nobody sees their dots
                                          and coalesce(c.check_in_at > now() - interval '24 hours', true) as dots
                                from (select t.lately, t.waits,
                                             -- 20261227191000: for the bottom of the ranking
                                             case when t.lately and g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('signup', 'contact', 'interview_start', 'interview_open')
                                                  then app_private.check_in_at(u.id, g.st) end as check_in_at
                                        from (select p_what <> 'step' and g.st ->> 'stage' not in ('active', 'closed')
                                                       and coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true) as lately,
                                                     -- waitsForYesNo in stuckList.ts: on the page however long ago
                                                     coalesce(g.st ->> 'stage' = 'decision' and g.st ->> 'blocker' = 'team_decision'
                                                       and g.st ->> 'whose' = 'us', false) as waits) t offset 0) c) y offset 0) z offset 0) n) w
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$$;

create or replace function app_private.stuck_people_rows(p_days integer default 45) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app_private.stuck_rows(p_days, null, 'list'); -- 20261229110000: the text is there
$$;

create or replace function public.admin_stuck_page(p_days integer default 45) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '25s' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return app_private.stuck_rows(p_days, null, 'page');
end;
$$;

revoke all on function app_private.person_papers_or_null(uuid), app_private.person_gaps(uuid, jsonb, jsonb),
  app_private.person_path_facts(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.admin_stuck_page(integer) from public, anon;
grant execute on function public.admin_stuck_page(integer) to authenticated, service_role;
comment on function public.admin_stuck_page(integer) is 'public.admin_stuck_people with the facts behind the dots ("path") of who stopped lately or waits for our yes or no. For Admin → Stuck people. Admins and service role.';
notify pgrst, 'reload schema';

/* ROLLBACK
-- A. The page's function goes, the three texts of before come back.
drop function if exists public.admin_stuck_page(integer);
CREATE OR REPLACE FUNCTION app_private.stuck_people_rows(p_days integer DEFAULT 45)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with span as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_days, 45), 120))) as since
  ),
  who as (
    select u.id
      from public.users u, span
     where u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (select 1 from public.admin_users a where a.user_id = u.id and a.active)
       and (u.created_at >= span.since
            -- something open keeps a person on the list whatever their join date:
            -- a request waiting (any hold), or one that ran out in the window
            or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested'
                         and l.funded_at is null and not coalesce(l.is_test, false)
                         and (l.created_at > span.since - interval '7 days' or l.on_hold_reason = 'id_payout_in_progress'))
            -- a loan form they started and never sent
            or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null
                         and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= d.updated_at))
            -- an approval they never used
            or (u.loan_access_status::text = 'approved'
                and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null))
            -- a call booked, or a call nobody decided on
            or u.video_call_starts_at > now() - interval '1 hour'
            or (u.video_call_starts_at is not null and u.video_call_outcome is distinct from 'no_show'
                and u.loan_access_status::text is distinct from 'approved')
            -- and anything that moved in the window: a missed call, an interview, a question of ours
            or u.video_call_starts_at >= span.since
            or exists (select 1 from public.pre_screenings s where s.user_id = u.id
                         and (coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since
                              -- 20261228130000: graded and no yes or no yet, whatever its age
                              or (s.status = 'graded' and s.team_decision is null and u.loan_access_status::text = 'none')))
            -- a booking, a slot given up or a call cancelled: the call fields on the account are empty after that
            or exists (select 1 from public.loan_access_requests r where r.user_id = u.id and r.kind = 'call'
                         and (r.created_at >= span.since or (r.decided_at >= span.since and r.decided_by is distinct from 'cron')))
            or exists (select 1 from public.call_events e where e.user_id = u.id and e.recorded_at >= span.since)
            or exists (select 1 from public.proof_requests k where k.user_id = u.id
                         and ((k.status in ('open', 'submitted') and k.created_at >= span.since)
                              -- whatever its age: nobody has looked at what they sent back
                              or (k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)))))
     limit 2000
  ),
  staged as materialized (
    select w.id, app_private.person_stage(w.id) as st from who w
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', u.id,
      'username', u.username,
      'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''),
                (select nullif(btrim(s.name), '') from public.pre_screenings s where s.user_id = u.id order by s.created_at desc limit 1)),
      'joined_at', u.created_at,
      'market', coalesce(u.market, 'PH'),
      'stage', g.st -> 'stage',
      'since', g.st -> 'since',
      'whose', g.st -> 'whose',
      'blocker', g.st -> 'blocker',
      'detail', g.st -> 'detail',
      'reach', g.st -> 'reach',
      'last_seen_at', g.st -> 'last_seen_at',
      'last_told_at', g.st -> 'last_told_at',
      'last_told_via', g.st -> 'last_told_via',
      'team_line', app_private.stage_team_line(g.st) || case when h.by_hand then ' Our reminders cannot reach them: write to them by hand.' else '' end,
      'request', case when g.st -> 'detail' ? 'request_id'
                      then jsonb_build_object('amount', g.st -> 'detail' -> 'amount', 'hold', g.st -> 'detail' -> 'hold') end,
      -- RISK HOOK (docs/RISK_GROUPS.md): for reading only. Never use it for the order, the stage or who is listed.
      'risk', app_private.stage_risk(u.id))
      -- for the daily post; only on the people it is about
      || jsonb_strip_nulls(jsonb_build_object('gaps', w.gaps, 'missing', w.missing, 'chat', w.chat, 'check_in_at', w.check_in_at))
      || case when h.by_hand then '{"write_by_hand": true}'::jsonb else '{}'::jsonb end
    order by case g.st ->> 'whose' when 'us' then 0 when 'system' then 1 when 'them' then 2 else 3 end,
             (g.st ->> 'since')::timestamptz nulls last), '[]'::jsonb)
    from span, staged g
    join public.users u on u.id = g.id
    -- their newest link is open and not answered a day after our last word, and none of the ways our reminders use is there
    cross join lateral (
      select g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('asked', 'papers')
         and not coalesce((g.st -> 'reach' ->> 'push')::boolean, false)
         and not coalesce((g.st -> 'reach' ->> 'messenger_open')::boolean, false)
         and not (coalesce((g.st -> 'reach' ->> 'telegram')::boolean, false) and u.notif_account_activity is distinct from false)
         and not coalesce((g.st -> 'reach' ->> 'email')::boolean, false)
         and coalesce((select k.status = 'open' and k.sent_at is not null and k.declined_at is null and k.expires_at > now()
                              and greatest(k.sent_at, k.reminded_at, k.last_call_at) <= now() - interval '24 hours'
                         from public.proof_requests k where k.user_id = u.id order by k.created_at desc limit 1), false) as by_hand) h
    -- 20261227140000: what is missing and what the chat says, for who stopped lately (the page shows the last 7 days)
    cross join lateral (
      select n.gaps, case when g.st ->> 'blocker' is distinct from 'paper_missing' then app_private.stuck_missing_words(n.gaps) end as missing,
             case when n.lately then app_private.stuck_chat_line(u.id) end as chat,
             -- 20261227191000: for the bottom of the ranking (quietAtBottom in stuckList.ts)
             case when n.lately and g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('signup', 'contact', 'interview_start', 'interview_open')
                  then app_private.check_in_at(u.id, g.st) end as check_in_at
        from (select x.lately, case when x.lately then app_private.person_gaps(u.id, g.st) end as gaps
                from (select coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true)
                         and g.st ->> 'stage' not in ('active', 'closed') as lately) x offset 0) n) w
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$function$;
CREATE OR REPLACE FUNCTION app_private.person_gaps(p_user uuid, p_stage jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rows jsonb;
  v_asked text[];
  v_extra text[];
begin
  if coalesce(p_stage ->> 'stage', '') not in ('decision', 'asked', 'papers', 'book_call', 'call', 'team_check') then return null; end if;
  v_rows := app_private.person_papers(p_user) -> 'rows';
  -- Asked: on any link of the last 30 days (a send-back asks again), or in the chat.
  select coalesce(array_agg(distinct q.id), '{}') into v_asked from (
    select r ->> 'id' as id
      from jsonb_array_elements(case when jsonb_typeof(v_rows) = 'array' then v_rows else '[]'::jsonb end) r,
           public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.created_at > now() - interval '30 days' and i ->> 'id' = any (app_private.paper_link_items(r ->> 'id'))
    union all
    select x.id from public.stuck_chats c, unnest(c.asked) a, lateral (select unnest(case a when 'history' then array['papers_history', 'papers_pay_lands']
        when 'payslip' then array['papers_payslips'] when 'work' then array['papers_payslips'] when 'bill' then array['papers_bill', 'papers_electric'] end) as id) x
     where c.user_id = p_user and c.asked_at > now() - interval '30 days') q;
  -- What else an open link asks for: never its own words (a question can hold anything).
  select coalesce(array_agg(distinct z.w), '{}') into v_extra from (
    select case when i ->> 'id' = 'address' then 'proof of address'
                when i ->> 'kind' = 'question' or i ->> 'id' like 'q\_%' or i ->> 'id' = 'applicant_ask' then 'an answer to our question'
                else 'something else we asked for (see their page)' end as w
      from public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.status = 'open' and k.declined_at is null and k.expires_at > now() and jsonb_typeof(i) = 'object'
       and app_private.paper_of_item(i) is null and coalesce(i ->> 'id', '') <> 'work') z;
  return app_private.stuck_gaps(p_stage, v_rows, v_asked, v_extra, jsonb_build_object(
    'locked', exists (select 1 from public.proof_requests k where k.user_id = p_user and k.status in ('open', 'submitted') and app_private.link_pdf_waits(k.id) is not null),
    'slips', app_private.payslips_cover_month(p_user),
    'wrong', jsonb_strip_nulls(jsonb_build_object('papers_history', app_private.paper_came_wrong(p_user, 'papers_history'),
                                                  'papers_payslips', app_private.paper_came_wrong(p_user, 'papers_payslips')))));
exception when others then
  raise warning 'person_gaps(%): %', p_user, sqlerrm;
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION app_private.person_path_facts(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u public.users;
  s jsonb;
  p record;
  pp jsonb;
  v_papers jsonb := '[]'::jsonb;
  v_up public.person_updates;
begin
  select * into u from public.users x where x.id = p_user;
  if not found then return null; end if;
  s := app_private.person_stage(p_user);
  if s is null or jsonb_typeof(s) <> 'object' then return null; end if;

  -- The same interview person_stage reads: a sent one before an open one, then the newest.
  select x.sent_at, x.graded_at, x.team_decision into p from public.pre_screenings x
   where x.user_id = p_user order by (x.status <> 'open') desc, x.created_at desc limit 1;

  -- The papers: name, whose move, and a few words. The name goes through stage_list, which never spells out health.
  begin
    pp := app_private.person_papers(p_user);
    select coalesce(jsonb_agg(jsonb_build_object('id', x ->> 'id', 'tone', x ->> 'tone',
             'name', app_private.stage_list(jsonb_build_array(x ->> 'label')), 'words', app_private.paper_words(x),
             -- asked for, or something they sent did not count: theirs to send whatever the step
             'asked', x ? 'asked_at' or x ? 'code') order by o), '[]'::jsonb)
      into v_papers
      from jsonb_array_elements(case when jsonb_typeof(pp -> 'rows') = 'array' then pp -> 'rows' else '[]'::jsonb end) with ordinality t(x, o);
  exception when others then
    raise warning 'person_path_facts(%) papers: %', p_user, sqlerrm;
    pp := null; v_papers := '[]'::jsonb;
  end;

  select * into v_up from public.person_updates x where x.user_id = p_user order by x.created_at desc limit 1;

  return jsonb_strip_nulls(jsonb_build_object(
    'user_id', p_user,
    'stage', s ->> 'stage', 'blocker', s ->> 'blocker', 'whose', s ->> 'whose',
    'contact', case when u.messenger_verified_at is not null then 'messenger' when u.whatsapp_verified_at is not null then 'whatsapp' end,
    'interview_sent', p.sent_at is not null,
    'interview_graded', p.graded_at is not null,
    'answered', case when s -> 'detail' ->> 'part' = 'questions' then s -> 'detail' -> 'answered' end,
    'total', case when s -> 'detail' ->> 'part' = 'questions' then s -> 'detail' -> 'total' end,
    'papers_known', pp is not null and coalesce((pp ->> 'on')::boolean, false),
    'papers_pass', coalesce((pp ->> 'pass')::boolean, false),
    'papers', v_papers,
    'yes', u.loan_access_status::text = 'approved' or coalesce(p.team_decision = 'good', false),
    'call_at', u.video_call_starts_at,
    'call_outcome', u.video_call_outcome,
    'id_ok', coalesce(u.is_didit::text = 'ACTIVE' or u.is_world_id::text = 'ACTIVE', false),
    'request', s -> 'detail' ? 'request_id' and s ->> 'blocker' is distinct from 'request_expired',
    'had_loan', exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null and not coalesce(l.is_test, false)),
    -- Facebook lets a person of the team answer for 7 days after their last message.
    'wrote_at', case when u.messenger_psid is not null then (select max(e.occurred_at) from public.messenger_contact_events e
                  where e.kind = 'message' and (e.user_id = u.id or e.contact_id = u.messenger_psid)) end,
    'update', case when v_up.id is not null then jsonb_build_object('at', v_up.created_at, 'by', v_up.sent_by_name, 'ways', to_jsonb(v_up.ways)) end));
end;
$function$;
-- B. Run 20261229100000_admin_people_standing.sql again: app_private.stuck_rows as it was. The menu and the person page use it.
-- C. Only after that: nothing uses these any more.
drop function if exists app_private.person_path_facts(uuid, jsonb, jsonb);
drop function if exists app_private.person_gaps(uuid, jsonb, jsonb);
drop function if exists app_private.person_papers_or_null(uuid);
notify pgrst, 'reload schema';
*/
