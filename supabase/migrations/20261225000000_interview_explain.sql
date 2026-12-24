-- INCOME INTERVIEW: THEY EXPLAIN A WRONG READ, AND WE ASK ON (George, 2026-12-24)
--   engine 2: a follow-up answer is read by our AI (reason, days they are paid, the next question), up to four turns on one
--             subject; "That's not right, let me explain" on the "help us understand" card.
--   engine 3: engine 2 plus one open question our AI picks at the end.
-- Each interview keeps the engine it started with, so the phone and the server always play by the same rules.
-- Switch: telegram_bot_settings.prescreen_config.interview_engine (1, 2 or 3). Missing = 1 = exactly as before.
-- Only adds: an older phone and an older function keep working against this.

alter table public.intake_interviews
  add column if not exists engine smallint not null default 1,
  add column if not exists explain_calls integer not null default 0,
  add column if not exists asked jsonb;
comment on column public.intake_interviews.engine is 'The rules this interview is played by, fixed when it started (1-3). See prescreen_config.interview_engine.';
comment on column public.intake_interviews.asked is 'The words our AI wrote for a question, by question id and level: {text, options, skip, note}. The note is for the team.';

create or replace function app_private.interview_engine()
 returns smallint
 language plpgsql
 stable security definer
 set search_path to ''
as $$
declare
  v jsonb;
begin
  begin
    v := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb -> 'interview_engine';
  exception when others then
    return 1;
  end;
  return case v #>> '{}' when '2' then 2 when '3' then 3 else 1 end;
end;
$$;
revoke all on function app_private.interview_engine() from public, anon, authenticated;

-- ── start ───────────────────────────────────────────────────────────────────────────────────────────
drop function if exists public.pre_screening_interview_start(text);
create or replace function public.pre_screening_interview_start(p_token text, p_engine integer default 1)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_has boolean;
  v_steps jsonb;
  v_rules jsonb;
  v_can smallint := least(greatest(coalesce(p_engine, 1), 1), 3);
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  select exists (select 1 from public.intake_interviews i where i.pre_screening_id = s.id) into v_has;
  -- Open, or already sent and not yet decided by the team (the Messenger link and the help rounds come back here).
  if not app_private.interview_takes(s.status, to_jsonb(s)->>'team_decision', v_has) then
    return jsonb_build_object('on', false, 'status', 'done');
  end if;
  if not coalesce(s.intake_flow, false) then return jsonb_build_object('on', false); end if;
  if not v_has then
    if not app_private.interview_on() then return jsonb_build_object('on', false); end if;
    insert into public.intake_interviews (pre_screening_id, user_id, engine)
    values (s.id, s.user_id, least(v_can, app_private.interview_engine())) on conflict do nothing;
  else
    -- Set up by Messenger, first opened on a phone with an older page: the rules that page knows.
    update public.intake_interviews i set engine = v_can
     where i.pre_screening_id = s.id and i.engine > v_can
       and not exists (select 1 from public.intake_interview_steps t where t.pre_screening_id = s.id);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'seq', t.seq, 'qid', t.qid, 'kind', t.kind, 'fact', t.fact, 'raw', t.raw, 'option_id', t.option_id, 'ms', t.ms,
           'video', t.video_path is not null, 'retakes', t.retakes, 'pub', t.pub) order by t.seq), '[]'::jsonb)
    into v_steps
    from public.intake_interview_steps t
   where t.pre_screening_id = s.id and t.channel = 'app';
  -- The words our AI wrote, without its note for the team.
  select jsonb_build_object('engine', i.engine, 'asked',
           coalesce((select jsonb_object_agg(e.key, e.value - 'note') from jsonb_each(i.asked) e), '{}'::jsonb))
    into v_rules
    from public.intake_interviews i where i.pre_screening_id = s.id;
  -- After it was sent, the page has no income cards open: their own answers and reads come with the reply.
  if s.status <> 'open' then
    return jsonb_build_object('on', true, 'steps', v_steps, 'late', true,
      'answers', coalesce(to_jsonb(s)->'intake', to_jsonb(s)->'draft_intake', '{}'::jsonb),
      'reads', coalesce(to_jsonb(s)->'intake_reads', '{}'::jsonb)) || v_rules;
  end if;
  return jsonb_build_object('on', true, 'steps', v_steps) || v_rules;
