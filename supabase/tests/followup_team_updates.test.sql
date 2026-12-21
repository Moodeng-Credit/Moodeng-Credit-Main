-- Checks for migration 20261221190000_followup_team_updates.sql. Throwaway database only: first the stand-ins from
-- followup_board.test.sql and 20261220030000_followup_board.sql, then this migration (twice), then this file.
-- Expected final line: "N/N passed". Everyone here is made up.
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.k(n int) returns text language sql as $$ select md5(pg_temp.u(n)::text || 'followup') $$;

insert into public.users (id, username, display_name) values
  (pg_temp.u(1), 'helper1', 'Hana June Helper'), (pg_temp.u(90), 'boss90', 'B. O.'),
  (pg_temp.u(11), 'ana', 'Ana Late'), (pg_temp.u(12), 'ben', 'Ben Later');
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1));
insert into app_private.followup_contacts (helper_user_id, borrower_user_id, channel, list, result, note, created_at) values
  (pg_temp.u(90), pg_temp.u(11), 'whatsapp', 'overdue', null, null, now() - interval '2 days'),
  (pg_temp.u(1), pg_temp.u(11), 'call', 'overdue', 'no_answer', 'Rang twice', now() - interval '1 minute'),
  (pg_temp.u(1), pg_temp.u(12), 'call', 'overdue', 'talked', 'Payday Friday', now() - interval '3 days'),
  (pg_temp.u(90), pg_temp.u(12), 'logged', 'overdue', null, null, now() - interval '1 minute');

set role authenticated;
select pg_temp.as_user(1);
insert into results select 'a helper gets nothing', public.team_followup_updates() = '{"allowed": false}'::jsonb;
select pg_temp.as_user(12);
insert into results select 'a borrower gets nothing', public.team_followup_updates() = '{"allowed": false}'::jsonb;
select pg_temp.as_user(90);
create temp table t as select public.team_followup_updates() as j;
insert into results select 'admin: everyone in the log, newest first',
  j->>'allowed' = 'true' and jsonb_array_length(j->'log') = 4 and (j->'log'->3->>'result') = 'talked' from t;
insert into results select 'log says who', (select count(*) = 2 from jsonb_array_elements(j->'log') e
  where e->>'by' = 'Hana' and e->>'mine' = 'false') from t;
insert into results select 'initials fall back to the username', (select count(*) = 2 from jsonb_array_elements(j->'log') e
  where e->>'by' = 'boss90' and e->>'mine' = 'true') from t;
insert into results select 'person: newest contact by anyone, two days = two tries',
  p->>'last_by' = 'Hana' and p->>'last_result' = 'no_answer' and p->>'last_mine' = 'false' and p->>'tries' = '2'
  from (select j->'people'->pg_temp.k(11) p from t) x;
insert into results select 'person: note keeps its own writer',
  p->>'last_by' = 'boss90' and p->>'note' = 'Payday Friday' and p->>'note_by' = 'Hana' and p->>'note_mine' = 'false'
  from (select j->'people'->pg_temp.k(12) p from t) x;
reset role;
insert into results select 'anon cannot run it', not has_function_privilege('anon', 'public.team_followup_updates()', 'execute');
insert into results select 'keys match the board keys', count(*) = 2 from app_private.followup_contacts c, t
  where c.helper_user_id = pg_temp.u(1) and t.j->'people' ? md5(c.borrower_user_id::text || 'followup');
select name from results where ok is not true;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
