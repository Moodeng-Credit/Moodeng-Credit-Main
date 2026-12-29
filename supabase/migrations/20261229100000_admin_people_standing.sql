-- Where a few people stand, without reading everybody: for the menu on every admin page and for the person page.
--
-- Until now both read public.admin_stuck_people: the whole list, several seconds of the database's work, for a handful of
-- people. Same rules, same answers as that list, only for the people asked for. Nothing that exists is changed here.
--
--   app_private.stuck_rows(p_days, p_only, p_light)  the rows of app_private.stuck_people_rows, for some people or for all.
--                                                    p_light = only the step and its sentence, not what is missing.
--   public.admin_people_standing(p_users)            stage, whose, since, detail, team_line. The menu and Pre-screenings.
--   public.admin_stuck_person(p_user)                one person's whole row without the risk group. The person page.
--
-- Somebody who is not on the list (45 days, or something open) has no answer here either.
--
-- ROLLBACK (the pages then read the whole list again, by themselves):
--   drop function if exists public.admin_people_standing(uuid[]);
--   drop function if exists public.admin_stuck_person(uuid);
--   drop function if exists app_private.stuck_rows(integer, uuid[], boolean);

-- The text of app_private.stuck_people_rows as it runs today, with two changes: who to look at, and the light answer.
create or replace function app_private.stuck_rows(p_days integer, p_only uuid[], p_light boolean) returns jsonb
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
                from (select not p_light and coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true)
                         and g.st ->> 'stage' not in ('active', 'closed') as lately) x offset 0) n) w
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$$;
revoke all on function app_private.stuck_rows(integer, uuid[], boolean) from public, anon, authenticated;

create or replace function public.admin_people_standing(p_users uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '25s' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_users), 0) > 400 then raise exception 'Too many people at once' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', r -> 'user_id', 'stage', r -> 'stage', 'whose', r -> 'whose',
                                                       'since', r -> 'since', 'detail', r -> 'detail', 'team_line', r -> 'team_line'))
                     from jsonb_array_elements(app_private.stuck_rows(45, coalesce(p_users, '{}'::uuid[]), true)) r), '[]'::jsonb);
end;
$$;

-- null = not on the list.
create or replace function public.admin_stuck_person(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '25s' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return app_private.stuck_rows(45, array[p_user], false) -> 0;
end;
$$;

revoke all on function public.admin_people_standing(uuid[]) from public, anon;
revoke all on function public.admin_stuck_person(uuid) from public, anon;
grant execute on function public.admin_people_standing(uuid[]) to authenticated, service_role;
grant execute on function public.admin_stuck_person(uuid) to authenticated, service_role;

comment on function public.admin_people_standing(uuid[]) is 'Where these people stand (at most 400), as public.admin_stuck_people says it. Who is not on that list is not here. Admins and service role.';
comment on function public.admin_stuck_person(uuid) is 'One person''s row of public.admin_stuck_people without the risk group; null = not on that list. Admins and service role.';
notify pgrst, 'reload schema';
