-- Checks for 20261231140000_saw_list_top (run by saw_list_top.sh). Made-up people and papers only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000e01'::uuid $$;
create function pg_temp.d() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000ed1'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
create function pg_temp.saw(p_more jsonb, p_code text default 'short_history', p_type text default 'gcash_history', p_paper text default 'papers_history') returns text language plpgsql as $$
declare v_now jsonb; v_was jsonb; begin
  delete from public.income_documents;
  insert into public.income_documents (id, user_id, doc_type, status, extracted, created_at) values (pg_temp.d(), pg_temp.u(), p_type, 'done', '{"readable": true, "period_start": "2026-12-02", "period_end": "2026-12-23"}'::jsonb || p_more, public.t_now());
  v_now := app_private.paper_saw(pg_temp.u(), p_paper, p_code, pg_temp.d()); v_was := app_private.paper_saw_before(pg_temp.u(), p_paper, p_code, pg_temp.d());
  if v_now - '{top,as_of}'::text[] is distinct from v_was then raise exception 'something else changed: % / %', v_was, v_now; end if;
  return coalesce(v_now ->> 'top', '-') || ' ' || coalesce(v_now ->> 'as_of', '-'); end $$;
select pg_temp.is_(pg_temp.saw('{"list_top": "shown", "as_of": "2026-12-31"}'), 'shown 2026-12-31', 'both facts');
select pg_temp.is_(pg_temp.saw('{"list_top": "not_shown"}', 'old_history', 'bank_statement'), 'not_shown -', 'one of them, a bank, too old');
select pg_temp.is_(pg_temp.saw('{}'), '- -', 'an older read: the same row as before');
select pg_temp.is_(pg_temp.saw('{"list_top": "maybe", "as_of": "yesterday"}'), '- -', 'words we do not know are dropped');
select pg_temp.is_(pg_temp.saw('{"list_top": "shown", "accounts": [{"doc_type": "maya_history"}]}'), '- -', 'two accounts in one send: nothing');
select pg_temp.is_(pg_temp.saw('{"list_top": "shown"}', 'wrong_paper', 'payslip'), '- -', 'another paper: nothing');
select pg_temp.is_((select app_private.papers_history_ok(pg_temp.u()))::text, 'false', 'and it makes nobody done');
\endif
