-- Tests of 20270101230000_team_posts_close.sql on an empty local database: bash supabase/tests/team_posts_close.sh
-- Stand-ins for the tables and functions it uses, with the columns it reads. Made-up people only.
\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
set client_min_messages = warning;
do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema app_private; create schema private; create schema vault; create schema net; create schema cron;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.telegram_bot_settings (key text primary key, value text);
create table public.admin_message_refs (id uuid primary key default gen_random_uuid(), kind text not null, ref_id text not null, channel text not null,
  chat_id text, webhook_key text, message_id text not null, original_text text, original_payload jsonb, created_at timestamptz not null default now());
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, cs int, is_didit text, didit_id_status text, loan_access_status text,
  video_call_outcome text, video_call_starts_at timestamptz, video_call_timezone text, messenger_verified_at timestamptz);
create table public.income_documents (id uuid primary key, user_id uuid, decision text, decided_by text, decision_reason text, verdict text, file_hashes text[], created_at timestamptz default now());
create table public.pre_screenings (id uuid primary key, user_id uuid, name text, team_card jsonb, team_decision text, team_decided_by text, team_decided_at timestamptz, team_reason text,
  loan_no_call_at timestamptz, loan_no_call_by text, graded_at timestamptz, created_at timestamptz default now());
create table public.proof_requests (id uuid primary key, user_id uuid, status text, review text, review_note text, reviewed_by text, reviewed_at timestamptz, submit_count int default 1);
create table public.loans (id uuid primary key, borrower_user_id uuid, lender_user_id uuid, loan_status public.loan_status default 'Requested', repayment_status public.repayment_status,
  funded_at timestamptz, on_hold_since timestamptz, refunded_at timestamptz, offplatform_settled_at timestamptz, due_date timestamptz, tracking_id text, created_at timestamptz default now());
create table public.loan_extensions (id serial, loan_id uuid, created_at timestamptz default now());
create table public.used_payment_hashes (hash text primary key, loan_id uuid);
create table public.messenger_contacts (contact_id text primary key, user_id uuid, team_typed_at timestamptz);
create table public.widget_conversations (messenger_contact_id text, resolved_at timestamptz);
create table public.state_events (id bigserial primary key, kind text, ref_id text, user_id uuid, from_state text, to_state text, actor text, meta jsonb, created_at timestamptz default now());
create table app_private.request_waits (loan_id uuid primary key, first_told_at timestamptz default now(), told_at timestamptz default now(), times int default 1);
create table private.telegram_outbox (id bigint generated always as identity primary key, kind text not null, chat_key text not null, body text not null,
  created_at timestamptz not null default now(), tries int not null default 0, request_id bigint, last_try_at timestamptz, last_result text, sent_at timestamptz);
