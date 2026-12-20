-- Behaviour tests for 20261220180000_signup_payroll_path (switch signup_payroll_path), on ONE throwaway database built
-- by signup_payroll_path.sh: the signup_full_list chain (income_intake.test.sql part 1, 20261128190100, 20261129100000,
-- 20261129200000, income_interview.test.sql part 1, 20261130100000, 20261215210000), then this file's part 1 (the
-- pieces of 20261213190000, 20261216130000 and 20261217020000 the new migration calls), the migration twice, and this
-- file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.row_of(p_user int) returns public.pre_screenings language sql as $$
  select * from public.pre_screenings where user_id = pg_temp.u(p_user) order by created_at desc limit 1 $$;
create or replace function pg_temp.tok(p_user int) returns text language sql as $$
  select (pg_temp.row_of(p_user)).token $$;
create or replace function pg_temp.start(p_user int) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(pg_temp.u(p_user));
  return public.pre_screening_start('Test ' || p_user, null, null, array['v2', 'intake']);
end $$;
create or replace function pg_temp.save(p_user int, p_card text, p_value text) returns text language plpgsql as $$
declare r jsonb;
begin
  begin
    r := public.pre_screening_intake_save(pg_temp.tok(p_user), p_card, p_value::jsonb);
  exception when others then
    return sqlerrm;
  end;
  return r->>'status';
end $$;
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
create or replace function pg_temp.route(p_extra text default '{}') returns text language sql as $$
  select ('{"where":"bank","account":"BPI","when":"twice","days":[15,31],"amount":9000,"who":"employer","from":"Northwind Contact Co."}'::jsonb
          || p_extra::jsonb)::text $$;

update public.telegram_bot_settings set value = (value::jsonb || '{"intake": true}'::jsonb - 'history_all')::text where key = 'prescreen_config';
insert into public.users (id, cs, created_at) select pg_temp.u(n), 15, '2026-11-20+07' from generate_series(301, 330) n;

-- ════ the switch ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('the migration leaves the switch off', (select value = 'off' from public.telegram_bot_settings where key = 'signup_payroll_path'));
select pg_temp.start(301);
select pg_temp.check('switch off: the new row is not stamped', (select intake_reads is null from pg_temp.row_of(301)));
select pg_temp.sw('signup_payroll_path', 'yes');
select pg_temp.start(302);
select pg_temp.check('anything but on or a list: off', (select intake_reads is null from pg_temp.row_of(302)));
select pg_temp.sw('signup_payroll_path', '["00000000-0000-0000-0000-000000000304"]');
select pg_temp.start(303);
select pg_temp.start(304);
select pg_temp.check('a list: someone not on it is not stamped', (select intake_reads is null from pg_temp.row_of(303)));
select pg_temp.check('a list: someone on it is stamped', (select intake_reads->'rules' = '{"payroll": true}'::jsonb from pg_temp.row_of(304)));
select pg_temp.sw('signup_payroll_path', 'on');
select pg_temp.sw('signup_full_list', 'on');
select pg_temp.start(305);
select pg_temp.check('both switches on: both rules, side by side',
  (select intake_reads->'rules' = '{"payroll": true, "full_list": true}'::jsonb from pg_temp.row_of(305)), (select (intake_reads)::text from pg_temp.row_of(305)));
select pg_temp.sw('signup_full_list', 'off');
select pg_temp.start(306);
select pg_temp.check('on: stamped once at the start', (select intake_reads->'rules' = '{"payroll": true}'::jsonb from pg_temp.row_of(306)));
select pg_temp.sw('signup_payroll_path', 'off');
select pg_temp.check('turning it off later does not unstamp a row', (select intake_reads->'rules' = '{"payroll": true}'::jsonb from pg_temp.row_of(306)));

-- ════ answers on an unstamped row: exactly as before ═══════════════════════════════════════════════════
select pg_temp.check('unstamped: jobkind is not a card', pg_temp.save(301, 'jobkind', '{"v":"bpo","company":"Northwind Contact Co."}') = 'bad_card');
select pg_temp.check('unstamped: payroute is not a card', pg_temp.save(301, 'payroute', pg_temp.route()) = 'bad_card');
select pg_temp.check('unstamped: famsend is not a card', pg_temp.save(301, 'famsend', '{"has":"no","amount":null}') = 'bad_card');
select pg_temp.check('unstamped: lands is not a saved card (evidence only, as before)', pg_temp.save(301, 'lands', '"gcash"') = 'bad_card');
select pg_temp.check('unstamped: famname is not a card', pg_temp.save(301, 'famname', '"Rosa"') = 'bad_card');
select pg_temp.check('unstamped: jobstart still not a card', pg_temp.save(301, 'jobstart', '"gt12"') = 'bad_card');
select pg_temp.check('unstamped: an old card saves as before', pg_temp.save(301, 'work', '"job"') = 'saved');

