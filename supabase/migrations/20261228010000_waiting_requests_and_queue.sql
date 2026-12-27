-- NOBODY TOLD US (George, 2026-12-28: "like no one is telling us on telegram, theres no notifications on admin", and "every
-- 6 hours, whose currently in the queue in the last 48 hours, how many items missing").
--
-- A request that is held for one of us was named once, in the busiest group, and never again. Now:
--   requests-waiting-10min   a loan request that waits for one of us is named in the team group after 15 minutes, and again
--                            every 3 hours from 8 AM to 10 PM Bangkok until somebody decides. One post for all of them.
--   the queue                every 6 hours, by close-people (_shared/queuePost.ts): who got stuck in the last 48 hours and how
--                            many things each of them still has to send.
--   stuck_people_rows        also carries "gaps": what is missing as data, not only as a sentence. The red buttons on Admin →
--                            Stuck people and the queue post both read it (_shared/stuckItems.ts).
--
-- Only read and told to the team: nobody is messaged, held, approved or turned down. Who waits, on what and since when is
-- person_stage, and the sentence is stage_team_line, as on Admin. No new rule about anybody.
--
-- Switches (telegram_bot_settings, both start 'off'): requests_waiting, queue_post.
-- Other chats: requests_waiting_chat_id (else the team group), queue_post_chat_id (else the pre-screening group).
-- Undo: select cron.unschedule('requests-waiting-10min'); the switches to 'off'. "gaps" on the rows harms nobody.

-- ── what is missing, as data ────────────────────────────────────────────────────────
-- Changed piece by piece, on what is live: other updates touch the same functions.
do $patch$
declare
  v_fn text;
  v_def text;
  v_old text[];
  v_new text[];
begin
  foreach v_fn in array array['app_private.stuck_gaps(jsonb,jsonb,text[],text[],jsonb)', 'app_private.stuck_people_rows(integer)'] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if v_fn like '%stuck_gaps%' then
      continue when position($a$'items'$a$ in v_def) > 0;
      v_old := array[$a$    select t.o, app_private.paper_gap($a$, $a$    'rows', (select count(*) from g),
$a$];
      v_new := array[$a$    select t.o, t.p ->> 'id' as id, app_private.paper_gap($a$, $a$    'rows', (select count(*) from g),
    -- 20261228010000: which paper each line is about, for the buttons
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'who', g ->> 'who', 'words', g ->> 'words') order by o)
                                filter (where g is not null), '[]'::jsonb) from g),
$a$];
    else
      continue when position('w.gaps' in v_def) > 0;
      v_old := array[$a$jsonb_build_object('missing', w.missing,$a$,
$a$      select case when n.lately then app_private.stuck_missing_line(u.id, g.st) end as missing,
$a$,
$a$        from (select coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true)
                 and g.st ->> 'stage' not in ('active', 'closed') as lately) n) w
$a$];
      -- Read once for both: the sentence is made from the same data (as stuck_missing_line does).
      v_new := array[$a$jsonb_build_object('gaps', w.gaps, 'missing', w.missing,$a$,
$a$      select n.gaps, case when g.st ->> 'blocker' is distinct from 'paper_missing' then app_private.stuck_missing_words(n.gaps) end as missing,
$a$,
$a$        from (select x.lately, case when x.lately then app_private.person_gaps(u.id, g.st) end as gaps
                from (select coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true)
                         and g.st ->> 'stage' not in ('active', 'closed') as lately) x offset 0) n) w
$a$];
    end if;
    for i in 1..array_length(v_old, 1) loop
      if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
        raise exception '% changed: piece % is not there once', v_fn, i;
      end if;
      v_def := replace(v_def, v_old[i], v_new[i]);
    end loop;
    execute v_def;
  end loop;
end;
$patch$;

-- ── loan requests that wait for one of us ───────────────────────────────────────────
insert into public.telegram_bot_settings (key, value, description) values
  ('requests_waiting', 'off', 'Telegram: a loan request that waits for the team, again every 3 hours until it is decided. on / off.'),
  ('queue_post', 'off', 'Telegram, every 6 hours: who got stuck in the last 48 hours and how many things are missing. on / off.')
on conflict (key) do nothing;

create table if not exists app_private.request_waits (
  loan_id uuid primary key references public.loans(id) on delete cascade,
  first_told_at timestamptz not null default now(),
  told_at timestamptz not null default now(),
  times integer not null default 1
);
comment on table app_private.request_waits is 'Loan requests the team was told about on Telegram while they wait for us (20261228010000). Gone when it is no longer our move.';
alter table app_private.request_waits enable row level security;
revoke all on table app_private.request_waits from public, anon, authenticated;

