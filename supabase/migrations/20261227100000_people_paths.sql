-- How far each person has come, as a line of dots, and the button that tells a stuck person where they are.
-- (George, 2026-12-27: "a line with dots on it, and each dot's a different color, and each dot is labeled … and a button
-- like allowing something to update what's going on to the user if they're stuck".)
--
-- 1. app_private.person_path_facts(user)      the facts behind the dots. No rule is written again: the step is
--    public.admin_people_paths(users)         person_stage, the papers are person_papers (the loan form's own check).
--    The dots themselves: supabase/functions/_shared/personPath.ts (the page and the message use the same file).
-- 2. public.person_updates                    what we told them, when, and who pressed the button. Service role only.
-- 3. public.person_update_look(user)          their own Home card, for the message: it can never say more than that card.
--    public.person_update_claim(...)          one update in 12 hours, also when two people press at the same moment.
--    public.person_update_sent(...)           which ways took it.
-- The message: supabase/functions/person-update. Nothing here sends anything, decides anything or changes a person.
--
-- ROLLBACK: drop function public.admin_people_paths(uuid[]), public.person_update_look(uuid),
--   public.person_update_claim(uuid, text, text, uuid, text), public.person_update_sent(uuid, text[]),
--   app_private.person_path_facts(uuid); drop table public.person_updates;

-- ── 1 ── the facts behind the dots ───────────────────────────────────────────────────────────────────

create table if not exists public.person_updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  -- the step of their Home card it was about
  step text not null,
  body text not null,
  -- the ways that took it: Messenger, push, email. '{}' = it reached nobody. Null = still being sent.
  ways text[],
  sent_by uuid,
  sent_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists person_updates_user_idx on public.person_updates (user_id, created_at desc);
alter table public.person_updates enable row level security;
revoke all on table public.person_updates from public, anon, authenticated;
grant select, insert, update on table public.person_updates to service_role;
comment on table public.person_updates is 'Updates the team sent to a stuck person with the button on Admin → Stuck people. Service role only.';

create or replace function app_private.person_path_facts(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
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
$$;
revoke all on function app_private.person_path_facts(uuid) from public, anon, authenticated;
comment on function app_private.person_path_facts(uuid) is 'The facts behind one person''s line of dots (personPath.ts). Facts only: no flag, score or free text.';

create or replace function public.admin_people_paths(p_users uuid[])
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
  if coalesce(cardinality(p_users), 0) > 400 then raise exception 'Too many people at once' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(f.x) from (select distinct i.id from unnest(coalesce(p_users, '{}'::uuid[])) i(id)) d
                     cross join lateral (select app_private.person_path_facts(d.id) as x) f where f.x is not null), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_people_paths(uuid[]) from public, anon;
grant execute on function public.admin_people_paths(uuid[]) to authenticated, service_role;
comment on function public.admin_people_paths(uuid[]) is 'The facts behind the line of dots, for the people asked for (400 at most). Admins and the service role.';

-- ── 2 ── the update ──────────────────────────────────────────────────────────────────────────────────

-- Their own "next step" card, exactly as their Home shows it, plus the dots' facts and how to reach them. my_next_step
-- reads who asks from the sign-in; here it is asked as them, inside this one call, and put back right after.
create or replace function public.person_update_look(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_claims text := current_setting('request.jwt.claims', true);
  u public.users;
  v_card jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  select * into u from public.users x where x.id = p_user;
  if not found then return null; end if;
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  v_card := public.my_next_step();
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return jsonb_build_object(
    'card', v_card,
    'path', app_private.person_path_facts(p_user),
    'reach', app_private.person_reach(u),
    'person', jsonb_build_object('name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), '')), 'locale', u.preferred_locale,
      'psid', u.messenger_psid, 'email', case when u.email_unsubscribed_at is null then u.email end));
end;
$$;
revoke all on function public.person_update_look(uuid) from public, anon, authenticated;
grant execute on function public.person_update_look(uuid) to service_role;

-- Written down before it goes out. Null = they got an update in the last 12 hours (one that reached nobody does not count,
-- one still being sent does, for 5 minutes).
create or replace function public.person_update_claim(p_user uuid, p_step text, p_body text, p_by uuid, p_by_name text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('person_update:' || p_user::text, 0));
  if exists (select 1 from public.person_updates x where x.user_id = p_user and x.created_at > now() - interval '12 hours'
               and (cardinality(x.ways) > 0 or (x.ways is null and x.created_at > now() - interval '5 minutes'))) then
    return null;
  end if;
  insert into public.person_updates (user_id, step, body, sent_by, sent_by_name)
  values (p_user, p_step, p_body, p_by, p_by_name) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.person_update_claim(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.person_update_claim(uuid, text, text, uuid, text) to service_role;

create or replace function public.person_update_sent(p_id uuid, p_ways text[])
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  update public.person_updates set ways = coalesce(p_ways, '{}'::text[]) where id = p_id;
end;
$$;
revoke all on function public.person_update_sent(uuid, text[]) from public, anon, authenticated;
grant execute on function public.person_update_sent(uuid, text[]) to service_role;
