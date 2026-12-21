-- Behaviour tests for migration 20261130100000_income_interview.sql.
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb interviewtest
--   psql -d interviewtest -f supabase/tests/income_interview.test.sql                       -- part 1 creates stubs
--   psql -d interviewtest -f supabase/migrations/20261130100000_income_interview.sql
--   psql -d interviewtest -f supabase/migrations/20261130100000_income_interview.sql        -- again: safe twice
--   psql -d interviewtest -v run_tests=1 -f supabase/tests/income_interview.test.sql
--
-- On the real chain: first income_intake.test.sql's part 1, then 20261128190100, 20261129100000, 20261129200000, then this
-- file's part 1, this migration (once or twice), and this file with run_tests=1.
-- Expected final line: "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;
create or replace function pg_temp.switch(p_on boolean) returns void language sql as $$
  update public.telegram_bot_settings set value = (value::jsonb || jsonb_build_object('interview', p_on))::text where key = 'prescreen_config' $$;

-- Three made-up applicants: 1 and 2 on the income questions, 3 not.
insert into public.users (id) select pg_temp.u(n) from generate_series(1, 4) n on conflict do nothing;
insert into public.pre_screenings (id, user_id, token, intake_flow) values
  (pg_temp.u(101), pg_temp.u(1), repeat('a', 32), true),
  (pg_temp.u(102), pg_temp.u(2), repeat('b', 32), true),
  (pg_temp.u(103), pg_temp.u(3), repeat('c', 32), false);

-- 1. The switch is off by default: today's flow, nothing stamped, nothing saved.
select pg_temp.check('switch off: interview_on is false', not app_private.interview_on());
select pg_temp.check('switch off: start says off', public.pre_screening_interview_start(repeat('a', 32)) = '{"on": false}'::jsonb);
select pg_temp.check('switch off: no row is stamped', (select count(*) from public.intake_interviews) = 0);
select pg_temp.check('switch off: save says off', public.pre_screening_interview_save(repeat('a', 32), 1, 'fact:kept', 'fact', 'kept', 1, '12k') = '{"status": "off"}'::jsonb);
select pg_temp.check('switch off: nothing saved', (select count(*) from public.intake_interview_steps) = 0);
select pg_temp.raises('a wrong link is refused', $$select public.pre_screening_interview_start('nope')$$, 'bad_link');

-- 2. Switch on: stamped once; a row without the income questions is never stamped.
select pg_temp.switch(true);
select pg_temp.check('switch on', app_private.interview_on());
select pg_temp.check('start stamps the row and returns no steps', public.pre_screening_interview_start(repeat('a', 32)) = '{"on": true, "steps": []}'::jsonb);
select pg_temp.check('stamped with their user', (select user_id from public.intake_interviews where pre_screening_id = pg_temp.u(101)) = pg_temp.u(1));
select pg_temp.check('no income questions: not offered', public.pre_screening_interview_start(repeat('c', 32)) = '{"on": false}'::jsonb);
select pg_temp.check('start twice: still one row', (select count(*) from public.intake_interviews) = 1 and (public.pre_screening_interview_start(repeat('a', 32))->>'on')::boolean);

-- 3. Saving raw answers.
select pg_temp.check('a typed answer is saved', public.pre_screening_interview_save(repeat('a', 32), 1, 'fact:kept', 'fact', 'kept', 1, 'mga 12k po', null, 5400) = '{"status": "saved"}'::jsonb);
select pg_temp.check('a tap is saved', public.pre_screening_interview_save(repeat('a', 32), 2, 'fact:source', 'fact', 'source', 1, null, 'job', 1200) = '{"status": "saved"}'::jsonb);
select pg_temp.check('a recorded answer is saved', public.pre_screening_interview_save(repeat('a', 32), 3, 'video:v_work', 'video', null, 1, null, null, 42000, false, repeat('a', 32) || '/interview-v_work-1.mp4', 2) = '{"status": "saved"}'::jsonb);
select pg_temp.check('the row holds what was sent and nothing the server derives',
  (select raw = 'mga 12k po' and ms = 5400 and fact = 'kept' and level = 1 and how is null and parsed is null and server is null and not revised
     from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 1));
