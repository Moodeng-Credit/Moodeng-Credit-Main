-- Tests of 20270101210000_one_post_per_event.sql on an empty local database: bash supabase/tests/one_post_per_event.sh
-- Stand-ins for what it uses. Made-up people only.
\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema if not exists app_private;
create schema if not exists private;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.call_queue_nudges (day date primary key, rows integer, created_at timestamptz default now());
create table public.queue (night boolean);
create table public.posts (id serial, body text);
create function app_private.call_queue_on() returns boolean language sql as 'select true';
create function private.call_queue_rows() returns table (night boolean) language sql as 'select night from public.queue';
create function private.call_queue_post(p_text text) returns boolean language sql as 'insert into public.posts (body) values (p_text) returning true';
create table public.team_post_rules (
  id bigint generated always as identity primary key, position integer, pattern text, level text, label text, chat_key text,
  urgent boolean, active boolean, note text, created_at timestamptz default now());
-- The live rows the new lines could have met first.
insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active) values
  (10, '^🚨 ', 'normal', 'alarms', null, true, true),
  (60, '^✅ Facebook connected — ', 'fyi', 'Facebook connections', null, false, true),
  (65, '^📄 Proof of income from (?!.*, read now \(our first read did not work\)$)', 'fyi', 'papers received', null, false, true),
  (66, '^✅ .+''s info is OK', 'fyi', 'papers marked OK', null, false, true);

\ir ../migrations/20270101210000_one_post_per_event.sql
\ir ../migrations/20270101210000_one_post_per_event.sql

create function pg_temp.ok(p_name text, p_ok boolean) returns text language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_name; end if;
  return 'ok ' || p_name;
end $$;
create function pg_temp.level(p_line text, p_chat text default null) returns text language sql as $$
  select coalesce((select r.level || case when r.urgent then '!' else '' end from public.team_post_rules r
    where r.active and (r.chat_key is null or r.chat_key = p_chat) and p_line ~* r.pattern order by r.position, r.id limit 1), 'normal') $$;
-- 3 PM and 4 PM in Manila
create function pg_temp.at(p_h int) returns timestamptz language sql as $$ select ('2027-01-04 ' || p_h || ':00')::timestamp at time zone 'Asia/Manila' $$;
-- "what it answered / how many posts there are now"
create function pg_temp.nudge(p_h int) returns text language plpgsql as $$
declare r int;
begin
  r := public.call_queue_nudge(pg_temp.at(p_h));
  return coalesce(r::text, 'null') || '/' || (select count(*) from public.posts);
end $$;
create function pg_temp.fresh() returns void language sql as $$ truncate public.posts, public.call_queue_nudges $$;

select pg_temp.ok('run twice: each rule once', (select count(*) from public.team_post_rules) = 8);

insert into public.queue values (false), (false), (true);
-- No number known: as before.
select pg_temp.ok('no morning number: the line comes', pg_temp.nudge(15) = '2/1');
select pg_temp.ok('its words', (select body from public.posts) like '📞 2 calls not made today: %');
select pg_temp.fresh();
insert into public.telegram_bot_settings values ('call_queue_morning', '{"day": "2027-01-04", "n": 3}');
select pg_temp.ok('the same number as this morning (night people counted): nothing', pg_temp.nudge(15) = '2/0');
select pg_temp.ok('and not an hour later either', pg_temp.nudge(16) = 'null/0');
select pg_temp.fresh();
insert into public.queue values (false);
select pg_temp.ok('another number: the line comes', pg_temp.nudge(15) = '3/1');
select pg_temp.fresh();
update public.telegram_bot_settings set value = '{"day": "2027-01-03", "n": 4}';
select pg_temp.ok('yesterday''s number says nothing about today', pg_temp.nudge(15) = '3/1');
select pg_temp.fresh();
update public.telegram_bot_settings set value = 'not json';
select pg_temp.ok('unreadable: the line comes', pg_temp.nudge(15) = '3/1');
select pg_temp.ok('only the server runs it', not has_function_privilege('authenticated', 'public.call_queue_nudge(timestamptz, boolean)', 'execute') and has_function_privilege('service_role', 'public.call_queue_nudge(timestamptz, boolean)', 'execute'));

select pg_temp.ok('loudness: ' || line, pg_temp.level(line, chat) = want) from (values
  ('🛑 Payment to check · $23.00 · @maria · T-12', null, 'act!'),
  ('🛑 Limit did not grow · @maria · T-12', null, 'act!'),
  ('✅ Maria Santos repaid $23.00 · 4 loans left, $90', 'loans_due_chat_id', 'log'),
  ('✅ Maria Santos repaid · 1 loan left, $9', 'loans_due_chat_id', 'log'),
  ('✅ Maria Santos repaid $23.00 · no loans left on the list 🎉', 'loans_due_chat_id', 'log'),
  ('✅ Loan repaid', null, 'normal'),
  ('✅ Maria Santos repaid $23.00 · 4 loans left, $90', null, 'normal'),
  ('✅ APPROVED BY ITSELF · Maria Santos · nothing to do', null, 'fyi'),
  ('🚫 TURNED DOWN BY ITSELF · Maria Santos · nothing to do', null, 'fyi'),
  ('↩️ SENT BACK TO THEM · Maria Santos', null, 'fyi'),
  ('👉 YOUR DECISION · Maria Santos · betting was found', null, 'normal'),
  ('👀 FOR YOUR EYES · Maria Santos', null, 'normal'),
  ('📄 Paper read: 👉 YOUR DECISION · Maria Santos', null, 'fyi'),
  ('📄 Proof of income from Maria Santos', null, 'fyi')
) as t(line, chat, want);
