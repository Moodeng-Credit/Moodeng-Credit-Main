-- Income interview (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.9–3.12): storage and measurement.
-- Behind a switch that is OFF: prescreen_config.interview = true in public.telegram_bot_settings (the same
-- JSON as v2 / intake). Builds on 20261129200000_income_intake.sql (pre_screenings.intake_flow): apply that first.
--
-- WHAT THIS ADDS (nothing existing is replaced; no existing function is redefined)
--   1. public.intake_interviews: one row per pre-screening that runs the interview — the server's state, the
--      decision (team-only), the help rounds, the AI budgets, the Messenger follow-up. The row existing IS the
--      stamp: decided once by pre_screening_interview_start while the switch was on, so flipping the switch
--      mid-flow never strands anyone.
--   2. public.intake_interview_steps: ONE ROW PER QUESTION ASKED (6m) — the fact, the wording level, the raw
--      answer, the parsed value, how it was understood (parser | ai | buttons | video | photo | not_given),
--      milliseconds to answer; for videos the retakes, seconds spoken, language and typed fallback; for
--      follow-ups whether it resolved the contradiction; for help rounds which ask lifted them over.
--   3. Borrower (token-checked, like pre_screening_intake_save): pre_screening_interview_start(p_token) and
--      pre_screening_interview_save(...). A borrower can only write THEIR OWN RAW ANSWERS, and neither
--      function ever returns the decision, a tier, a score or a bar.
--   4. Service role only: interview_ai_take (the budgets, counted in the database so a phone cannot get
--      more AI than allowed), interview_step_server, interview_step_add (Messenger), interview_place,
--      interview_messenger_set.
--   5. pre_screenings.interview_rank_score / interview_explore_eligible (3.12; for filling call slots — the
--      slot allocation itself is not in this migration).
--   6. Settings rows, only if missing: gambling_merchants (the maintained list, 3.11), lender_names,
--      interview_bars (the graduated bars, 3.12).
--
-- Both tables have row level security ON with NO policies for anon / authenticated: borrowers reach them
-- only through the two functions above. Admins read through the service role (edge functions) or SQL.
--
-- Safe to run more than once. DDL on pre_screenings gives up after 5 seconds if it cannot get its lock
-- (error 55P03, nothing changed): run it again.
--
-- ROLLBACK (nothing here is destructive)
--   a. Switch off: prescreen_config.interview = false (or remove the key). New rows go the old way at once;
--      rows already stamped finish their interview.
--   b. Optional: drop the functions, the two tables and the two columns. Leaving them is harmless.
--
-- Tests: supabase/tests/income_interview.test.sql.