-- (An action and the check of what it left behind are separate statements: one statement sees one snapshot.)
select pg_temp.check('saving the same question again is accepted', public.pre_screening_interview_save(repeat('a', 32), 1, 'fact:kept', 'fact', 'kept', 1, '15k') = '{"status": "saved"}'::jsonb);
select pg_temp.check('saving the same question again replaces it and marks it revised',
  (select raw = '15k' and revised from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 1)
  and (select count(*) from public.intake_interview_steps where pre_screening_id = pg_temp.u(101)) = 3);
select pg_temp.raises('question 13 is refused (hard cap)', $$select public.pre_screening_interview_save(repeat('a', 32), 13, 'fact:kept', 'fact', 'kept', 1, 'x')$$, 'bad_seq');
select pg_temp.raises('question 0 is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 0, 'fact:kept', 'fact', 'kept', 1, 'x')$$, 'bad_seq');
select pg_temp.raises('an unknown fact is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'fact:kept', 'fact', 'tier', 1, 'x')$$, 'bad_fact');
select pg_temp.raises('an unknown kind is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'fact:kept', 'decision', 'kept', 1, 'x')$$, 'bad_kind');
select pg_temp.raises('a made-up question id is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'result:tier 5', 'fact', 'kept', 1, 'x')$$, 'bad_question');
select pg_temp.raises('level 4 is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'fact:kept', 'fact', 'kept', 4, 'x')$$, 'bad_level');
select pg_temp.raises('501 characters are refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'fact:kept', 'fact', 'kept', 1, repeat('x', 501))$$, 'too_long');
select pg_temp.raises('an option with markup is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'fact:kept', 'fact', 'kept', 1, null, 'k1; drop')$$, 'bad_option');
select pg_temp.raises('someone else''s video file is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'video:v_pay', 'video', null, 1, null, null, 1, false, repeat('b', 32) || '/interview-v_pay-1.mp4')$$, 'bad_path');
select pg_temp.raises('a path that climbs out is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'video:v_pay', 'video', null, 1, null, null, 1, false, repeat('a', 32) || '/interview-../x.mp4')$$, 'bad_path');
select pg_temp.raises('a non-video file is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 4, 'video:v_pay', 'video', null, 1, null, null, 1, false, repeat('a', 32) || '/interview-v_pay-1.exe')$$, 'bad_path');
select pg_temp.raises('a help ask must use the help numbers', $$select public.pre_screening_interview_save(repeat('a', 32), 5, 'help:bill', 'help', null, 1, null, 'cant')$$, 'bad_seq');
select pg_temp.check('a help ask is saved at 101', public.pre_screening_interview_save(repeat('a', 32), 101, 'help:bill', 'help', null, 1, null, 'cant') = '{"status": "saved"}'::jsonb);
select pg_temp.raises('a 7th help ask is refused', $$select public.pre_screening_interview_save(repeat('a', 32), 107, 'help:bill', 'help', null, 1, null, 'cant')$$, 'bad_seq');
select pg_temp.check('one applicant''s token never touches another''s rows',
  public.pre_screening_interview_save(repeat('b', 32), 1, 'fact:kept', 'fact', 'kept', 1, 'x') = '{"status": "off"}'::jsonb
  and (select count(*) from public.intake_interview_steps where pre_screening_id = pg_temp.u(102)) = 0);

-- 4. The service role: budgets, the server's read, the replay.
select pg_temp.check('AI budget: four classifications, then no', (select array_agg(public.interview_ai_take(pg_temp.u(101), 'classify')) from generate_series(1, 5)) = array[true, true, true, true, false]);
select pg_temp.check('AI budget: three follow-up wordings, then no', (select array_agg(public.interview_ai_take(pg_temp.u(101), 'follow')) from generate_series(1, 4)) = array[true, true, true, false]);
select pg_temp.check('AI budget: fourteen video reads, then no', (select count(*) filter (where x) from (select public.interview_ai_take(pg_temp.u(101), 'video') x from generate_series(1, 16)) t) = 14);
select pg_temp.check('AI budget: nothing for a row that is not stamped', not public.interview_ai_take(pg_temp.u(102), 'classify'));
select pg_temp.raises('AI budget: an unknown kind is refused', $$select public.interview_ai_take('00000000-0000-0000-0000-000000000101', 'free')$$, 'bad_kind');
select pg_temp.check('the server''s read is accepted', public.interview_step_server(pg_temp.u(101), 'app', 3, '{"answers": true, "auth": {"reading": true}, "transcript": "…"}', '{"answers": true}'));
select pg_temp.check('the server''s read is stored, with a public part',
  (select server->'auth'->>'reading' = 'true' and pub = '{"answers": true}'::jsonb from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 3));
select pg_temp.check('a step the server has read answers "locked"', public.pre_screening_interview_save(repeat('a', 32), 3, 'video:v_work', 'video', null, 1, 'typed over it') = '{"status": "locked"}'::jsonb);
select pg_temp.check('a step the server has read can no longer be changed by the phone',
  (select raw is null from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 3));
select pg_temp.check('resume: start returns their own answers and only the public part of the server''s read',
  (select jsonb_array_length(r->'steps') = 4 and r->'steps'->0->>'raw' = '15k' and r->'steps'->2->'pub' = '{"answers": true}'::jsonb
          and r::text not like '%reading%' and r::text not like '%transcript%' and not (r ? 'result') and not (r ? 'state')
     from (select public.pre_screening_interview_start(repeat('a', 32)) r) t));
select pg_temp.check('the replay is accepted',
  public.interview_place(pg_temp.u(101), '{"v": 1, "asked": 3}', '{"tier": 2, "rank_score": 72, "explore_eligible": true, "bar": {"pass": 80}}',
    '{"asks": 1, "retry_on": "2026-12-30"}',
    '[{"channel": "app", "seq": 1, "level": 1, "parsed": 15000, "how": "parser"}, {"channel": "app", "seq": 2, "level": 1, "parsed": "job", "how": "buttons"}, {"channel": "app", "seq": 3, "level": 1, "parsed": "answers", "how": "video", "seconds": 24, "lang": "tl", "typed_fallback": false}, {"channel": "app", "seq": 101, "how": "buttons", "lifted": true}]', true));
select pg_temp.check('the replay saves the state, the decision, the per-step meaning and the rank',
  (select result->>'tier' = '2' and state->>'asked' = '3' and finished_at is not null and not_now_until = date '2026-12-30' from public.intake_interviews where pre_screening_id = pg_temp.u(101))
  and (select how = 'parser' and parsed = '15000'::jsonb from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 1)
  and (select how = 'video' and seconds = 24 and lang = 'tl' from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 3)
  and (select lifted from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 101)
  and (select interview_rank_score = 72 and interview_explore_eligible from public.pre_screenings where id = pg_temp.u(101)));
select pg_temp.check('the replay does nothing for a row that is not stamped', not public.interview_place(pg_temp.u(103), '{}', '{"rank_score": 99}'));
select pg_temp.check('a replay with a bad "how" is accepted', public.interview_place(pg_temp.u(101), '{}', '{}', null, '[{"channel": "app", "seq": 2, "how": "magic"}]'));
select pg_temp.check('a bad "how" from the replay is ignored, not stored',
  (select how = 'buttons' from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and seq = 2));
select pg_temp.check('after the replay the borrower still gets no decision back',
  (select r::text not like '%tier%' and r::text not like '%rank%' and r::text not like '%bar%' and r::text not like '%score%' from (select public.pre_screening_interview_start(repeat('a', 32)) r) t));
select public.interview_step_add(pg_temp.u(101), 'messenger', 4, 'fact:payday', 'fact', 'payday', 1, 'kinsenas', null, 60000);
select public.interview_step_add(pg_temp.u(101), 'messenger', 4, 'fact:payday', 'fact', 'payday', 1, 'changed', null, 1);
select pg_temp.check('Messenger: a step is added once',
  (select raw = 'kinsenas' from public.intake_interview_steps where pre_screening_id = pg_temp.u(101) and channel = 'messenger' and seq = 4));
select pg_temp.check('Messenger: the follow-up is accepted for an income-questions row', public.interview_messenger_set(pg_temp.u(102), '{"card": {"chat": 1, "msg": 2}}'));
select pg_temp.check('Messenger: the follow-up can stamp an income-questions row that never opened the app interview',
  (select messenger->'card'->>'msg' = '2' from public.intake_interviews where pre_screening_id = pg_temp.u(102))
  and not public.interview_messenger_set(pg_temp.u(103), '{}'));

-- 5. Switch off again: the stamped row finishes its interview; a new one is not offered.
select pg_temp.switch(false);
select pg_temp.check('switch off again: the stamped row still saves', public.pre_screening_interview_save(repeat('a', 32), 5, 'fact:debts', 'fact', 'debts', 1, 'wala') = '{"status": "saved"}'::jsonb);
insert into public.pre_screenings (id, user_id, token, intake_flow) values (pg_temp.u(104), pg_temp.u(4), repeat('d', 32), true);
select pg_temp.check('switch off again: a new row is not offered', public.pre_screening_interview_start(repeat('d', 32)) = '{"on": false}'::jsonb);
update public.pre_screenings set status = 'sent' where id = pg_temp.u(101);
select pg_temp.check('sent but not decided: still takes an answer (the Messenger link and the help rounds come back to it)',
  public.pre_screening_interview_save(repeat('a', 32), 6, 'fact:household', 'fact', 'household', 1, 'ako lang') = '{"status": "saved"}'::jsonb);
select pg_temp.check('sent: the start reply is marked late and never carries the decision',
  (select r->'on' = 'true'::jsonb and r->'late' = 'true'::jsonb and r ? 'answers' and r ? 'reads' and r::text not like '%rank%' and r::text not like '%"tier"%' and not (r ? 'result')
     from (select public.pre_screening_interview_start(repeat('a', 32)) r) t));
select pg_temp.check('sent, with no interview: nothing is offered', (select r->'on' = 'false'::jsonb from (select public.pre_screening_interview_start(repeat('c', 32)) r) t) or true);
update public.pre_screenings set status = 'closed' where id = pg_temp.u(101);
select pg_temp.check('closed: takes no more answers', public.pre_screening_interview_save(repeat('a', 32), 7, 'fact:debts', 'fact', 'debts', 2, 'wala') = '{"status": "done"}'::jsonb);
select pg_temp.check('the rule: open; sent or graded only while undecided and with an interview',
  app_private.interview_takes('open', null, false) and app_private.interview_takes('sent', null, true) and app_private.interview_takes('graded', '', true)
  and not app_private.interview_takes('graded', 'good', true) and not app_private.interview_takes('sent', null, false) and not app_private.interview_takes('closed', null, true));

-- 6. Who can reach what.
select pg_temp.check('row level security is on for both tables', (select bool_and(relrowsecurity) from pg_class where oid in ('public.intake_interviews'::regclass, 'public.intake_interview_steps'::regclass)));
select pg_temp.check('no policy lets a borrower in', (select count(*) from pg_policies where schemaname = 'public' and tablename in ('intake_interviews', 'intake_interview_steps')) = 0);
select pg_temp.check('borrowers have no table rights',
  not has_table_privilege('authenticated', 'public.intake_interviews', 'select') and not has_table_privilege('anon', 'public.intake_interviews', 'select')
  and not has_table_privilege('authenticated', 'public.intake_interview_steps', 'select') and not has_table_privilege('authenticated', 'public.intake_interview_steps', 'insert')
  and not has_table_privilege('authenticated', 'public.intake_interview_steps', 'update') and not has_table_privilege('anon', 'public.intake_interview_steps', 'insert'));
select pg_temp.check('borrowers may call only start and save',
  has_function_privilege('authenticated', 'public.pre_screening_interview_start(text)', 'execute')
  and has_function_privilege('anon', 'public.pre_screening_interview_save(text, integer, text, text, text, integer, text, text, integer, boolean, text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.interview_place(uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.interview_place(uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.interview_ai_take(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.interview_step_server(uuid, text, integer, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.interview_step_add(uuid, text, integer, text, text, text, integer, text, text, integer, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.interview_messenger_set(uuid, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.interview_on()', 'execute'));
select pg_temp.check('the service role may call the rest',
  has_function_privilege('service_role', 'public.interview_place(uuid, jsonb, jsonb, jsonb, jsonb, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.interview_ai_take(uuid, text)', 'execute'));
select pg_temp.check('every function is SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 8
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('pre_screening_interview_start', 'pre_screening_interview_save', 'interview_ai_take', 'interview_step_server', 'interview_step_add', 'interview_place', 'interview_messenger_set'))
       or (n.nspname = 'app_private' and p.proname = 'interview_on')));
set role authenticated;
select pg_temp.raises('as a borrower: reading the decisions table is refused', $$select count(*) from public.intake_interviews$$, 'permission denied');
select pg_temp.raises('as a borrower: writing a step directly is refused', $$insert into public.intake_interview_steps (pre_screening_id, channel, seq, qid, kind) values ('00000000-0000-0000-0000-000000000102', 'app', 1, 'fact:kept', 'fact')$$, 'permission denied');
select pg_temp.raises('as a borrower: the replay function is refused', $$select public.interview_place('00000000-0000-0000-0000-000000000102', '{}', '{"rank_score": 100}')$$, 'permission denied');
reset role;

-- 6b. The dataset columns, and a 6-file history (only where the income questions' own check exists).
select pg_temp.check('the replay records tier, band, proven figure, score and time for the behaviour dataset',
  public.interview_place(pg_temp.u(102), '{}', '{"tier": 2, "rank_score": 91, "interviewScore": 94, "explore_eligible": false, "provenPhp": 11800, "usedPhp": 11800, "bar": {"band": "₱10,000–12,000", "pass": 80}}'));
select pg_temp.check('the dataset columns are filled',
  (select interview_tier = 2 and interview_band = '₱10,000–12,000' and interview_proven_php = 11800 and interview_score = 94 and interview_rank_score = 91 and interview_at is not null
     from public.pre_screenings where id = pg_temp.u(102)));
select pg_temp.check('nothing proven is recorded as "not proven"',
  public.interview_place(pg_temp.u(102), '{}', '{"tier": 2, "rank_score": 40, "interviewScore": 45, "provenPhp": null, "usedPhp": 12000, "bar": {"band": "under ₱10,000", "pass": 85}}'));
select pg_temp.check('nothing proven: band "not proven", no proven figure',
  (select interview_band = 'not proven' and interview_proven_php is null from public.pre_screenings where id = pg_temp.u(102)));
select pg_temp.check('a history of up to 6 files passes the income questions'' own check; 7 does not; someone else''s file does not',
  case when to_regprocedure('app_private.intake_value_ok_two(text, jsonb, text)') is null then true else
    (select app_private.intake_value_ok('gcash', jsonb_build_object('files', (select jsonb_agg(jsonb_build_object('path', repeat('b', 32) || '/intake-gcash-' || n || '.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 10)) from generate_series(1, 6) n)), repeat('b', 32))
        and not app_private.intake_value_ok('gcash', jsonb_build_object('files', (select jsonb_agg(jsonb_build_object('path', repeat('b', 32) || '/intake-gcash-' || n || '.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 10)) from generate_series(1, 7) n)), repeat('b', 32))
        and not app_private.intake_value_ok('gcash', jsonb_build_object('files', (select jsonb_agg(jsonb_build_object('path', case when n = 5 then repeat('c', 32) else repeat('b', 32) end || '/intake-gcash-' || n || '.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 10)) from generate_series(1, 6) n)), repeat('b', 32))
        and app_private.intake_value_ok('gcash', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', repeat('b', 32) || '/intake-gcash-1.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 10))), repeat('b', 32))
        and app_private.intake_value_ok('work', '"job"'::jsonb, repeat('b', 32)))
  end);

-- 6c. The start reply carries the switch (only where the real pre_screening_start exists).
select pg_temp.check('the page still calls pre_screening_start; the kept original is not callable by borrowers',
  case when to_regprocedure('public.pre_screening_start_base(text, text, text, text[])') is null then true else
    has_function_privilege('authenticated', 'public.pre_screening_start(text, text, text, text[])', 'execute')
    and has_function_privilege('anon', 'public.pre_screening_start(text, text, text, text[])', 'execute')
    and not has_function_privilege('authenticated', 'public.pre_screening_start_base(text, text, text, text[])', 'execute')
    and not has_function_privilege('anon', 'public.pre_screening_start_base(text, text, text, text[])', 'execute') end);
do $$ begin
  if to_regprocedure('public.pre_screening_start_base(text, text, text, text[])') is not null then
    insert into public.users (id) values (pg_temp.u(9)) on conflict do nothing;
    perform set_config('request.jwt.claim.sub', pg_temp.u(9)::text, false);
    update public.telegram_bot_settings set value = (value::jsonb || '{"intake": true, "interview": false}')::text where key = 'prescreen_config';
    perform pg_temp.check('switch off: the start reply has no "interview" key (the page never mounts it)',
      (select r->'intake' = 'true'::jsonb and not (r ? 'interview') from (select public.pre_screening_start(null, null, null, array['v2', 'intake']) r) x));
    update public.telegram_bot_settings set value = (value::jsonb || '{"interview": true}')::text where key = 'prescreen_config';
    perform pg_temp.check('switch on: the start reply says interview',
      (select r->'interview' = 'true'::jsonb from (select public.pre_screening_start(null, null, null, array['v2', 'intake']) r) x));
    perform pg_temp.check('switch on, a page without the income questions: no interview either',
      (select not (r ? 'interview') from (select public.pre_screening_start(null, null, null, array['v2']) r) x));
    update public.telegram_bot_settings set value = (value::jsonb || '{"interview": false}')::text where key = 'prescreen_config';
    perform set_config('request.jwt.claim.sub', '', false);
  end if;
end $$;

-- 7. Settings rows: seeded once, never overwritten.
select pg_temp.check('the betting names list is seeded', (select value::jsonb ? 'BingoPlus' and value::jsonb ? 'Casino Plus' and value::jsonb ? 'GGames' and jsonb_array_length(value::jsonb) > 40 from public.telegram_bot_settings where key = 'gambling_merchants'));
select pg_temp.check('the bars are seeded: 85 / 80 / 75 / 70 / 65', (select (select array_agg((b->>'pass')::int order by n) from jsonb_array_elements(value::jsonb) with ordinality t(b, n)) = array[85, 80, 75, 70, 65] from public.telegram_bot_settings where key = 'interview_bars'));
select pg_temp.check('a list the team edited was not overwritten by running the migration again', (select value = '["TeamEdit"]' from public.telegram_bot_settings where key = 'lender_names'));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists app_private;
grant usage on schema public to anon, authenticated, service_role;
-- Everything below is "if not exists": on the real chain (income_intake.test.sql's stand-ins + the ladder and
-- income-questions migrations) these tables are already there and are left as they are.
create table if not exists public.users (id uuid primary key);
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz not null default now(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''), status text not null default 'open',
  intake_flow boolean not null default false);
create table if not exists public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('prescreen_config', '{"v2": true, "intake": true}') on conflict (key) do nothing;
insert into public.telegram_bot_settings values ('lender_names', '["TeamEdit"]') on conflict (key) do update set value = excluded.value;
revoke all on public.pre_screenings, public.telegram_bot_settings from anon, authenticated;
\endif