create table public.team_post_rules (id bigint generated always as identity primary key, position int, pattern text, level text, label text, chat_key text, urgent boolean, active boolean, note text);
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://x'), ('SUPABASE_SECRET_KEY', 'k'), ('ADMIN_API_TOKEN', 'a');
create table net.sent (id bigserial, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as 'insert into net.sent (body) values (body) returning id';
create table cron.job (jobid bigserial, jobname text, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as 'insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid';
create function cron.unschedule(j bigint) returns boolean language sql as 'delete from cron.job where jobid = j returning true';
create function private.telegram_chat(p text) returns text language sql as $$ select case when p like '%team_group%' then '-5' end $$;
create function private.telegram_outbox_add(p_kind text, p_chats text, p_text text) returns bigint language plpgsql as $$
declare v bigint; begin
  insert into private.telegram_outbox (kind, chat_key, body) values (p_kind, p_chats, p_text) returning id into v;
  begin perform private.telegram_outbox_try(v); exception when others then raise warning '%', sqlerrm; end;
  return v; end $$;
create function private.log_state_event(a text, b text, c uuid, d text, e text, f text, g jsonb) returns void language sql as
  'insert into public.state_events (kind, ref_id, user_id, from_state, to_state, actor, meta) values (a, b, c, d, e, coalesce(f, ''system''), g)';
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql as 'select l.due_date';
create table public.waiting (loan_id uuid, user_id uuid, name text, since timestamptz, line text);
create function app_private.requests_waiting() returns setof public.waiting language sql as 'select * from public.waiting';
-- Every live rule that says NEEDS YOU on Telegram (2027-01-01).
insert into public.team_post_rules (position, pattern, level, active) values
 (8, '^🛑 (Payment to check|Limit did not grow) · ', 'act', true), (9, '^🚨 Cash-out check-in', 'act', true), (11, '^🆘 ', 'act', true),
 (12, '^(🟢|🟡) .+ (just joined the call|is in the waiting room|is in the call now)', 'act', true), (13, '^🔴 \[', 'act', true), (20, 'Your yes or no now', 'act', true),
 (21, '^👀 .+ asked for \$.+ and waits for you', 'act', true), (22, '^👀 .+ sent the info we asked for\. Nobody has reviewed it yet', 'act', true),
 (23, '^👀 .+''s papers need a look', 'act', true), (24, '^📵 Facebook not confirmed — ', 'act', true), (25, '^🤔 Is this them\? ', 'act', true),
 (26, '^👀 A file to look at: ', 'act', true), (26, '^🎰 May be betting, please look', 'act', true), (27, '^🪪 (Didit KYC|ID check) — ❌ Declined', 'act', true),
 (28, '^📞 (Did .+ show up\?|.+''s call is starting — tap below)', 'act', true), (29, '^\S+ AI read (of|—) .+ · your decision', 'act', true),
 (30, '^🔔 (A loan request waits|[0-9]+ loan requests wait) for you', 'act', true);
-- A card from before today that was kept with its text, and one on Discord.
insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, created_at) values
 ('messenger', '00000000-0000-4000-8000-000000000001', 'telegram', '-1', '1', '📵 Facebook not confirmed — Ana', now() - interval '20 days'),
 ('messenger', '00000000-0000-4000-8000-000000000001', 'discord', null, '2', 'x', now() - interval '20 days');
insert into public.proof_requests (id, user_id, status) values ('40000000-0000-4000-8000-000000000077', '00000000-0000-4000-8000-000000000001', 'submitted');
insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, original_payload) values
 ('proof_read', '40000000-0000-4000-8000-000000000077:1', 'telegram', '-1', '3', E'🟡 AI read of Ana''s proof · your decision\nx', '{"outcome": "o"}'),
 ('proof_read', '40000000-0000-4000-8000-000000000077:2', 'telegram', '-1', '4', E'🟡 AI read of Ana''s proof (not a decision)\nx', '{"outcome": "o"}');
insert into public.users (id, username, display_name, cs, loan_access_status, is_didit)
select ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'user' || n, (array['Ana Cruz', 'Ben Reyes', 'Carla Uy', 'Dino Lim', 'Ella Go'])[n], 15, 'pending', 'INACTIVE' from generate_series(1, 5) n;

\ir ../migrations/20270101230000_team_posts_close.sql
\ir ../migrations/20270101230000_team_posts_close.sql

create function pg_temp.ok(p_name text, p_ok boolean) returns text language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL %', p_name; end if; return 'ok ' || p_name; end $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.post(p_kind text, p_ref text, p_user int default null, p_x jsonb default '{}', p_msg text default '10', p_asks boolean default true, p_age interval default '1 minute')
returns uuid language sql as $$
  insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, original_payload, user_id, asks, created_at)
  values (p_kind, p_ref, 'telegram', '-1', p_msg, E'first\nsecond', p_x, pg_temp.u(p_user), p_asks, now() - p_age) returning id $$;