-- ════ answers on a payroll row ═════════════════════════════════════════════════════════════════════════
select pg_temp.check('jobkind saves', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"Northwind Contact Co."}') = 'saved');
select pg_temp.check('jobkind: va saves', pg_temp.save(306, 'jobkind', '{"v":"va","company":"Harbor Remote Staffing"}') = 'saved');
select pg_temp.check('jobkind: "my company" is not a name', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"my company"}') = 'bad_value');
select pg_temp.check('jobkind: "n/a" is not a name', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"n/a"}') = 'bad_value');
select pg_temp.check('jobkind: too long', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"' || repeat('a', 61) || '"}') = 'bad_value');
select pg_temp.check('jobkind: unknown kind', pg_temp.save(306, 'jobkind', '{"v":"nurse","company":"Harbor"}') = 'bad_value');
select pg_temp.check('jobkind: extra key', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"Harbor","x":1}') = 'bad_value');
-- R1 (second review): the pay card's sender is the company on the saved job card, word for word (case and spaces aside).
select pg_temp.check('R1: payroute naming another company than the saved job card is refused', pg_temp.save(306, 'payroute', pg_temp.route()) = 'bad_value');
select pg_temp.check('jobkind back to Northwind saves', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"Northwind Contact Co."}') = 'saved');
select pg_temp.check('R1: payroute from a friend while the company is Northwind is refused', pg_temp.save(306, 'payroute', pg_temp.route('{"from":"Maria Ramos"}')) = 'bad_value');
select pg_temp.check('R1: case and spaces are not a difference', pg_temp.save(306, 'payroute', pg_temp.route('{"from":"  northwind  CONTACT co. "}')) = 'saved');
select pg_temp.check('R1: no job card saved yet: refused', pg_temp.save(305, 'payroute', pg_temp.route()) = 'bad_value');
select pg_temp.check('R6: real links refused as names (t.me, bit.ly, www., a slash after a domain)',
  pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"t.me/xyz"}') = 'bad_value' and pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"bit.ly/abc"}') = 'bad_value'
  and pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"www.x.com"}') = 'bad_value' and pg_temp.save(306, 'famname', '"shop.ph/abc"') = 'bad_value');
-- Review P9: the phone's list, read from the same file (fixtures/name_link_cases.json).
\set link_cases `cat fixtures/name_link_cases.json`
select pg_temp.check('P9: every link on the shared list is refused',
  (select bool_and(not app_private.intake_no_link(x)) from jsonb_array_elements_text((:'link_cases')::jsonb->'refuse') x),
  (select string_agg(x, ' | ') from jsonb_array_elements_text((:'link_cases')::jsonb->'refuse') x where app_private.intake_no_link(x)));
select pg_temp.check('P9: every company name with a dot on the shared list is a name ("OnlineJobs.ph", "Booking.com", "J.CO Donuts")',
  (select bool_and(app_private.intake_no_link(x)) from jsonb_array_elements_text((:'link_cases')::jsonb->'accept') x),
  (select string_agg(x, ' | ') from jsonb_array_elements_text((:'link_cases')::jsonb->'accept') x where not app_private.intake_no_link(x)));
select pg_temp.check('P9: spaces as the phone counts them (tabs, no-break, thin, zero-width)',
  (select bool_and(app_private.intake_name_text(x->>0) = x->>1) from jsonb_array_elements((:'link_cases')::jsonb->'spaces') x));
select pg_temp.sw('signup_payroll_path', 'on');
select pg_temp.start(320);
select pg_temp.sw('signup_payroll_path', 'off');
select pg_temp.check('P9: "OnlineJobs.ph" saves as the company; the pay card''s sender matches it across a no-break space and case',
  pg_temp.save(320, 'jobkind', '{"v":"va","company":"OnlineJobs.ph"}') = 'saved'
  and pg_temp.save(320, 'payroute', pg_temp.route('{"from":"\u00a0onlinejobs.PH\t"}')) = 'saved',
  pg_temp.save(320, 'jobkind', '{"v":"va","company":"OnlineJobs.ph"}') || ' / ' || pg_temp.save(320, 'payroute', pg_temp.route('{"from":"\u00a0onlinejobs.PH\t"}')) || ' / ' || coalesce((pg_temp.row_of(320)).intake_reads::text, 'not stamped'));
select pg_temp.check('P9: a name of one letter between no-break spaces is refused, as on the phone',
  pg_temp.save(320, 'famname', '"\u00a0a\u00a0"') = 'bad_value' and pg_temp.save(320, 'jobkind', '{"v":"va","company":"\u00a0a\u00a0"}') = 'bad_value');
select pg_temp.check('P9: the database''s pattern is the phone''s, character for character',
  position('(://|\]\(|www\.|[a-z0-9-]\.[a-z]{2,}/|(^|[^a-z0-9.-])(t\.me|bit\.ly|wa\.me|m\.me|fb\.me|tinyurl\.com|goo\.gl|cutt\.ly)($|[^a-z0-9-]))' in pg_get_functiondef('app_private.intake_no_link(text)'::regprocedure)) > 0);
