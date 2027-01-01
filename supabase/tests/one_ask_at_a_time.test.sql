-- Tests for 20270102120000_one_ask_at_a_time.sql. Made-up people only. Run by one_ask_at_a_time.sh.
-- With -v stand_ins=1: the few tables and functions the change reads, and short stand-ins of the two jobs it patches
-- (they hold the same lines the change looks for). With -v run_tests=1: the checks.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema app_private;
create table public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz default now());
create table public.messenger_contacts (contact_id text primary key, user_id uuid, last_seen_at timestamptz, team_typed_at timestamptz);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, status text default 'submitted', submitted_at timestamptz, ai_ask jsonb);
create table public.income_documents (user_id uuid, created_at timestamptz);
create table public.borrower_statements (user_id uuid, submitted_at timestamptz);
create table public.pre_screenings (user_id uuid, sent_at timestamptz);
create table public.stuck_chats (user_id uuid primary key, contact_id text, problem text not null default 'none', problem_at timestamptz, answered boolean not null default true);
create table public.app_answer_copies (ref text, user_id uuid, contact_id text, copied_at timestamptz default now(), result text);
create table public.test_asks (user_id uuid, at timestamptz);
create table public.test_due (user_id uuid, first boolean default true, more boolean default false, news_at timestamptz default now());
create function app_private.stage_ts(p text) returns timestamptz language sql immutable as $f$ select nullif(p, '')::timestamptz $f$;
create function app_private.our_reminders(p_user uuid) returns table(at timestamptz) language sql stable as $f$
  select a.at from public.test_asks a where a.user_id = p_user and a.at <= now() $f$;
-- as live (20261227140000)
create function app_private.stuck_chat_waits(c public.stuck_chats) returns boolean language sql stable as $f$
  select c.problem not in ('none', 'later') and not c.answered and c.problem_at is not null
     and not exists (select 1 from public.messenger_contacts m where (m.user_id = c.user_id or m.contact_id::text = c.contact_id) and m.team_typed_at >= c.problem_at);
$f$;
create function public.betting_goal_due(p_limit integer default 5) returns table(user_id uuid) language sql stable as $f$
  select p.user_id from public.test_due p
  where (case
    when p.first then true else false end)
    or (p.more and not exists (select 1 from public.proof_requests r where r.user_id = p.user_id and (r.submitted_at > now() - interval '12 hours')))
  order by p.news_at
  limit greatest(1, least(coalesce(p_limit, 5), 10));
$f$;
create function app_private.links_ask_missing(p_dry boolean default false) returns jsonb language plpgsql as $f$
declare
  r record;
  v_seen int := 0;
  v_asked int := 0;
begin
  for r in
    select q.id from public.proof_requests q
     where q.status = 'submitted'
  loop
    v_seen := v_seen + 1;
    v_asked := v_asked + 1;
  end loop;
  return jsonb_build_object('seen', v_seen, 'asked', v_asked);
end;
$f$;
\endif

\if :{?run_tests}
create function pg_temp.is(got text, want text, what text) returns void language plpgsql as $f$
begin
  if got is distinct from want then raise exception 'FAILED %: got %, wanted %', what, coalesce(got, 'null'), coalesce(want, 'null'); end if;
  raise notice 'ok: %', what;
end $f$;
create function pg_temp.fresh() returns void language sql as $f$
  truncate public.messenger_contacts, public.proof_requests, public.income_documents, public.borrower_statements, public.pre_screenings,
           public.stuck_chats, public.app_answer_copies, public.test_asks, public.test_due;
$f$;
\set a '''00000000-0000-0000-0000-00000000000a'''
\set b '''00000000-0000-0000-0000-00000000000b'''

select pg_temp.is((select value from public.telegram_bot_settings where key = 'ask_hold'), 'on', 'the change sets the switch on');
select pg_temp.is((select count(*)::text from regexp_matches(pg_get_functiondef('public.betting_goal_due(integer)'::regprocedure), '20270102120000', 'g')), '1', 'betting_goal_due patched once, also after two runs');
select pg_temp.is((select count(*)::text from regexp_matches(pg_get_functiondef('app_private.links_ask_missing(boolean)'::regprocedure), '20270102120000', 'g')), '1', 'links_ask_missing patched once, also after two runs');

-- nothing on file
select pg_temp.fresh();
select pg_temp.is(app_private.ask_hold(:a), null, 'nothing sent, nothing said: go');
select pg_temp.is(app_private.ask_hold(null), null, 'no person: go');

