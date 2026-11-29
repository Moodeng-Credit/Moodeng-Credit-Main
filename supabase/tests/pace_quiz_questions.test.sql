-- Tests for migration 20261129130000_pace_quiz_questions.sql (spec 6f): the twelve real quiz questions and
-- pace_state.told_at. Run against a THROWAWAY Postgres database only (never production), after the same
-- steps as supabase/tests/pace_engine.test.sql, then this migration (twice, to prove that is safe):
--
--   psql -d pacetest -f supabase/migrations/20261129130000_pace_quiz_questions.sql
--   psql -d pacetest -f supabase/migrations/20261129130000_pace_quiz_questions.sql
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

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins of its own: uses those of ladder5.test.sql, game_lucky_try.test.sql and pace_engine.test.sql.
select 1;
\endif