select pg_temp.check('payroute saves', pg_temp.save(306, 'payroute', pg_temp.route()) = 'saved');
select pg_temp.check('payroute: "was" is never taken from the phone', pg_temp.save(306, 'payroute', pg_temp.route('{"was":"GCash"}')) = 'bad_value');
select pg_temp.check('payroute: "was" null saves', pg_temp.save(306, 'payroute', pg_temp.route('{"was":null}')) = 'saved');
select pg_temp.check('payroute: a link as the employer is refused', pg_temp.save(306, 'payroute', pg_temp.route('{"from":"Northwind https://x.example"}')) = 'bad_value');
select pg_temp.check('payroute: a markdown link as the employer is refused', pg_temp.save(306, 'payroute', pg_temp.route('{"from":"[Northwind](x)"}')) = 'bad_value');
select pg_temp.check('payroute: a link as the bank is refused', pg_temp.save(306, 'payroute', pg_temp.route('{"account":"BPI://x"}')) = 'bad_value');
select pg_temp.check('jobkind: a link as the company is refused', pg_temp.save(306, 'jobkind', '{"v":"bpo","company":"Northwind ftp://x"}') = 'bad_value');
select pg_temp.check('famname: a markdown link is refused', pg_temp.save(306, 'famname', '"[Rosa](x)"') = 'bad_value');
select pg_temp.check('payroute: gcash with no account saves', pg_temp.save(306, 'payroute', pg_temp.route('{"where":"gcash","account":null}')) = 'saved');
select pg_temp.check('payroute: weekly no days saves', pg_temp.save(306, 'payroute', pg_temp.route('{"when":"weekly","days":[]}')) = 'saved');
select pg_temp.check('payroute: not from the employer', pg_temp.save(306, 'payroute', pg_temp.route('{"who":"family"}')) = 'bad_value');
select pg_temp.check('payroute: "Mama" is not an employer name', pg_temp.save(306, 'payroute', pg_temp.route('{"from":"Mama"}')) = 'bad_value');
select pg_temp.check('payroute: twice needs two days', pg_temp.save(306, 'payroute', pg_temp.route('{"days":[15]}')) = 'bad_value');
select pg_temp.check('payroute: the same day twice', pg_temp.save(306, 'payroute', pg_temp.route('{"days":[15,15]}')) = 'bad_value');
select pg_temp.check('payroute: bank needs a bank name', pg_temp.save(306, 'payroute', pg_temp.route('{"account":null}')) = 'bad_value');
select pg_temp.check('payroute: gcash with a bank name', pg_temp.save(306, 'payroute', pg_temp.route('{"where":"gcash"}')) = 'bad_value');
select pg_temp.check('payroute: over the most', pg_temp.save(306, 'payroute', pg_temp.route('{"amount":2000001}')) = 'bad_value');
select pg_temp.check('payroute: half a peso', pg_temp.save(306, 'payroute', pg_temp.route('{"amount":100.5}')) = 'bad_value');
select pg_temp.check('payroute: day 32', pg_temp.save(306, 'payroute', pg_temp.route('{"days":[15,32]}')) = 'bad_value');
select pg_temp.check('payroute: an extra key', pg_temp.save(306, 'payroute', pg_temp.route('{"note":"x"}')) = 'bad_value');
select pg_temp.check('paymatch: this link''s history file saves',
  pg_temp.save(306, 'paymatch', '{"v":"anyway","path":"' || pg_temp.tok(306) || '/intake-gcash-1.jpg"}') = 'saved');