create function pg_temp.line(p uuid) returns text language sql as $$ select coalesce(close_line, '(open)') || coalesce(' | ' || close_detail, '') from public.admin_message_refs where id = p $$;
create function pg_temp.jobs() returns bigint language sql as $$ select count(*) from private.telegram_outbox where kind = 'close_posts' $$;
create function pg_temp.says(p_name text, p uuid, p_line text) returns text language plpgsql as $$
begin if pg_temp.line(p) is distinct from p_line then raise exception 'FAIL %: % instead of %', p_name, pg_temp.line(p), p_line; end if; return 'ok ' || p_name; end $$;

select pg_temp.ok('two runs: one job, one rule, one setting', (select count(*) from cron.job) = 1 and (select count(*) from public.team_post_rules where pattern like '^👉%') = 1);
select pg_temp.ok('an old card with its text counts, Discord does not', (select array_agg(asks order by channel desc) from public.admin_message_refs where kind = 'messenger') = '{t,f}'::boolean[]);

select pg_temp.ok('a read round 1 kept: only "your decision" asks, with who and its button', (select array_agg(asks || coalesce(user_id::text, '-') || (original_payload ? 'links') order by message_id) from public.admin_message_refs where kind = 'proof_read')
  = array['true00000000-0000-4000-8000-000000000001true', 'false-false']);

-- a. papers
insert into public.income_documents (id, user_id, file_hashes) select ('10000000-0000-4000-8000-00000000000' || n)::uuid, pg_temp.u(1), array['h' || n] from generate_series(1, 9) n;
select pg_temp.post('paper', '10000000-0000-4000-8000-000000000001', 1) as a1, pg_temp.post('paper', '10000000-0000-4000-8000-000000000002', 1) as a2, pg_temp.post('paper', '10000000-0000-4000-8000-000000000003', 1) as a3,
  pg_temp.post('paper', '10000000-0000-4000-8000-000000000004', 1, '{}', '10', false) as a4, pg_temp.post('paper', '10000000-0000-4000-8000-000000000005', 1) as a5 \gset
update public.income_documents set decision = 'approved', decided_by = 'auto (AI lend)' where id::text like '%1';
update public.income_documents set decision = 'declined', decided_by = '@georgemlerner', decision_reason = 'Too short' where id::text like '%2';
update public.income_documents set verdict = 'resend' where id::text like '%3' or id::text like '%4';
select pg_temp.says('a rule approves', :'a1', '✅ Approved by our rule · Ana Cruz'), pg_temp.says('a person declines', :'a2', '❌ Declined by George · Ana Cruz | Reason: Too short'),
  pg_temp.says('sent back', :'a3', '↩️ Sent back to them · Ana Cruz'), pg_temp.says('a card that was sent back stays', :'a4', '(open)');
select pg_temp.ok('one job each', pg_temp.jobs() = 3);
select pg_temp.ok('the job carries the row, not the words', (select body::jsonb = jsonb_build_object('refs', jsonb_build_array(:'a1')) from private.telegram_outbox order by id limit 1)
  and (select body->>'action' from net.sent order by id limit 1) = 'close_posts');
update public.income_documents set decision = 'approved', decided_by = 'Emma_Moodeng' where id::text like '%4';
select pg_temp.says('... until somebody says yes', :'a4', '✅ Approved by Emma · Ana Cruz');
update public.income_documents set decision = 'declined', decided_by = 'Emma_Moodeng' where id::text like '%1';
select pg_temp.says('changed later: the newest stands', :'a1', '❌ Declined by Emma · Ana Cruz');
update public.income_documents set decision = decision where id::text like '%1';
select pg_temp.ok('nothing changed = no job', pg_temp.jobs() = 5);
select pg_temp.post('paper', '10000000-0000-4000-8000-000000000005', 1, '{}', '11') as a6 \gset
select pg_temp.says('read again, a new card: the old one points to it', :'a5', '⬇️ See the newer post below · Ana Cruz'), pg_temp.says('the new one is open', :'a6', '(open)');
insert into public.income_documents (id, user_id, file_hashes) values ('10000000-0000-4000-8000-0000000000aa', pg_temp.u(1), '{h5,h9}');
select app_private.team_posts_sweep() is not null;
select pg_temp.says('the same file sent again', :'a6', '⬇️ They sent it again, see the newer post · Ana Cruz');

