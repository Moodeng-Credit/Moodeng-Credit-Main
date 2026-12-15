-- Behaviour tests for 20261215210000_signup_missing_questions (switch signup_full_list), on ONE throwaway database:
--   income_intake.test.sql's part 1 (stand-ins), 20261128190100, 20261129100000, 20261129200000,
--   income_interview.test.sql's part 1, 20261130100000 (the newest intake_value_ok and pre_screening_start),
--   20261215210000 (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- This file has no part 1 of its own: the chain above is the real one. Expected last line "N/N passed".
-- Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('signup_full_list', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.sw_off() returns void language sql as $$
  delete from public.telegram_bot_settings where key = 'signup_full_list' $$;
create or replace function pg_temp.row_of(p_user int) returns public.pre_screenings language sql as $$
  select * from public.pre_screenings where user_id = pg_temp.u(p_user) order by created_at desc limit 1 $$;
create or replace function pg_temp.tok(p_user int) returns text language sql as $$
  select (pg_temp.row_of(p_user)).token $$;
-- Starts a pre-screening as that person (as the page does: signed in, the income questions on).
create or replace function pg_temp.start(p_user int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(p_user));
  r := public.pre_screening_start('Test ' || p_user, null, null, array['v2', 'intake']);
  return r;
end $$;
-- An uploaded file in this link's folder (storage stand-in, as income_intake.test.sql).
create or replace function pg_temp.put(p_path text) returns void language sql as $$
  insert into storage.objects (bucket_id, name) values ('pre-screenings', p_path) $$;
-- One save: 'saved', or the error's message.
create or replace function pg_temp.save(p_user int, p_card text, p_value text) returns text language plpgsql as $$
declare r jsonb;
begin
  begin
    r := public.pre_screening_intake_save(pg_temp.tok(p_user), p_card, p_value::jsonb);
  exception when others then
    return sqlerrm;
  end;
  return r->>'status';
end $$;

update public.telegram_bot_settings set value = (value::jsonb || '{"intake": true}'::jsonb - 'history_all')::text where key = 'prescreen_config';
insert into public.users (id, cs, created_at) select pg_temp.u(n), 15, '2026-11-20+07' from generate_series(201, 230) n;

-- ════ the switch ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('the migration leaves the switch off', (select value = 'off' from public.telegram_bot_settings where key = 'signup_full_list'));
select pg_temp.start(201);
select pg_temp.check('switch off: the new row is not stamped (intake_reads as before)', (select intake_reads is null from pg_temp.row_of(201)));
select pg_temp.sw_off();
select pg_temp.start(202);
select pg_temp.check('switch missing: not stamped', (select intake_reads is null from pg_temp.row_of(202)));
select pg_temp.sw('yes');
select pg_temp.start(203);
select pg_temp.check('an odd value: not stamped', (select intake_reads is null from pg_temp.row_of(203)));
select pg_temp.sw('{"x": 1}');
select pg_temp.start(204);
select pg_temp.check('a JSON object: not stamped', (select intake_reads is null from pg_temp.row_of(204)));
select pg_temp.sw(jsonb_build_array(pg_temp.u(205)::text)::text);
create temp table r205 as select pg_temp.start(205) r;
select pg_temp.start(206);
select pg_temp.check('a list of test accounts: only those are stamped, and the start reply carries it',
  (select intake_reads = '{"rules": {"full_list": true}}'::jsonb from pg_temp.row_of(205))
  and (select r->'intake_reads'->'rules'->'full_list' = 'true'::jsonb from r205)
  and (select intake_reads is null from pg_temp.row_of(206)));
select pg_temp.sw(' on ');
create temp table r207 as select pg_temp.start(207) r;
select pg_temp.check('on: everyone new is stamped; the reply says so',
  (select intake_reads->'rules'->'full_list' = 'true'::jsonb from pg_temp.row_of(207))
  and (select r->'intake_reads'->'rules' = '{"full_list": true}'::jsonb from r207));
select pg_temp.check('on: a row is stamped once, at its start (people mid-way stay as they were)',
  (select intake_reads is null from pg_temp.row_of(201)) and (select intake_reads is null from pg_temp.row_of(206)));
-- With the 30-day statement rule stamped too: both rules, side by side.
update public.telegram_bot_settings set value = (value::jsonb || '{"history_all": true}'::jsonb)::text where key = 'prescreen_config';
select pg_temp.start(208);
select pg_temp.check('with the statement rule: both stamped in rules',
  (select intake_reads = '{"rules": {"history30": true, "full_list": true}}'::jsonb from pg_temp.row_of(208)));
update public.telegram_bot_settings set value = (value::jsonb - 'history_all')::text where key = 'prescreen_config';
select public.intake_save_read((pg_temp.row_of(207)).id, 'proof', '{"path": "x/intake-proof-1.jpg", "status": "read"}'::jsonb);
select pg_temp.check('a saved read keeps the stamp',
  (select intake_reads->'rules'->'full_list' = 'true'::jsonb and intake_reads ? 'proof' from pg_temp.row_of(207)));
-- Not an income-questions row: never stamped.
insert into public.pre_screenings (user_id, intake_flow) values (pg_temp.u(209), false);
select pg_temp.check('a row without the income questions is never stamped', (select intake_reads is null from pg_temp.row_of(209)));
-- A broken settings table never stops a sign-up (the trigger swallows the error; the row is just not stamped).
alter table public.telegram_bot_settings rename to telegram_bot_settings_away;
create table public.telegram_bot_settings (key text primary key, value_renamed text);
insert into public.pre_screenings (user_id, intake_flow) values (pg_temp.u(210), true);
select pg_temp.check('an error inside the stamp never blocks the new row (left unstamped)',
  (select intake_flow and intake_reads is null from pg_temp.row_of(210)));
drop table public.telegram_bot_settings;
alter table public.telegram_bot_settings_away rename to telegram_bot_settings;

-- ════ saving: an unstamped row is exactly as before ═══════════════════════════════════════════════════
select pg_temp.check('unstamped: worktime without hours saves', pg_temp.save(201, 'worktime', '{"type":"full","days":6}') = 'saved');
select pg_temp.check('unstamped: hours are refused (the old shape only)', pg_temp.save(201, 'worktime', '{"type":"full","days":6,"hours":8}') like '%bad_value%');
select pg_temp.check('unstamped: jobstart is not a card', pg_temp.save(201, 'jobstart', '"gt12"') like '%bad_card%');
select pg_temp.check('unstamped: apphist is not a card', pg_temp.save(201, 'apphist', '{"used":"no","why":null,"gscore":null}') like '%bad_card%');
select pg_temp.check('unstamped: appdebt as before', pg_temp.save(201, 'appdebt', '{"total":3000,"why":"limit"}') = 'saved');
select pg_temp.check('unstamped: appdebt with a GScore refused', pg_temp.save(201, 'appdebt', '{"total":3000,"why":"limit","gscore":500}') like '%bad_value%');

-- ════ saving: a stamped row takes the new answers ═════════════════════════════════════════════════════
select pg_temp.check('stamped: worktime with hours', pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":8}') = 'saved');
select pg_temp.check('stamped: hours 1 and 24 are the edges',
  pg_temp.save(207, 'worktime', '{"type":"part","days":3,"hours":1}') = 'saved' and pg_temp.save(207, 'worktime', '{"type":"call","days":7,"hours":24}') = 'saved');
select pg_temp.check('stamped: hours 0, 25, 7.5, "8", null are refused',
  pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":0}') like '%bad_value%'
  and pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":25}') like '%bad_value%'
  and pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":7.5}') like '%bad_value%'
  and pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":"8"}') like '%bad_value%'
  and pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":null}') like '%bad_value%');
select pg_temp.check('stamped: the old worktime rules still hold (days 8, an extra key)',
  pg_temp.save(207, 'worktime', '{"type":"full","days":8,"hours":8}') like '%bad_value%'
  and pg_temp.save(207, 'worktime', '{"type":"full","days":6,"hours":8,"x":1}') like '%bad_value%');
select pg_temp.check('stamped: an old page without hours can still save', pg_temp.save(207, 'worktime', '{"type":"full","days":6}') = 'saved');
select pg_temp.check('stamped: jobstart, each option', pg_temp.save(207, 'jobstart', '"lt4"') = 'saved'
  and pg_temp.save(207, 'jobstart', '"4to12"') = 'saved' and pg_temp.save(207, 'jobstart', '"gt12"') = 'saved');
select pg_temp.check('stamped: jobstart anything else refused', pg_temp.save(207, 'jobstart', '"soon"') like '%bad_value%'
  and pg_temp.save(207, 'jobstart', '12') like '%bad_value%');
select pg_temp.check('stamped: apphist "no"', pg_temp.save(207, 'apphist', '{"used":"no","why":null,"gscore":null}') = 'saved');
select pg_temp.check('stamped: apphist "no" without its null keys is refused (the phone''s shape only)',
  pg_temp.save(207, 'apphist', '{"used":"no"}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"no","why":null}') like '%bad_value%');
select pg_temp.check('stamped: apphist "no" with a reason or a score is refused',
  pg_temp.save(207, 'apphist', '{"used":"no","why":"limit","gscore":null}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"no","why":null,"gscore":500}') like '%bad_value%');
select pg_temp.check('stamped: apphist "yes", every reason, a score or "I don''t know"',
  (select bool_and(pg_temp.save(207, 'apphist', format('{"used":"yes","why":"%s","gscore":640}', w)) = 'saved')
     from unnest(array['limit', 'interest', 'no', 'late', 'options', 'rather']) w)
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":null}') = 'saved'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":0}') = 'saved'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":1000}') = 'saved');
select pg_temp.check('stamped: apphist bad shapes refused',
  pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit"}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"lower","gscore":1}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":1001}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":-1}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":12.5}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":"600"}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"maybe","why":null,"gscore":null}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '{"used":"yes","why":"limit","gscore":1,"x":1}') like '%bad_value%'
  and pg_temp.save(207, 'apphist', '"yes"') like '%bad_value%');
