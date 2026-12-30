-- Checks for 20261231020000_paid_often_saved (run by paid_often_saved.sh, after the checks of payslips_both_halves). Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000a01'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH'), ('00000000-0000-4000-8000-000000000a02', 'PH');
create function pg_temp.fresh() returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans; delete from public.proof_requests; delete from public.pre_screenings; delete from public.intake_interviews; delete from public.rule;
  update public.users set payday_days = null, payday_days_at = null, paid_often = null, paid_often_at = null;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_payslips", "label": "Payslips for the whole month", "done": false}]', null) $$;
create function pg_temp.tap(p text, p_ago interval default '1 hour') returns void language sql as $$ update public.users set paid_often = p, paid_often_at = now() - p_ago where id = pg_temp.u() $$;
create function pg_temp.said(p_word text, p_ago interval) returns void language sql as $$ insert into public.pre_screenings (user_id, intake, sent_at) values (pg_temp.u(), jsonb_build_object('payday', p_word), now() - p_ago) $$;
create function pg_temp.slip(a date, z date) returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, status, extracted, created_at) values (pg_temp.u(), 'payslip', 'done', jsonb_build_object('readable', true, 'slips', jsonb_build_array(jsonb_build_object('period_start', a, 'period_end', z, 'net_pay', 5))), now() - interval '2 days') $$;
create function pg_temp.ask() returns text language sql stable as $$ select app_private.payslip_ask(pg_temp.u(), false, '2026-12-30')::text $$;

-- ── the function ──
select pg_temp.fresh(); select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.save(p text) returns text language sql as $$ select public.save_paid_often(p)::text $$;
select pg_temp.is_(pg_temp.save('twice'), '{"ok": true, "paid": "twice"}', 'saved');
select pg_temp.ok((select paid_often = 'twice' and paid_often_at > now() - interval '1 minute' from public.users where id = pg_temp.u()), 'the answer and when');
select pg_temp.ok((select paid_often is null and paid_often_at is null from public.users where id = '00000000-0000-4000-8000-000000000a02'), 'nobody else''s');
select pg_temp.is_(concat_ws(' ', pg_temp.save('month'), pg_temp.save('week'), pg_temp.save('day')), '{"ok": true, "paid": "month"} {"ok": true, "paid": "week"} {"ok": true, "paid": "day"}', 'again with another one: it takes its place');
select pg_temp.is_(concat_ws(' ', pg_temp.save('changes'), pg_temp.save(''), pg_temp.save(null), pg_temp.save('Twice')), '{"ok": false, "paid": "day"} {"ok": false, "paid": "day"} {"ok": false, "paid": "day"} {"ok": false, "paid": "day"}', 'none of the four: not saved, and it says so');
select pg_temp.is_((select paid_often from public.users where id = pg_temp.u()), 'day', 'the answer before stays');
select set_config('t.uid', '', false) \g /dev/null
do $$ begin perform public.save_paid_often('twice'); raise exception 'FAILED: saved without a login'; exception when others then if sqlerrm <> 'not signed in' then raise; end if; end $$;
select set_config('t.uid', '00000000-0000-4000-8000-000000000aff', false) \g /dev/null
select pg_temp.is_(pg_temp.save('twice'), '{"ok": false, "paid": null}', 'an account with no row: not saved');
do $$ begin update public.users set paid_often = 'yearly'; raise exception 'FAILED: yearly was kept'; exception when check_violation then null; end $$;
select pg_temp.ok(has_function_privilege('authenticated', 'public.save_paid_often(text)', 'execute') and not has_function_privilege('anon', 'public.save_paid_often(text)', 'execute') and not has_function_privilege('authenticated', 'app_private.how_paid(uuid)', 'execute'), 'only signed in, and how_paid only the server');

-- ── the newest answer wins ──
select pg_temp.fresh(); select pg_temp.tap('week');
select pg_temp.is_(pg_temp.ask(), '{"paid": "week", "paid_tap": true}', 'only the tap');
select pg_temp.said('end', '3 days'); select pg_temp.is_(pg_temp.ask(), '{"paid": "week", "paid_tap": true}', 'newer than the sign-up answer: the tap');
select pg_temp.tap('week', '5 days'); select pg_temp.is_(pg_temp.ask(), '{"paid": "month", "want": [{"to": "2026-11-30", "from": "2026-11-01"}]}', 'older: the sign-up answer, with its days and no tap');
select pg_temp.fresh(); select pg_temp.tap('day'); update public.users set payday_days = '{15,30}', payday_days_at = now() - interval '2 hours' where id = pg_temp.u();
select pg_temp.is_(pg_temp.ask(), '{"paid": "day", "paid_tap": true}', 'newer than their exact days: the tap');
update public.users set payday_days_at = now() where id = pg_temp.u();
select pg_temp.is_(pg_temp.ask()::jsonb ->> 'paid' || coalesce(pg_temp.ask()::jsonb ->> 'paid_tap', ' no tap'), 'twice no tap', 'older: their exact days');
select pg_temp.fresh(); select pg_temp.said('changes', '3 days'); select pg_temp.is_(pg_temp.ask(), '{}', 'it changes, they said');
select pg_temp.tap('twice'); select pg_temp.is_(pg_temp.ask(), '{"paid": "twice", "paid_tap": true}', 'then they tapped twice: that');

-- ── which payslips ──
select pg_temp.fresh(); select pg_temp.tap('twice'); select pg_temp.is_(pg_temp.ask(), '{"paid": "twice", "paid_tap": true}', 'a tap brings no dates');
select pg_temp.slip('2026-12-01', '2026-12-15');
select pg_temp.is_(pg_temp.ask(), '{"paid": "twice", "want": [{"to": "2026-12-15", "from": "2026-12-01", "have": true}, {"to": "2026-11-30", "from": "2026-11-16"}], "paid_tap": true}', 'a payslip we hold does');
select pg_temp.ok((pg_temp.ask()::jsonb - 'paid_tap') = app_private.payslip_ask_before(pg_temp.u(), false, '2026-12-30'), 'the same days as without the tap');
select pg_temp.tap('month'); select pg_temp.is_(pg_temp.ask(), '{"paid": "month"}', 'once a month, and we hold a half: as after that answer at sign-up');
select pg_temp.fresh(); select pg_temp.slip('2026-12-01', '2026-12-15');
select pg_temp.is_(pg_temp.ask()::jsonb ->> 'paid' || coalesce(pg_temp.ask()::jsonb ->> 'paid_tap', ' no tap'), 'twice no tap', 'from a payslip: no tap');

-- ── the rows ──
select pg_temp.fresh(); select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
select pg_temp.save('week') \g /dev/null
select pg_temp.ok((select x ->> 'paid' = 'week' and x -> 'paid_tap' = 'true' from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x)
  and (select x ->> 'paid' = 'week' and x -> 'paid_tap' = 'true' from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') x), 'the one list and the loan form carry it');
update public.users set paid_often = null, paid_often_at = null;
select pg_temp.ok((select not x ? 'paid_tap' from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x), 'no tap: no field');
\endif
