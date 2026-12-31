-- Checks for 20261231150000_what_the_test_papers_found (run by what_the_test_papers_found.sh). Made-up people and papers only.
\if :{?run_tests}
\if :{?go_on}
\set ON_ERROR_STOP 0
\else
\set ON_ERROR_STOP 1
\endif
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then
    if current_setting('t.go_on') = '1' then return 'NOT OK - ' || p_what || ' (got ' || coalesce(p_got, 'null') || ')'; end if;
    raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if;
  return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000f01'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.fresh(p_today date default '2026-12-31') returns void language plpgsql as $$
begin
  delete from public.income_documents; delete from public.paper_sends; delete from public.rule; perform set_config('t.today', p_today::text, false);
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}]', null);
end $$;
create function pg_temp.send(p_read jsonb, p_type text default 'bank_statement', p_more jsonb default '{}') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); begin
  insert into public.income_documents (id, user_id, doc_type, status, verdict, resend_reason, flags, extracted, created_at)
  values (v, pg_temp.u(), p_type, 'done', p_more ->> 'verdict', p_more ->> 'reason', p_more -> 'flags', '{"readable": true}'::jsonb || p_read, (public.t_today() + time '10:00') at time zone 'Asia/Manila');
  insert into public.paper_sends (user_id, paper, doc_id, created_at) values (pg_temp.u(), 'papers_history', v, public.t_now());
  return v; end $$;
create function pg_temp.done_() returns text language sql stable as $$ select case when app_private.papers_history_ok(pg_temp.u()) then 'done' else 'not' end $$;
create function pg_temp.need() returns text language sql stable as $$
  select coalesce((select string_agg((m ->> 'from') || '..' || (m ->> 'to'), ', ' order by m ->> 'from') from jsonb_array_elements(x -> 'missing') m), '-')
    from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