-- b. pre-screening
insert into public.pre_screenings (id, user_id, name, team_card) values
 ('20000000-0000-4000-8000-000000000001', pg_temp.u(2), 'Ben', null), ('20000000-0000-4000-8000-000000000002', null, 'Faye Tan', '{"chat": "-2", "msg": 77}'), ('20000000-0000-4000-8000-000000000003', pg_temp.u(2), 'Ben', null);
select pg_temp.post('prescreen_card', '20000000-0000-4000-8000-000000000001', 2) as b1, pg_temp.post('prescreen_card', '20000000-0000-4000-8000-000000000003', 2) as b3 \gset
update public.pre_screenings set team_decision = 'good', team_decided_by = 'George (through Claude)' where id::text like '2%1';
update public.pre_screenings set team_decision = 'not_fit', team_decided_by = 'auto: linked to a bad account', team_reason = 'Linked', team_decided_at = now() where id::text like '2%2';
select pg_temp.says('a yes for a call', :'b1', '✅ Yes for a call by George · Ben Reyes');
update public.pre_screenings set loan_no_call_at = now(), loan_no_call_by = '@someone' where id::text like '2%1';
select pg_temp.says('a yes for a loan', :'b1', '✅ Yes for a loan, no call by someone · Ben Reyes');
select pg_temp.ok('an old card: its place is kept, without text, with its links', (select close_line = '❌ Not a fit by our rule · Faye Tan' and original_text is null and message_id = '77'
  and original_payload->'links'->0->0->>'url' like '%screen=2%' and jsonb_array_length(original_payload->'links'->0) = 1 from public.admin_message_refs where ref_id like '2%2'));

-- c. links
insert into public.loans (id, borrower_user_id, on_hold_since) values ('30000000-0000-4000-8000-000000000001', pg_temp.u(3), now());
insert into public.proof_requests (id, user_id, status) select ('40000000-0000-4000-8000-00000000000' || n)::uuid, pg_temp.u(3), 'submitted' from generate_series(1, 5) n;
select pg_temp.post('proof_link', '40000000-0000-4000-8000-000000000001', 3) as c1, pg_temp.post('proof_read', '40000000-0000-4000-8000-000000000001:1', 3, '{"send": 1}') as c2,
  pg_temp.post('proof_read', '40000000-0000-4000-8000-000000000002:1', 3, '{"send": 1}', '10', false) as c3, pg_temp.post('proof_read', '40000000-0000-4000-8000-000000000003:1', 3, '{"send": 1}') as c4,
  pg_temp.post('proof_link', '40000000-0000-4000-8000-000000000004', 3) as c5, pg_temp.post('request_open', '30000000-0000-4000-8000-000000000001', 3, '{"link": "40000000-0000-4000-8000-000000000005"}') as c6,
  pg_temp.post('proof_link', '40000000-0000-4000-8000-000000000005', 3) as c7 \gset
