-- Behaviour test for 20261225000000_interview_explain.sql, on a throwaway database: run supabase/tests/interview_explain.sh.
-- Everyone here is made up (numbered).
\set ON_ERROR_STOP 1
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
create or replace function pg_temp.cfg(p jsonb) returns void language sql as $$
  update public.telegram_bot_settings set value = ((value::jsonb - 'interview_engine') || p)::text where key = 'prescreen_config' $$;
create or replace function pg_temp.engine(n int) returns text language sql as $$ select engine::text from public.intake_interviews where pre_screening_id = pg_temp.u(n) $$;
create or replace function pg_temp.add(n int, c text) returns void language sql as $$
  insert into public.pre_screenings (id, user_id, token, intake_flow) values (pg_temp.u(n), pg_temp.u(n - 100), repeat(c, 32), true) $$;
insert into public.users (id) select pg_temp.u(n) from generate_series(1, 9) n on conflict do nothing;

-- Switch missing: exactly as before.
select pg_temp.cfg('{"interview": true}');
select pg_temp.ck('no key: engine 1', app_private.interview_engine()::text, '1');
select pg_temp.add(101, 'a');
select pg_temp.ck('no stamp on the row', (select (intake_reads -> 'rules' -> 'explain')::text from public.pre_screenings where id = pg_temp.u(101)), null);
select pg_temp.ck('a new page starts engine 1', public.pre_screening_interview_start(repeat('a', 32), 3)::text, '{"on": true, "asked": {}, "steps": [], "engine": 1}');
select pg_temp.ck('an older page (no engine) still gets on + steps', (public.pre_screening_interview_start(repeat('a', 32)) @> '{"on": true, "steps": []}')::text, 'true');

-- Odd values never break it.
select pg_temp.cfg('{"interview_engine": "nonsense"}');
select pg_temp.ck('nonsense: 1', app_private.interview_engine()::text, '1');
select pg_temp.cfg('{"interview_engine": 9}');
select pg_temp.ck('9: 1', app_private.interview_engine()::text, '1');

-- Switched on.
select pg_temp.cfg('{"interview_engine": 2}');
select pg_temp.add(102, 'b'), pg_temp.add(103, 'c'), pg_temp.add(104, 'd');
select pg_temp.ck('the row is stamped for the card', (select (intake_reads -> 'rules' -> 'explain')::text from public.pre_screenings where id = pg_temp.u(102)), 'true');
select pg_temp.ck('new page: engine 2', public.pre_screening_interview_start(repeat('b', 32), 3) ->> 'engine', '2');
select pg_temp.ck('older page: engine 1', public.pre_screening_interview_start(repeat('c', 32)) ->> 'engine', '1');
select pg_temp.ck('and it stays 1 after a reload with a newer page', public.pre_screening_interview_start(repeat('c', 32), 3) ->> 'engine', '1');
select pg_temp.ck('one that began before the switch keeps its engine', public.pre_screening_interview_start(repeat('a', 32), 3) ->> 'engine', '1');
select pg_temp.ck('Messenger starts one with the engine of the day', public.interview_messenger_set(pg_temp.u(104), '{"asked_at": "x"}')::text || pg_temp.engine(104), 'true2');
select pg_temp.ck('nothing answered yet + an older page: lowered', public.pre_screening_interview_start(repeat('d', 32)) ->> 'engine', '1');
select pg_temp.cfg('{"interview_engine": 1}');
select pg_temp.ck('switched off: a running one keeps its rules', public.pre_screening_interview_start(repeat('b', 32), 3) ->> 'engine', '2');

-- More questions fit; the help numbers and the hard cap stay.
select pg_temp.ck('question 40', public.pre_screening_interview_save(repeat('b', 32), 40, 'follow:said_vs_shown:t2', 'follow', null, 2, 'every 5 and 20') ->> 'status', 'saved');
do $$ begin
  perform public.pre_screening_interview_save(repeat('b', 32), 41, 'follow:open', 'follow', null, 1, 'x');
  raise exception 'question 41 got in';
exception when others then if sqlerrm <> 'bad_seq' then raise; end if; raise notice 'ok question 41 refused'; end $$;