end;
$function$;
revoke all on function public.pre_screening_interview_start(text, integer) from public;
grant execute on function public.pre_screening_interview_start(text, integer) to anon, authenticated, service_role;

-- ── save: more questions fit, everything else as it was ─────────────────────────────────────────────
do $$
declare
  d text := pg_get_functiondef('public.pre_screening_interview_save(text,integer,text,text,text,integer,text,text,integer,boolean,text,integer)'::regprocedure);
begin
  if position('p_seq between 1 and 40' in d) = 0 then
    if position('p_seq between 1 and 12' in d) = 0 then raise exception 'pre_screening_interview_save is not the one we know'; end if;
    execute replace(d, 'p_seq between 1 and 12', 'p_seq between 1 and 40');
  end if;
end $$;

-- ── the "help us understand" card: "That's not right, let me explain" ────────────────────────────────
do $$
declare
  d text := pg_get_functiondef('app_private.intake_value_ok_two(text,jsonb,text)'::regprocedure);
  was constant text := $q$v->>'v' in ('proof_right', 'cash')$q$;
  now_ constant text := $q$v->>'v' in ('proof_right', 'cash', 'not_right')$q$;
begin
  if position(now_ in d) = 0 then
    if position(was in d) = 0 then raise exception 'intake_value_ok_two is not the one we know'; end if;
    execute replace(d, was, now_);
  end if;
end $$;

-- The card shows that answer only to people whose sign-up began with the switch on (the interview after it must know it).
create or replace function app_private.pre_screenings_stamp_explain()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  begin
    if coalesce(new.intake_flow, false) and app_private.interview_engine() >= 2 then
      new.intake_reads := coalesce(new.intake_reads, '{}'::jsonb)
        || jsonb_build_object('rules', coalesce(new.intake_reads->'rules', '{}'::jsonb) || '{"explain": true}'::jsonb);
    end if;
  exception when others then
    -- Never stop a sign-up over this: the row just gets the card as before.
    null;
  end;
  return new;
end;
$$;
revoke all on function app_private.pre_screenings_stamp_explain() from public, anon, authenticated;
drop trigger if exists pre_screenings_stamp_explain on public.pre_screenings;
create trigger pre_screenings_stamp_explain before insert on public.pre_screenings
  for each row execute function app_private.pre_screenings_stamp_explain();

-- ── our AI's calls: one more kind, with its own limit ───────────────────────────────────────────────
create or replace function public.interview_ai_take(p_id uuid, p_kind text)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ok uuid;
begin
  if p_kind = 'classify' then
    update public.intake_interviews set ai_calls = ai_calls + 1, updated_at = now()
     where pre_screening_id = p_id and ai_calls < 4 returning pre_screening_id into v_ok;
  elsif p_kind = 'follow' then
    update public.intake_interviews set follow_ai_calls = follow_ai_calls + 1, updated_at = now()
     where pre_screening_id = p_id and follow_ai_calls < 3 returning pre_screening_id into v_ok;
  elsif p_kind = 'video' then
    update public.intake_interviews set video_reads = video_reads + 1, updated_at = now()
     where pre_screening_id = p_id and video_reads < 14 returning pre_screening_id into v_ok;
  elsif p_kind = 'explain' then
    update public.intake_interviews set explain_calls = explain_calls + 1, updated_at = now()
     where pre_screening_id = p_id and explain_calls < 14 returning pre_screening_id into v_ok;
  else
    raise exception 'bad_kind';
  end if;
  return v_ok is not null;
end;
$function$;