select pg_temp.ok('the request it holds up is kept', (select original_payload->>'loan' like '3%1' from public.admin_message_refs where id = :'c1'));
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_by = 'georgemlerner-2371a4', reviewed_at = now() where id::text like '4%1' or id::text like '4%2';
select pg_temp.says('marked OK', :'c1', '✅ Marked OK by George · Carla Uy'), pg_temp.says('and its read', :'c2', '✅ Marked OK by George · Carla Uy'), pg_temp.says('a read that asks nobody stays as it is', :'c3', '(open)');
update public.proof_requests set submit_count = 2 where id::text like '4%3';
select pg_temp.says('a new send', :'c4', '⬇️ They sent more, see the newer post · Carla Uy');
update public.proof_requests set status = 'open', review = 'ask_again', reviewed_by = 'Papers ask again', reviewed_at = now() where id::text like '4%4';
select pg_temp.says('sent back by the app', :'c5', '↩️ Sent back to them by the app · Carla Uy');
update public.loans set on_hold_since = null where id::text like '3%1';
select pg_temp.says('the request went up', :'c6', '✅ The request went on the board · Carla Uy'), pg_temp.says('so does its link', :'c7', '✅ The request went on the board · Carla Uy');
insert into public.loans (id, borrower_user_id, on_hold_since) values ('30000000-0000-4000-8000-000000000002', pg_temp.u(4), now());
select pg_temp.post('request_open', '30000000-0000-4000-8000-000000000002', 4) as c8 \gset
delete from public.loans where id::text like '3%2';
select pg_temp.says('the request was removed', :'c8', '🗑 The request was removed · Dino Lim');
insert into public.proof_requests (id, user_id, status) values ('40000000-0000-4000-8000-000000000008', pg_temp.u(4), 'submitted');
select pg_temp.post('proof_link', '40000000-0000-4000-8000-000000000008', 4) as c9 \gset
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_by = 'Papers pass' where id::text like '4%8';
select pg_temp.says('closed by itself', :'c9', '✅ Closed by the app, the papers are fine · Dino Lim');

-- An answer to a question before the decision on the person: the yes is the news, not "looked at".
insert into public.proof_requests (id, user_id, status) values ('40000000-0000-4000-8000-000000000009', pg_temp.u(2), 'submitted');
insert into public.pre_screenings (id, user_id, name) values ('20000000-0000-4000-8000-000000000009', pg_temp.u(2), 'Ben');
select pg_temp.post('proof_link', '40000000-0000-4000-8000-000000000009', 2, '{"applicant": true, "send": 1}') as c10 \gset
update public.pre_screenings set team_decision = 'good', team_decided_by = 'Emma_Moodeng', team_decided_at = now() where id::text like '2%9';
update public.proof_requests set status = 'reviewed', reviewed_by = 'Emma_Moodeng' where id::text like '4%9';
select pg_temp.says('an applicant gets a yes', :'c10', '✅ Yes for a call by Emma · Ben Reyes');

-- d. a loan request waits
insert into public.telegram_bot_settings values ('requests_waiting', 'on');
insert into public.loans (id, borrower_user_id, on_hold_since) values ('30000000-0000-4000-8000-000000000005', pg_temp.u(5), now());
insert into public.waiting values ('30000000-0000-4000-8000-000000000005', pg_temp.u(5), 'Ella Go', now() - interval '1 hour', 'x');
select app_private.tell_requests_waiting()->>'told';
select pg_temp.ok('the reminder carries what it is about', (select body->'about' = '{"kind": "requests_wait", "ref": "all", "loans": ["30000000-0000-4000-8000-000000000005"], "user": "00000000-0000-4000-8000-000000000005"}'
  and body->>'action' = 'team_post' from net.sent order by id desc limit 1));
select pg_temp.post('requests_wait', 'all', 5, '{"loans": ["30000000-0000-4000-8000-000000000005"]}', '20') as d1 \gset
select app_private.tell_requests_waiting() is not null;
select pg_temp.says('still waits = still open', :'d1', '(open)');
select pg_temp.post('requests_wait', 'all', 5, '{"loans": ["30000000-0000-4000-8000-000000000005"]}', '21', true, '0') as d2 \gset
select pg_temp.says('asked again: one open reminder', :'d1', '⬇️ See the newer post below · Ella Go');
update public.loans set on_hold_since = null where id::text like '3%5'; delete from public.waiting;
select app_private.tell_requests_waiting() is not null;
select pg_temp.says('nothing waits any more', :'d2', '✅ The request went on the board · Ella Go');
select pg_temp.post('requests_wait', 'all', null, '{"loans": ["30000000-0000-4000-8000-000000000005", "30000000-0000-4000-8000-000000000001"]}', '22') as d3 \gset
select app_private.tell_requests_waiting() is not null;
select pg_temp.says('two of them: no name', :'d3', '✅ All of these are decided');

