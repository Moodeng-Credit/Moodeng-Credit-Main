-- Checks for 20261230090000_team_link_knows_waiting (run by team_link_knows_waiting.sh, in the database of
-- team_link_no_repeat.test.sql). Made-up people and papers only. The one list is a stand-in: the table "list".
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.row_of(id text, label text, kind text default 'proof') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', id, 'kind', kind, 'label', label, 'hint', null) $$;
-- What the call says: 'made', or the words of the refusal.
create function pg_temp.try(p_user int, p_items jsonb, p_why text default null) returns text language plpgsql as $$
begin
  return case when public.create_proof_request(p_user_id => pg_temp.u(p_user), p_items => p_items, p_send => false, p_why => p_why) ->> 'id' is not null then 'made' end;
exception when others then return sqlerrm; end $$;
create function pg_temp.pay(p_label text default 'Pay account') returns jsonb language sql immutable as $$ select jsonb_build_array(pg_temp.row_of('papers_history', p_label)) $$;
-- One person whose list has one paper, the history, like this.
create function pg_temp.person(n int, p_history jsonb, p_more jsonb default '[]') returns void language sql as $$
  insert into public.users values (pg_temp.u(n));
  insert into public.list values (pg_temp.u(n), jsonb_build_array('{"id": "papers_history", "label": "One month", "done": false, "state": "missing", "asked": 0}'::jsonb || p_history) || p_more) $$;
select set_config('t.uid', pg_temp.u(99)::text, false), set_config('t.admin', 'yes', false) \g /dev/null
\set came '''Already with us and not looked at yet, or a file that may be it is not read yet: Pay account. Say why it is asked for again (10 letters or more).'''
\set often '''Asked for 3 times in the last 24 hours: Pay account. Say why it is asked for again (10 letters or more).'''
\set held '''We already have: Pay account. Say why it is needed again (10 letters or more).'''

select pg_temp.person(101, '{}');
select pg_temp.ok(pg_temp.try(101, pg_temp.pay()) = 'made', 'missing, nothing came in: made');
select pg_temp.person(102, '{"asked": 2, "state": "not_enough", "code": "short_history", "received": null}');
select pg_temp.ok(pg_temp.try(102, pg_temp.pay()) = 'made', 'not enough, asked twice: made');

select pg_temp.person(111, '{"done": true, "state": null, "asked": 5}');
select pg_temp.person(112, '{"state": "reading"}');
select pg_temp.person(113, '{"state": "waiting_team", "asked": 4}');
select pg_temp.person(114, '{"received": {"at": "2026-01-02T03:04:05Z", "door": "documents", "files": 1, "unsure": true}}');
select pg_temp.person(115, '{"asked": 3}');
select pg_temp.ok(pg_temp.try(111, pg_temp.pay()) = :held, 'a: we hold it, also when it was asked often');
select pg_temp.ok(pg_temp.try(112, pg_temp.pay()) = :came, 'b: being read');
select pg_temp.ok(pg_temp.try(113, pg_temp.pay()) = :came, 'b: waits for a person, also when it was asked often');
select pg_temp.ok(pg_temp.try(114, pg_temp.pay()) = :came, 'b: missing, and a file that may be it came in');
select pg_temp.ok(pg_temp.try(115, pg_temp.pay()) = :often, 'c: asked 3 times');
select pg_temp.ok((select bool_and(pg_temp.try(n, pg_temp.pay(), ' too short ') <> 'made') from generate_series(111, 115) n), '9 letters are no reason');
select pg_temp.ok((select count(*) from public.proof_requests q where q.user_id in (select pg_temp.u(n) from generate_series(111, 115) n)) = 0, 'no link was made');
select pg_temp.ok((select bool_and(pg_temp.try(n, jsonb_build_array(pg_temp.row_of('papers_history', 'Send me your history?', 'question'), pg_temp.row_of('wallet', 'Your GCash or Maya, last 30 days'), pg_temp.row_of('work', 'Work'))) = 'made')
  from generate_series(111, 115) n), 'a question, the "as well" row and a row that is no paper are never refused');
delete from public.proof_requests;
select pg_temp.ok((select bool_and(pg_temp.try(n, pg_temp.pay(), '  The file stops too early.  ') = 'made') from generate_series(111, 115) n), 'with a reason: made, all five');
select pg_temp.ok((select bool_and(q.why_again = 'The file stops too early.') and count(*) = 5 from public.proof_requests q), 'the reason is kept, trimmed');

-- Several at once: the first of a, b, c, each with its own rows
select pg_temp.person(121, '{"asked": 3}', '[{"id": "papers_payslips", "label": "P", "done": false, "state": "waiting_team"}, {"id": "papers_gscore", "label": "G", "done": true}, {"id": "papers_electric", "label": "E", "done": false, "state": "missing", "asked": 0}]');
create temp table rows_of as select pg_temp.row_of('cf_gscore', 'GScore') as g, pg_temp.row_of('cf_payslips', 'Payslips') as p, pg_temp.row_of('papers_history', 'Pay account') as h, pg_temp.row_of('papers_electric', 'Electric') as e;
select pg_temp.ok(pg_temp.try(121, jsonb_build_array(h, p, g, e)) = 'We already have: GScore. Say why it is needed again (10 letters or more).', 'all of them: the one we hold is said') from rows_of;
select pg_temp.ok(pg_temp.try(121, jsonb_build_array(h, p, e)) = 'Already with us and not looked at yet, or a file that may be it is not read yet: Payslips. Say why it is asked for again (10 letters or more).', 'then the one that came in') from rows_of;
select pg_temp.ok(pg_temp.try(121, jsonb_build_array(h, e)) = :often, 'then the one asked 3 times') from rows_of;
select pg_temp.ok(pg_temp.try(121, jsonb_build_array(e)) = 'made', 'the rest: made') from rows_of;

-- An open link comes first, the medical bill is its own paper, and a list that can not be read stops nobody
select pg_temp.ok(pg_temp.try(112, pg_temp.pay()) = 'They already have a link that asks for: Pay account. Send that link again.'
  and pg_temp.try(112, pg_temp.pay(), 'a very good reason') like 'They already have a link%', 'on an open link already: that is said first, and a reason does not open it');
select pg_temp.person(131, '{}', '[{"id": "papers_bill", "kind": "medical", "label": "M", "done": false, "state": "waiting_team"}]');
select pg_temp.ok(pg_temp.try(131, jsonb_build_array(pg_temp.row_of('cf_bills', 'The bill'))) = 'made', 'a medical bill that waits does not hold back the ordinary bill');
select pg_temp.ok(pg_temp.try(131, jsonb_build_array(pg_temp.row_of('papers_bill', 'The prescription or hospital bill'))) like 'Already with us and not looked at yet,%', 'the medical bill itself does wait');
select pg_temp.person(132, '{"state": "reading"}');
update public.list set broken = true where user_id = pg_temp.u(132);
select pg_temp.person(133, '{"asked": "many"}');
set client_min_messages = error;
select pg_temp.ok(pg_temp.try(132, pg_temp.pay()) = 'made' and pg_temp.try(133, pg_temp.pay()) = 'made', 'the list can not be read, or has a shape we do not know: the link is still made');
reset client_min_messages;
select pg_temp.ok((select count(*) from pg_proc p where p.proname = 'create_proof_request') = 1
  and not has_function_privilege('anon', 'public.create_proof_request(uuid, jsonb, text, boolean, text)', 'execute')
  and has_function_privilege('authenticated', 'public.create_proof_request(uuid, jsonb, text, boolean, text)', 'execute'), 'one function, and who may run it');
