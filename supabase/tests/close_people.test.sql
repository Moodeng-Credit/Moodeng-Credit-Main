-- close_people (20261227180000) on made-up people. Run with supabase/tests/close_people.sh, never on the live database.
\if :{?run_tests}
\else
create schema if not exists auth;
create schema if not exists app_private;
create schema if not exists vault;
create schema if not exists net;
create schema if not exists cron;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('test.role', true), '') $$;
create table public.users (id uuid primary key, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz,
  prescreen_start_nudges integer, prescreen_start_nudged_at timestamptz, messenger_psid text);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, draft_answers jsonb, intake jsonb,
  draft_intake jsonb, team_decision text, team_decided_at timestamptz, book_nudges integer, book_nudged_at timestamptz, created_at timestamptz default now());
create table public.loan_request_drafts (user_id uuid primary key, amount numeric, sent_at timestamptz);
create table public.guard_test (user_id uuid, kind text, remove_at timestamptz);
create function app_private.proof_guard_rows(p_now timestamptz) returns table (proof_id uuid, user_id uuid, loan_id uuid, kind text, remove_at timestamptz, action text)
  language sql stable as $$ select null::uuid, g.user_id, null::uuid, g.kind, g.remove_at, null::text from public.guard_test g $$;
create table public.stuck_chats (user_id uuid primary key, problem text, problem_at timestamptz, answered boolean);
create table public.messenger_contacts (contact_id text, user_id uuid, last_seen_at timestamptz, team_typed_at timestamptz, last_out_at timestamptz);
create table public.reminders_test (user_id uuid, at timestamptz);
create function app_private.our_reminders(p_user uuid) returns table (at timestamptz) language sql stable as $$ select r.at from public.reminders_test r where r.user_id = p_user $$;
create function app_private.stuck_chat_waits(c public.stuck_chats) returns boolean language sql stable as $$ select c.problem not in ('none', 'later') and not c.answered $$;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://made-up.test'), ('ADMIN_API_TOKEN', 'made-up');
create table net.sent (url text, headers jsonb, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$ insert into net.sent values (url, headers, body); select 1::bigint $$;
create table cron.job (jobid serial, jobname text unique, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (n, s, c); select 1::bigint $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n; select true $$;
\q
\endif

create function pg_temp.ok(what text, yes boolean) returns void language plpgsql as $$
begin if yes is not true then raise exception 'FAILED: %', what; end if; raise info 'ok  %', what; end $$;

insert into public.users values
  ('00000000-0000-4000-8000-000000000001', '2026-12-26 05:00+00', '2026-12-25 05:00+00', 1, '2026-12-26 06:40+00'),
  ('00000000-0000-4000-8000-000000000002', null, null, null, null);
insert into public.pre_screenings (user_id, answers, intake, team_decision, created_at) values
  ('00000000-0000-4000-8000-000000000001', '[{"q":"job","text":"Old job"}]', '{"purpose":{"v":"bills"}}', 'good', now() - interval '9 days');
insert into public.pre_screenings (user_id, answers, draft_answers, draft_intake, book_nudges) values
  ('00000000-0000-4000-8000-000000000001', null, '{"job":{"text":" Call center agent "}}', '{"purpose":{"v":"school"}}', 1);
insert into public.loan_request_drafts values ('00000000-0000-4000-8000-000000000001', 15, null), ('00000000-0000-4000-8000-000000000002', 20, now());
insert into public.guard_test values ('00000000-0000-4000-8000-000000000001', 'request', '2026-12-28 05:00+00'), ('00000000-0000-4000-8000-000000000001', 'other', '2026-12-27 05:00+00');

insert into public.stuck_chats values ('00000000-0000-4000-8000-000000000001', 'question', now() - interval '3 hours', false),
  ('00000000-0000-4000-8000-000000000002', 'no_loan', now() - interval '3 hours', true);

do $$ begin
  perform public.close_people_extra('{}'); raise exception 'FAILED: anybody may read it';
exception when insufficient_privilege then raise info 'ok  only the server may read it'; end $$;
select set_config('test.role', 'service_role', false);
create temp table r as select public.close_people_extra(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000009']::uuid[]) j;
select pg_temp.ok('the newest interview counts, a half-written one too', j -> '00000000-0000-4000-8000-000000000001' ->> 'job' = 'Call center agent'
  and j -> '00000000-0000-4000-8000-000000000001' ->> 'purpose' = 'school' and (j -> '00000000-0000-4000-8000-000000000001' ->> 'amount')::numeric = 15) from r;
select pg_temp.ok('connected = the first time', (j -> '00000000-0000-4000-8000-000000000001' -> 'auto' ->> 'connected_at')::timestamptz = '2026-12-25 05:00+00') from r;
select pg_temp.ok('an old yes is not today''s', j -> '00000000-0000-4000-8000-000000000001' -> 'auto' ->> 'good_at' is null) from r;
select pg_temp.ok('only a request can be taken away', (j -> '00000000-0000-4000-8000-000000000001' -> 'auto' ->> 'guard_remove_at')::timestamptz = '2026-12-28 05:00+00') from r;
select pg_temp.ok('a question nobody answered, and "no loan any more" also when we answered it', j -> '00000000-0000-4000-8000-000000000001' -> 'chat' = '{"problem":"question","waits":true}'
  and j -> '00000000-0000-4000-8000-000000000002' -> 'chat' = '{"problem":"no_loan","waits":false}') from r;
insert into public.messenger_contacts values ('1', '00000000-0000-4000-8000-000000000002', now());
update public.stuck_chats set answered = true;
select pg_temp.ok('answered, or they wrote again later: not told', public.close_people_extra(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[])
  @> '{"00000000-0000-4000-8000-000000000001":{"chat":null},"00000000-0000-4000-8000-000000000002":{"chat":null}}');
select pg_temp.ok('nothing known is empty, a sent form is no amount, an unknown id is left out',
  j -> '00000000-0000-4000-8000-000000000002' ->> 'job' is null and j -> '00000000-0000-4000-8000-000000000002' ->> 'amount' is null and not j ? '00000000-0000-4000-8000-000000000009') from r;
select pg_temp.ok('nobody asked = {}', public.close_people_extra(null) = '{}'::jsonb);

select pg_temp.ok('two timers, also after a second run', (select count(*) = 2 from cron.job));
select pg_temp.ok('6 AM, 12 PM, 6 PM and 12 AM in Bangkok', (select schedule = '0 5,11,17,23 * * *' from cron.job where jobname = 'close-people-6h'));
create function pg_temp.tick() returns void language plpgsql as $$ begin execute (select command from cron.job where jobname = 'close-people-follow'); end $$;
select pg_temp.tick();
select pg_temp.ok('nobody handed over: nothing is called', (select count(*) = 0 from net.sent));
insert into public.ai_follow (user_id, next_at) values ('00000000-0000-4000-8000-000000000001', now() + interval '1 hour');
select pg_temp.tick();
select pg_temp.ok('not due yet: nothing is called', (select count(*) = 0 from net.sent));
update public.ai_follow set next_at = now() - interval '1 minute';
select pg_temp.tick();
select pg_temp.ok('due: the function is called once, with our own token', (select count(*) = 1 and bool_and(url = 'http://made-up.test/functions/v1/close-people'
  and headers ->> 'X-Admin-Token' = 'made-up' and body = '{"run":"follow"}'::jsonb) from net.sent));
update public.ai_follow set ended_at = now(), end_reason = 'stopped';
select pg_temp.tick();
select pg_temp.ok('stopped: no more calls', (select count(*) = 1 from net.sent));

select pg_temp.ok('no browser can read or write the two tables', not exists (
  select 1 from unnest(array['anon', 'authenticated']) r(n), unnest(array['public.close_boards', 'public.ai_follow']) t(n), unnest(array['select', 'insert', 'update', 'delete']) a(n)
   where has_table_privilege(r.n, t.n, a.n)));
select pg_temp.ok('no browser can call the two functions', not exists (
  select 1 from unnest(array['anon', 'authenticated']) r(n), unnest(array['public.close_people_extra(uuid[])', 'app_private.close_people_call(jsonb)']) f(n) where has_function_privilege(r.n, f.n, 'execute')));
select pg_temp.ok('both tables are locked by row', (select bool_and(relrowsecurity) from pg_class where oid in ('public.close_boards'::regclass, 'public.ai_follow'::regclass)));

-- "Write to everyone" (20261227231000): when we last wrote, and who must not get it.
truncate public.stuck_chats, public.messenger_contacts;
update public.users set messenger_psid = '11' where id = '00000000-0000-4000-8000-000000000001';
insert into public.reminders_test values ('00000000-0000-4000-8000-000000000001', '2026-12-26 01:00+00'), ('00000000-0000-4000-8000-000000000001', '2026-12-26 03:00+00');
create function pg_temp.heard(n text) returns jsonb language sql as $$ select public.close_people_heard(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000009']::uuid[]) -> ('00000000-0000-4000-8000-00000000000' || n) $$;
select pg_temp.ok('the newest reminder counts', (pg_temp.heard('1') ->> 'heard_at')::timestamptz = '2026-12-26 03:00+00' and pg_temp.heard('1') -> 'talk_at' = 'null');
insert into public.messenger_contacts values ('11', null, '2026-12-26 05:00+00', '2026-12-26 04:00+00', '2026-12-26 06:00+00');
select pg_temp.ok('somebody of the team in the chat counts too, a bot''s answer only as talk', (pg_temp.heard('1') ->> 'heard_at')::timestamptz = '2026-12-26 04:00+00'
  and (pg_temp.heard('1') ->> 'talk_at')::timestamptz = '2026-12-26 06:00+00' and not (pg_temp.heard('1') ->> 'stop')::boolean);
select pg_temp.ok('nobody wrote yet: empty, not left out; an unknown id is left out', pg_temp.heard('2') = '{"heard_at":null,"talk_at":null,"stop":false}' and pg_temp.heard('9') is null);
insert into public.stuck_chats values ('00000000-0000-4000-8000-000000000001', 'question', '2026-12-26 05:00+00', false), ('00000000-0000-4000-8000-000000000002', 'no_loan', '2026-12-26 05:00+00', true);
select pg_temp.ok('waits for our answer, or wants no loan: stop', (pg_temp.heard('1') ->> 'stop')::boolean and (pg_temp.heard('2') ->> 'stop')::boolean);
update public.stuck_chats set answered = true;
insert into public.messenger_contacts values ('22', '00000000-0000-4000-8000-000000000002', '2026-12-26 09:00+00');
select pg_temp.ok('answered, or they wrote again later: go on', not (pg_temp.heard('1') ->> 'stop')::boolean and not (pg_temp.heard('2') ->> 'stop')::boolean);
select pg_temp.ok('nobody asked = {}', public.close_people_heard(null) = '{}'::jsonb);
select pg_temp.ok('no browser can call it', not has_function_privilege('anon', 'public.close_people_heard(uuid[])', 'execute') and not has_function_privilege('authenticated', 'public.close_people_heard(uuid[])', 'execute'));
select set_config('test.role', '', false);
do $$ begin
  perform public.close_people_heard('{}'); raise exception 'FAILED: anybody may read it';
exception when insufficient_privilege then raise info 'ok  only the server may read it'; end $$;