-- An explanation is kept once, and locks the answer.
select pg_temp.ck('first read kept', public.interview_explain_save(pg_temp.u(102), 'app', 40, '{"reason": "paydays"}', '{"q": "Which days?", "a": "every 5 and 20", "note": "for the team"}')::text, '{"reason": "paydays"}');
select pg_temp.ck('a second read gets the first one back', public.interview_explain_save(pg_temp.u(102), 'app', 40, '{"reason": "cash"}', '{"q": "other"}')::text, '{"reason": "paydays"}');
select pg_temp.ck('the phone gets no note', (select pub::text from public.intake_interview_steps where pre_screening_id = pg_temp.u(102) and seq = 40), '{"explain": {"reason": "paydays"}}');
select pg_temp.ck('the server keeps the first note', (select server ->> 'note' from public.intake_interview_steps where pre_screening_id = pg_temp.u(102) and seq = 40), 'for the team');
select pg_temp.ck('the answer is locked', public.pre_screening_interview_save(repeat('b', 32), 40, 'follow:said_vs_shown:t2', 'follow', null, 2, 'changed') ->> 'status', 'locked');
select pg_temp.ck('no such step: nothing', public.interview_explain_save(pg_temp.u(102), 'app', 7, '{"reason": "cash"}')::text, null);

-- The words our AI wrote: kept once, and the note never leaves with them.
select pg_temp.ck('words kept', public.interview_asked_set(pg_temp.u(102), 'follow:open:1', '{"text": "Hi?", "note": "why"}')::text, '{"note": "why", "text": "Hi?"}');
select pg_temp.ck('the first words stay', public.interview_asked_set(pg_temp.u(102), 'follow:open:1', '{"text": "Other?"}') ->> 'text', 'Hi?');
select pg_temp.ck('the phone gets the words without the note', (public.pre_screening_interview_start(repeat('b', 32), 3) -> 'asked')::text, '{"follow:open:1": {"text": "Hi?"}}');

-- Limit on our AI's looks.
select pg_temp.ck('14 looks, not 15', (select count(*) filter (where public.interview_ai_take(pg_temp.u(102), 'explain'))::text from generate_series(1, 16)), '14');
select pg_temp.ck('the other limits are their own', public.interview_ai_take(pg_temp.u(102), 'classify')::text, 'true');

-- The card's answer.
select pg_temp.ck('"not right" is a valid answer', app_private.intake_value_ok('mismatch', '{"v": "not_right"}', repeat('b', 32))::text, 'true');
select pg_temp.ck('the others still are', app_private.intake_value_ok('mismatch', '{"v": "proof_right"}', repeat('b', 32))::text, 'true');
select pg_temp.ck('a made-up one is not', app_private.intake_value_ok('mismatch', '{"v": "whatever"}', repeat('b', 32))::text, 'false');

-- The team sees the question as we asked it, with the answer.
select set_config('test.admin', 'on', false);
select pg_temp.ck('team: question, answer, note', (select concat_ws('|', c ->> 'qid', c ->> 'ask', c ->> 'answer', c ->> 'note') from jsonb_array_elements(public.admin_interview_videos(pg_temp.u(2))) c), 'follow:said_vs_shown:t2|Which days?|every 5 and 20|for the team');

-- Who may call what.
select pg_temp.ck('signed out may start', has_function_privilege('anon', 'public.pre_screening_interview_start(text, integer)', 'execute')::text, 'true');
select pg_temp.ck('nobody outside may save a read', (has_function_privilege('anon', 'public.interview_explain_save(uuid, text, integer, jsonb, jsonb)', 'execute')
  or has_function_privilege('authenticated', 'public.interview_explain_save(uuid, text, integer, jsonb, jsonb)', 'execute')
  or has_function_privilege('authenticated', 'public.interview_asked_set(uuid, text, jsonb)', 'execute')
  or has_function_privilege('anon', 'public.interview_ai_take(uuid, text)', 'execute'))::text, 'false');
select pg_temp.ck('one start function, not two', (select count(*)::text from pg_proc where proname = 'pre_screening_interview_start'), '1');
rollback;
\echo 'all passed'