select pg_temp.check('paymatch: another link''s file', pg_temp.save(306, 'paymatch', '{"v":"ok","path":"' || pg_temp.tok(301) || '/intake-gcash-1.jpg"}') = 'bad_value');
select pg_temp.check('paymatch: not a history file', pg_temp.save(306, 'paymatch', '{"v":"ok","path":"' || pg_temp.tok(306) || '/intake-proof-1.jpg"}') = 'bad_value');
select pg_temp.check('paymatch: unknown tap', pg_temp.save(306, 'paymatch', '{"v":"maybe","path":"' || pg_temp.tok(306) || '/intake-gcash-1.jpg"}') = 'bad_value');
select pg_temp.check('famsend: no saves', pg_temp.save(306, 'famsend', '{"has":"no","amount":null}') = 'saved');
select pg_temp.check('famsend: an amount saves', pg_temp.save(306, 'famsend', '{"has":"yes","amount":3000}') = 'saved');
select pg_temp.check('famsend: yes with 0', pg_temp.save(306, 'famsend', '{"has":"yes","amount":0}') = 'bad_value');
select pg_temp.check('famsend: no with an amount', pg_temp.save(306, 'famsend', '{"has":"no","amount":3000}') = 'bad_value');
-- Sellers and family money on the path: where the money comes in, and who sends it (a first name, refused like the pay card's).
select pg_temp.check('lands: GCash saves on a stamped row', pg_temp.save(306, 'lands', '"gcash"') = 'saved');
select pg_temp.check('lands: cash saves', pg_temp.save(306, 'lands', '"cash"') = 'saved');
select pg_temp.check('lands: anything else is refused', pg_temp.save(306, 'lands', '"paypal"') = 'bad_value');
select pg_temp.check('famname: a first name saves', pg_temp.save(306, 'famname', '"Rosa"') = 'saved');
select pg_temp.check('famname: "Mama" is refused', pg_temp.save(306, 'famname', '"Mama"') = 'bad_value');
select pg_temp.check('famname: "family" is refused', pg_temp.save(306, 'famname', '"family"') = 'bad_value');
select pg_temp.check('famname: one letter is refused', pg_temp.save(306, 'famname', '"R"') = 'bad_value');
select pg_temp.check('famname: not text is refused', pg_temp.save(306, 'famname', '{"name":"Rosa"}') = 'bad_value');
select pg_temp.check('a payroll row takes the full list''s cards too', pg_temp.save(306, 'jobstart', '"gt12"') = 'saved');
select pg_temp.check('a full-list-only row does not take the payroll cards',
  (select pg_temp.sw('signup_full_list', 'on')) is null and (select pg_temp.start(307)) is not null
  and pg_temp.save(307, 'jobkind', '{"v":"bpo","company":"Northwind Contact Co."}') = 'bad_card');
select pg_temp.sw('signup_full_list', 'off');
select pg_temp.check('clearing an answer still works', pg_temp.save(306, 'famsend', null) = 'saved'
  and not ((pg_temp.row_of(306)).draft_intake ? 'famsend'));

-- ════ placement (intake_place) ═════════════════════════════════════════════════════════════════════════
create or replace function pg_temp.place(p_user int, p_profile text) returns jsonb language sql as $$
  select public.intake_place((pg_temp.row_of(p_user)).id, '{"outcome":"result"}'::jsonb, p_profile::jsonb) $$;
select pg_temp.check('placement: the loan form''s pay card switch off: the pay route is not written',
  (pg_temp.place(306, '{"pay_route":' || pg_temp.route() || '}')->'skipped' ? 'pay_route (card off or Indonesia)')
  and (select pay_route is null from public.users where id = pg_temp.u(306)));
select pg_temp.sw('pay_route_card', 'on');
select pg_temp.check('placement: the company never goes in the lender-visible profession',
  (pg_temp.place(306, '{"profession":"Call center / BPO — Northwind Contact Co."}')->'skipped' ? 'profession')
  and (select profession is null from public.users where id = pg_temp.u(306)));
select pg_temp.check('placement: runs and says what it wrote',
  (pg_temp.place(306, '{"pay_route":' || pg_temp.route('{"from":"Northwind   Contact  Co.","days":[31,15]}') || ',"profession":"Call center / BPO","monthly_income":"14_20k"}')->'wrote')
  @> '["pay_route", "profession", "monthly_income"]'::jsonb);
select pg_temp.check('placement: the pay card answer is written as save_pay_route writes it (spaces, days sorted)',
  (select pay_route = '{"where":"bank","account":"BPI","when":"twice","days":[15,31],"amount":9000,"who":"employer","from":"Northwind Contact Co."}'::jsonb
     and pay_route_at is not null from public.users where id = pg_temp.u(306)),
  (select pay_route::text from public.users where id = pg_temp.u(306)));
select pg_temp.check('placement: the payday the due date follows', (select payday_days = '{15,31}'::smallint[] and payday_days_at is not null from public.users where id = pg_temp.u(306)));
select pg_temp.check('placement: the job is the kind only', (select profession = 'Call center / BPO' from public.users where id = pg_temp.u(306)));
select pg_temp.check('placement: not paid in cash: no cash row', not exists (select 1 from public.paid_in_cash_says where user_id = pg_temp.u(306)));
-- Paid in cash: the same side row save_pay_route writes.
do $$ begin perform pg_temp.start(308); end $$;
update public.pre_screenings set intake_reads = '{"rules":{"payroll":true}}'::jsonb where id = (pg_temp.row_of(308)).id;
select pg_temp.check('placement: paid in cash: written',
  (pg_temp.place(308, '{"pay_route":' || pg_temp.route('{"where":"cash","account":null}') || ',"profession":"Virtual assistant"}')->'wrote') @> '["pay_route", "profession"]'::jsonb);
select pg_temp.check('placement: paid in cash writes "I''m paid in cash" too',
  exists (select 1 from public.paid_in_cash_says where user_id = pg_temp.u(308))
  and (select pay_route->>'account' is null and profession = 'Virtual assistant' from public.users where id = pg_temp.u(308)));
-- Indonesia: never written (save_pay_route's rule).
do $$ begin perform pg_temp.start(309); end $$;
update public.pre_screenings set intake_reads = '{"rules":{"payroll":true}}'::jsonb where id = (pg_temp.row_of(309)).id;
update public.users set market = 'ID' where id = pg_temp.u(309);
select pg_temp.check('placement: Indonesia never gets the pay route',
  (pg_temp.place(309, '{"pay_route":' || pg_temp.route() || '}')->'skipped' ? 'pay_route (card off or Indonesia)')
  and (select pay_route is null from public.users where id = pg_temp.u(309)));
select pg_temp.check('placement: a "was" is never written', (pg_temp.place(309, '{"pay_route":' || pg_temp.route('{"was":"GCash"}') || '}')->'skipped' ? 'pay_route'));
select pg_temp.check('placement: the old fields as before', (select monthly_income = '14_20k' from public.users where id = pg_temp.u(306)));
-- Someone who already answered: nothing of theirs is changed.
update public.users set pay_route = '{"where":"gcash"}'::jsonb, pay_route_at = '2026-12-01', payday_days = '{5}', profession = 'Teacher' where id = pg_temp.u(305);
select pg_temp.check('placement: an earlier pay card answer is kept',
  (select pg_temp.place(305, '{"pay_route":' || pg_temp.route() || ',"profession":"Call center / BPO"}')->'skipped' ? 'pay_route (already answered)')
  and (select pay_route = '{"where":"gcash"}'::jsonb and payday_days = '{5}'::smallint[] and profession = 'Teacher' from public.users where id = pg_temp.u(305)));
select pg_temp.check('placement: unstamped rows never write these',
  (select pg_temp.place(301, '{"pay_route":' || pg_temp.route() || ',"profession":"BPO"}')->'skipped' ?& array['pay_route', 'profession'])
  and (select pay_route is null and profession is null from public.users where id = pg_temp.u(301)));
select pg_temp.check('placement: a bad pay card answer is skipped',
  (select pg_temp.place(304, '{"pay_route":' || pg_temp.route('{"who":"family"}') || '}')->'skipped' ? 'pay_route')
  and (select pay_route is null from public.users where id = pg_temp.u(304)));

-- ════ the team's copy of the sign-up answers ═══════════════════════════════════════════════════════════
update public.pre_screenings set intake = draft_intake || '{"famsend":{"has":"yes","amount":3000}}'::jsonb where id = (pg_temp.row_of(306)).id;
select pg_temp.check('team copy: the job, pay card and money to family come through',
  (select private.loan_checkin_for_team(pg_temp.u(306))->'sign_up' ?& array['jobkind', 'payroute', 'famsend', 'lands', 'famname']),
  (select private.loan_checkin_for_team(pg_temp.u(306))::text));
select pg_temp.check('team copy: nobody outside reads it', not has_function_privilege('authenticated', 'private.loan_checkin_for_team(uuid)', 'execute'));

-- ════ who can call the new functions ═══════════════════════════════════════════════════════════════════
select pg_temp.check('nobody outside calls the switch reader',
  not has_function_privilege('authenticated', 'app_private.signup_payroll_path_on(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.signup_payroll_path_on(uuid)', 'execute'));
select pg_temp.check('nobody outside calls the pay card check', not has_function_privilege('authenticated', 'app_private.intake_payroute_ok(jsonb)', 'execute'));
select pg_temp.check('intake_place is for the server only', not has_function_privilege('authenticated', 'public.intake_place(uuid, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.intake_place(uuid, jsonb, jsonb)', 'execute'));

-- ════ the pay check kept apart (review R5) and saved narrowly (P4 / P5 / P6 / R7 / R10) ════
update public.pre_screenings set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object('gcash', jsonb_build_object(
  'path', 'h/intake-gcash-1.jpg', 'status', 'read', 'readable', true, 'asks', '[{"id":"gcash:s0"}]'::jsonb, 'pay_key', '1-aa'))
 where id = (pg_temp.row_of(306)).id;
insert into public.borrower_evidence (user_id, key, value) values
  (pg_temp.u(306), 'income:sender:gcash:1', '{"a": "their answer"}'), (pg_temp.u(306), 'debts:deduction:gcash:1', '{"a": "their answer"}');
select pg_temp.check('intake_pay: a row off the path, or a card that no longer holds that read: nothing kept',
  public.intake_pay_put((pg_temp.row_of(301)).id, 'gcash', 'h/intake-gcash-1.jpg', '{"path": "h/intake-gcash-1.jpg", "check": {}}') = false
  and public.intake_pay_put((pg_temp.row_of(306)).id, 'gcash', 'h/intake-gcash-2.jpg', '{"path": "h/intake-gcash-2.jpg", "check": {}}') = false
  and (select intake_pay is null from pg_temp.row_of(306)));
select pg_temp.check('intake_pay: a part for another read, or another card, is refused',
  (select pg_temp.try($q$select public.intake_pay_put((pg_temp.row_of(306)).id, 'gcash', 'h/intake-gcash-1.jpg', '{"path": "h/other.jpg"}')$q$)) like '%bad_pay%'
  and (select pg_temp.try($q$select public.intake_pay_put((pg_temp.row_of(306)).id, 'bill', 'h/intake-gcash-1.jpg', null)$q$)) like '%bad_pay%');
select pg_temp.check('intake_pay: the history''s check kept for its read; the read itself untouched',
  public.intake_pay_put((pg_temp.row_of(306)).id, 'gcash', 'h/intake-gcash-1.jpg', jsonb_build_object('path', 'h/intake-gcash-1.jpg', 'files_key', '1-aa',
    'check', jsonb_build_object('status', 'matched', 'route', 'R1', 'files_key', '1-aa', 'rows', '[]'::jsonb,
      'unnamed', jsonb_build_object('date', '2026-12-15', 'amount', 9000, 'state', 'payslip_ok', 'ai', jsonb_build_object('verdict', 'wait', 'why', null, 'key', 'K1')))))
  and (select intake_pay->'gcash'->'check'->>'status' = 'matched' and not (intake_reads->'gcash' ? 'payroll_check') and intake_pay->'asked' is null from pg_temp.row_of(306)));
select pg_temp.check('late AI answer: another key is not saved',
  public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K2', '{"verdict": "salary", "why": "x", "key": "K2"}') = false
  and (select intake_pay->'gcash'->'check'->'unnamed'->'ai'->>'verdict' = 'wait' from pg_temp.row_of(306)));
select pg_temp.check('late AI answer: a view with anything but what the phone shows is refused',
  (select pg_temp.try($q$select public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "salary", "why": "x", "key": "K1"}',
     '{"route": "R1", "files": "1-aa", "proof": "", "view": "found", "skip": false, "why": "the AI said"}')$q$)) like '%bad_ai%'
  and (select pg_temp.try($q$select public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "salary", "why": "x", "key": "K1"}',
     '{"route": "R1", "files": "1-aa", "proof": "", "view": "shown", "skip": false}')$q$)) like '%bad_ai%');
