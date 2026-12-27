-- ₱1,000 or more of betting in a history: asked first, then a person decides (George 2026-12-27: "design a better way ... we
-- have to accept a large portion of the Philippines works like this"). Until today it was an automatic no, before anybody
-- asked whose bets they were. Somebody who loads accounts for neighbours looks just like a player in their history.
--
-- With the switch on:
-- 1) The paper checks (_shared/incomeDocGambling.ts) and a new loan request (request_decline_reasons) hold instead of saying
--    no: no automatic yes, a request waits off the board ('team_check').
-- 2) public.bet_ask_start: two short questions on Messenger, once for a person, by the betting questions that already run
--    every 5 minutes (betting_goals, matter 'held'), also for somebody approved for the call or for loans.
-- 3) A person decides. Nobody is approved or turned down by any of this.
-- Not changed: under ₱1,000, betting a person accepted before, a signed limit, somebody the team let back in.
--
-- Switch: telegram_bot_settings.request_decline → "gambling_ask_first": true. Missing or anything else = the automatic no, as
-- before. This file does not turn it on.
-- ROLLBACK: take gambling_ask_first out of the setting; that is all. To take the parts out too: put request_decline_reasons,
--   hold_request_team_check, betting_goal_people back (20261227020000, 20261223100000, 20261226100000).

alter table public.betting_goals add column if not exists held_at timestamptz;
alter table public.betting_goals add column if not exists held_status text;
comment on column public.betting_goals.held_at is 'Since when ₱1,000 or more of betting in their history waits for these answers. Set once.';
comment on column public.betting_goals.held_status is 'users.loan_access_status at that time: approved since = a person decided.';
alter table public.betting_goals drop constraint if exists betting_goals_matter_check;
alter table public.betting_goals add constraint betting_goals_matter_check
  check (matter in ('agent', 'bets', 'history', 'held', 'asked', 'link', 'none'));

create or replace function app_private.gambling_ask_first()
returns boolean
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  return coalesce((select t.value::jsonb -> 'gambling_ask_first' = 'true'::jsonb from public.telegram_bot_settings t where t.key = 'request_decline'), false);
exception when others then
  return false;
end;
$function$;