select pg_temp.check('stamped: appdebt with a GScore or "I don''t know"',
  pg_temp.save(207, 'appdebt', '{"total":3000,"why":"limit","gscore":500}') = 'saved'
  and pg_temp.save(207, 'appdebt', '{"total":3000,"why":"options","gscore":null}') = 'saved'
  and pg_temp.save(207, 'appdebt', '{"total":3000,"why":"limit"}') = 'saved');
select pg_temp.check('stamped: appdebt bad GScore or old rules broken refused',
  pg_temp.save(207, 'appdebt', '{"total":3000,"why":"limit","gscore":1001}') like '%bad_value%'
  and pg_temp.save(207, 'appdebt', '{"total":0,"why":"limit","gscore":500}') like '%bad_value%'
  and pg_temp.save(207, 'appdebt', '{"total":3000,"why":"bogus","gscore":500}') like '%bad_value%');
select pg_temp.check('stamped: every other card exactly as before',
  pg_temp.save(207, 'work', '"job"') = 'saved' and pg_temp.save(207, 'work', '"rich"') like '%bad_value%'
  and pg_temp.save(207, 'rent', '{"mode":"pay","amount":3000}') = 'saved'
  and pg_temp.save(207, 'rent', '{"mode":"pay","amount":3000,"x":1}') like '%bad_value%'
  and pg_temp.save(207, 'salary', '"x"') like '%bad_card%');
