-- Behaviour tests for migration 20261224130000_statement_read_once.sql. Run by statement_read_once.sh against a
-- THROWAWAY Postgres (never production). Expected final line: "N/N passed". Everyone here is made up.
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create temp table runs (n int, run uuid);
grant all on results, runs to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.fails(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm); return; end;
  insert into results values (p_name, false, 'no error');
end $$;
-- The worker's own two writes (statementReadOnce.ts onceDeps).
create or replace function pg_temp.finish(p_run uuid, p_reply jsonb, p_reuse boolean, p_ago interval default '0') returns void language sql as $$
  update public.statement_reads set status = 'done', reply = p_reply, reuse = p_reuse, finished_at = now() - p_ago where run_id = p_run $$;

insert into public.users (id, market) values (pg_temp.u(1), 'PH'), (pg_temp.u(2), 'PH') on conflict do nothing;
insert into public.borrower_statements (id, user_id, status) values (pg_temp.u(11), pg_temp.u(1), 'open'), (pg_temp.u(12), pg_temp.u(2), 'open') on conflict do nothing;

-- 1. The first call reads; the same files again do not.
insert into runs select 1, (public.statement_read_claim(pg_temp.u(11), array['a', 'b'], 'try-0001')->>'run')::uuid;
select pg_temp.check('the first call does the read', (select run from runs where n = 1) is not null);
select pg_temp.check('the same files from another tap: running, no second read', public.statement_read_claim(pg_temp.u(11), array['a', 'b'], 'try-0002') = '{"go": false, "status": "running"}');
select pg_temp.check('an older app''s repeat (no try): running too', public.statement_read_claim(pg_temp.u(11), array['a', 'b']) = '{"go": false, "status": "running"}');
select pg_temp.check('other files are their own read', (public.statement_read_claim(pg_temp.u(11), array['c'], 'try-0001')->>'go')::boolean);
select pg_temp.check('the same files on someone else''s statement are their own read', (public.statement_read_claim(pg_temp.u(12), array['a', 'b'], 'try-0009')->>'go')::boolean);

-- 2. "Is it ready?": the owner of the open statement only.
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check('the borrower: running', public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'try-0001') = '{"status": "running"}');
select pg_temp.check('files never sent: none', public.statement_read_state(pg_temp.u(11), array['z'], 'try-0001') = '{"status": "none"}');
select pg_temp.fails('the borrower can''t read the table', 'select * from public.statement_reads', 'permission denied');
select pg_temp.fails('the borrower can''t claim a read', $$select public.statement_read_claim(pg_temp.u(11), array['a', 'b'], 'x')$$, 'permission denied');
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check('someone else: none', public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'try-0001') = '{"status": "none"}');
reset role; select pg_temp.as_user(0); set role authenticated;
select pg_temp.fails('signed out: refused', $$select public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'x')$$, 'sign_in');
reset role; set role anon;
select pg_temp.fails('a visitor can''t ask at all', $$select public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'x')$$, 'permission denied');
reset role; select pg_temp.as_user(1);

-- 3. A good answer goes to every later tap; not after an hour, not when a later read moved the days on.
select pg_temp.finish((select run from runs where n = 1), '{"ok": true, "n": 1}', true);
select pg_temp.check('its own try gets the answer', public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'try-0001') = '{"status": "done", "reply": {"ok": true, "n": 1}}');
select pg_temp.check('another tap gets the same answer', public.statement_read_claim(pg_temp.u(11), array['a', 'b'], 'try-0003') = '{"go": false, "status": "done", "reply": {"ok": true, "n": 1}}');
select pg_temp.check('an older app too', public.statement_read_claim(pg_temp.u(11), array['a', 'b'])->'reply' = '{"ok": true, "n": 1}');
update public.statement_reads set status = 'done', reuse = true, reply = '{"ok": true, "n": 2}', finished_at = now() + interval '1 second' where statement_id = pg_temp.u(11) and run_id <> (select run from runs where n = 1);
select pg_temp.check('a later read of other files: the old answer is out of date', public.statement_read_state(pg_temp.u(11), array['a', 'b'], 'try-0003') = '{"status": "none"}');
delete from public.statement_reads where statement_id = pg_temp.u(11) and run_id <> (select run from runs where n = 1);
select pg_temp.finish((select run from runs where n = 1), '{"ok": true, "n": 1}', true, '61 minutes');
select pg_temp.check('an answer older than an hour is read again', (public.statement_read_claim(pg_temp.u(11), array['a', 'b'], 'try-0004')->>'go')::boolean);