select pg_temp.check('late AI answer: saved on its key, "by" with it, the phone''s view on the read; the borrower''s answers about that history stay',
  public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "salary", "why": "Payroll on payday.", "key": "K1"}',
    '{"route": "R1", "files": "1-aa", "proof": "", "view": "found", "skip": false}')
  and (select intake_pay->'gcash'->'check'->>'by' = 'payslip' and intake_pay->'gcash'->'check'->'unnamed'->'ai'->>'verdict' = 'salary'
         and intake_reads->'gcash'->'asks' = '[{"id":"gcash:s0"}]'::jsonb and intake_reads->'gcash'->'pay_view'->>'view' = 'found'
         and not (intake_reads->'gcash' ? 'payroll_check') from pg_temp.row_of(306))
  and (select count(*) = 2 from public.borrower_evidence where user_id = pg_temp.u(306) and key like '%:gcash:%'));
select pg_temp.check('late AI answer: a second answer for the same question is not saved (no longer waiting)',
  public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "not_salary", "why": "x", "key": "K1"}') = false
  and (select intake_pay->'gcash'->'check'->>'by' = 'payslip' from pg_temp.row_of(306)));
select pg_temp.check('late AI answer: a verdict that is not one of the answers, or a key that differs, is refused',
  (select pg_temp.try($q$select public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "wait", "key": "K1"}')$q$)) like '%bad_ai%'
  and (select pg_temp.try($q$select public.intake_pay_ai_save((pg_temp.row_of(306)).id, 'K1', '{"verdict": "salary", "key": "K9"}')$q$)) like '%bad_ai%');
select pg_temp.check('recheck (R7): another history''s files, another pay answer, or an unnamed part changed since: not saved',
  public.intake_pay_unnamed_save((pg_temp.row_of(306)).id, '2-bb', 'R1', (select intake_pay->'gcash'->'check'->'unnamed' from pg_temp.row_of(306)), '{"date": "2026-12-15", "amount": 9000, "state": "amount_off"}') = false
  and public.intake_pay_unnamed_save((pg_temp.row_of(306)).id, '1-aa', 'R2', (select intake_pay->'gcash'->'check'->'unnamed' from pg_temp.row_of(306)), '{"date": "2026-12-15", "amount": 9000, "state": "amount_off"}') = false
  and public.intake_pay_unnamed_save((pg_temp.row_of(306)).id, '1-aa', 'R1', '{"date": "2026-12-15", "amount": 9000, "state": "no_payslip"}', '{"date": "2026-12-15", "amount": 9000, "state": "amount_off"}') = false
  and (select intake_pay->'gcash'->'check'->'unnamed'->>'state' = 'payslip_ok' from pg_temp.row_of(306)));
select pg_temp.check('recheck: the unnamed part replaced on the part it was worked out from, "by" dropped unless the verdict is salary; answers stay',
  public.intake_pay_unnamed_save((pg_temp.row_of(306)).id, '1-aa', 'R1', (select intake_pay->'gcash'->'check'->'unnamed' from pg_temp.row_of(306)), '{"date": "2026-12-15", "amount": 9000, "state": "amount_off"}',
    '{"route": "R1", "files": "1-aa", "proof": "", "view": "not_seen", "skip": false}')
  and (select not (intake_pay->'gcash'->'check' ? 'by') and intake_pay->'gcash'->'check'->'unnamed'->>'state' = 'amount_off'
         and intake_pay->'gcash'->'check'->>'status' = 'matched' and intake_reads->'gcash'->'pay_view'->>'view' = 'not_seen' from pg_temp.row_of(306))
  and public.intake_pay_unnamed_save((pg_temp.row_of(306)).id, '1-aa', 'R1', '{"date": "2026-12-15", "amount": 9000, "state": "amount_off"}',
    '{"date": "2026-12-15", "amount": 9000, "state": "payslip_ok", "ai": {"verdict": "salary", "why": null, "key": "K3"}}', null, true)
  and (select intake_pay->'gcash'->'check'->>'by' = 'payslip' and intake_pay->'asked' = 'true'::jsonb and not (intake_reads->'gcash' ? 'pay_view') from pg_temp.row_of(306))
  and (select count(*) = 2 from public.borrower_evidence where user_id = pg_temp.u(306) and key like '%:gcash:%'));
select pg_temp.check('R10: "asked" stays on the row when another history replaces the part',
  public.intake_pay_put((pg_temp.row_of(306)).id, 'gcash', 'h/intake-gcash-1.jpg', '{"path": "h/intake-gcash-1.jpg", "files_key": "1-aa", "check": {"status": "no_history", "route": "R1"}}')
  and (select intake_pay->'asked' = 'true'::jsonb from pg_temp.row_of(306)));
select pg_temp.check('the pay check''s saves are for the server only',
  not has_function_privilege('authenticated', 'public.intake_pay_ai_save(uuid, text, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.intake_pay_ai_save(uuid, text, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.intake_pay_unnamed_save(uuid, text, text, jsonb, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.intake_pay_unnamed_save(uuid, text, text, jsonb, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.intake_pay_put(uuid, text, text, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.intake_pay_put(uuid, text, text, jsonb, boolean)', 'execute'));

-- ════ review P7: a changed pay answer or company drops the history, its read and its pay check in ONE save ════
select pg_temp.sw('signup_payroll_path', 'on');
do $$ begin perform pg_temp.start(321); end $$;
select pg_temp.sw('signup_payroll_path', 'off');
\set route_cases `cat fixtures/route_change_cases.json`
create or replace function pg_temp.p7_reset(p_route jsonb) returns void language sql as $$
  update public.pre_screenings set
    draft_intake = jsonb_build_object('work', 'job', 'jobkind', jsonb_build_object('v', 'bpo', 'company', p_route->>'from'), 'payroute', p_route,
      'gcash', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'name', 'a.jpg', 'mime', 'image/jpeg', 'size', 1))),
      'paymatch', jsonb_build_object('v', 'ok', 'path', token || '/intake-gcash-1.jpg')),
    intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'status', 'read', 'readable', true, 'pay_key', '1-aa')),
    intake_pay = jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'check', jsonb_build_object('status', 'matched')), 'asked', true)
  where id = (pg_temp.row_of(321)).id $$;