select pg_temp.check('stamped: the draft holds the answers in their shapes',
  (select draft_intake->'jobstart' = '"gt12"'::jsonb
      and draft_intake->'worktime' = '{"type":"full","days":6}'::jsonb
      and draft_intake->'appdebt' = '{"total":3000,"why":"limit"}'::jsonb
      and draft_intake ? 'apphist'
     from pg_temp.row_of(207)));
select pg_temp.check('stamped: a card is cleared with null', pg_temp.save(207, 'apphist', 'null') = 'saved'
  and (select not (draft_intake ? 'apphist') from pg_temp.row_of(207)));

-- ════ submit: the new answers go with the draft into intake (what the team view and the about-you card read) ═
select pg_temp.sw('on');
select pg_temp.start(211);
select pg_temp.put(pg_temp.tok(211) || '/intro-a.mp4');
select pg_temp.put(pg_temp.tok(211) || '/intake-proof-1.jpg');
select pg_temp.check('submit setup: the new answers save',
  pg_temp.save(211, 'work', '"job"') = 'saved'
  and pg_temp.save(211, 'worktime', '{"type":"full","days":6,"hours":10}') = 'saved'
  and pg_temp.save(211, 'jobstart', '"4to12"') = 'saved'
  and pg_temp.save(211, 'apphist', '{"used":"yes","why":"interest","gscore":null}') = 'saved'
  and pg_temp.save(211, 'appdebt', '{"total":3000,"why":"limit","gscore":575}') = 'saved'
  and pg_temp.save(211, 'proof', format('{"files":[{"path":"%s/intake-proof-1.jpg","name":"a.jpg","mime":"image/jpeg","size":1000}]}', pg_temp.tok(211))) = 'saved');
