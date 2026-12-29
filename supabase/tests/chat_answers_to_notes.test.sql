-- Stand-ins first (psql -f this file), then 20261226010000_chat_answers_to_notes.sql twice, then this file again with
-- -v run_tests=1.
\set ON_ERROR_STOP on
\if :{?run_tests}
begin;
create temp table results (name text, ok boolean);
insert into public.users (id, username) select ('00000000-0000-0000-0000-00000000000' || n)::uuid, 'u' || n from generate_series(1, 6) n;
update public.users set is_test = true where username = 'u3';
insert into public.messenger_contacts values
  ('c1', '00000000-0000-0000-0000-000000000001', now() - interval '10 minutes'),
  ('c2', '00000000-0000-0000-0000-000000000002', now() - interval '1 minute'),
  ('c3', '00000000-0000-0000-0000-000000000003', now() - interval '10 minutes'),
  ('c4', null, now() - interval '10 minutes'),
  ('c5', '00000000-0000-0000-0000-000000000005', now() - interval '3 days');

-- the switch
insert into results select 'no row = off', not exists (select 1 from public.chat_answers_due());
insert into public.telegram_bot_settings values ('chat_answers_since', '"off"');
insert into results select 'not a time = off', not exists (select 1 from public.chat_answers_due());
update public.telegram_bot_settings set value = (now() - interval '1 day')::text where key = 'chat_answers_since';
insert into results select 'only who wrote since, is quiet, has an account and is no test', (select array_agg(contact_id) from public.chat_answers_due()) = '{c1}';
insert into results select 'reads from the switch on', (select read_to from public.chat_answers_due()) = now() - interval '1 day';

-- saving
insert into results select 'two new lines', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now() - interval '10 minutes', '[{"key":"k1","text":" one "},{"key":"k2","text":"two"}]') = 2;
insert into results select 'one note, in order, nobody named', count(*) = 1 and min(lines::text) = '[{"key": "k1", "text": "one"}, {"key": "k2", "text": "two"}]' and min(made_by::text) is null from public.team_notes where source = 'chat';
insert into results select 'read = not due again', not exists (select 1 from public.chat_answers_due());
insert into results select 'the same line is never saved twice', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now(), '[{"key":"k2","text":"two"},{"key":"k3","text":"three"},{"key":"","text":"x"},{"key":"k9","text":" "}]') = 1;
insert into results select 'same day = same note', count(*) = 1 and min(jsonb_array_length(lines)) = 3 from public.team_notes where source = 'chat';
update public.team_notes set done_at = now() where source = 'chat';
insert into results select 'sorted: old lines stay away', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now(), '[{"key":"k1","text":"one"}]') = 0;
insert into results select 'sorted: a new answer is a new note', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now(), '[{"key":"k4","text":"four"}]') = 1;
insert into results select 'and only that one is open', count(*) = 1 from public.team_notes where source = 'chat' and done_at is null;
update public.team_notes set created_at = now() - interval '25 hours' where source = 'chat';
insert into results select 'the next day = a new note', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now(), '[{"key":"k5","text":"five"}]') = 1;
insert into results select 'next to the old one', count(*) = 2 from public.team_notes where source = 'chat' and done_at is null;
insert into results select 'nothing answered is fine', public.chat_answers_save('c2', '00000000-0000-0000-0000-000000000002', now(), '[]') = 0 and public.chat_answers_save('c2', '00000000-0000-0000-0000-000000000002', now(), null) = 0;
insert into results select 'chat moved to another account = not saved', public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000002', now(), '[{"key":"k6","text":"six"}]') = 0;
insert into results select 'reading never goes back', (select read_to from public.chat_answer_reads where contact_id = 'c1') = now()
  from (select public.chat_answers_save('c1', '00000000-0000-0000-0000-000000000001', now() - interval '5 days', '[]')) x;

-- failing
update public.messenger_contacts set last_seen_at = now() - interval '5 minutes' where contact_id = 'c5';
insert into results select 'first try counts', public.chat_answers_failed('c5', now() - interval '1 day', now() - interval '5 minutes') = 1;
insert into results select 'then it waits', not exists (select 1 from public.chat_answers_due() where contact_id = 'c5');
update public.chat_answer_reads set retry_at = now() - interval '1 minute' where contact_id = 'c5';
insert into results select 'and is due again from the same place', (select read_to from public.chat_answers_due() where contact_id = 'c5') = now() - interval '1 day';
do $$ begin for i in 1..5 loop perform public.chat_answers_failed('c5', now() - interval '1 day', now() - interval '5 minutes'); end loop; end $$;
insert into results select 'six times = left alone', read_to = now() - interval '5 minutes' and tries = 0 and retry_at is null from public.chat_answer_reads where contact_id = 'c5';

-- who may
insert into results select 'nobody signed in can use any of it', not has_function_privilege('authenticated', 'public.chat_answers_due(integer)', 'execute')
  and not has_function_privilege('anon', 'public.chat_answers_save(text, uuid, timestamptz, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.chat_answers_failed(text, timestamptz, timestamptz)', 'execute')
  and not has_table_privilege('authenticated', 'public.chat_answer_reads', 'select');
insert into results select 'the server can', has_function_privilege('service_role', 'public.chat_answers_save(text, uuid, timestamptz, jsonb)', 'execute');
select name from results where ok is not true;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; create role authenticated; create role service_role; end if;
end $$;
create schema app_private;
create table public.users (id uuid primary key, username text, is_test boolean);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.messenger_contacts (contact_id text primary key, user_id uuid, last_seen_at timestamptz);
create table public.team_notes (id uuid primary key default gen_random_uuid(), user_id uuid not null, source text not null,
  lines jsonb not null, reason text, made_by uuid, created_at timestamptz not null default now(), done_at timestamptz, done_by uuid, remind_on date,
  constraint team_notes_source_check check (source in ('approved', 'person', 'old_loan')));
\endif