-- ── 1. tables ───────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.intake_interviews (
  pre_screening_id uuid primary key references public.pre_screenings(id) on delete cascade,
  user_id uuid,
  state jsonb,
  result jsonb,
  help jsonb,
  ai_calls integer not null default 0,
  follow_ai_calls integer not null default 0,
  video_reads integer not null default 0,
  messenger jsonb,
  not_now_until date,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
comment on table public.intake_interviews is 'Income interview (spec 3.9–3.12): one row per pre-screening that runs it. state/result/help are written by the service role only; result is team-only (tier, score, bar).';

create table if not exists public.intake_interview_steps (
  id bigint generated always as identity primary key,
  pre_screening_id uuid not null references public.pre_screenings(id) on delete cascade,
  channel text not null check (channel in ('app', 'messenger')),
  seq integer not null check (seq between 1 and 200),
  qid text not null,
  kind text not null check (kind in ('fact', 'unit', 'video', 'follow', 'photo', 'help')),
  fact text,
  level integer check (level between 1 and 3),
  raw text,
  option_id text,
  ms integer,
  revised boolean not null default false,
  video_path text,
  retakes integer,
  -- written by the service role only
  server jsonb,
  pub jsonb,
  parsed jsonb,
  how text check (how is null or how in ('parser', 'ai', 'buttons', 'video', 'photo', 'not_given')),
  resolved boolean,
  seconds integer,
  lang text,
  typed_fallback boolean,
  lifted boolean,
  created_at timestamptz not null default now(),
  unique (pre_screening_id, channel, seq)
);
comment on table public.intake_interview_steps is 'Income interview: one row per question asked (6m). The borrower writes raw / option_id / ms through pre_screening_interview_save; everything from "server" down is the service role''s.';
create index if not exists intake_interview_steps_ps on public.intake_interview_steps (pre_screening_id, seq);

alter table public.intake_interviews enable row level security;
alter table public.intake_interview_steps enable row level security;
revoke all on public.intake_interviews, public.intake_interview_steps from public, anon, authenticated;
grant all on public.intake_interviews, public.intake_interview_steps to service_role;

do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  alter table public.pre_screenings
    add column if not exists interview_rank_score integer,
    add column if not exists interview_explore_eligible boolean,
    add column if not exists interview_tier integer,
    add column if not exists interview_band text,
    add column if not exists interview_proven_php integer,
    add column if not exists interview_score integer,
    add column if not exists interview_at timestamptz;
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
comment on column public.pre_screenings.interview_rank_score is 'Income interview (3.12): rank 0–100 = interview score + data completeness (+ later the learned repay score). Team-only; for filling call slots.';
comment on column public.pre_screenings.interview_tier is 'Income interview: the tier (1–5, spec 1d) the PROVEN figure pointed at when the interview was placed. Team-only. For the per-loan behaviour dataset.';
comment on column public.pre_screenings.interview_band is 'Income interview: the proven-income band whose bar applied (3.12), e.g. "₱10,000–12,000"; "not proven" when no figure was proven.';
comment on column public.pre_screenings.interview_proven_php is 'Income interview: the proven monthly figure used (the lower of said and shown), pesos.';
comment on column public.pre_screenings.interview_score is 'Income interview: the interview score 0–100 (rank = 0.7 × this + 0.3 × data completeness).';
comment on column public.pre_screenings.interview_at is 'When the interview result was last placed.';
comment on column public.pre_screenings.interview_explore_eligible is 'Income interview (3.12): below their bar with no major flag — may be picked for an "explore" slot.';

-- ── 2. the switch ───────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.interview_on()
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  cfg jsonb;
begin
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    return false;
  end;
  return coalesce(cfg->'interview' = 'true'::jsonb, false);
end;
$function$;
revoke all on function app_private.interview_on() from public, anon, authenticated;

-- Does this pre-screening still take interview answers? Open; or sent / graded, with an interview, and the
-- team has not decided yet.
create or replace function app_private.interview_takes(p_status text, p_team_decision text, p_has_interview boolean)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select p_status = 'open' or (p_status in ('sent', 'graded') and coalesce(p_team_decision, '') = '' and coalesce(p_has_interview, false));
$function$;
revoke all on function app_private.interview_takes(text, text, boolean) from public, anon, authenticated;

-- ── 3. borrower: start (or resume), and save one raw answer ─────────────────────────────────────────────
-- Returns {on:false} when the switch is off and this row was never stamped (today's flow goes on unchanged).
-- Returns {on:true, steps:[...]} otherwise: their own earlier answers (with the public part of what the
-- server read), so a second sitting or another phone picks up where they left off. NEVER the decision.
create or replace function public.pre_screening_interview_start(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_has boolean;
  v_steps jsonb;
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
    insert into public.intake_interviews (pre_screening_id, user_id) values (s.id, s.user_id) on conflict do nothing;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'seq', t.seq, 'qid', t.qid, 'kind', t.kind, 'fact', t.fact, 'raw', t.raw, 'option_id', t.option_id, 'ms', t.ms,
           'video', t.video_path is not null, 'retakes', t.retakes, 'pub', t.pub) order by t.seq), '[]'::jsonb)
    into v_steps
    from public.intake_interview_steps t
   where t.pre_screening_id = s.id and t.channel = 'app';
  -- After it was sent, the page has no income cards open: their own answers and reads come with the reply.
  if s.status <> 'open' then
    return jsonb_build_object('on', true, 'steps', v_steps, 'late', true,
      'answers', coalesce(to_jsonb(s)->'intake', to_jsonb(s)->'draft_intake', '{}'::jsonb),
      'reads', coalesce(to_jsonb(s)->'intake_reads', '{}'::jsonb));
  end if;
  return jsonb_build_object('on', true, 'steps', v_steps);
