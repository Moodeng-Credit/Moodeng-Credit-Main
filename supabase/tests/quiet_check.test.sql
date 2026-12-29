-- Quiet applications (20261227160000_quiet_check.sql). Run with quiet_check.sh.
\if :{?stand_ins}
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth; create schema app_private;
create function auth.role() returns text language sql as $$ select coalesce(current_setting('test.role', true), 'service_role') $$;
create table auth.users (id uuid primary key, last_sign_in_at timestamptz);
create table public.users (id uuid primary key default gen_random_uuid(), username text, display_name text, facebook_name text, is_test boolean default false, user_role text default 'borrower',
  account_status text default 'active', loan_access_status text default 'none', blocked_for_good_at timestamptz, ghosted_at timestamptz, market text, messenger_psid text,
  messenger_verified_at timestamptz, whatsapp_verified_at timestamptz, prescreen_path boolean default true, prescreen_start_nudges integer default 2,
  prescreen_start_nudged_at timestamptz, prescreen_start_nudge_result text, created_at timestamptz default now(), stage text default 'interview_open', did_at timestamptz, twin_of uuid);
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz, stopped_at timestamptz, last_out_at timestamptz, team_typed_at timestamptz);
create table public.auth_ip_log (user_id uuid, last_seen_at timestamptz);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, status text, team_decision text, draft_at timestamptz, created_at timestamptz default now(),
  followup_sent_at timestamptz, followup_nudged_at timestamptz, intake_reminded_at timestamptz, intake_remind_result text);