-- Our AI's read of one explanation, kept once: whoever comes second gets the first one back (phone and server follow the same).
create or replace function public.interview_explain_save(p_id uuid, p_channel text, p_seq integer, p_explain jsonb, p_extra jsonb default '{}'::jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v jsonb;
begin
  if jsonb_typeof(p_explain) is distinct from 'object' then raise exception 'bad_explain'; end if;
  update public.intake_interview_steps t
     set server = coalesce(t.server, '{}'::jsonb) || coalesce(p_extra, '{}'::jsonb) || jsonb_build_object('explain', p_explain),
         pub = coalesce(t.pub, '{}'::jsonb) || jsonb_build_object('explain', p_explain)
   where t.pre_screening_id = p_id and t.channel = p_channel and t.seq = p_seq and not (coalesce(t.server, '{}'::jsonb) ? 'explain');
  select t.server -> 'explain' into v
    from public.intake_interview_steps t
   where t.pre_screening_id = p_id and t.channel = p_channel and t.seq = p_seq;
  return v;
end;
$$;
revoke all on function public.interview_explain_save(uuid, text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.interview_explain_save(uuid, text, integer, jsonb, jsonb) to service_role;

-- The words our AI wrote for a question, kept once for a reload, Messenger and the team.
create or replace function public.interview_asked_set(p_id uuid, p_key text, p_words jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v jsonb;
begin
  if p_key !~ '^[a-z0-9_:]{1,60}$' or jsonb_typeof(p_words) is distinct from 'object' then raise exception 'bad_words'; end if;
  update public.intake_interviews i
     set asked = coalesce(i.asked, '{}'::jsonb) || jsonb_build_object(p_key, p_words), updated_at = now()
   where i.pre_screening_id = p_id and not (coalesce(i.asked, '{}'::jsonb) ? p_key);
  select i.asked -> p_key into v from public.intake_interviews i where i.pre_screening_id = p_id;
  return v;
end;
$$;
revoke all on function public.interview_asked_set(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.interview_asked_set(uuid, text, jsonb) to service_role;

-- ── Messenger: an interview it starts gets the engine of the day ────────────────────────────────────
create or replace function public.interview_messenger_set(p_id uuid, p_messenger jsonb, p_state jsonb default null::jsonb)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_n integer;
begin
  insert into public.intake_interviews (pre_screening_id, user_id, engine)
  select p.id, p.user_id, app_private.interview_engine() from public.pre_screenings p where p.id = p_id and coalesce(p.intake_flow, false)
  on conflict do nothing;
  update public.intake_interviews set messenger = p_messenger, state = coalesce(p_state, state), updated_at = now() where pre_screening_id = p_id;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$function$;

-- ── the team: every follow-up question as we asked it, with their answer ────────────────────────────
create or replace function public.admin_interview_videos(p_user_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(c.clip order by c.ps_at, c.at, c.seq), '[]'::jsonb)
      from (
        -- The intro of a pre-screening they did not finish (a finished one shows next to their face already).
        select p.created_at as ps_at, p.created_at as at, 0 as seq,
               jsonb_build_object('ps', p.id, 'unfinished', true, 'seq', 0, 'qid', 'intro', 'level', 1, 'at', p.created_at,
                                  'path', p.draft_answers -> 'intro' ->> 'video') as clip
          from public.pre_screenings p
         where p.user_id = p_user_id and p.status = 'open' and p.files_removed_at is null
           and nullif(p.draft_answers -> 'intro' ->> 'video', '') is not null
        union all
        -- Every recorded answer, what they typed at a video question instead, and every follow-up our AI read (`ask`, `answer`, `note`).
        select p.created_at, s.created_at, s.seq,
               jsonb_build_object('ps', p.id, 'unfinished', p.status = 'open', 'seq', s.seq, 'qid', s.qid, 'level', s.level,
                                  'at', s.created_at, 'path', case when p.files_removed_at is null then s.video_path end,
                                  'typed', case when s.video_path is null then s.raw end,
                                  'read', coalesce(nullif(s.server -> 'read', 'null'::jsonb), s.server -> 'late' -> 'read'))
               || case when s.server ? 'q' then jsonb_build_object('ch', s.channel, 'ask', s.server -> 'q', 'answer', s.server -> 'a', 'note', s.server -> 'note')
                       else '{}'::jsonb end
          from public.intake_interview_steps s
          join public.pre_screenings p on p.id = s.pre_screening_id
         where p.user_id = p_user_id
           and ((s.channel = 'app' and (s.video_path is not null or (s.kind = 'video' and nullif(s.raw, '') is not null)))
                or (s.kind = 'follow' and s.server ? 'q'))
      ) c
  );
end;
$function$;