create or replace function pg_temp.p7_run(c jsonb, base jsonb) returns text language plpgsql as $$
declare
  r text;
  s public.pre_screenings;
  gone boolean;
  kept boolean;
begin
  perform pg_temp.p7_reset(base);
  r := pg_temp.save(321, c->>'card', case when c->>'card' = 'jobkind' then jsonb_build_object('v', 'bpo', 'company', c->'value'->>'company') else base || (c->'value') end::text);
  if r <> 'saved' then return 'save: ' || r; end if;
  s := pg_temp.row_of(321);
  gone := not (s.draft_intake ? 'gcash') and not (s.draft_intake ? 'paymatch') and not (s.intake_reads ? 'gcash') and not (coalesce(s.intake_pay, '{}'::jsonb) ? 'gcash');
  kept := (s.draft_intake ? 'gcash') and (s.draft_intake ? 'paymatch') and (s.intake_reads ? 'gcash') and (s.intake_pay ? 'gcash');
  if s.intake_reads->'rules'->'payroll' is distinct from 'true'::jsonb or s.intake_pay->'asked' is distinct from 'true'::jsonb then return 'rules or asked lost'; end if;
  return case when (c->'drops')::boolean and gone then 'ok' when not (c->'drops')::boolean and kept then 'ok' else format('drops=%s gone=%s kept=%s', c->'drops', gone, kept) end;