create table public.intake_interviews (pre_screening_id uuid, not_now_until date, help jsonb);
create table public.betting_goals (user_id uuid, state text, asked_at timestamptz);
create table public.unfinished_signup_nudges (user_id uuid, claimed_at timestamptz, ways text[]);
create table public.signup_no_papers_steps (user_id uuid, step text, sent_at timestamptz, voided_at timestamptz);
create table public.paper_nudges (user_id uuid, sent_at timestamptz, ways text[]);
create table public.proof_requests (user_id uuid, sent_at timestamptz, reminded_at timestamptz);
create table public.stuck_chats (user_id uuid primary key, read_to timestamptz, unread boolean default false, problem text default 'none', problem_at timestamptz, answered boolean default true);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.person_updates (id uuid primary key default gen_random_uuid(), user_id uuid, step text not null, body text not null, ways text[], sent_by uuid, sent_by_name text, created_at timestamptz not null default now());
create function app_private.stage_ts(t text) returns timestamptz language sql immutable as $$ select t::timestamptz $$;
create function app_private.person_stage(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('stage', u.stage, 'last_seen_at', u.did_at) from public.users u where u.id = p $$;
create function public.same_email_accounts(p uuid) returns table (id uuid) language sql stable as $$ select o.id from public.users o where o.twin_of = p $$;
create function public.person_update_claim(p_user uuid, p_step text, p_body text, p_by uuid, p_by_name text) returns uuid language plpgsql as $$
declare v uuid; begin
  if exists (select 1 from public.person_updates x where x.user_id = p_user and x.created_at > now() - interval '12 hours'
               and (cardinality(x.ways) > 0 or (x.ways is null and x.created_at > now() - interval '5 minutes'))) then return null; end if;
  insert into public.person_updates (user_id, step, body, sent_by, sent_by_name) values (p_user, p_step, p_body, p_by, p_by_name) returning id into v; return v; end $$;
create function public.person_update_sent(p_id uuid, p_ways text[]) returns void language sql as $$ update public.person_updates set ways = coalesce(p_ways, '{}') where id = p_id $$;
\endif
\if :{?run_tests}
begin;
create function pg_temp.person(p_name text, p_hours numeric default 20) returns uuid language sql as $$
  with u as (insert into public.users (username, messenger_psid, messenger_verified_at, created_at, did_at) values (p_name, p_name, now() - interval '20 days', now() - interval '20 days', now() - make_interval(mins => (p_hours * 60)::int)) returning id, did_at),
  c as (insert into public.messenger_contacts (contact_id, last_seen_at) select p_name, u.did_at from u),
  r as (insert into public.stuck_chats (user_id, read_to) select u.id, u.did_at from u)
  select id from u;
$$;
create function pg_temp.r(p_name text) returns setof public.users language sql as $$ select * from public.users where username = p_name $$;
create function pg_temp.look(p_name text, p_what text) returns text language sql as $$
  select to_jsonb(q) ->> p_what from public.users u, public.quiet_rows(array[u.id]) q where u.username = p_name $$;
create function pg_temp.skip(p_name text) returns text language sql as $$ select coalesce(pg_temp.look(p_name, 'skip'), 'go') $$;
create function pg_temp.listed(p_name text) returns boolean language sql as $$ select exists (select 1 from public.quiet_rows() q where q.username = p_name) $$;
create function pg_temp.claim(p_name text, p_kind text, p_day date default null) returns uuid language sql as $$
  select public.quiet_claim(u.id, p_kind, q.act_at, 'start_interview', 'words', p_day) from public.users u, public.quiet_rows(array[u.id]) q where u.username = p_name $$;
create function pg_temp.want(p_what text, p_is text, p_want text) returns void language plpgsql as $$
begin
  if p_is is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_is, p_want; end if;
  raise notice 'ok %', p_what;
end $$;

do $$
declare v uuid; w uuid; s uuid; q uuid;
begin
  perform pg_temp.person('plain');
  perform pg_temp.want('plain', pg_temp.skip('plain') || pg_temp.listed('plain') || pg_temp.look('plain', 'asks') || pg_temp.look('plain', 'chat_read'), 'gotrue0true');

  -- left alone, and why
  v := pg_temp.person('approved'); update public.users set loan_access_status = 'approved' where id = v;
  perform pg_temp.want('approved', pg_temp.skip('approved') || pg_temp.listed('approved'), 'settledfalse');
  v := pg_temp.person('ghosted'); update public.users set ghosted_at = now() where id = v;
  perform pg_temp.want('ghosted', pg_temp.skip('ghosted') || pg_temp.listed('ghosted'), 'settledfalse');
  v := pg_temp.person('tester'); update public.users set is_test = true where id = v;
  perform pg_temp.want('test account', pg_temp.skip('tester') || pg_temp.listed('tester'), 'testfalse');
  v := pg_temp.person('lender'); update public.users set user_role = 'lender' where id = v;
  perform pg_temp.want('lender', pg_temp.skip('lender') || pg_temp.listed('lender'), 'not_a_borrowerfalse');
  v := pg_temp.person('indo'); update public.users set market = 'ID' where id = v;
  perform pg_temp.want('Indonesia', pg_temp.skip('indo') || pg_temp.listed('indo'), 'not_a_borrowerfalse');
  v := pg_temp.person('yes'); update public.users set stage = 'book_call' where id = v;
  perform pg_temp.want('after our yes', pg_temp.skip('yes'), 'other_step');
  perform pg_temp.person('twin'); insert into public.users (username, messenger_psid, loan_access_status) values ('twin2', 'twin', 'rejected');
  perform pg_temp.want('same chat, decided on another account', pg_temp.skip('twin'), 'other_account');
  v := pg_temp.person('mail'); insert into public.users (username, messenger_verified_at, twin_of) values ('mail2', now() - interval '1 day', v);
  perform pg_temp.want('same email, went on with a newer account', pg_temp.skip('mail'), 'other_account');
  v := pg_temp.person('mailold'); insert into public.users (username, messenger_verified_at, twin_of) values ('mailold2', now() - interval '40 days', v);
  perform pg_temp.want('same email, an older one that stopped too', pg_temp.skip('mailold'), 'go');
  perform pg_temp.person('stop'); update public.messenger_contacts set stopped_at = now() - interval '1 hour' where contact_id = 'stop';
  perform pg_temp.want('wrote stop', pg_temp.skip('stop'), 'stopped');
  v := pg_temp.person('noloan'); update public.stuck_chats set problem = 'no_loan', problem_at = now() - interval '20 hours' where user_id = v;
  perform pg_temp.want('said no loan any more', pg_temp.skip('noloan'), 'said_no_loan');
  update public.users set did_at = now() - interval '4 hours' where id = v;
  perform pg_temp.want('and then went on in the app', pg_temp.skip('noloan'), 'go');
  v := pg_temp.person('asks'); update public.stuck_chats set problem = 'question', problem_at = now() - interval '20 hours', answered = false where user_id = v;
  perform pg_temp.want('asked us something, no answer yet', pg_temp.skip('asks'), 'waits_for_us');
  perform pg_temp.person('typed'); update public.messenger_contacts set team_typed_at = now() - interval '1 hour' where contact_id = 'typed';
  perform pg_temp.want('the team is in the chat', pg_temp.skip('typed'), 'team_in_chat');
  update public.messenger_contacts set team_typed_at = now() - interval '19 hours' where contact_id = 'typed';
  perform pg_temp.want('the team wrote by hand 19 hours ago: still held', pg_temp.skip('typed'), 'team_in_chat');
  update public.messenger_contacts set team_typed_at = now() - interval '21 hours' where contact_id = 'typed';
  perform pg_temp.want('21 hours ago: the check goes on', pg_temp.skip('typed'), 'go');
  v := pg_temp.person('later'); insert into public.pre_screenings (user_id, status) values (v, 'open') returning id into s;
  insert into public.intake_interviews values (s, current_date + 20, '{"closed": "not_now"}');
  perform pg_temp.want('told to come back later', pg_temp.skip('later'), 'not_now');
  v := pg_temp.person('bets'); insert into public.betting_goals values (v, 'asked', now() - interval '20 hours');
  perform pg_temp.want('a betting question is open', pg_temp.skip('bets'), 'betting_question');
  v := pg_temp.person('new'); update public.users set messenger_verified_at = now() - interval '20 hours', prescreen_start_nudges = 1 where id = v;
  perform pg_temp.want('a sign-up reminder still to come', pg_temp.skip('new'), 'signup_reminder');
  v := pg_temp.person('nopapers'); insert into public.signup_no_papers_steps values (v, 'day2', now() - interval '1 day', null);
  perform pg_temp.want('a "no papers" reminder yesterday', pg_temp.skip('nopapers'), 'no_papers_reminder');
  perform pg_temp.person('old', 15 * 24);
  perform pg_temp.want('quiet for 15 days, never written to by this', pg_temp.skip('old'), 'too_old');
  perform pg_temp.person('gone', 30 * 24); update public.users set created_at = now() - interval '50 days', messenger_verified_at = now() - interval '50 days' where username = 'gone';
  perform pg_temp.want('nothing for a month: not looked at', pg_temp.listed('gone')::text, 'false');
  v := pg_temp.person('unread'); update public.stuck_chats set read_to = now() - interval '3 days' where user_id = v;
  perform pg_temp.want('last message not read yet', pg_temp.look('unread', 'chat_read'), 'false');

  -- what they got since the last thing they did
  v := pg_temp.person('told', 100);
  update public.users set prescreen_start_nudged_at = now() - interval '90 hours', prescreen_start_nudge_result = 'email' where id = v;
  insert into public.proof_requests values (v, now() - interval '200 hours', now() - interval '50 hours');
  insert into public.person_updates (user_id, step, body, ways, created_at) values (v, 'x', 'x', '{}', now() - interval '10 hours');
  perform pg_temp.want('reminders since then, one that reached nobody left out', pg_temp.look('told', 'asks'), '2');
  perform pg_temp.want('the first of them', ((pg_temp.look('told', 'asked_first'))::timestamptz = now() - interval '90 hours')::text, 'true');
  perform pg_temp.want('the last of them', ((pg_temp.look('told', 'told_at'))::timestamptz = now() - interval '50 hours')::text, 'true');

  -- one claim wins; it is kept on their page too
  v := pg_temp.person('one', 20);
  q := pg_temp.claim('one', 'ask');
  perform pg_temp.want('claimed', (q is not null)::text, 'true');
  perform pg_temp.want('a second run gets nothing', (pg_temp.claim('one', 'ask') is null)::text, 'true');
  perform public.quiet_sent(q, '{email}');
  perform pg_temp.want('on their page', (select step || '/' || sent_by_name || '/' || array_to_string(ways, '+') from public.person_updates where user_id = v), 'start_interview/the quiet check/email');
  perform pg_temp.want('counts as one of ours', pg_temp.look('one', 'asks') || pg_temp.look('one', 'own_asks'), '11');
  v := pg_temp.person('button', 20);
  insert into public.person_updates (user_id, step, body, ways) values (v, 'x', 'x', '{Messenger}');
  perform pg_temp.want('the team just pressed "Send an update"', (pg_temp.claim('button', 'ask') is null)::text, 'true');
  v := pg_temp.person('moved', 20);
  perform pg_temp.want('they did something in the meantime', (public.quiet_claim(v, 'ask', now() - interval '21 hours', 'x', 'x') is null)::text, 'true');
  perform pg_temp.want('nothing is written then', (select count(*)::text from public.person_updates where user_id = v), '0');

  -- warned, paused, back
  v := pg_temp.person('quiet', 7 * 24);
  perform pg_temp.want('no pause without a warning', (pg_temp.claim('quiet', 'pause') is null)::text, 'true');
  q := pg_temp.claim('quiet', 'warn', current_date + 2);
  perform public.quiet_sent(q, '{}');
  perform pg_temp.want('a warning nobody got is no warning', coalesce(pg_temp.look('quiet', 'warned_at'), 'none') || pg_temp.look('quiet', 'fails'), 'none1');
  q := pg_temp.claim('quiet', 'warn', current_date + 2);
  perform public.quiet_sent(q, '{email}');
  perform pg_temp.want('warned, with the day', pg_temp.look('quiet', 'pause_on'), (current_date + 2)::text);
  update public.quiet_steps set created_at = now() - interval '3 days' where user_id = v;
  update public.person_updates set created_at = now() - interval '3 days' where user_id = v;
  perform pg_temp.want('warned once', (pg_temp.claim('quiet', 'warn', current_date + 2) is null)::text, 'true');
  q := pg_temp.claim('quiet', 'pause');
  perform pg_temp.want('paused, also when the last message reaches nobody', (pg_temp.look('quiet', 'paused_id') = q::text)::text, 'true');
  perform public.quiet_sent(q, '{}');
  perform pg_temp.want('nothing more while paused', (pg_temp.claim('quiet', 'ask') is null)::text || (select loan_access_status || coalesce(ghosted_at::text, '') from public.users where id = v), 'truenone');
  update public.users set did_at = now() + interval '1 second' where id = v;
  perform pg_temp.want('back: a new start', coalesce(pg_temp.look('quiet', 'warned_at'), 'none') || pg_temp.look('quiet', 'asks') || (pg_temp.look('quiet', 'act_at') > pg_temp.look('quiet', 'paused_at')), 'none0true');
  update public.users set loan_access_status = 'approved' where id = v;
  perform pg_temp.want('still listed while the pause is open', pg_temp.listed('quiet') || pg_temp.skip('quiet'), 'truesettled');

  -- lost: once
  v := pg_temp.person('nomail', 40);
  perform pg_temp.want('nobody can reach them', (pg_temp.claim('nomail', 'lost') is not null)::text || pg_temp.look('nomail', 'lost'), 'truetrue');
  perform pg_temp.want('told once', (pg_temp.claim('nomail', 'lost') is null)::text, 'true');
  perform pg_temp.want('nothing on their page', (select count(*)::text from public.person_updates where user_id = v), '0');

  -- ours is started: 14 days do not stop it half-way
  v := pg_temp.person('late', 15 * 24);
  insert into public.quiet_steps (user_id, kind, quiet_since, ways, created_at) values (v, 'ask', now() - interval '15 days', '{email}', now() - interval '5 days');
  perform pg_temp.want('started before day 14', pg_temp.skip('late'), 'go');

  -- the service role only
  perform set_config('test.role', 'authenticated', true);
  begin
    perform public.quiet_claim(v, 'ask', now(), 'x', 'x');
    raise exception 'a borrower could claim';
  exception when insufficient_privilege then raise notice 'ok service role only'; end;
  perform pg_temp.want('no rights for the app', (has_table_privilege('authenticated', 'public.quiet_steps', 'select') or has_table_privilege('anon', 'public.quiet_steps', 'select')
    or has_function_privilege('authenticated', 'public.quiet_rows(uuid[])', 'execute') or has_function_privilege('anon', 'public.quiet_claim(uuid, text, timestamptz, text, text, date)', 'execute'))::text, 'false');
end $$;
rollback;
\echo all ok
\endif