select pg_temp.as_user(pg_temp.u(211));
do $$ declare t text := pg_temp.tok(211); begin
  perform public.pre_screening_submit(t, true,
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"cashier"},{"q":"medical","text":"No","choice":"none"}]', 'TOK', t)::jsonb,
    jsonb_build_array(jsonb_build_object('path', t || '/intro-a.mp4', 'name', 'x', 'mime', 'video/mp4', 'size', 1)), 2);
end $$;
select pg_temp.check('submit: intake carries jobstart, apphist, hours and both GScores, in their shapes',
  (select status = 'sent' and intake = draft_intake
      and intake->'jobstart' = '"4to12"'::jsonb
      and intake->'worktime'->'hours' = '10'::jsonb
      and intake->'apphist' = '{"used":"yes","why":"interest","gscore":null}'::jsonb
      and intake->'appdebt'->'gscore' = '575'::jsonb
      and intake_reads->'rules'->'full_list' = 'true'::jsonb
     from pg_temp.row_of(211)), (select coalesce(status, '') || ' ' || coalesce(intake::text, 'NULL') from pg_temp.row_of(211)));

-- ════ grants ══════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('the new helpers are not callable by borrowers',
  not has_function_privilege('anon', 'app_private.signup_full_list_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.signup_full_list_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.intake_full_value_ok(text, jsonb, text, boolean)', 'execute')
  and not has_function_privilege('anon', 'app_private.pre_screenings_stamp_full_list()', 'execute'));
select pg_temp.check('save: still open to the page (anon, authenticated)',
  has_function_privilege('anon', 'public.pre_screening_intake_save(text, text, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.pre_screening_intake_save(text, text, jsonb)', 'execute'));
select pg_temp.check('fixed search_path on every new function',
  (select bool_and(coalesce(array_to_string(proconfig, ',') like '%search_path=""%', false))
     from pg_proc where proname in ('signup_full_list_on', 'pre_screenings_stamp_full_list', 'intake_full_value_ok', 'intake_int_ok',
                                    'intake_gscore_ok', 'pre_screening_intake_save')));
-- As the page: a borrower (authenticated role) saving on a stamped row goes through app_private as the owner.
select pg_temp.tok(207) as tok207 \gset
create temp table as_page (r jsonb);
grant all on as_page to authenticated;
select pg_temp.as_user(pg_temp.u(207));
set role authenticated;
insert into as_page select public.pre_screening_intake_save(:'tok207', 'jobstart', '"lt4"'::jsonb);
reset role;
select pg_temp.check('as the page (authenticated role): a stamped save works', (select r->>'status' = 'saved' from as_page));

select name, ok, detail from results where not ok;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from results;
\endif
