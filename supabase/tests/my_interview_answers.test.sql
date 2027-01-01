-- Tests for 20270103010000_my_interview_answers.sql. supabase/tests/my_interview_answers.sh runs it. Everyone here is made up.
\if :{?stand_ins}
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
alter default privileges in schema public grant all on functions to anon, authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.me', true), '')::uuid $$;
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, draft_answers jsonb not null default '{}', intake jsonb, draft_intake jsonb not null default '{}',
  created_at timestamptz default now());
create table public.intake_interviews (pre_screening_id uuid primary key, state jsonb);
create function public.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
\endif

\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.said(p_name text, n int, p_want jsonb) returns void language plpgsql as $$ declare v jsonb; begin
  perform set_config('test.me', case when n = 0 then '' else public.u(n)::text end, true);
  v := public.my_interview_answers();
  insert into results values (p_name, v is not distinct from p_want, 'got ' || coalesce(v::text, 'null')); end $$;
insert into public.pre_screenings (id, user_id, answers, intake) values
  (public.u(51), public.u(1), '[{"q":"intro"},{"q":"job","text":"  Cashier  at a\n grocery "},{"q":"job_q1","text":"x"}]', '{"payday":"d1530"}'),
  (public.u(52), public.u(2), '[{"q":"job","text":"Nurse"}]', '{"payday":"d1530"}'),
  (public.u(53), public.u(3), '[{"q":"job","text":"   "}]', '{"payday":"tomorrow"}'),
  (public.u(54), public.u(4), '{"not":"a list"}', null),
  (public.u(56), public.u(6), jsonb_build_array(jsonb_build_object('q', 'job', 'text', repeat('a', 80))), null);
insert into public.intake_interviews values (public.u(52), '{"facts":{"payday":{"value":"week"}}}'), (public.u(51), '{"facts":{"payday":{"value":"project"}}}');
insert into public.pre_screenings (id, user_id, draft_answers, draft_intake) values (public.u(55), public.u(5), '{"job":{"q":"job","text":"Driver"}}', '{"payday":"end"}');
-- 7 did it twice: the newest counts.
insert into public.pre_screenings (user_id, answers, created_at) values (public.u(7), '[{"q":"job","text":"Old job"}]', now() - interval '40 days'), (public.u(7), '[{"q":"job","text":"New job"}]', now());
do $t$ begin
  perform pg_temp.said('her words, tidied; a payday the form does not know falls back to the card', 1, '{"job":"Cashier at a grocery","payday":"d1530"}');
  perform pg_temp.said('what she told the interview after the card wins', 2, '{"job":"Nurse","payday":"week"}');
  perform pg_temp.said('only spaces, an unknown payday: nothing', 3, '{"job":null,"payday":null}');
  perform pg_temp.said('odd data is no error', 4, '{"job":null,"payday":null}');
  perform pg_temp.said('not sent yet: what was saved on the way', 5, '{"job":"Driver","payday":"end"}');
  perform pg_temp.said('60 letters, as on the profile', 6, jsonb_build_object('job', repeat('a', 60), 'payday', null));
  perform pg_temp.said('two interviews: the newest', 7, '{"job":"New job","payday":null}');
  perform pg_temp.said('no interview: nothing', 8, '{"job":null,"payday":null}');
  perform pg_temp.said('nobody signed in: nothing', 0, '{"job":null,"payday":null}');
  insert into results values ('only signed in', not has_function_privilege('anon', 'public.my_interview_answers()', 'execute') and has_function_privilege('authenticated', 'public.my_interview_answers()', 'execute'), '');
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || detail end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
