-- The ranking, bottom and top (20261227191000_ranking_focus.sql). Run with ranking_focus.sh.
\if :{?stand_ins}
alter table public.users add column blocked_note text, add column notif_account_activity boolean, add column video_call_starts_at timestamptz, add column video_call_outcome text;
alter table public.messenger_contacts add column user_id uuid;
alter table public.stuck_chats add column contact_id text;
alter table public.pre_screenings add column name text, add column graded_at timestamptz, add column sent_at timestamptz, add column team_decided_at timestamptz,
  add column auto_check jsonb, add column grade jsonb, add column asks jsonb, add column followup_questions jsonb, add constraint ps_id unique (id);
alter table public.proof_requests add column id uuid default gen_random_uuid(), add column status text default 'open', add column items jsonb default '[]', add column ai_ask jsonb,
  add column created_at timestamptz default now(), add column submitted_at timestamptz, add column reviewed_at timestamptz, add column declined_at timestamptz, add column last_call_at timestamptz,
  add column expires_at timestamptz default now() + interval '5 days';
alter table public.betting_goals add column pre_screening_id uuid primary key default gen_random_uuid(), add column link_id uuid, add column matter text not null default 'none', add column goals jsonb not null default '[]', add column rounds integer default 0,
  add column read_to timestamptz, add column tries integer default 0, add column retry_at timestamptz, add column ended_at timestamptz, add column told_at timestamptz,
  add column held_at timestamptz, add column held_status text, add column updated_at timestamptz default now();
