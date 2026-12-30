-- Checks for 20261230100000_typed_asks (run by typed_asks.sh). Made-up people, ids and papers only.
\if :{?stand_ins}
alter table public.users add column messenger_psid text;
create table public.messenger_meta_links (user_id uuid primary key, meta_psid text not null);
-- the SendPulse contact a Facebook id belongs to
create table public.contact_of (psid text, contact text);
create function public.messenger_contact_for_psid(p text) returns text language sql stable as $$ select c.contact from public.contact_of c where c.psid = p $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.asked(n int, p_paper text) returns int language sql stable as $$
  select (x ->> 'asked')::int from jsonb_array_elements(app_private.still_needed(pg_temp.u(n)) -> 'papers') x where x ->> 'id' = p_paper $$;
create function pg_temp.kept(n int) returns bigint language sql stable as $$ select count(*) from public.typed_asks t where t.user_id = pg_temp.u(n) $$;
insert into public.users (id, market, messenger_psid) values (pg_temp.u(301), 'PH', '30000000301'), (pg_temp.u(302), 'PH', 'sp-302'), (pg_temp.u(303), 'PH', 'sp-303'), (pg_temp.u(304), 'PH', null);
insert into public.messenger_meta_links values (pg_temp.u(302), '30000000302');
insert into public.contact_of values ('30000000303', 'sp-303');
insert into public.rule select pg_temp.u(n), false, '[{"id": "papers_history", "label": "H", "done": false}, {"id": "papers_payslips", "label": "P", "done": false}, {"id": "papers_bill", "kind": "medical", "label": "M", "done": false}]', null from generate_series(301, 303) n;

select public.typed_ask_note('30000000301', now() - interval '3 hours', array['papers_payslips'], 'm1') \g /dev/null
select pg_temp.ok((select a.by = 'team' and a.paper = 'papers_payslips' and a.words = 'typed in the chat' and a.at < now() - interval '2 hours 59 minutes' from app_private.paper_asks(pg_temp.u(301)) a), 'a typed ask is an ask of the team');
select pg_temp.ok(pg_temp.asked(301, 'papers_payslips') = 1 and pg_temp.asked(301, 'papers_history') = 0, 'the list counts it, for that paper only');
select pg_temp.ok((app_private.still_needed(pg_temp.u(301)) -> 'asks' -> 0) @> '{"by": "team", "words": "typed in the chat", "paper": "papers_payslips"}', 'and shows it');
select public.typed_ask_note('30000000301', now() - interval '3 hours', array['papers_payslips'], 'm1') \g /dev/null
select pg_temp.ok(pg_temp.kept(301) = 1 and pg_temp.asked(301, 'papers_payslips') = 1, 'Meta tells us twice: one ask');
select public.typed_ask_note('30000000301', now() - interval '2 hours', array['papers_payslips', 'papers_history', 'papers_payslips'], 'm2') \g /dev/null
select pg_temp.ok(pg_temp.asked(301, 'papers_payslips') = 2 and pg_temp.asked(301, 'papers_history') = 1, 'two papers in one message: each is asked once');
select pg_temp.ok((app_private.still_needed(pg_temp.u(301)) ->> 'asked_24h')::int = 2, 'and the message is one ask');

-- the stop after 3
select pg_temp.ok(app_private.link_stop(pg_temp.u(301), 'papers_payslips', now(), '{"mark": "missing"}') ->> 'mark' = 'missing', 'asked twice: not stopped');
select public.typed_ask_note('30000000301', now() - interval '1 hour', array['papers_payslips'], 'm3') \g /dev/null
select pg_temp.ok(app_private.link_stop(pg_temp.u(301), 'papers_payslips', now(), '{"mark": "missing"}') @> '{"mark": "person", "enough": true}', 'typed 3 times: a person decides');
select pg_temp.ok(app_private.link_stop(pg_temp.u(301), 'papers_history', now(), '{"mark": "missing"}') ->> 'mark' = 'missing', 'the other paper is not stopped');
select public.typed_ask_note('30000000301', now() - interval '25 hours', array['papers_history'], 'm4') \g /dev/null
select pg_temp.ok(pg_temp.asked(301, 'papers_history') = 1, 'older than 24 hours: not counted');

-- who it is
select public.typed_ask_note('30000000302', now(), array['papers_bill_medical'], 'm5') \g /dev/null
select pg_temp.ok(pg_temp.kept(302) = 1 and pg_temp.asked(302, 'papers_bill') = 1, 'found by the link row; the hospital bill counts on its own row');
select public.typed_ask_note('30000000303', now() + interval '1 day', array['papers_history'], 'm6') \g /dev/null
select pg_temp.ok(pg_temp.kept(303) = 1 and pg_temp.asked(303, 'papers_history') = 1, 'found by the SendPulse contact');
select pg_temp.ok((select t.at <= now() from public.typed_asks t where t.mid = 'm6'), 'a time that is not there yet becomes now');
select count(*) as before from public.typed_asks \gset
select public.typed_ask_note('39999999999', now(), array['papers_history'], 'm7'), public.typed_ask_note(null, now(), array['papers_history'], 'm8'), public.typed_ask_note('sp-302', now(), array['papers_history'], 'm9'),
  public.typed_ask_note('30000000301', now(), '{}', 'm10'), public.typed_ask_note('30000000301', now(), null, 'm11'), public.typed_ask_note('30000000301', now(), array['my own words'], 'm12') \g /dev/null
select pg_temp.ok((select count(*) from public.typed_asks) = :before, 'nobody we know, no paper, or words in the place of a paper: nothing is kept');
select pg_temp.ok((select array_agg(c.column_name::text order by c.ordinal_position) from information_schema.columns c where c.table_name = 'typed_asks') = array['id', 'user_id', 'at', 'papers', 'mid', 'created_at'], 'no column for the words');
select pg_temp.ok((select c.relrowsecurity from pg_class c where c.oid = 'public.typed_asks'::regclass) and not has_table_privilege('authenticated', 'public.typed_asks', 'select')
  and has_function_privilege('service_role', 'public.typed_ask_note(text, timestamptz, text[], text)', 'execute')
  and not has_function_privilege('authenticated', 'public.typed_ask_note(text, timestamptz, text[], text)', 'execute')
  and not has_function_privilege('anon', 'public.typed_ask_note(text, timestamptz, text[], text)', 'execute'), 'only the server');
\endif