end $$;
select pg_temp.check('P7: ' || (c->>'why') || case when (c->'drops')::boolean then ' → dropped in the same save' else ' → kept' end,
                     r = 'ok', r)
  from (select c, pg_temp.p7_run(c, (:'route_cases')::jsonb->'base') r from jsonb_array_elements((:'route_cases')::jsonb->'cases') c) x;
select pg_temp.check('P7: the database key is the phone''s payrollRouteKey (base: bank|BPI|twice|15+31|9000|northwind contact co.)',
  app_private.intake_route_key((:'route_cases')::jsonb->'base') = 'bank|BPI|twice|15+31|9000|northwind contact co.'
  and app_private.intake_route_key('{"where":"gcash","account":null,"when":"weekly","days":[],"amount":4000.0,"from":"\u00a0X\t"}') = 'gcash||weekly||4000|x');
select pg_temp.check('P7: the first pay answer on a row (no answer before) drops nothing',
  (select pg_temp.p7_reset((:'route_cases')::jsonb->'base')) is null
  and (select pg_temp.try($q$update public.pre_screenings set draft_intake = draft_intake - 'payroute' where id = (pg_temp.row_of(321)).id$q$)) = 'ok'
  and pg_temp.save(321, 'payroute', ((:'route_cases')::jsonb->'base')::text) = 'saved'
  and (select (intake_reads ? 'gcash') and (intake_pay ? 'gcash') and (draft_intake ? 'gcash') from pg_temp.row_of(321)));