create function pg_temp.saw(p uuid, p_code text default 'short_history') returns jsonb language sql stable as $$ select app_private.paper_saw(pg_temp.u(), 'papers_history', p_code, p) $$;
-- a list of rows on these pages
create function pg_temp.rows_(variadic p_pages int[]) returns jsonb language sql immutable as $$ select jsonb_agg(jsonb_build_object('page', p, 'date', '2026-11-05', 'amount', -20)) from unnest(p_pages) p $$;
create function pg_temp.no(p_last4 text, p_page int) returns jsonb language sql immutable as $$ select jsonb_build_object('key', 'account_last4', 'value', p_last4, 'page', p_page) $$;
create function pg_temp.bank(a date, z date, p_fields jsonb default '[]', p_more jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('institution', 'Paper Test Bank', 'currency', 'PHP', 'period_start', a, 'period_end', z, 'fields', p_fields, 'transactions', pg_temp.rows_(1, 2)) || p_more $$;
create function pg_temp.other(a date, z date, p_more jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('doc_type', 'bank_statement', 'institution', 'Paper Test Bank', 'currency', 'PHP', 'period_start', a, 'period_end', z, 'transactions', pg_temp.rows_(3, 4)) || p_more $$;
create function pg_temp.two_halves(p_fields jsonb) returns jsonb language sql immutable as $$
  select pg_temp.bank('2026-11-01', '2026-11-15', p_fields, jsonb_build_object('accounts', jsonb_build_array(pg_temp.other('2026-11-16', '2026-11-30')))) $$;

-- ── 1 ── two accounts in one send
select pg_temp.fresh(); create temp table d as select pg_temp.send(pg_temp.two_halves(jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('2222', 3)))) as id;
select pg_temp.is_(pg_temp.done_(), 'not', 'half a month of one account and half of another: not a month');
select pg_temp.is_((select ((pg_temp.saw(id) - '{adds_up,as}'::text[])::text) from d),
  '{"accounts": 2, "account_days": [{"to": "2026-11-15", "days": 15, "from": "2026-11-01", "last4": "1111"}, {"to": "2026-11-30", "days": 15, "from": "2026-11-16", "last4": "2222"}]}', 'the row says whose days are whose');
select pg_temp.is_((select (pg_temp.saw(id) ? 'adds_up')::text from d), 'false', 'and does not say that the rest adds up');
select pg_temp.is_(pg_temp.need(), '2026-11-01..2026-11-15', 'one account''s missing days');
select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-15', jsonb_build_array(pg_temp.no('2222', 1)))) \g /dev/null
select pg_temp.is_(pg_temp.done_(), 'done', 'the other half of that account: done');
select pg_temp.fresh(); select pg_temp.send(pg_temp.two_halves(jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('2222', 3)))); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-15', jsonb_build_array(pg_temp.no('3333', 1))));
select pg_temp.is_(pg_temp.done_(), 'not', 'a third account does not fill it');
select pg_temp.fresh(); select pg_temp.send(pg_temp.two_halves(jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('2222', 3)))); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-30', jsonb_build_array(pg_temp.no('1111', 1))));
select pg_temp.is_(pg_temp.done_(), 'done', 'a whole month of one of them: done');
select pg_temp.fresh(); select pg_temp.send(pg_temp.two_halves('[]'));
select pg_temp.is_(pg_temp.done_(), 'not', 'no numbers printed: still two accounts');
select pg_temp.is_((select string_agg(coalesce(last4, '-') || part, ' ' order by part) from app_private.paper_accounts(pg_temp.two_halves(jsonb_build_array(pg_temp.no('2222', 3))), 'bank_statement')), '-1 22222', 'the only number is on the other one''s page: it is not the first one''s');
select pg_temp.fresh(); select pg_temp.send(pg_temp.two_halves(jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('1111', 3))));
select pg_temp.is_(pg_temp.done_(), 'done', 'the same number on both: one account');
select pg_temp.fresh(); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-15', '[]', jsonb_build_object('accounts', jsonb_build_array(pg_temp.other('2026-11-16', '2026-11-30', '{"institution": "Second Test Bank"}')))));
select pg_temp.is_(pg_temp.done_(), 'not', 'two banks: as before');
-- one list with two numbers on it
select pg_temp.fresh(); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-15', jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('2222', 2)))); select pg_temp.send(pg_temp.bank('2026-11-16', '2026-11-30', jsonb_build_array(pg_temp.no('1111', 1))));
select pg_temp.is_(pg_temp.done_(), 'not', 'one list with two numbers does not add up with a list of one of them');
select pg_temp.send(pg_temp.bank('2026-11-16', '2026-11-30', jsonb_build_array(pg_temp.no('2222', 1), pg_temp.no('1111', 2)))) \g /dev/null
select pg_temp.is_(pg_temp.done_(), 'done', 'but with the same pair it does');
-- one account over two files, with and without its number
select pg_temp.fresh(); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-15', jsonb_build_array(pg_temp.no('1111', 1)))); select pg_temp.send(pg_temp.bank('2026-11-16', '2026-11-30'));
select pg_temp.is_(pg_temp.done_(), 'done', 'two files of one account, one without its number: as before');
-- in another name: still apart from their own
select pg_temp.fresh(); select pg_temp.send(pg_temp.two_halves(jsonb_build_array(pg_temp.no('1111', 1), pg_temp.no('2222', 3))), 'bank_statement', '{"flags": [{"code": "name_mismatch"}]}');
select pg_temp.is_((select string_agg(account, ', ' order by account) from app_private.history_files(pg_temp.u())), 'bank papertestbank PHP no 1111 other name, bank papertestbank PHP no 2222 other name', 'the key keeps "other name" at its end');
-- two months
select set_config('t.two', 'yes', false) \g /dev/null
select pg_temp.fresh(); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-30', jsonb_build_array(pg_temp.no('1111', 1)), jsonb_build_object('accounts', jsonb_build_array(pg_temp.other('2026-12-01', '2026-12-31', jsonb_build_object('fields', jsonb_build_array(pg_temp.no('2222', 3))))))));
select pg_temp.is_(pg_temp.done_(), 'not', 'two months: a month of each of two accounts is not two months');
select pg_temp.fresh(); select pg_temp.send(pg_temp.bank('2026-12-01', '2026-12-31')); select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-30'));
select pg_temp.is_(pg_temp.done_(), 'done', 'two months in two files: as before');
select set_config('t.two', '', false) \g /dev/null