-- another automatic ask
insert into public.test_asks values (:a, now() - interval '1 hour');
select pg_temp.is(app_private.ask_hold(:a), 'just_asked', 'asked an hour ago, nothing done since: wait');
select pg_temp.is(app_private.ask_hold(:b), null, 'somebody else is not held by it');
insert into public.messenger_contacts values ('c-a', :a, now() - interval '30 minutes', null);
select pg_temp.is(app_private.ask_hold(:a), null, 'they wrote in the chat after it: go');
update public.messenger_contacts set last_seen_at = now() - interval '2 hours';
select pg_temp.is(app_private.ask_hold(:a), 'just_asked', 'they wrote BEFORE it: wait');
insert into public.proof_requests (user_id, submitted_at) values (:a, now() - interval '10 minutes');
select pg_temp.is(app_private.ask_hold(:a), null, 'they sent a link after it: go');
delete from public.proof_requests;
insert into public.income_documents values (:a, now() - interval '5 minutes');
select pg_temp.is(app_private.ask_hold(:a), null, 'they sent a paper after it: go');
select pg_temp.fresh();
insert into public.test_asks values (:a, now() - interval '4 hours');
select pg_temp.is(app_private.ask_hold(:a), null, 'asked 4 hours ago: go');
insert into public.test_asks values (:a, now() - interval '5 minutes'), (:a, now() - interval '3 days');
select pg_temp.is(app_private.ask_hold(:a), 'just_asked', 'the newest ask is the one that counts');

-- the copy of their answers
select pg_temp.fresh();
insert into public.app_answer_copies (ref, user_id, copied_at, result) values ('r1', :a, now() - interval '10 minutes', 'sent');
select pg_temp.is(app_private.ask_hold(:a), 'just_asked', 'a copy of their answers 10 minutes ago: wait');
update public.app_answer_copies set copied_at = now() - interval '40 minutes';
select pg_temp.is(app_private.ask_hold(:a), null, 'a copy 40 minutes ago: go');
update public.app_answer_copies set copied_at = now() - interval '10 minutes', result = 'failed';
select pg_temp.is(app_private.ask_hold(:a), null, 'a copy that did not go out: go');

-- they did not understand
select pg_temp.fresh();
insert into public.messenger_contacts values ('c-a', :a, now() - interval '3 hours', null);
insert into public.stuck_chats values (:a, 'c-a', 'not_clear', now() - interval '3 hours', false);
select pg_temp.is(app_private.ask_hold(:a), 'person', 'they wrote "what?", nobody answered: a person first');
insert into public.test_asks values (:a, now() - interval '4 hours');
select pg_temp.is(app_private.ask_hold(:a), 'person', 'still a person first when the 3 hours are over');
update public.messenger_contacts set team_typed_at = now() - interval '1 hour';
select pg_temp.is(app_private.ask_hold(:a), null, 'the team typed after it: go');
update public.messenger_contacts set team_typed_at = now() - interval '5 hours';
select pg_temp.is(app_private.ask_hold(:a), 'person', 'the team typed BEFORE it: still a person first');
insert into public.borrower_statements values (:a, now() - interval '1 hour');
select pg_temp.is(app_private.ask_hold(:a), null, 'they sent something in the app after it: go');
delete from public.borrower_statements;
update public.stuck_chats set problem = 'sent_already';
select pg_temp.is(app_private.ask_hold(:a), 'person', '"I sent it already": a person first');
update public.stuck_chats set problem = 'question';
select pg_temp.is(app_private.ask_hold(:a), null, 'a plain question does not stop the asks');
update public.stuck_chats set problem = 'not_clear', answered = true;
select pg_temp.is(app_private.ask_hold(:a), null, 'answered: go');
update public.stuck_chats set answered = false, problem_at = now() - interval '8 days';
select pg_temp.is(app_private.ask_hold(:a), null, 'older than 7 days: go');

-- the switch
update public.stuck_chats set problem_at = now() - interval '1 hour';
select pg_temp.is(app_private.ask_hold(:a), 'person', 'held again (before the switch test)');
update public.telegram_bot_settings set value = 'off' where key = 'ask_hold';
select pg_temp.is(app_private.ask_hold(:a), null, 'switch off: always go');
update public.telegram_bot_settings set value = 'on' where key = 'ask_hold';

-- the two jobs
insert into public.test_due (user_id) values (:a), (:b);
select pg_temp.is((select string_agg(right(user_id::text, 1), ',' order by user_id) from public.betting_goal_due(5)), 'b', 'the AI questions: the held person is not due, the other is');
update public.stuck_chats set answered = true;
select pg_temp.is((select string_agg(right(user_id::text, 1), ',' order by user_id) from public.betting_goal_due(5)), 'a,b', 'the AI questions: due again once a person answered');
update public.stuck_chats set answered = false;
insert into public.proof_requests (user_id, submitted_at) values (:a, now() - interval '2 hours'), (:b, now() - interval '2 hours');
select pg_temp.is(app_private.links_ask_missing(false)::text, '{"seen": 2, "asked": 1}', 'the missing-paper ask: the held person is looked at but not asked');
\endif