-- Every request that is our move now. On the board is not here: that one waits for a lender, not for a decision.
create or replace function app_private.requests_waiting()
returns table (loan_id uuid, user_id uuid, name text, since timestamptz, line text)
language sql stable security definer set search_path to '' as $$
  select l.id, u.id,
         coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), nullif(btrim(u.username), ''), 'No name'),
         s.since, app_private.stage_team_line(p.st)
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    cross join lateral (select app_private.person_stage(u.id) as st offset 0) p
    cross join lateral (select coalesce(app_private.stage_ts(p.st ->> 'since'), l.on_hold_since, l.created_at) as since) s
   where l.loan_status::text = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false) and u.is_test is not true
     -- a request runs out after 7 days
     and (l.created_at > now() - interval '8 days' or l.on_hold_reason = 'id_payout_in_progress')
     and p.st -> 'detail' ->> 'request_id' = l.id::text
     and p.st ->> 'stage' <> 'board'
     and (p.st ->> 'whose' = 'us'
          -- our own software has a few minutes; after an hour it is stuck, and that is ours too
          or (p.st ->> 'whose' = 'system' and s.since < now() - interval '1 hour'));
$$;

-- The post. p_dry = the text, nothing saved or sent.
create or replace function app_private.tell_requests_waiting(p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_first constant interval := interval '15 minutes';
  -- a little under 3 hours: the job comes every 10 minutes
  v_again constant interval := interval '2 hours 55 minutes';
  v_hour integer := extract(hour from now() at time zone 'Asia/Bangkok');
  v_ids uuid[];
  v_new integer;
  v_due integer;
  v_text text;
begin
  if not p_dry and coalesce((select lower(btrim(value)) from public.telegram_bot_settings where key = 'requests_waiting'), 'off') <> 'on' then
    return jsonb_build_object('skipped', 'switched off');
  end if;

  with w as materialized (select * from app_private.requests_waiting()),
  t as (select w.*, a.told_at, row_number() over (order by w.since, w.loan_id) as n
          from w left join app_private.request_waits a on a.loan_id = w.loan_id
         where a.loan_id is not null or w.since <= now() - v_first)
  select coalesce(array_agg(t.loan_id), '{}'),
         count(*) filter (where t.told_at is null),
         count(*) filter (where t.told_at <= now() - v_again and v_hour between 8 and 21),
         string_agg(t.n || '. ' || left(replace(t.name, '@', ''), 40) || E'\n' || replace(t.line, '@', '')
                    || E'\nhttps://moodeng.app/admin/requests?person=' || t.user_id, E'\n\n' order by t.n) filter (where t.n <= 8)
    into v_ids, v_new, v_due, v_text from t;

  if not p_dry then
    -- Decided, sent on, or their move now: the next time it is ours again it counts as new.
    delete from app_private.request_waits a where not a.loan_id = any (v_ids);
  end if;
  if cardinality(v_ids) = 0 then return jsonb_build_object('waiting', 0); end if;

  v_text := '🔔 ' || case when cardinality(v_ids) = 1 then 'A loan request waits for you' else cardinality(v_ids) || ' loan requests wait for you' end
    || E'\n\n' || v_text
    || case when cardinality(v_ids) > 8 then E'\n\n+' || (cardinality(v_ids) - 8) || ' more: https://moodeng.app/admin/requests' else '' end
    || E'\n\nI ask again every 3 hours (8 AM to 10 PM) until it is decided.';
  if p_dry then return jsonb_build_object('waiting', cardinality(v_ids), 'new', v_new, 'again', v_due, 'text', v_text); end if;
  if v_new + v_due = 0 then return jsonb_build_object('waiting', cardinality(v_ids)); end if;

  insert into app_private.request_waits (loan_id) select unnest(v_ids)
  on conflict (loan_id) do update set told_at = now(), times = app_private.request_waits.times + 1;
  perform private.telegram_outbox_add('requests_waiting', 'requests_waiting_chat_id, team_group_chat_id', v_text);
  return jsonb_build_object('waiting', cardinality(v_ids), 'told', true);
end;
$$;

revoke all on function app_private.requests_waiting() from public, anon, authenticated;
revoke all on function app_private.tell_requests_waiting(boolean) from public, anon, authenticated;

-- ── every 10 minutes, on the shared connection (docs/SCHEDULED_JOBS.md) ─────────────────────────
select cron.schedule('requests-waiting-10min', '8-59/10 * * * *', 'select app_private.tell_requests_waiting()');
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('requests-waiting-10min', 10, 8, null, '8-59/10 * * * *', 60)
on conflict (jobname) do nothing;
select private.cron_fold('requests-waiting-10min');