-- 4. A failed read is answered to its own try only.
insert into runs select 2, (public.statement_read_claim(pg_temp.u(11), array['f'], 'try-0010')->>'run')::uuid;
select pg_temp.finish((select run from runs where n = 2), '{"ok": false, "error": "read_failed"}', false);
select pg_temp.check('its own try is told it failed', public.statement_read_state(pg_temp.u(11), array['f'], 'try-0010')->>'status' = 'done');
select pg_temp.check('an older app is never handed a failed read', public.statement_read_state(pg_temp.u(11), array['f'], null)->>'status' = 'none');
select pg_temp.check('the next tap reads again', (public.statement_read_claim(pg_temp.u(11), array['f'], 'try-0011')->>'go')::boolean);
select pg_temp.finish((select run from runs where n = 2), '{"ok": true, "n": 99}', true);
select pg_temp.check('the read that was replaced can''t write over the new one', public.statement_read_state(pg_temp.u(11), array['f'], 'try-0011') = '{"status": "running"}');

-- 5. The server stopped the read: started again once by itself, then it is a failed read.
update public.statement_reads set beat_at = now() - interval '36 seconds' where statement_id = pg_temp.u(11) and try_id = 'try-0011';
select pg_temp.check('quiet for 36 s: lost', public.statement_read_state(pg_temp.u(11), array['f'], 'try-0011') = '{"status": "lost"}');
select pg_temp.check('started again', (public.statement_read_claim(pg_temp.u(11), array['f'], 'try-0011')->>'go')::boolean);
update public.statement_reads set beat_at = now() - interval '36 seconds' where statement_id = pg_temp.u(11) and try_id = 'try-0011';
select pg_temp.check('stopped twice: failed, not a third time', public.statement_read_claim(pg_temp.u(11), array['f'], 'try-0011') = '{"go": false, "status": "done", "reply": {"ok": false, "error": "read_failed"}}');
select pg_temp.check('a new tap may try again', (public.statement_read_claim(pg_temp.u(11), array['f'], 'try-0012')->>'go')::boolean);

-- 6. A typed password: every try is its own read, so a wrong one's "locked" is never the next one's answer.
insert into runs select 3, (public.statement_read_claim(pg_temp.u(11), array['l'], 'try-0020', true)->>'run')::uuid;
select pg_temp.finish((select run from runs where n = 3), '{"ok": true, "problem": "locked"}', true);
select pg_temp.check('the next password is read', (public.statement_read_claim(pg_temp.u(11), array['l'], 'try-0021', true)->>'go')::boolean);
select pg_temp.check('its own try still finds its answer', public.statement_read_state(pg_temp.u(11), array['l'], 'try-0020', true)->'reply'->>'problem' = 'locked');

-- 7. Sent: nothing more to ask. Rows go after a day; and with the statement.
update public.borrower_statements set status = 'complete' where id = pg_temp.u(11);
select pg_temp.check('a statement that was sent: none', public.statement_read_state(pg_temp.u(11), array['l'], 'try-0020', true) = '{"status": "none"}');
update public.statement_reads set started_at = now() - interval '25 hours' where statement_id = pg_temp.u(11);
select public.statement_read_claim(pg_temp.u(12), array['q'], 'try-0030') \g /dev/null
select pg_temp.check('rows are gone after a day', (select count(*) from public.statement_reads where statement_id = pg_temp.u(11)) = 0 and (select count(*) from public.statement_reads) = 2);
delete from public.borrower_statements where id = pg_temp.u(12);
select pg_temp.check('and with the statement', (select count(*) from public.statement_reads) = 0);

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' → ' || coalesce(detail, '') end from results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