-- R5: what the borrower's own page can fetch. A private part with a marker in every field, then both start functions
-- called the way the phone calls them (as anon, with the borrower's own id as the token's user).
update public.pre_screenings set intake_pay = jsonb_build_object(
    'gcash', jsonb_build_object('path', 'h/intake-gcash-1.jpg', 'files_key', 'SENTINEL-FILES', 'check', jsonb_build_object('status', 'matched', 'route', 'SENTINEL-ROUTE',
      'lines', '[{"sender": "SENTINEL-LINE"}]'::jsonb, 'unnamed', jsonb_build_object('ai', jsonb_build_object('verdict', 'salary', 'why', 'SENTINEL-AI', 'key', 'SENTINEL-KEY')))),
    'proof', jsonb_build_object('path', 'h/p.jpg', 'slip_check', jsonb_build_object('ok', false, 'why', '["SENTINEL-SLIP"]'::jsonb)), 'asked', true),
  -- The server's end keeps the whole check too (evaluateIntake → intake_place): never fetched by the borrower either.
  intake_result = jsonb_build_object('outcome', 'held', 'payroll', jsonb_build_object('why', 'matched', 'check',
    jsonb_build_object('status', 'matched', 'lines', '[{"sender": "SENTINEL-RESULT"}]'::jsonb)))
 where id = (pg_temp.row_of(306)).id;
select (pg_temp.row_of(306)).token as tok306 \gset
select set_config('request.jwt.claim.sub', pg_temp.u(306)::text, false) as claim306 \gset
set role anon;
select public.pre_screening_start('Test 306', null, null, array['v2', 'intake'])::text as start306 \gset
reset role;
-- After Send, the interview page gets the reads too: the same row sent, with its interview started.
update public.pre_screenings set status = 'sent' where id = (pg_temp.row_of(306)).id;
insert into public.intake_interviews (pre_screening_id, user_id) select id, user_id from pg_temp.row_of(306) on conflict do nothing;
set role anon;
select public.pre_screening_interview_start(:'tok306')::text as interview306 \gset
reset role;
update public.pre_screenings set status = 'open' where id = (pg_temp.row_of(306)).id;
select pg_temp.check('R5: pre_screening_start (anon, their own row) returns the reads, never the pay check, the AI''s notes, the paper check or the end''s copy',
  position('h/intake-gcash-1.jpg' in :'start306') > 0 and position('SENTINEL' in :'start306') = 0 and position('intake_pay' in :'start306') = 0, left(:'start306', 300));
select pg_temp.check('R5: pre_screening_interview_start (anon, after Send) returns the reads, never the pay check, the AI''s notes, the paper check or the end''s copy',
  position('h/intake-gcash-1.jpg' in :'interview306') > 0 and position('SENTINEL' in :'interview306') = 0, left(:'interview306', 300));
select name || ': ' || case when ok then 'ok' else 'FAIL ' || coalesce(detail, '') end from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ════ part 1: the pieces the new migration calls that the signup_full_list chain does not have ════════
-- 20261213190000 and 20261216130000: the columns.
alter table public.users add column if not exists payday_days smallint[];
alter table public.users add column if not exists payday_days_at timestamptz;
alter table public.users add column if not exists pay_route jsonb;
alter table public.users add column if not exists pay_route_at timestamptz;
-- 20261215205000: the table the team's copy reads.
create schema if not exists private;
create table if not exists public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, same boolean default false, created_at timestamptz default now());
-- 20261217020000: only the "after Send" branch calls these; this file tests the open link.
create or replace function app_private.pre_screening_takes_papers(s public.pre_screenings) returns boolean language sql stable as $$ select s.status = 'open' $$;
create or replace function app_private.late_paper_read(p_answers jsonb, p_reads jsonb, p_card text) returns jsonb language sql immutable as $$ select null::jsonb $$;
-- 20261216130000 (as live): the loan form's pay card switch; 20261215250000: "I'm paid in cash".
create or replace function app_private.pay_route_card_on() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'pay_route_card'), 'off') = 'on' $$;
-- The borrower's answers about a paper (evidence): the narrow saves must leave them alone.
create table if not exists public.borrower_evidence (user_id uuid, key text, value jsonb);
create table if not exists public.paid_in_cash_says (user_id uuid primary key references public.users(id) on delete cascade, said_at timestamptz not null default now());
\endif