create table public.signup_email_nudges (user_id uuid, sent integer, last_at timestamptz, result text);
create table public.admin_users (user_id uuid, active boolean);
create table public.loans (borrower_user_id uuid, loan_status text, funded_at timestamptz, is_test boolean, created_at timestamptz, on_hold_reason text);
create table public.loan_request_drafts (user_id uuid, sent_at timestamptz, updated_at timestamptz);
create table public.loan_access_requests (user_id uuid, kind text, created_at timestamptz, decided_at timestamptz, decided_by text);
create table public.call_events (user_id uuid, recorded_at timestamptz);
create table public.request_declines (user_id uuid, mode text, approved_at timestamptz);
create table public.linked_account_alerts (user_id uuid, team_cleared_at timestamptz);
create function app_private.stage_team_line(jsonb) returns text language sql as $$ select 'line' $$;
create function app_private.stage_risk(uuid) returns jsonb language sql as $$ select null::jsonb $$;
create function app_private.stuck_missing_line(uuid, jsonb) returns text language sql as $$ select null::text $$;
create function app_private.stuck_chat_line(uuid) returns text language sql as $$ select null::text $$;
create function app_private.link_asks(jsonb, text) returns boolean language sql as $$ select $1 @> jsonb_build_array(jsonb_build_object('id', $2)) $$;
\endif
\if :{?run_tests}
begin;
create or replace function app_private.person_stage(p uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('stage', u.stage, 'whose', 'them', 'since', u.did_at, 'last_seen_at', u.did_at) from public.users u where u.id = p $$;
create function pg_temp.want(p_what text, p_is text, p_want text) returns void language plpgsql as $$
begin
  if p_is is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_is, p_want; end if;
  raise notice 'ok %', p_what;
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from public.users where username = p_name $$;
-- Somebody whose last step was so many hours ago.
create function pg_temp.person(p_name text, p_hours numeric, p_stage text default 'interview_open') returns uuid language sql as $$
  with u as (insert into public.users (username, messenger_psid, messenger_verified_at, created_at, did_at, stage) values (p_name, p_name, now() - interval '5 days', now() - interval '5 days', now() - make_interval(mins => (p_hours * 60)::int), p_stage) returning id, did_at),
  c as (insert into public.messenger_contacts (contact_id, user_id, last_seen_at) select p_name, u.id, u.did_at from u)
  select id from u;
$$;
-- Hours since we checked in, as the list says it. '-' = we did not.
create function pg_temp.asked_ago(p_name text) returns text language sql as $$
  select coalesce(round(extract(epoch from now() - (x ->> 'check_in_at')::timestamptz) / 3600)::text, '-')
  from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x ->> 'user_id' = pg_temp.id(p_name)::text $$;
create function pg_temp.remind(p_name text, p_hours numeric, p_ways text[] default '{email}') returns void language sql as $$
  insert into public.person_updates (user_id, step, body, ways, created_at) values (pg_temp.id(p_name), 'x', 'x', p_ways, now() - make_interval(mins => (p_hours * 60)::int)) $$;

-- the bottom
select pg_temp.person('never', 60);
select pg_temp.want('nobody checked in', pg_temp.asked_ago('never'), '-');
select pg_temp.person('asked', 60), pg_temp.remind('asked', 40), pg_temp.remind('asked', 10);
select pg_temp.want('counted from the first reminder', pg_temp.asked_ago('asked'), '40');
select pg_temp.person('old', 30), pg_temp.remind('old', 40);
select pg_temp.want('they did something after it: not counted', pg_temp.asked_ago('old'), '-');
select pg_temp.person('nobody', 60), pg_temp.remind('nobody', 40, '{}');
select pg_temp.want('a reminder that reached nobody is not a check-in', pg_temp.asked_ago('nobody'), '-');
select pg_temp.person('team', 60), pg_temp.remind('team', 40);
update public.messenger_contacts set team_typed_at = now() - interval '3 hours' where contact_id = 'team';
select pg_temp.want('the team wrote: the day starts again', pg_temp.asked_ago('team'), '3');
select pg_temp.person('question', 60), pg_temp.remind('question', 40);
insert into public.stuck_chats (user_id, problem, problem_at, answered) values (pg_temp.id('question'), 'question', now() - interval '60 hours', false);
select pg_temp.want('they asked us something and nobody answered: our turn, not theirs', pg_temp.asked_ago('question'), '-');
update public.messenger_contacts set team_typed_at = now() - interval '30 hours' where contact_id = 'question';
select pg_temp.want('the team answered: it counts from there', pg_temp.asked_ago('question'), '30');
select pg_temp.person('later', 60), pg_temp.remind('later', 40);
insert into public.stuck_chats (user_id, problem, problem_at, answered) values (pg_temp.id('later'), 'none', now() - interval '60 hours', false);
select pg_temp.want('they wrote, but asked nothing: the reminder counts', pg_temp.asked_ago('later'), '40');
select pg_temp.person('mail', 60);
insert into public.signup_email_nudges values (pg_temp.id('mail'), 1, now() - interval '30 hours', 'sent');
select pg_temp.want('the sign-up email counts', pg_temp.asked_ago('mail'), '30');
select pg_temp.person('further', 60, 'papers'), pg_temp.remind('further', 40);
select pg_temp.want('only before the interview is sent', pg_temp.asked_ago('further'), '-');

-- the top: who is due
create function pg_temp.near(p_name text, p_flags jsonb, p_graded numeric default 5, p_wrote numeric default 5) returns uuid language plpgsql as $$
declare v uuid := pg_temp.person(p_name, p_wrote, 'decision'); w uuid; begin
  insert into public.pre_screenings (user_id, status, created_at, graded_at, grade) values (v, 'graded', now() - interval '2 days', now() - make_interval(mins => (p_graded * 60)::int), jsonb_build_object('flags', p_flags)) returning id into w;
  return w; end $$;
create function pg_temp.due(p_name text) returns boolean language sql as $$ select exists (select 1 from public.betting_goal_due(10) d where d.user_id = pg_temp.id(p_name)) $$;
insert into public.telegram_bot_settings values ('betting_goal_since', '2026-01-01T00:00:00Z') on conflict (key) do update set value = excluded.value;
select pg_temp.near('why', '["doesn''t need a small loan: ask why they are here"]');
select pg_temp.want('switched off: nobody', pg_temp.due('why')::text, 'false');
insert into public.telegram_bot_settings values ('goal_questions_since', 'not a time');
select pg_temp.want('not a time = off', pg_temp.due('why')::text, 'false');
update public.telegram_bot_settings set value = to_char(now() - interval '3 days', 'YYYY-MM-DD"T"HH24:MI:SSOF') where key = 'goal_questions_since';
select pg_temp.want('on: due', pg_temp.due('why')::text, 'true');
select pg_temp.near('plain', '["only part of the month shown"]');
select pg_temp.want('nothing we can ask', pg_temp.due('plain')::text, 'false');
select pg_temp.near('check', '[]');
update public.pre_screenings set auto_check = '{"flags": ["borrowing to repay other loans (two apps)"], "at": "2026-01-01T00:00:00Z"}' where user_id = pg_temp.id('check');
select pg_temp.want('a flag of the check counts too', pg_temp.due('check')::text, 'true');
select pg_temp.near('early', '["pays other lending apps now"]', 2);
select pg_temp.want('the follow-up goes first', pg_temp.due('early')::text, 'false');
select pg_temp.near('before', '["pays other lending apps now"]', 80);
select pg_temp.want('graded before the switch', pg_temp.due('before')::text, 'false');
select pg_temp.near('closed', '["pays other lending apps now"]', 40, 30);
select pg_temp.want('Messenger is closed', pg_temp.due('closed')::text, 'false');
select pg_temp.near('decided', '["pays other lending apps now"]');
update public.pre_screenings set team_decision = 'good' where user_id = pg_temp.id('decided');
select pg_temp.want('a person decided', pg_temp.due('decided')::text, 'false');
select pg_temp.near('papers', '["pays other lending apps now"]', 20);
insert into public.proof_requests (user_id, items, sent_at) values (pg_temp.id('papers'), '[{"id": "papers_history"}]', now() - interval '2 hours');
select pg_temp.want('the papers go first', pg_temp.due('papers')::text, 'false');
update public.proof_requests set sent_at = now() - interval '13 hours' where user_id = pg_temp.id('papers');
select pg_temp.want('after 12 hours we ask too', pg_temp.due('papers')::text, 'true');
update public.proof_requests set items = '[{"id": "applicant_ask"}]', sent_at = now() - interval '2 hours' where user_id = pg_temp.id('papers');
select pg_temp.want('a question of the team waits: theirs goes first', pg_temp.due('papers')::text, 'false');

-- once: looked at, done, given up
insert into public.betting_goals (pre_screening_id, user_id, matter, state, more_at, read_to, ended_at) select id, user_id, 'more', 'done', now(), now(), now() from public.pre_screenings where user_id = pg_temp.id('why');
select pg_temp.want('looked at: not again', pg_temp.due('why')::text, 'false');
update public.pre_screenings set auto_check = jsonb_build_object('flags', '[]'::jsonb, 'at', now() + interval '1 second') where user_id = pg_temp.id('why');
select pg_temp.want('a newer check: looked at again', pg_temp.due('why')::text, 'true');
update public.betting_goals set held_at = now() where user_id = pg_temp.id('why');
select pg_temp.want('held for betting: nothing on top', pg_temp.due('why')::text, 'false');
insert into public.betting_goals (pre_screening_id, user_id, matter, state, more_at, read_to) select id, user_id, 'asked', 'asked', null, now() from public.pre_screenings where user_id = pg_temp.id('check');
select pg_temp.want('a question is with them: we wait', pg_temp.due('check')::text, 'false');
update public.betting_goals set state = 'open', tries = 5 where user_id = pg_temp.id('check');
select public.betting_goal_failed(pre_screening_id, user_id, now(), 6) from public.betting_goals where user_id = pg_temp.id('check');
select pg_temp.want('given up after six tries', (select tries::text || (more_at is not null)::text from public.betting_goals where user_id = pg_temp.id('check')) || pg_temp.due('check')::text, '0truefalse');

-- the team's words
create function pg_temp.words(p_goals jsonb, p_state text) returns text language plpgsql as $$
declare v uuid := (select pre_screening_id from public.betting_goals where user_id = pg_temp.id('why')); begin
  update public.betting_goals set goals = p_goals, state = p_state, matter = 'more' where pre_screening_id = v;
  return app_private.betting_goal_line(app_private.betting_goal_words(v)); end $$;
select pg_temp.want('open', pg_temp.words('[{"key": "why_here", "label": "what they need this loan for", "state": "open"}, {"key": "own", "label": "x", "state": "answered"}]', 'open'),
  ' 1 of 2 questions answered, still open: what they need this loan for. Our AI asks them on Messenger next.');
select pg_temp.want('all said', pg_temp.words('[{"key": "why_here", "label": "x", "state": "answered"}]', 'done'), ' All our questions are answered.');
select pg_temp.want('only betting: as before', pg_temp.words('[{"key": "own", "label": "x", "state": "answered"}]', 'done'), ' All betting questions are answered.');
select pg_temp.want('not for visitors or signed-in people', (has_function_privilege('anon', 'app_private.our_reminders(uuid)', 'execute') or has_function_privilege('authenticated', 'app_private.more_open(jsonb,jsonb,timestamptz)', 'execute')
  or has_function_privilege('authenticated', 'public.betting_goal_failed(uuid,uuid,timestamptz,integer)', 'execute'))::text, 'false');
rollback;
\endif