end;
$function$;

-- One raw answer. The phone says which question it answered and what was typed / tapped / recorded; the
-- server works out what it means with its own copy of the engine. Limits: 12 questions + 6 help asks
-- (seq 101–106); 500 characters; a recorded answer must be this link's own interview file. A step the
-- server has already read (server is not null) can no longer be changed.
create or replace function public.pre_screening_interview_save(
  p_token text, p_seq integer, p_qid text, p_kind text, p_fact text default null, p_level integer default null,
  p_raw text default null, p_option text default null, p_ms integer default null, p_revised boolean default false,
  p_video_path text default null, p_retakes integer default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_locked boolean;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if not exists (select 1 from public.intake_interviews i where i.pre_screening_id = s.id) then
    return jsonb_build_object('status', case when s.status = 'open' then 'off' else 'done' end);
  end if;
  if not app_private.interview_takes(s.status, to_jsonb(s)->>'team_decision', true) then return jsonb_build_object('status', 'done'); end if;
  if p_seq is null or not (p_seq between 1 and 12 or p_seq between 101 and 106) then raise exception 'bad_seq'; end if;
  if p_kind is null or not (p_kind = any(array['fact', 'unit', 'video', 'follow', 'photo', 'help'])) then raise exception 'bad_kind'; end if;
  if (p_kind = 'help') <> (p_seq > 100) then raise exception 'bad_seq'; end if;
  if p_qid is null or p_qid !~ '^(fact|unit|video|follow|photo|help):[a-z0-9_:]{1,40}$' then raise exception 'bad_question'; end if;
  if p_fact is not null and not (p_fact = any(array['kept', 'gap', 'proof_own', 'source', 'payday', 'debts', 'household'])) then
    raise exception 'bad_fact';
  end if;
  if p_level is not null and not (p_level between 1 and 3) then raise exception 'bad_level'; end if;
  if length(coalesce(p_raw, '')) > 500 or length(coalesce(p_option, '')) > 40 then raise exception 'too_long'; end if;
  if p_option is not null and p_option !~ '^[a-z0-9_]{1,40}$' then raise exception 'bad_option'; end if;
  if p_ms is not null and (p_ms < 0 or p_ms > 86400000) then raise exception 'bad_ms'; end if;
  if p_retakes is not null and (p_retakes < 0 or p_retakes > 50) then raise exception 'bad_retakes'; end if;
  if p_video_path is not null and (
       left(p_video_path, length(s.token) + 11) <> s.token || '/interview-'
       or position('..' in p_video_path) > 0 or length(p_video_path) > 200
       or p_video_path !~ '\.(mp4|webm|mov|m4v|wav|ogg)$') then
    raise exception 'bad_path';
  end if;
  select (t.server is not null) into v_locked
    from public.intake_interview_steps t
   where t.pre_screening_id = s.id and t.channel = 'app' and t.seq = p_seq;
  if coalesce(v_locked, false) then return jsonb_build_object('status', 'locked'); end if;
  insert into public.intake_interview_steps (pre_screening_id, channel, seq, qid, kind, fact, level, raw, option_id, ms, revised, video_path, retakes)
  values (s.id, 'app', p_seq, p_qid, p_kind, p_fact, p_level, p_raw, p_option, p_ms, coalesce(p_revised, false), p_video_path, p_retakes)
  on conflict (pre_screening_id, channel, seq) do update
     set qid = excluded.qid, kind = excluded.kind, fact = excluded.fact, level = excluded.level, raw = excluded.raw,
         option_id = excluded.option_id, ms = excluded.ms, revised = true, video_path = excluded.video_path,
         retakes = excluded.retakes;
  update public.intake_interviews set updated_at = now() where pre_screening_id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;

revoke all on function public.pre_screening_interview_start(text) from public;
grant execute on function public.pre_screening_interview_start(text) to anon, authenticated, service_role;
revoke all on function public.pre_screening_interview_save(text, integer, text, text, text, integer, text, text, integer, boolean, text, integer) from public;
grant execute on function public.pre_screening_interview_save(text, integer, text, text, text, integer, text, text, integer, boolean, text, integer) to anon, authenticated, service_role;

-- ── 4. service role ─────────────────────────────────────────────────────────────────────────────────────
-- The AI budgets, taken BEFORE the call (a failed call still counts): 4 classifications, 3 follow-up
-- wordings, 14 video reads (7 videos, one retry each). False = the budget is used up.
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
  else
    raise exception 'bad_kind';
  end if;
  return v_ok is not null;
end;
$function$;

-- What the server read for one step (the AI's classification, the video read, the follow-up wording used):
-- `server` in full for the team, `pub` the part the phone may have back.
create or replace function public.interview_step_server(p_id uuid, p_channel text, p_seq integer, p_server jsonb, p_pub jsonb default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n integer;
begin
  update public.intake_interview_steps set server = p_server, pub = p_pub
   where pre_screening_id = p_id and channel = p_channel and seq = p_seq;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$function$;

-- A step asked on Messenger (the service role writes the whole row).
create or replace function public.interview_step_add(
  p_id uuid, p_channel text, p_seq integer, p_qid text, p_kind text, p_fact text, p_level integer, p_raw text,
  p_option text, p_ms integer, p_server jsonb default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.intake_interview_steps (pre_screening_id, channel, seq, qid, kind, fact, level, raw, option_id, ms, server)
  values (p_id, p_channel, p_seq, p_qid, p_kind, p_fact, p_level, left(p_raw, 500), p_option, p_ms, p_server)
  on conflict (pre_screening_id, channel, seq) do nothing;
end;
$function$;

-- The server's replay: the state, the decision, the help rounds, and for each step what it meant.
-- p_steps: [{channel, seq, level, parsed, how, resolved, seconds, lang, typed_fallback, lifted}].
create or replace function public.interview_place(p_id uuid, p_state jsonb, p_result jsonb, p_help jsonb default null, p_steps jsonb default '[]'::jsonb, p_finished boolean default false)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  x jsonb;
  v_n integer;
begin
  update public.intake_interviews
     set state = p_state, result = p_result, help = coalesce(p_help, help), updated_at = now(),
         finished_at = case when p_finished then coalesce(finished_at, now()) else finished_at end,
         not_now_until = case when p_help->>'retry_on' ~ '^\d{4}-\d{2}-\d{2}$' then (p_help->>'retry_on')::date else not_now_until end
   where pre_screening_id = p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then return false; end if;
  for x in select * from jsonb_array_elements(coalesce(p_steps, '[]'::jsonb)) loop
    update public.intake_interview_steps
       set level = coalesce((x->>'level')::integer, level), parsed = x->'parsed',
           how = case when x->>'how' = any(array['parser', 'ai', 'buttons', 'video', 'photo', 'not_given']) then x->>'how' else how end,
           resolved = (x->>'resolved')::boolean, seconds = (x->>'seconds')::integer, lang = left(x->>'lang', 12),
           typed_fallback = (x->>'typed_fallback')::boolean, lifted = (x->>'lifted')::boolean
     where pre_screening_id = p_id and channel = x->>'channel' and seq = (x->>'seq')::integer;
  end loop;
  update public.pre_screenings
     set interview_rank_score = least(greatest((p_result->>'rank_score')::integer, 0), 100),
         interview_explore_eligible = coalesce((p_result->>'explore_eligible')::boolean, false),
         interview_tier = case when (p_result->>'tier') ~ '^[1-5]$' then (p_result->>'tier')::integer end,
         interview_band = case when p_result->>'provenPhp' is null then 'not proven' else left(p_result->'bar'->>'band', 40) end,
         interview_proven_php = case when (p_result->>'provenPhp') ~ '^\d{1,8}$' and (p_result->>'usedPhp') ~ '^\d{1,8}$' then (p_result->>'usedPhp')::integer end,
         interview_score = least(greatest((p_result->>'interviewScore')::integer, 0), 100),
         interview_at = now()
   where id = p_id and p_result ? 'rank_score';
  return true;
end;
$function$;

-- The Messenger follow-up's own bookkeeping (the team card it reports under, when it last asked, nudges).
create or replace function public.interview_messenger_set(p_id uuid, p_messenger jsonb, p_state jsonb default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n integer;
begin
  insert into public.intake_interviews (pre_screening_id, user_id)
  select p.id, p.user_id from public.pre_screenings p where p.id = p_id and coalesce(p.intake_flow, false)
  on conflict do nothing;
  update public.intake_interviews set messenger = p_messenger, state = coalesce(p_state, state), updated_at = now() where pre_screening_id = p_id;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$function$;

revoke all on function public.interview_ai_take(uuid, text) from public, anon, authenticated;
revoke all on function public.interview_step_server(uuid, text, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.interview_step_add(uuid, text, integer, text, text, text, integer, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.interview_place(uuid, jsonb, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.interview_messenger_set(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.interview_ai_take(uuid, text) to service_role;
grant execute on function public.interview_step_server(uuid, text, integer, jsonb, jsonb) to service_role;
grant execute on function public.interview_step_add(uuid, text, integer, text, text, text, integer, text, text, integer, jsonb) to service_role;
grant execute on function public.interview_place(uuid, jsonb, jsonb, jsonb, jsonb, boolean) to service_role;
grant execute on function public.interview_messenger_set(uuid, jsonb, jsonb) to service_role;

-- ── 4b. a 30-day history may be up to 6 files ───────────────────────────────────────────────────────────
-- The income questions' own check (app_private.intake_value_ok, 20261129200000) takes 2 files on the gcash
-- card. It is kept as it is under a second name and called 2 files at a time, so 3–6 files pass the SAME
-- checks (this link's own intake-gcash files, shape, sizes). If 20261129200000 is ever applied again it
-- puts its own function back; run this file again after it.
do $wrap$
begin
  if to_regprocedure('app_private.intake_value_ok(text, jsonb, text)') is not null
     and (to_regprocedure('app_private.intake_value_ok_two(text, jsonb, text)') is null
          or (select prosrc not like '%intake_value_ok_two%' from pg_proc where oid = to_regprocedure('app_private.intake_value_ok(text, jsonb, text)'))) then
    -- First run, or the income-questions migration was applied again: its function becomes "…_two".
    if to_regprocedure('app_private.intake_value_ok_two(text, jsonb, text)') is not null then
      drop function app_private.intake_value_ok_two(text, jsonb, text);
    end if;
    alter function app_private.intake_value_ok(text, jsonb, text) rename to intake_value_ok_two;
  end if;
end
$wrap$;
do $wrap2$
begin
  if to_regprocedure('app_private.intake_value_ok_two(text, jsonb, text)') is not null then
    execute $f$
      create or replace function app_private.intake_value_ok(p_card text, v jsonb, p_token text)
      returns boolean
      language plpgsql
      stable
      security definer
      set search_path to ''
      as $body$
      declare
        n integer;
        i integer := 0;
      begin
        if p_card <> 'gcash' or jsonb_typeof(v) <> 'object' or jsonb_typeof(v->'files') <> 'array' then
          return app_private.intake_value_ok_two(p_card, v, p_token);
        end if;
        n := jsonb_array_length(v->'files');
        if n <= 2 then return app_private.intake_value_ok_two(p_card, v, p_token); end if;
        if n > 6 then return false; end if;
        while i < n loop
          if not coalesce(app_private.intake_value_ok_two(p_card,
               jsonb_set(v, '{files}', (select coalesce(jsonb_agg(f order by o), '[]'::jsonb)
                                          from jsonb_array_elements(v->'files') with ordinality t(f, o)
                                         where o > i and o <= i + 2)), p_token), false) then
            return false;
          end if;
          i := i + 2;
        end loop;
        return true;
      end;
      $body$;
    $f$;
    revoke all on function app_private.intake_value_ok(text, jsonb, text) from public, anon, authenticated;
    revoke all on function app_private.intake_value_ok_two(text, jsonb, text) from public, anon, authenticated;
  end if;
end
$wrap2$;

-- ── 4c. the start reply says whether the interview is on ───────────────────────────────────────────────
-- So the page knows at once, from the call it already makes, and never mounts the interview or waits on
-- another call while the switch is off. pre_screening_start (20261129200000) is kept exactly as it is under
-- a second name; the function the page calls adds one key, "interview": true, only when the reply says
-- intake and the switch is on. If 20261129200000 is applied again it puts its own function back (the key is
-- then missing = off, the safe side); run this file again after it.
do $wrap3$
begin
  if to_regprocedure('public.pre_screening_start(text, text, text, text[])') is not null
     and (to_regprocedure('public.pre_screening_start_base(text, text, text, text[])') is null
          or (select prosrc not like '%pre_screening_start_base%' from pg_proc where oid = to_regprocedure('public.pre_screening_start(text, text, text, text[])'))) then
    if to_regprocedure('public.pre_screening_start_base(text, text, text, text[])') is not null then
      drop function public.pre_screening_start_base(text, text, text, text[]);
    end if;
    alter function public.pre_screening_start(text, text, text, text[]) rename to pre_screening_start_base;
  end if;
  if to_regprocedure('public.pre_screening_start_base(text, text, text, text[])') is not null then
    execute $f$
      create or replace function public.pre_screening_start(p_name text default null::text, p_ref text default null::text, p_browser text default null::text, p_caps text[] default null::text[])
      returns jsonb
      language plpgsql
      security definer
      set search_path to ''
      as $body$
      declare
        r jsonb;
      begin
        r := public.pre_screening_start_base(p_name, p_ref, p_browser, p_caps);
        if r->'intake' = 'true'::jsonb and app_private.interview_on() then
          r := r || jsonb_build_object('interview', true);
        end if;
        return r;
      end;
      $body$;
    $f$;
    revoke all on function public.pre_screening_start(text, text, text, text[]) from public;
    grant execute on function public.pre_screening_start(text, text, text, text[]) to anon, authenticated, service_role;
    revoke all on function public.pre_screening_start_base(text, text, text, text[]) from public, anon, authenticated;
  end if;
end
$wrap3$;

-- ── 5. settings rows (only if missing; the team edits them, no deploy needed) ───────────────────────────
insert into public.telegram_bot_settings (key, value)
values (
  'gambling_merchants',
  '["BingoPlus","Bingo Plus","Casino Plus","ArenaPlus","Arena Plus","OKBet","OK Bet","Scatter","Color Game","ColorGame","Perya Game","Peryahan","e-Sabong","eSabong","Sabong","Pitmasters","PAGCOR","GGames","G Games","GLife Games","JILI","Bet88","Betso88","PHLWin","Lucky Cola","LuckyCola","Okada Online","Solaire Online","Mega Sportsworld","MSW","Sportsbook","1xBet","Fachai","Tongits Go","PlayTime","Play Time","GameZone","Game Zone","747Live","Nustar Online","Winford","InPlay","BetPH","Bet PH","PBA Bet","Lotto","PCSO","Slots","Slot","Casino","Baccarat","Poker"]'
)
on conflict (key) do nothing;
insert into public.telegram_bot_settings (key, value)
values (
  'lender_names',
  '["GLoan","GGives","GCredit","JuanHand","Tala","Cashalo","BillEase","Home Credit","MocaMoca","Moca Moca","Digido","Finbro","Online Loans Pilipinas","OLP","Mabilis Cash","PesoLoan","Peso Loan","Tonik","Maya Credit","SLoan","SPayLater","Atome","Kviku","Zuki","Fuse Lending","Cashme","Pera247","PeraMoo","UnaCash","Lista Loan","Skyro","TendoPay","Plentina","Blend PH","Lendpinoy","Crezu","Vidalia","OKPeso"]'
)
on conflict (key) do nothing;
insert into public.telegram_bot_settings (key, value)
values (
  'interview_bars',
  '[{"band":"under ₱10,000","upTo":9999,"pass":85,"allProofs":true,"minorAllowed":0},{"band":"₱10,000–12,000","upTo":12000,"pass":80,"allProofs":true,"minorAllowed":1},{"band":"₱12,000–14,000","upTo":14000,"pass":75,"allProofs":false,"minorAllowed":1},{"band":"₱14,000–20,000","upTo":20000,"pass":70,"allProofs":false,"minorAllowed":null},{"band":"over ₱20,000","upTo":null,"pass":65,"allProofs":false,"minorAllowed":null}]'
)
on conflict (key) do nothing;
