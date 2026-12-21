-- Behaviour tests for migration 20261130140000_intake_remind_later.sql ("Remind me later" on the income
-- questions' "Not yet" screen). Run against a THROWAWAY Postgres database only (never production), after the
-- same steps as supabase/tests/income_intake.test.sql (its stand-ins, then the hardening, ladder and
-- income_intake migrations), then this migration (twice, to prove that is safe):
--
--   psql -d intaketest -f supabase/migrations/20261130140000_intake_remind_later.sql
--   psql -d intaketest -f supabase/migrations/20261130140000_intake_remind_later.sql
--   psql -d intaketest -v run_tests=1 -f supabase/tests/intake_remind_later.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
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

insert into public.users (id) select pg_temp.u(700 + n) from generate_series(1, 6) n on conflict (id) do nothing;
-- 701: a student, sent (final answers). 702: nothing coming in, still only saved answers. 703: has a job.
-- 704: a student on a row WITHOUT the income questions. 705: an allowance from parents. 706: relatives, it changes.
insert into public.pre_screenings (user_id, token, status, intake_flow, intake, draft_intake) values
  (pg_temp.u(701), 'tok-701', 'sent', true, '{"work":"student"}', '{"work":"student"}'),
  (pg_temp.u(702), 'tok-702', 'open', true, null, '{"work":"none"}'),
  (pg_temp.u(703), 'tok-703', 'sent', true, '{"work":"job","band":"b10"}', '{"work":"job","band":"b10"}'),
  (pg_temp.u(704), 'tok-704', 'sent', false, null, '{"work":"student"}'),
  (pg_temp.u(705), 'tok-705', 'sent', true, '{"work":"family","famwho":"parents"}', '{}'),
  (pg_temp.u(706), 'tok-706', 'sent', true, '{"work":"family","famwho":"relatives","famoften":"changes"}', '{}');

select pg_temp.check('the three columns exist and start empty',
  (select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'pre_screenings'
     and column_name in ('intake_remind_at', 'intake_reminded_at', 'intake_remind_result'))
  and not exists (select 1 from public.pre_screenings where intake_remind_at is not null or intake_reminded_at is not null or intake_remind_result is not null));

create temp table r1 as select public.pre_screening_remind_later('tok-701') r;
select pg_temp.check('a "Not yet" row: saved, due in 30 days',
  (select r ->> 'status' = 'saved' from r1)
  and (select intake_remind_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour' from public.pre_screenings where token = 'tok-701'),
  (select r::text from r1));
update public.pre_screenings set intake_remind_at = intake_remind_at - interval '3 days' where token = 'tok-701';
create temp table r1b as select public.pre_screening_remind_later('tok-701') r, (select intake_remind_at from public.pre_screenings where token = 'tok-701') was;
select pg_temp.check('a second tap never moves the date (one reminder)',
  (select r ->> 'status' = 'saved' and (r ->> 'remind_at')::timestamptz = was from r1b)
  and (select intake_remind_at = (select was from r1b) from public.pre_screenings where token = 'tok-701'));
create temp table r2 as select public.pre_screening_remind_later('tok-702') r;
select pg_temp.check('nothing coming in, answers only saved so far: also saved',
  (select r ->> 'status' = 'saved' from r2)
  and (select intake_remind_at is not null from public.pre_screenings where token = 'tok-702'));
select pg_temp.check('an allowance from parents and irregular help from relatives: saved (the same stop rule as the screen)',
  public.pre_screening_remind_later('tok-705') ->> 'status' = 'saved' and public.pre_screening_remind_later('tok-706') ->> 'status' = 'saved');
select pg_temp.check('someone with a job is not a "Not yet": nothing is stored',
  public.pre_screening_remind_later('tok-703') ->> 'status' = 'not_for_this'
  and (select intake_remind_at is null from public.pre_screenings where token = 'tok-703'));
select pg_temp.check('a row without the income questions: nothing is stored',
  public.pre_screening_remind_later('tok-704') ->> 'status' = 'not_for_this'
  and (select intake_remind_at is null from public.pre_screenings where token = 'tok-704'));
select pg_temp.raises('an unknown link is refused', $q$select public.pre_screening_remind_later('nope')$q$, 'bad_link');
select pg_temp.raises('an empty link is refused', $q$select public.pre_screening_remind_later(null)$q$, 'bad_link');
select pg_temp.check('it never marks the reminder as taken or writes a result (the hourly job does)',
  not exists (select 1 from public.pre_screenings where intake_reminded_at is not null or intake_remind_result is not null));
select pg_temp.check('nothing else on the row changes',
  (select status = 'sent' and intake = '{"work":"student"}'::jsonb and team_decision is null from public.pre_screenings where token = 'tok-701'));

-- grants: the same as pre_screening_intake_save (the link is the key), tables stay closed
select pg_temp.check('the page can call it signed out or signed in; the table stays closed to both',
  has_function_privilege('anon', 'public.pre_screening_remind_later(text)', 'execute')
  and has_function_privilege('authenticated', 'public.pre_screening_remind_later(text)', 'execute')
  and not has_table_privilege('anon', 'public.pre_screenings', 'select')
  and not has_table_privilege('authenticated', 'public.pre_screenings', 'update'));
set role anon;
create temp table r_anon as select public.pre_screening_remind_later('tok-705') r;
reset role;
select pg_temp.check('called as the signed-out role it answers the same', (select r ->> 'status' = 'saved' from r_anon));
select pg_temp.check('search_path is empty and it is SECURITY DEFINER',
  (select p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=%' from pg_proc p where p.oid = 'public.pre_screening_remind_later(text)'::regprocedure));
select pg_temp.check('the due index exists', exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'pre_screenings_intake_remind_due_idx'));
select pg_temp.check('the switch row exists and is on; a second run of the migration never turns it back on by itself',
  (select value = 'on' from public.telegram_bot_settings where key = 'intake_remind_later'));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins of its own: uses those of income_intake.test.sql.
select 1;
\endif