-- ── 2 ── a list that starts in the middle
create function pg_temp.g(a date, z date, p_top text default null) returns jsonb language sql immutable as $$ select jsonb_strip_nulls(jsonb_build_object('period_start', a, 'period_end', z, 'list_top', p_top)) $$;
select pg_temp.fresh(); select pg_temp.send(pg_temp.g('2026-12-02', '2026-12-25', 'not_shown'), 'gcash_history');
select pg_temp.is_(pg_temp.need(), '2026-12-26..2026-12-31', 'the top is not in the photos: the newest days are asked for');
select pg_temp.send(pg_temp.g('2026-11-26', '2026-12-01'), 'gcash_history') \g /dev/null
select pg_temp.is_(pg_temp.done_(), 'not', 'older days do not finish it');
select pg_temp.send(pg_temp.g('2026-12-26', '2026-12-31'), 'gcash_history') \g /dev/null
select pg_temp.is_(pg_temp.done_(), 'done', 'the newest ones do');
select pg_temp.fresh(); select pg_temp.send(pg_temp.g('2026-12-02', '2026-12-25'), 'gcash_history');
select pg_temp.is_(pg_temp.need(), '2026-11-26..2026-12-01', 'no answer from the reader: as before');
select pg_temp.fresh(); select pg_temp.send(pg_temp.g('2026-12-02', '2026-12-25', 'shown'), 'gcash_history');
select pg_temp.is_(pg_temp.need(), '2026-11-26..2026-12-01', 'the top is there: a quiet account, as before');
select pg_temp.send(pg_temp.g('2026-12-10', '2026-12-25', 'not_shown'), 'gcash_history') \g /dev/null
select pg_temp.is_(pg_temp.need(), '2026-11-26..2026-12-01', 'another file shows the top on that same day: that counts');
select pg_temp.fresh(); select pg_temp.send(pg_temp.g('2026-12-02', '2026-12-31', 'not_shown'), 'gcash_history');
select pg_temp.is_(pg_temp.done_(), 'done', 'not shown, but it has the day it was sent: done');

-- ── 3 ── pages missing
select pg_temp.fresh(); truncate d; insert into d select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-30', '[]', '{"unseen": [{"from": "2026-11-15", "to": "2026-11-30"}]}'));
select pg_temp.is_((select concat_ws(' ', s ->> 'from', s ->> 'to', s ->> 'cut') from d, pg_temp.saw(id) s), '2026-11-01 2026-11-14 pages', 'the last pages are missing: the last day we have, and why');
select pg_temp.is_(pg_temp.need(), '2026-11-15..2026-11-30', 'the missing days are the same');
truncate d; insert into d select pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-20', '[]', '{"unseen": [{"from": "2026-11-05", "to": "2026-11-12"}]}'));
select pg_temp.is_((select concat_ws(' ', s ->> 'from', s ->> 'to', s ->> 'cut') from d, pg_temp.saw(id) s), '2026-11-01 2026-11-20', 'a hole in the middle: as before');

-- ── 4 ── only the summary page
create function pg_temp.empty_(p_more jsonb) returns text language plpgsql as $$ declare v uuid; begin perform pg_temp.fresh();
  v := pg_temp.send(pg_temp.bank('2026-11-01', '2026-11-30', '[]', '{"transactions": [], "opening_balance": 100, "closing_balance": 250}'::jsonb || p_more), 'bank_statement', '{"verdict": "resend", "reason": "no_income"}');
  return coalesce(pg_temp.saw(v, 'no_money') ->> 'why', '-'); end $$;
select pg_temp.is_(pg_temp.empty_('{}'), 'no_rows', 'printed days and no rows: a page without its list');
select pg_temp.is_(pg_temp.empty_('{"opening_balance": null, "closing_balance": null}'), 'no_rows', 'also when no balance is printed');
select pg_temp.is_(pg_temp.empty_('{"closing_balance": 100}'), '-', 'the balance did not move: an account with nothing in it');
select pg_temp.is_(pg_temp.empty_('{"transactions": [{"page": 1, "amount": -5}]}'), '-', 'rows, and none coming in: no money, as before');
select pg_temp.is_(pg_temp.empty_('{"period_start": null}'), '-', 'no printed days: nothing is said');
\endif
