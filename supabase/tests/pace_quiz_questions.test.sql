-- Tests for migration 20261129160000_pace_quiz_questions.sql (spec 6f): the twelve real quiz questions and
-- pace_state.told_at. Run against a THROWAWAY Postgres database only (never production), after the same
-- steps as supabase/tests/pace_engine.test.sql, then this migration (twice, to prove that is safe):
--
--   psql -d pacetest -f supabase/migrations/20261129160000_pace_quiz_questions.sql
--   psql -d pacetest -f supabase/migrations/20261129160000_pace_quiz_questions.sql
--   psql -d pacetest -v run_tests=1 -f supabase/tests/pace_quiz_questions.test.sql
--
-- Expected final line: "N/N passed". No people in here.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

select pg_temp.check('exactly 12 active questions, none of them a placeholder',
  (select count(*) = 12 from public.pace_quiz_questions where active and not placeholder)
  and (select count(*) = 12 from public.pace_quiz_questions),
  (select count(*)::text from public.pace_quiz_questions));
select pg_temp.check('no placeholder rows are left', not exists (select 1 from public.pace_quiz_questions where placeholder or question ilike 'PLACEHOLDER%'));
select pg_temp.check('every question has 3 options and the right one is one of them',
  not exists (select 1 from public.pace_quiz_questions
              where jsonb_array_length(options) <> 3 or correct < 0 or correct > 2));
select pg_temp.check('the right answer is spread over all three positions (4 each)',
  (select array_agg(n order by c) = array[4, 4, 4]::bigint[] from (select correct c, count(*) n from public.pace_quiz_questions group by correct) x));
select pg_temp.check('no two questions are the same', (select count(distinct question) = count(*) from public.pace_quiz_questions));
select pg_temp.check('the Base questions name Base and USDCBASE',
  (select count(*) >= 4 from public.pace_quiz_questions where question || options::text ~* '\mbase\M')
  and exists (select 1 from public.pace_quiz_questions where options::text like '%USDCBASE%'));
select pg_temp.check('no forbidden words (limited, slowed, level, pace, fee, wallet, loan shark)',
  not exists (select 1 from public.pace_quiz_questions
              where question || ' ' || options::text ~* '(limited|slowed|\mlevel|\mpace\M|\mfees?\M|wallet|loan shark)'));
select pg_temp.check('pace_state has told_at (timestamptz)',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pace_state'
          and column_name = 'told_at' and data_type = 'timestamp with time zone'));
select pg_temp.check('the untold-level-2 index exists',
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'pace_state_level2_untold_idx'));
select pg_temp.check('the quiz still starts: 3 random questions come out of the table',
  (select count(*) = 3 from (select q.id from public.pace_quiz_questions q where q.active order by random() limit 3) x));


-- ── language (lang column; the caller's language with an English fallback) ─────────────────────────────
select pg_temp.check('every one of the 12 questions is marked English',
  (select count(*) = 12 from public.pace_quiz_questions where lang = 'en'), (select string_agg(distinct lang, ',') from public.pace_quiz_questions));
select pg_temp.check('lang is not null, defaults to en, and only en / fil are accepted',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pace_quiz_questions'
          and column_name = 'lang' and is_nullable = 'NO' and column_default like '%en%')
  and exists (select 1 from pg_constraint where conname = 'pace_quiz_questions_lang_check'));
select pg_temp.check('no Filipino rows are shipped (a native speaker writes them)',
  not exists (select 1 from public.pace_quiz_questions where lang = 'fil'));
select pg_temp.check('with no Filipino questions, a Filipino speaker gets three English ones',
  (select cardinality(ids) = 3 and (select bool_and(q.lang = 'en') from public.pace_quiz_questions q where q.id = any(ids))
   from (select app_private.pace_quiz_pick('fil') ids) x));
-- TEST rows only (deleted below): two, then three, in the other language.
insert into public.pace_quiz_questions (question, options, correct, lang) values
  ('TEST fil 1', '["a", "b", "c"]', 0, 'fil'), ('TEST fil 2', '["a", "b", "c"]', 1, 'fil');
select pg_temp.check('two questions in their language are not enough: still English, never a mix',
  (select (select bool_and(q.lang = 'en') from public.pace_quiz_questions q where q.id = any(ids)) from (select app_private.pace_quiz_pick('fil') ids) x));
insert into public.pace_quiz_questions (question, options, correct, lang) values ('TEST fil 3', '["a", "b", "c"]', 2, 'fil');
select pg_temp.check('three questions in their language: all three come from it',
  (select cardinality(ids) = 3 and (select bool_and(q.lang = 'fil') from public.pace_quiz_questions q where q.id = any(ids))
   from (select app_private.pace_quiz_pick('fil') ids) x));
select pg_temp.check('an English speaker (and an unknown language) never gets them',
  (select bool_and((select bool_and(q.lang = 'en') from public.pace_quiz_questions q where q.id = any(ids)))
   from (select app_private.pace_quiz_pick(l) ids from unnest(array['en', null, 'th']) l, generate_series(1, 5)) x));
update public.pace_quiz_questions set active = false where question like 'TEST fil 3';
select pg_temp.check('a switched-off question does not count towards the three',
  (select (select bool_and(q.lang = 'en') from public.pace_quiz_questions q where q.id = any(ids)) from (select app_private.pace_quiz_pick('fil') ids) x));
delete from public.pace_quiz_questions where question like 'TEST fil %';
insert into public.users (id, preferred_locale) values
  ('00000000-0000-0000-0000-00000000f001', 'fil'), ('00000000-0000-0000-0000-00000000f002', 'en'),
  ('00000000-0000-0000-0000-00000000f003', null), ('00000000-0000-0000-0000-00000000f004', 'th');
select pg_temp.check('the caller''s language is their saved account language: fil -> fil, anything else (or none, or no account) -> en',
  app_private.pace_quiz_lang('00000000-0000-0000-0000-00000000f001') = 'fil'
  and app_private.pace_quiz_lang('00000000-0000-0000-0000-00000000f002') = 'en'
  and app_private.pace_quiz_lang('00000000-0000-0000-0000-00000000f003') = 'en'
  and app_private.pace_quiz_lang('00000000-0000-0000-0000-00000000f004') = 'en'
  and app_private.pace_quiz_lang('00000000-0000-0000-0000-00000000f009') = 'en');
delete from public.users where id::text like '00000000-0000-0000-0000-00000000f00%';
select pg_temp.check('pace_quiz_start() draws through the language pick (same signature, no second overload)',
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'pace_quiz_start')
  and pg_get_functiondef('public.pace_quiz_start()'::regprocedure) like '%pace_quiz_pick(app_private.pace_quiz_lang(v_uid))%');
select pg_temp.check('the two helpers are closed to borrowers',
  not has_function_privilege('authenticated', 'app_private.pace_quiz_pick(text)', 'execute')
  and not has_function_privilege('anon', 'app_private.pace_quiz_lang(uuid)', 'execute'));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins of its own: uses those of ladder5.test.sql, game_lucky_try.test.sql and pace_engine.test.sql.
select 1;
\endif