-- e. more days, calls
update public.loans set loan_status = 'Lent', lender_user_id = pg_temp.u(4), due_date = now() - interval '1 hour', repayment_status = 'Unpaid' where id::text like '3%5';
select private.emit_time_based_state_events() = 1, private.emit_time_based_state_events() = 0;
update public.loans set due_date = now() + interval '5 days' where id::text like '3%5';
select pg_temp.ok('more days after overdue = a state of its own, for the stamp', (select to_state = 'extended' and meta->>'lender' = '@user4' from public.state_events order by id desc limit 1));
update public.loans set due_date = now() + interval '6 days' where id::text like '3%5';
select pg_temp.ok('more days before it is late: nothing', (select count(*) from public.state_events where to_state = 'extended') = 1);
update public.loans set due_date = now() - interval '1 hour' where id::text like '3%5';
select pg_temp.ok('late again: said again, once', private.emit_time_based_state_events() = 1 and private.emit_time_based_state_events() = 0);
\set t1 '2027-01-05 08:00:00+00'
update public.users set video_call_starts_at = now() + interval '10 minutes' where id = pg_temp.u(1);
update public.users set video_call_starts_at = now() + interval '10 minutes' where id = pg_temp.u(2);
update public.users set video_call_starts_at = now() + interval '10 minutes' where id = pg_temp.u(3);
update public.users set video_call_starts_at = now() - interval '3 hours' where id = pg_temp.u(4);
select pg_temp.post('call_soon', u.id::text, right(u.id::text, 1)::int, jsonb_build_object('starts', u.video_call_starts_at)) from public.users u where u.video_call_starts_at is not null;
update public.users set video_call_starts_at = null where id = pg_temp.u(1);
update public.users set video_call_starts_at = :'t1' where id = pg_temp.u(2);
update public.users set video_call_outcome = 'attended' where id = pg_temp.u(3);
select app_private.team_posts_sweep() is not null;
select pg_temp.ok('calls: cancelled, moved, marked, over', (select array_agg(close_line order by ref_id) from public.admin_message_refs where kind = 'call_soon')
  = array['🗑 The call was cancelled · Ana Cruz', '📅 The call moved to Tue 5 Jan, 15:00 Bangkok · Ben Reyes', '✅ They came to the call · Carla Uy', '⌛ The call time is over · Dino Lim']);

-- g. help
insert into public.messenger_contacts values ('m5', pg_temp.u(5), now() - interval '1 day');
select pg_temp.post('help', pg_temp.u(5)::text, 5) as g1, pg_temp.post('cashout_help', pg_temp.u(5)::text, 5) as g2 \gset
select pg_temp.says('an answer from before does not count', :'g1', '(open)');
update public.messenger_contacts set team_typed_at = now();
select pg_temp.says('a person of the team wrote', :'g1', '✅ Answered in the Page inbox · Ella Go'), pg_temp.says('also for a cash-out', :'g2', '✅ Answered in the Page inbox · Ella Go');

-- h. the rest
select pg_temp.post('id_declined', pg_temp.u(5)::text, 5) as h1, pg_temp.post('person_decide', pg_temp.u(5)::text, 5) as h2, pg_temp.post('money', 'x:0xAB', 5, '{"waits": "booked", "tx": "0xAB"}') as h3,
  pg_temp.post('money', 'x:limit', 5, '{"waits": "limit"}') as h4, pg_temp.post('file_find', 'etag', 5) as h5, pg_temp.post('money', '30000000-0000-4000-8000-000000000005:due', 5, '{"waits": "due"}') as h6,
  pg_temp.post('security', 'vault: x', null) as h7 \gset