-- Their newest sign-up and their chat with us, as betting_goal_people picks them.
create or replace function app_private.bet_held_who(p_user uuid)
returns table (pre_screening_id uuid, contact_id text, last_wrote timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select s.id, c.contact_id, c.last_seen_at
  from (select x.id from public.pre_screenings x where x.user_id = p_user order by (x.status <> 'open') desc, x.created_at desc limit 1) s
  left join lateral (
    select m.contact_id::text as contact_id, m.last_seen_at from public.messenger_contacts m join public.users u on u.id = m.user_id
    where m.user_id = p_user order by (m.contact_id::text = u.messenger_psid) desc nulls last, m.last_seen_at desc nulls last limit 1
  ) c on true;
$function$;

-- asking = the two questions go out at the next run (every 5 minutes, daytime) · closed = when they write again (Messenger lets us write for 24 hours)
-- asked = they were asked before · no = no sign-up or no chat to ask in.
create or replace function public.bet_ask_start(p_user uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  w record;
  g public.betting_goals;
  v_status text;
  v_open boolean;
begin
  if not app_private.gambling_ask_first() or app_private.betting_goal_since() is null then return 'no'; end if;
  select u.loan_access_status::text into v_status from public.users u
  where u.id = p_user and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID';
  if not found then return 'no'; end if;
  select * into w from app_private.bet_held_who(p_user);
  if w.pre_screening_id is null or w.contact_id is null then return 'no'; end if;
  -- Once for a person, also when they signed up again since.
  if exists (select 1 from public.betting_goals b where b.user_id = p_user and b.held_at is not null) then return 'asked'; end if;
  v_open := coalesce(w.last_wrote > now() - interval '23 hours 30 minutes', false);
  select * into g from public.betting_goals b where b.pre_screening_id = w.pre_screening_id for update;
  -- They told us they are an agent: that list has its own questions.
  if g.matter = 'agent' then
    update public.betting_goals b set held_at = now(), held_status = v_status, updated_at = now() where b.pre_screening_id = g.pre_screening_id;
    return case when g.state in ('open', 'asked') then 'asking' else 'asked' end;
  end if;
  insert into public.betting_goals as b (pre_screening_id, user_id, matter, goals, state, retry_at, read_to, ended_at, told_at, held_at, held_status)
  values (w.pre_screening_id, p_user, 'held',
          '[{"key": "whose", "label": "who the betting payments were for", "state": "open"}, {"key": "adds", "label": "what they add for each ₱50", "state": "open"}]'::jsonb,
          case when v_open then 'open' else 'person' end,
          case when v_open then now() end,
          case when not v_open then w.last_wrote end,
          case when not v_open then now() end,
          -- The team's line about the betting says it already: no second post.
          case when not v_open then now() end, now(), v_status)
  on conflict (pre_screening_id) do update
    set matter = excluded.matter, goals = excluded.goals, state = excluded.state, retry_at = excluded.retry_at, read_to = excluded.read_to,
        ended_at = excluded.ended_at, told_at = excluded.told_at, held_at = excluded.held_at, held_status = excluded.held_status,
        rounds = 0, questions = 0, asked_at = null, tries = 0, updated_at = now();
  return case when v_open then 'asking' else 'closed' end;
end;
$function$;

-- For the team's post: how much went to betting, next to a month of their pay.
create or replace function public.bet_held_facts(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select public.betting_size(p_user) || jsonb_build_object('pay', app_private.take_home_php(p_user),
    'days', (select s.days from app_private.request_decline_settings() s));
$function$;

-- For a dry look at anybody (messenger-stuck-alerts {"betting_goal": true, "dry": true, "held": true}). p_ids = users.
create or replace function public.bet_held_look(p_ids uuid[])
returns table (pre_screening_id uuid, user_id uuid, contact_id text, last_wrote timestamptz, news_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select w.pre_screening_id, u.id, w.contact_id, w.last_wrote, w.last_wrote
  from public.users u cross join lateral app_private.bet_held_who(u.id) w where u.id = any (p_ids);
$function$;

revoke all on function app_private.gambling_ask_first(), app_private.bet_held_who(uuid), public.bet_ask_start(uuid), public.bet_held_facts(uuid),
  public.bet_held_look(uuid[]) from public, anon, authenticated;
grant execute on function public.bet_ask_start(uuid), public.bet_held_facts(uuid), public.bet_held_look(uuid[]) to service_role;

do $patch$
declare
  v_def text;
  v_old text[];
  v_new text[];
begin
  -- Who is due: also somebody held, until a person decided after the hold. A yes from before it does not count.
  v_def := pg_get_functiondef('app_private.betting_goal_people(uuid[])'::regprocedure);
  if position('held_at' in v_def) = 0 then
    v_old := array[
$a$  where (p_ids is null or s.id = any (p_ids))
    and s.status = 'graded' and s.team_decision is null and s.graded_at > now() - interval '30 days'
$a$,
$a$    and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')
$a$,
$a$    and (coalesce(s.auto_check ->> 'flags', '') ~* '(bet|gambl|casino|sabong)'
$a$];
    v_new := array[
$a$  left join lateral (
    select true as is_on from public.betting_goals h
    where h.pre_screening_id = s.id and h.held_at > now() - interval '30 days'
      and not coalesce(s.team_decision is not null and s.team_decided_at > h.held_at, false)
      and not coalesce(u.loan_access_status::text = 'approved' and h.held_status is distinct from 'approved', false)
      and not exists (select 1 from public.request_declines r where r.user_id = u.id and r.mode = 'hold' and r.approved_at > h.held_at)
      and not exists (select 1 from public.linked_account_alerts a where a.user_id = u.id and a.team_cleared_at > h.held_at)
  ) held on true
  where (p_ids is null or s.id = any (p_ids))
    and (coalesce(held.is_on, false) or (s.status = 'graded' and s.team_decision is null and s.graded_at > now() - interval '30 days'))
$a$,
$a$    and coalesce(u.loan_access_status::text, 'none') <> 'rejected'
    and (coalesce(held.is_on, false) or coalesce(u.loan_access_status::text, 'none') <> 'approved')
$a$,
$a$    and (coalesce(held.is_on, false)
      or coalesce(s.auto_check ->> 'flags', '') ~* '(bet|gambl|casino|sabong)'
$a$];
    for i in 1..3 loop
      if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
        raise exception 'betting_goal_people changed: piece % is not there once', i;
      end if;
      v_def := replace(v_def, v_old[i], v_new[i]);
    end loop;
    execute v_def;
  end if;

  -- A new loan request with a lot of betting nobody looked at: waits for a person, not turned down.
  v_def := pg_get_functiondef('app_private.request_decline_reasons(uuid)'::regprocedure);
  if position('gambling_ask_first' in v_def) = 0 then
    v_old := array[
$a$    elsif v_found then
      v_reasons := array_append(v_reasons, 'gambling');
    end if;
$a$];
    v_new := array[
$a$    elsif v_found and app_private.gambling_ask_first() then
      v_hold := true;
    elsif v_found then
      v_reasons := array_append(v_reasons, 'gambling');
    end if;
$a$];
    if (length(v_def) - length(replace(v_def, v_old[1], ''))) / length(v_old[1]) <> 1 then
      raise exception 'request_decline_reasons changed: the piece is not there once';
    end if;
    execute replace(v_def, v_old[1], v_new[1]);
  end if;

  -- ... said as what it is on the team's card, and the two questions go out.
  v_def := pg_get_functiondef('app_private.hold_request_team_check()'::regprocedure);
  if position('bet_ask_start' in v_def) = 0 then
    v_old := array[
$a$  r jsonb;
begin
$a$,
$a$new.loan_amount, array['small_betting'], coalesce(r->'facts', '{}'::jsonb), 'hold');
$a$];
    v_new := array[
$a$  r jsonb;
  v_big boolean;
begin
$a$,
$a$new.loan_amount, array[case when v_big then 'gambling' else 'small_betting' end], coalesce(r->'facts', '{}'::jsonb), 'hold');
    if v_big then perform public.bet_ask_start(new.borrower_user_id); end if;
$a$];
    for i in 1..2 loop
      if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
        raise exception 'hold_request_team_check changed: piece % is not there once', i;
      end if;
      v_def := replace(v_def, v_old[i], v_new[i]);
    end loop;
    v_old := array[$a$    insert into public.request_declines ($a$];
    if (length(v_def) - length(replace(v_def, v_old[1], ''))) / length(v_old[1]) <> 1 then
      raise exception 'hold_request_team_check changed: the insert is not there once';
    end if;
    v_def := replace(v_def, v_old[1],
$a$    -- Gone from a newer history (bet_hidden) and somebody whose betting we accepted before (bet_gate_state) keep their own rules.
    v_big := app_private.gambling_ask_first() and not (r->'facts' ? 'bet_hidden') and app_private.bet_gate_state(new.borrower_user_id) is null
      and coalesce((r->'facts'->>'bet_php')::numeric, 0) >= app_private.small_bets_under();
$a$ || v_old[1]);
    execute v_def;
  end if;
end;
$patch$;