insert into public.used_payment_hashes values ('0xab', null);
update public.users set cs = 20, is_didit = 'ACTIVE' where id = pg_temp.u(5);
insert into public.loan_extensions (loan_id) values ('30000000-0000-4000-8000-000000000005');
select pg_temp.says('ID check', :'h1', '✅ ID check approved later · Ella Go'), pg_temp.says('payment booked', :'h3', '✅ The payment is booked · Ella Go'),
  pg_temp.says('limit', :'h4', '✅ The limit is $20 now · Ella Go'), pg_temp.says('due date', :'h6', '✅ The due date was moved · Ella Go'), pg_temp.says('not decided', :'h2', '(open)');
insert into public.state_events (kind, ref_id, user_id, to_state, actor) values ('loan_access', pg_temp.u(5)::text, pg_temp.u(5), 'rejected', '@georgemlerner');
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(5);
select pg_temp.says('a no for the person', :'h2', '❌ Turned down by George · Ella Go'), pg_temp.says('ends the file too', :'h5', '❌ Turned down by George · Ella Go');

-- f. and the 7 days
insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, created_at) values
 ('loan_access', pg_temp.u(5)::text, 'telegram', '-1', '90', 'rejected for now', now() - interval '9 days'), ('voucher', 'v1', 'telegram', '-1', '91', 'x', now() - interval '90 days'),
 ('messenger', pg_temp.u(2)::text, 'telegram', '-1', '92', 'x', now() - interval '6 days');
select app_private.team_posts_sweep() is not null;
select pg_temp.ok('7 days, 6 days, its own stamp, money owed, security of today', (select array_agg(coalesce(close_line, '-') order by message_id::int) from public.admin_message_refs where message_id in ('1', '90', '91', '92') or id = :'h7')
  = array['⌛ Open for 7 days, see Admin → Stuck people · Ana Cruz', '-', 'stamped', '-', '-']);
update public.telegram_bot_settings set value = '{"on": true, "days": 2, "per_run": 1}' where key = 'team_posts_close';
select pg_temp.ok('the days are a setting, a few at a time', app_private.team_posts_sweep() = '{"closed": 0, "too_old": 1}');

-- what is open
select pg_temp.ok('the open ones', (select count(*) filter (where kind = 'security' and person is null) = 1 and count(*) = (select count(*) from public.admin_message_refs where asks and close_line is null) from app_private.team_posts_open()));

-- no new first line may ask for someone, and a decision never fails because of a post
select pg_temp.ok('no closed line matches a NEEDS YOU rule', not exists (select 1 from public.admin_message_refs a join public.team_post_rules t on a.close_line ~* t.pattern where a.close_line is not null));
select pg_temp.post('paper', '10000000-0000-4000-8000-000000000007', 1) as z \gset
update public.telegram_bot_settings set value = '{"on": false}' where key = 'team_posts_close';
update public.income_documents set decision = 'approved' where id::text like '1%7';
select pg_temp.says('switched off', :'z', '(open)');
update public.telegram_bot_settings set value = '{"on": true}' where key = 'team_posts_close';
alter table private.telegram_outbox rename to gone;
set client_min_messages = error;
update public.income_documents set decision = 'declined' where id::text like '1%7';
select pg_temp.ok('the outbox is broken: the decision is saved', (select decision = 'declined' from public.income_documents where id::text like '1%7')), pg_temp.says('and the sweep tries again', :'z', '(open)');
alter table private.gone rename to telegram_outbox;
select app_private.team_posts_sweep() is not null;
select pg_temp.says('done by the sweep', :'z', '❌ Declined · Ana Cruz');
select pg_temp.ok('anon may not read them', not has_function_privilege('anon', 'app_private.team_posts_open()', 'execute') and has_function_privilege('service_role', 'app_private.team_posts_open()', 'execute'));
