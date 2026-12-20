-- Behaviour tests for 20261220190000_signup_payroll_abroad (part 2 of the sign-up payroll path, switch signup_payroll_path),
-- on ONE throwaway database built by signup_payroll_abroad.sh: signup_payroll_path.sh's chain with 20261220180000, this
-- file's part 1, the new migration twice, then this file with -v run_tests=1 and -v fx=<the counts fixture>. Expected
-- last line "N/N passed". Everyone here is made up (numbered); the counts rows are evaluateIntake's own output
-- (fixtures/signup_payroll_counts.json, checked against the code by src/test/signupPayrollAbroad.test.ts).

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
create or replace function pg_temp.draft(p_user int) returns jsonb language sql as $$ select (pg_temp.row_of(p_user)).draft_intake $$;
-- Called as an app user (role authenticated, auth.uid() = p_user), the error text or the answer.
create or replace function pg_temp.tap(p_user int, p_row uuid) returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(p_user));
  begin
    set local role authenticated;
    r := public.intake_same_company(p_row);
    reset role;
  exception when others then
    reset role;
    return sqlerrm;
  end;
  return r->>'status';
end $$;
create or replace function pg_temp.counts(p_user int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(p_user));
  begin
    set local role authenticated;
    r := public.intake_payroll_counts();
    reset role;
  exception when others then
    reset role;
    return jsonb_build_object('error', sqlerrm);
  end;
  return r;
end $$;
create or replace function pg_temp.abroad(p_extra text default '{}') returns text language sql as $$
  select ('{"via":"wise","client":"Brightline Studio LLC","where":"gcash","account":null,"when":"twice","days":[15,31],"amount":13500}'::jsonb
          || p_extra::jsonb)::text $$;
create or replace function pg_temp.route(p_extra text default '{}') returns text language sql as $$
  select ('{"where":"bank","account":"BPI","when":"twice","days":[15,31],"amount":9000,"who":"employer","from":"Northwind Contact Co."}'::jsonb
          || p_extra::jsonb)::text $$;

update public.telegram_bot_settings set value = (value::jsonb || '{"intake": true}'::jsonb - 'history_all')::text where key = 'prescreen_config';
insert into public.users (id, cs, created_at, display_name) select pg_temp.u(n), 15, '2026-11-20+07', 'Person ' || n from generate_series(401, 440) n;
insert into public.test_admins (user_id) values (pg_temp.u(440));

-- ════ the switch stays as Part 1 left it ═════════════════════════════════════════════════════════════════
select pg_temp.check('the switch is still off', (select value = 'off' from public.telegram_bot_settings where key = 'signup_payroll_path'));
select pg_temp.start(401);
select pg_temp.sw('signup_payroll_path', 'on');
select pg_temp.start(402);
select pg_temp.start(403);
select pg_temp.start(404);
select pg_temp.sw('signup_payroll_path', 'off');
select pg_temp.check('stamped rows for the tests', (select bool_and(intake_reads->'rules'->'payroll' = 'true'::jsonb) from public.pre_screenings where user_id in (pg_temp.u(402), pg_temp.u(403), pg_temp.u(404))));

-- ════ unstamped: not cards at all ════════════════════════════════════════════════════════════════════════
select pg_temp.check('unstamped: payer is not a card', pg_temp.save(401, 'payer', '"abroad"') = 'bad_card');
select pg_temp.check('unstamped: abroad is not a card', pg_temp.save(401, 'abroad', pg_temp.abroad()) = 'bad_card');
select pg_temp.check('unstamped: an old card saves as before', pg_temp.save(401, 'work', '"job"') = 'saved');

-- ════ "Who pays you?" and a client abroad ════════════════════════════════════════════════════════════════
select pg_temp.check('payer: only here or abroad', pg_temp.save(402, 'payer', '"both"') = 'bad_value');
select pg_temp.check('abroad: refused before "a client abroad" is picked', pg_temp.save(402, 'abroad', pg_temp.abroad()) = 'bad_value');
select pg_temp.check('jobkind saves', pg_temp.save(402, 'jobkind', '{"v":"va","company":"Northwind Contact Co."}') = 'saved');
select pg_temp.check('payroute saves for a company here (no payer yet: an older row)', pg_temp.save(402, 'payroute', pg_temp.route()) = 'saved');
select pg_temp.check('paymatch saves', pg_temp.save(402, 'paymatch', '{"v":"anyway","path":"' || pg_temp.tok(402) || '/intake-gcash-1.jpg"}') = 'saved');
select pg_temp.check('payer abroad saves', pg_temp.save(402, 'payer', '"abroad"') = 'saved');
select pg_temp.check('payer abroad drops the pay card and "Your pay"', (select not (d ? 'payroute') and not (d ? 'paymatch') and d->>'payer' = 'abroad' and d ? 'jobkind' from pg_temp.draft(402) d));
select pg_temp.check('payroute refused while abroad is picked', pg_temp.save(402, 'payroute', pg_temp.route()) = 'bad_value');
select pg_temp.check('paymatch refused while abroad is picked', pg_temp.save(402, 'paymatch', '{"v":"ok","path":"' || pg_temp.tok(402) || '/intake-gcash-1.jpg"}') = 'bad_value');
select pg_temp.check('abroad saves', pg_temp.save(402, 'abroad', pg_temp.abroad()) = 'saved');
select pg_temp.check('abroad: kept as typed', (select d->'abroad' = pg_temp.abroad()::jsonb from pg_temp.draft(402) d));
select pg_temp.check('abroad: each service on the list', (select bool_and(pg_temp.save(402, 'abroad', pg_temp.abroad('{"via":"' || v || '"}')) = 'saved') from unnest(array['wise', 'paypal', 'payoneer', 'upwork', 'remit', 'bank']) v));
select pg_temp.check('abroad: a service not on the list', pg_temp.save(402, 'abroad', pg_temp.abroad('{"via":"crypto"}')) = 'bad_value');
select pg_temp.check('abroad: "my client" is not a name', pg_temp.save(402, 'abroad', pg_temp.abroad('{"client":"my client"}')) = 'bad_value');
select pg_temp.check('abroad: a link as the client', pg_temp.save(402, 'abroad', pg_temp.abroad('{"client":"pay.me/brightline"}')) = 'bad_value');
select pg_temp.check('abroad: no client', pg_temp.save(402, 'abroad', pg_temp.abroad('{"client":null}')) = 'bad_value');
select pg_temp.check('abroad: twice a month needs two days', pg_temp.save(402, 'abroad', pg_temp.abroad('{"days":[15]}')) = 'bad_value');
select pg_temp.check('abroad: no amount', pg_temp.save(402, 'abroad', pg_temp.abroad('{"amount":0}')) = 'bad_value');
select pg_temp.check('abroad: an extra key (who)', pg_temp.save(402, 'abroad', pg_temp.abroad('{"who":"employer"}')) = 'bad_value');
select pg_temp.check('abroad: into a bank with its name', pg_temp.save(402, 'abroad', pg_temp.abroad('{"where":"bank","account":"BDO"}')) = 'saved');
select pg_temp.check('abroad: a link as the account', pg_temp.save(402, 'abroad', pg_temp.abroad('{"where":"bank","account":"bdo.com.ph/x"}')) = 'bad_value');
select pg_temp.check('payer here saves', pg_temp.save(402, 'payer', '"here"') = 'saved');
select pg_temp.check('payer here drops the client-abroad answer', (select not (d ? 'abroad') and d->>'payer' = 'here' from pg_temp.draft(402) d));
select pg_temp.check('payroute saves again for a company here', pg_temp.save(402, 'payroute', pg_temp.route()) = 'saved');
select pg_temp.check('clearing payer keeps the rest', pg_temp.save(402, 'payer', 'null') = 'saved' and (select not (d ? 'payer') and d ? 'payroute' from pg_temp.draft(402) d));

-- Review A7: a payer answer cleared by a direct call takes the client-abroad answer with it.
select pg_temp.check('A7: abroad picked and answered', pg_temp.save(402, 'payer', '"abroad"') = 'saved' and pg_temp.save(402, 'abroad', pg_temp.abroad()) = 'saved');
select pg_temp.check('A7: payer cleared: the abroad answer goes too', pg_temp.save(402, 'payer', 'null') = 'saved' and (select not (d ? 'payer') and not (d ? 'abroad') from pg_temp.draft(402) d));
select pg_temp.check('A7: the abroad card is refused with no payer', pg_temp.save(402, 'abroad', pg_temp.abroad()) = 'bad_value');

-- Review A3: changing "Who pays you?" drops the history and "Your pay" (asked again); the same answer again keeps them.
create or replace function pg_temp.put_history(p_user int) returns void language sql as $$
  update public.pre_screenings
     set draft_intake = draft_intake || jsonb_build_object(
           'gcash', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 1))),
           'paymatch', jsonb_build_object('v', 'anyway', 'path', token || '/intake-gcash-1.jpg')),
         -- Review B2: the history's read and its private pay check, as the reads leave them.
         intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'status', 'read', 'readable', true, 'monthly_php', 27000)),
         intake_pay = coalesce(intake_pay, '{}'::jsonb) || jsonb_build_object('asked', true, 'gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'files_key', '1-x', 'check', jsonb_build_object('status', 'matched')))
   where id = (pg_temp.row_of(p_user)).id $$;
create or replace function pg_temp.has_history_read(p_user int) returns boolean language sql as $$
  select coalesce(intake_reads ? 'gcash', false) or coalesce(intake_pay ? 'gcash', false) from public.pre_screenings where id = (pg_temp.row_of(p_user)).id $$;
select pg_temp.put_history(402);
select pg_temp.check('A3: no answer = here; "here" again keeps the history', pg_temp.save(402, 'payer', '"here"') = 'saved' and (select d ? 'gcash' and d ? 'paymatch' from pg_temp.draft(402) d));
select pg_temp.check('B2: the same answer again keeps the history''s read and its check', pg_temp.has_history_read(402));
select pg_temp.check('A3: here → abroad: the history and "Your pay" go', pg_temp.save(402, 'payer', '"abroad"') = 'saved' and (select not (d ? 'gcash') and not (d ? 'paymatch') from pg_temp.draft(402) d));
select pg_temp.check('B2: here → abroad: the history''s read and its private check go in the same save ("asked once" stays)',
  not pg_temp.has_history_read(402) and (select intake_pay->'asked' = 'true'::jsonb from public.pre_screenings where id = (pg_temp.row_of(402)).id));
select pg_temp.put_history(402);
select pg_temp.check('A3: abroad again keeps the history', pg_temp.save(402, 'payer', '"abroad"') = 'saved' and (select d ? 'gcash' from pg_temp.draft(402) d));
select pg_temp.check('A3: abroad → here: the history goes', pg_temp.save(402, 'payer', '"here"') = 'saved' and (select not (d ? 'gcash') and not (d ? 'paymatch') from pg_temp.draft(402) d));
select pg_temp.check('B2: abroad → here: the history''s read and its check go too', not pg_temp.has_history_read(402));
select pg_temp.put_history(402);
select pg_temp.save(402, 'payer', '"abroad"');
select pg_temp.put_history(402);
select pg_temp.check('A3: abroad → cleared (= here): the history goes', pg_temp.save(402, 'payer', 'null') = 'saved' and (select not (d ? 'gcash') from pg_temp.draft(402) d));
select pg_temp.check('B2: abroad → cleared: the history''s read and its check go too', not pg_temp.has_history_read(402));
select pg_temp.check('A3: the job answer stays through it all', (select d->'jobkind'->>'company' = 'Northwind Contact Co.' from pg_temp.draft(402) d));

-- Review A8 (corrected): the cards refuse a company or client name only when nothing but a legal form is left; the
-- own-word check is for the team's decisions only. One list with the phone (fixtures/own_word_cases.json).
\set own_cases `cat fixtures/own_word_cases.json`
select pg_temp.check('A8: every "refuse" name has nothing left but a legal form',
  (select bool_and(not app_private.intake_name_left_ok(x)) from jsonb_array_elements_text((:'own_cases')::jsonb->'refuse') x));
select pg_temp.check('A8: every "accept" name is a name',
  (select bool_and(app_private.intake_name_left_ok(x)) from jsonb_array_elements_text((:'own_cases')::jsonb->'accept') x));
select pg_temp.check('A8: every "no_own_word" name is accepted by the cards and has no word of its own (team checks)',
  (select bool_and(app_private.intake_name_left_ok(x) and not app_private.intake_own_word_ok(x)) from jsonb_array_elements_text((:'own_cases')::jsonb->'no_own_word') x));
select pg_temp.check('B1: the words of each name are the phone''s (payroll.ts nameLeft)',
  (select bool_and(app_private.intake_company_tokens(k) = array(select jsonb_array_elements_text(v))) from jsonb_each((:'own_cases')::jsonb->'tokens') t(k, v)),
  (select string_agg(k || '=' || app_private.intake_company_tokens(k)::text, ' ') from jsonb_each((:'own_cases')::jsonb->'tokens') t(k, v) where app_private.intake_company_tokens(k) <> array(select jsonb_array_elements_text(v))));
select pg_temp.check('B1: client "J&T" saves', pg_temp.save(403, 'payer', '"abroad"') = 'saved' and pg_temp.save(403, 'abroad', pg_temp.abroad('{"client":"J&T"}')) = 'saved');
select pg_temp.check('B1: company "P&G" saves', pg_temp.save(403, 'jobkind', '{"v":"other","company":"P&G"}') = 'saved');
select pg_temp.check('B1: company "株式会社" saves', pg_temp.save(403, 'jobkind', '{"v":"other","company":"株式会社"}') = 'saved');
select pg_temp.check('B1: company "A" refused', pg_temp.save(403, 'jobkind', '{"v":"other","company":"A"}') = 'bad_value');
select pg_temp.check('B1: "J&T" has a word of its own (a Same company pair of it is allowed)', app_private.intake_own_word_ok('J&T') and app_private.intake_own_word_ok('E&E Corp'));
select pg_temp.check('A8: client "Inc" refused', pg_temp.save(403, 'payer', '"abroad"') = 'saved' and pg_temp.save(403, 'abroad', pg_temp.abroad('{"client":"Inc"}')) = 'bad_value');
select pg_temp.check('A8: client "Philippines Inc" refused', pg_temp.save(403, 'abroad', pg_temp.abroad('{"client":"Philippines Inc"}')) = 'bad_value');
select pg_temp.check('A8: client "Global Services" saves', pg_temp.save(403, 'abroad', pg_temp.abroad('{"client":"Global Services"}')) = 'saved');
select pg_temp.check('A8: client "Brightline LLC" saves', pg_temp.save(403, 'abroad', pg_temp.abroad('{"client":"Brightline LLC"}')) = 'saved');
select pg_temp.check('A8: company "Inc" refused', pg_temp.save(403, 'jobkind', '{"v":"bpo","company":"Inc"}') = 'bad_value');
select pg_temp.check('A8: company "Co. Ltd" refused', pg_temp.save(403, 'jobkind', '{"v":"bpo","company":"Co. Ltd"}') = 'bad_value');
select pg_temp.check('A8: company "N. Contact Co." saves', pg_temp.save(403, 'jobkind', '{"v":"bpo","company":"N. Contact Co."}') = 'saved');
select pg_temp.check('A8: company "Cebu Pacific" saves', pg_temp.save(403, 'jobkind', '{"v":"other","company":"Cebu Pacific"}') = 'saved');
select pg_temp.check('A8: company "Customer Care Asia" saves', pg_temp.save(403, 'jobkind', '{"v":"bpo","company":"Customer Care Asia"}') = 'saved');
select pg_temp.check('A8: company "Cebu Pacific Air" saves', pg_temp.save(403, 'jobkind', '{"v":"other","company":"Cebu Pacific Air"}') = 'saved');
select pg_temp.check('A8: nobody outside calls either name check',
  not has_function_privilege('authenticated', 'app_private.intake_own_word_ok(text)', 'execute') and not has_function_privilege('anon', 'app_private.intake_own_word_ok(text)', 'execute')
  and not has_function_privilege('anon', 'app_private.intake_company_tokens(text)', 'execute') and not has_function_privilege('authenticated', 'app_private.intake_company_tokens(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.intake_name_left_ok(text)', 'execute') and not has_function_privilege('anon', 'app_private.intake_name_left_ok(text)', 'execute'));
select pg_temp.check('intake_place unchanged by this file (no users.pay_route for a client abroad: it only takes who = employer)',
  (select md5(prosrc) = 'bfa34cb3fe93c4e8b80ef16cdff5d21f' from pg_proc where oid = 'public.intake_place(uuid, jsonb, jsonb)'::regprocedure),
  (select md5(prosrc) from pg_proc where oid = 'public.intake_place(uuid, jsonb, jsonb)'::regprocedure));

-- ════ Same company: team only ═══════════════════════════════════════════════════════════════════════════
select pg_temp.check('the pairs table: row security on', (select relrowsecurity from pg_class where oid = 'public.intake_company_pairs'::regclass));
select pg_temp.check('the pairs table: no policies', not exists (select 1 from pg_policies where tablename = 'intake_company_pairs'));
select pg_temp.check('the pairs table: anon cannot read or write it',
  not has_table_privilege('anon', 'public.intake_company_pairs', 'select') and not has_table_privilege('anon', 'public.intake_company_pairs', 'insert')
  and not has_table_privilege('anon', 'public.intake_company_pairs', 'update') and not has_table_privilege('anon', 'public.intake_company_pairs', 'delete'));
select pg_temp.check('the pairs table: signed-in users cannot read or write it',
  not has_table_privilege('authenticated', 'public.intake_company_pairs', 'select') and not has_table_privilege('authenticated', 'public.intake_company_pairs', 'insert')
  and not has_table_privilege('authenticated', 'public.intake_company_pairs', 'update') and not has_table_privilege('authenticated', 'public.intake_company_pairs', 'delete'));
select pg_temp.check('the server reads it', has_table_privilege('service_role', 'public.intake_company_pairs', 'select'));
select pg_temp.check('anon cannot call the tap, the counts, the list or Remove',
  not has_function_privilege('anon', 'public.intake_same_company(uuid)', 'execute') and not has_function_privilege('anon', 'public.intake_payroll_counts()', 'execute')
  and not has_function_privilege('anon', 'public.intake_company_pairs_list()', 'execute') and not has_function_privilege('anon', 'public.intake_company_pair_remove(bigint)', 'execute'));
select pg_temp.check('nobody outside calls the client-abroad check',
  not has_function_privilege('authenticated', 'app_private.intake_abroad_ok(jsonb)', 'execute') and not has_function_privilege('anon', 'app_private.intake_abroad_ok(jsonb)', 'execute'));

-- Rows held for another employer on the payslip (as the server leaves them), one unstamped, one without the flag.
update public.pre_screenings
   set intake = jsonb_build_object('jobkind', jsonb_build_object('v', 'bpo', 'company', 'Northwind Contact Co.')),
       -- Review A4: the raw read is NOT what the flag compared (an older file); the saved result's names are.
       intake_reads = intake_reads || '{"proof": {"employer": "OLD PAPER TRADING CORP"}}'::jsonb,
       intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: the company they typed is not the employer on the payslip"],
                         "payroll": {"company": "Northwind Contact Co.", "employer": "HELIX OUTSOURCING SOLUTIONS INC", "why": "matched"}}'::jsonb,
       status = 'sent'
 where id = (pg_temp.row_of(403)).id;
update public.pre_screenings
   set intake = jsonb_build_object('jobkind', jsonb_build_object('v', 'bpo', 'company', 'Northwind Contact Co.')),
       intake_reads = intake_reads || '{"proof": {"employer": "NORTHWIND CONTACT CO INC"}}'::jsonb,
       intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: pay seen in the history, but on another day, another amount or from another sender"]}'::jsonb
 where id = (pg_temp.row_of(404)).id;
update public.pre_screenings
   set intake = jsonb_build_object('jobkind', jsonb_build_object('v', 'bpo', 'company', 'Northwind Contact Co.')),
       intake_reads = '{"proof": {"employer": "HELIX OUTSOURCING SOLUTIONS INC"}}'::jsonb,
       intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: the company they typed is not the employer on the payslip"],
                         "payroll": {"company": "Northwind Contact Co.", "employer": "HELIX OUTSOURCING SOLUTIONS INC", "why": "matched"}}'::jsonb
 where id = (pg_temp.row_of(401)).id;
-- Review A9: a stamped row held for another employer whose typed name has no word of its own.
insert into public.users (id, cs, created_at) values (pg_temp.u(441), 15, '2026-11-20+07');
select pg_temp.sw('signup_payroll_path', 'on');
select pg_temp.start(441);
select pg_temp.sw('signup_payroll_path', 'off');
update public.pre_screenings
   set intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: the company they typed is not the employer on the payslip"],
                         "payroll": {"company": "N. Contact Co.", "employer": "NORTHWIND CONTACT CO INC", "why": "matched"}}'::jsonb
 where id = (pg_temp.row_of(441)).id;
create temp table before_tap as select id, to_jsonb(p) as row from public.pre_screenings p;
grant all on before_tap to authenticated;

select pg_temp.check('the tap: not an admin', pg_temp.tap(403, (pg_temp.row_of(403)).id) = 'Admins only');
select pg_temp.check('the tap: no one signed in', pg_temp.tap(null, (pg_temp.row_of(403)).id) = 'Admins only');
select pg_temp.check('the tap: an unstamped row', pg_temp.tap(440, (pg_temp.row_of(401)).id) = 'not a payroll-path row');
select pg_temp.check('the tap: a stamped row without the flag', pg_temp.tap(440, (pg_temp.row_of(404)).id) = 'not held for another employer on the payslip');
select pg_temp.check('the tap: a row that does not exist', pg_temp.tap(440, gen_random_uuid()) = 'not found');
select pg_temp.check('nothing saved by the refused taps', not exists (select 1 from public.intake_company_pairs));
select pg_temp.check('A9: names too general to pair: refused with that message, nothing saved',
  pg_temp.tap(440, (pg_temp.row_of(441)).id) = 'These names are too general to pair' and not exists (select 1 from public.intake_company_pairs));
select pg_temp.check('the tap: an admin on the held row', pg_temp.tap(440, (pg_temp.row_of(403)).id) = 'saved');
select pg_temp.check('A4: the pair is the two names the flag compared (the saved result), never the raw read',
  (select said = 'Northwind Contact Co.' and seen = 'HELIX OUTSOURCING SOLUTIONS INC' from public.intake_company_pairs));
select pg_temp.check('the pair: the names, the row, who',
  (select said = 'Northwind Contact Co.' and seen = 'HELIX OUTSOURCING SOLUTIONS INC' and source_id = (pg_temp.row_of(403)).id
          and made_by = pg_temp.u(440) and made_by_name = 'Person 440' and made_at is not null
     from public.intake_company_pairs));
select pg_temp.check('the tap again: already, still one pair', pg_temp.tap(440, (pg_temp.row_of(403)).id) = 'already' and (select count(*) = 1 from public.intake_company_pairs));
select pg_temp.check('the tap changes no pre-screening (the held row stays held: the team decides it by hand)',
  not exists (select 1 from public.pre_screenings p join before_tap b using (id) where to_jsonb(p) is distinct from b.row));

-- Review A4: "Company pairs" on the admin page, with Remove (admins only; the row stays; removed = never used).
create or replace function pg_temp.call(p_user int, p_sql text) returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(p_user));
  begin
    set local role authenticated;
    execute p_sql into r;
    reset role;
  exception when others then
    reset role;
    return sqlerrm;
  end;
  return r::text;
end $$;
select pg_temp.check('the list: not an admin', pg_temp.call(403, 'select public.intake_company_pairs_list()') = 'Admins only');
select pg_temp.check('the list: an admin sees the pair',
  (select (x->>'said') = 'Northwind Contact Co.' and (x->>'seen') = 'HELIX OUTSOURCING SOLUTIONS INC' and (x->>'made_by_name') = 'Person 440'
     from jsonb_array_elements(pg_temp.call(440, 'select public.intake_company_pairs_list()')::jsonb) x));
select pg_temp.check('Remove: not an admin', pg_temp.call(403, 'select public.intake_company_pair_remove(' || (select id from public.intake_company_pairs) || ')') = 'Admins only');
select pg_temp.check('Remove: an admin',
  (pg_temp.call(440, 'select public.intake_company_pair_remove(' || (select id from public.intake_company_pairs) || ')')::jsonb)->>'status' = 'removed');
select pg_temp.check('Remove: the row stays, with who and when',
  (select count(*) = 1 and bool_and(removed_at is not null and removed_by = pg_temp.u(440) and removed_by_name = 'Person 440') from public.intake_company_pairs));
select pg_temp.check('Remove: gone from the list', pg_temp.call(440, 'select public.intake_company_pairs_list()') = '[]');
select pg_temp.check('Remove again: nothing to remove',
  (pg_temp.call(440, 'select public.intake_company_pair_remove(' || (select id from public.intake_company_pairs) || ')')::jsonb)->>'status' = 'not_found');
create temp table tap_again as select pg_temp.tap(440, (pg_temp.row_of(403)).id) as r;
select pg_temp.check('the tap after Remove: made again, as new (one row, in use)',
  (select r = 'saved' from tap_again)
  and (select count(*) = 1 and bool_and(removed_at is null) from public.intake_company_pairs)
  and jsonb_array_length(pg_temp.call(440, 'select public.intake_company_pairs_list()')::jsonb) = 1,
  (select r from tap_again) || ' / ' || (select count(*) || ' ' || bool_and(removed_at is null) from public.intake_company_pairs) || ' / ' || pg_temp.call(440, 'select public.intake_company_pairs_list()'));

-- Review B6: the same two names written another way are the same pair (the key the rules match on).
insert into public.intake_company_pairs (said, seen, source_id, made_by, made_by_name, made_at)
values ('HELIX OUTSOURCING SOLUTIONS', 'NORTHWIND CONTACT CO INC', null, pg_temp.u(440), 'Person 440', now() + interval '1 second');
select pg_temp.check('B6: the keys: legal endings and case left out, either way round',
  app_private.intake_company_key('NORTHWIND CONTACT CO INC') = 'northwind contact' and app_private.intake_company_key('Northwind Contact Co.') = 'northwind contact'
  and app_private.intake_company_key('J & T Express Inc') = 'j&t express');
select pg_temp.check('B6: the tap again: "already", with the names as stored (the first live pair)',
  (select r->>'status' = 'already' and r->>'said' = 'Northwind Contact Co.' and r->>'seen' = 'HELIX OUTSOURCING SOLUTIONS INC'
     from (select pg_temp.call(440, 'select public.intake_same_company(''' || (pg_temp.row_of(403)).id || ''')')::jsonb as r) x),
  pg_temp.call(440, 'select public.intake_same_company(''' || (pg_temp.row_of(403)).id || ''')'));
create temp table removed_b6 as
  select pg_temp.call(440, 'select public.intake_company_pair_remove(' || (select min(id) from public.intake_company_pairs where removed_at is null) || ')')::jsonb as r;
select pg_temp.check('B6: Remove takes out every live pair of the same two names',
  (select r->>'status' = 'removed' and jsonb_array_length(r->'ids') = 2 from removed_b6)
  and not exists (select 1 from public.intake_company_pairs where removed_at is null)
  and pg_temp.call(440, 'select public.intake_company_pairs_list()') = '[]',
  (select r::text from removed_b6));
select pg_temp.check('B6: nobody outside calls the key', not has_function_privilege('anon', 'app_private.intake_company_key(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.intake_company_key(text)', 'execute'));

-- ════ review P6: nothing private reaches the borrower, from ANY function the app's users can call ════════════════
-- A stamped row with a marker in every private part: the pay check and a client abroad's history lines (intake_pay), the
-- end's copy (intake_result, with the abroad lines) and a "Same company" pair naming it. The read keeps only abroad_key.
select pg_temp.sw('signup_payroll_path', 'on');
do $$ begin perform pg_temp.start(431); end $$;
select pg_temp.sw('signup_payroll_path', 'off');
update public.pre_screenings set
    draft_intake = '{"work": "job", "jobkind": {"v": "va", "company": "Brightline Studio LLC"}, "payer": "abroad"}'::jsonb
      || jsonb_build_object('abroad', pg_temp.abroad()::jsonb, 'gcash', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'name', 'h.jpg', 'mime', 'image/jpeg', 'size', 1)))),
    intake_reads = intake_reads || jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'status', 'read', 'readable', true, 'abroad_key', '1-k')),
    intake_pay = jsonb_build_object('asked', true, 'gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'files_key', '1-k',
      'check', jsonb_build_object('status', 'matched', 'lines', '[{"sender": "SENTINEL-LINE"}]'::jsonb),
      'abroad', jsonb_build_object('route', 'SENTINEL-ROUTE', 'near', true, 'rows', '[{"date": "2026-11-15", "amount": 480, "sender": "SENTINEL-ABROAD", "currency": "USD", "marks": ["service"]}]'::jsonb))),
    intake_result = '{"outcome": "held", "holds": ["paycheck"], "payroll": {"why": "abroad", "abroadLines": ["SENTINEL-JOB", "SENTINEL-HISTORY"]}}'::jsonb
 where id = (pg_temp.row_of(431)).id;
insert into public.intake_company_pairs (said, seen, source_id, made_by, made_by_name, made_at)
values ('SENTINEL-SAID Co.', 'SENTINEL-SEEN INC', (pg_temp.row_of(431)).id, pg_temp.u(440), 'Person 440', now() - interval '1 day');
select (pg_temp.row_of(431)).token as tok431 \gset
create temp table p6_out (fn text, role text, out text);
grant all on p6_out to anon, authenticated;
-- Every public function the app's users (anon, authenticated) can call that reads a pre-screening, the private column,
-- the end's copy or the pairs, each called the way the phone calls it with this row's token (errors kept too).
create or replace function pg_temp.p6_call(p_role text) returns void language plpgsql as $$
declare
  t text := (pg_temp.row_of(431)).token;
  q record;
  r text;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(431)::text, false);
  for q in select * from (values
      ('pre_screening_start', 'select public.pre_screening_start(''Test 431'', null, null, array[''v2'', ''intake''])::text'),
      ('pre_screening_interview_start', format('select public.pre_screening_interview_start(%L)::text', t)),
      ('pre_screening_intake_save', format('select public.pre_screening_intake_save(%L, %L, %L::jsonb)::text', t, 'famsend', '{"has": "no", "amount": null}')),
      ('pre_screening_save', format('select public.pre_screening_save(%L)::text', t)),
      ('pre_screening_interview_save', format('select public.pre_screening_interview_save(%L, 1, %L, %L)::text', t, 'fact:proof_own', 'fact')),
      ('pre_screening_submit', format('select public.pre_screening_submit(%L, true, %L::jsonb)::text', t, '[]')),
      ('intake_company_pairs_list', 'select public.intake_company_pairs_list()::text'),
      ('intake_payroll_counts', 'select public.intake_payroll_counts()::text'),
      ('intake_same_company', format('select public.intake_same_company(%L)::text', (pg_temp.row_of(431)).id))) x(fn, q)
  loop
    begin
      execute format('set local role %I', p_role);
      execute q.q into r;
      reset role;
    exception when others then
      reset role;
      r := 'error: ' || sqlerrm;
    end;
    insert into p6_out values (q.fn, p_role, coalesce(r, ''));
  end loop;
end $$;
select pg_temp.p6_call('anon');
select pg_temp.p6_call('authenticated');
select pg_temp.check('P6: every borrower-callable function here, as anon and as the user: no marker of the pay check, the abroad lines, the end''s copy or the pairs',
  not exists (select 1 from p6_out where out like '%SENTINEL%'),
  (select string_agg(fn || '/' || role || ': ' || left(out, 160), ' | ') from p6_out where out like '%SENTINEL%'));
select pg_temp.check('P6: the start function really returned this row''s reads (the test reaches them)',
  exists (select 1 from p6_out where fn = 'pre_screening_start' and role = 'anon' and out like '%' || :'tok431' || '/intake-gcash-1.jpg%' and out like '%abroad_key%'),
  (select left(out, 300) from p6_out where fn = 'pre_screening_start' and role = 'anon'));
-- After Send, the interview page gets the reads too.
update public.pre_screenings set status = 'sent' where id = (pg_temp.row_of(431)).id;
insert into public.intake_interviews (pre_screening_id, user_id) select id, user_id from pg_temp.row_of(431) on conflict do nothing;
delete from p6_out;
select pg_temp.p6_call('anon');
select pg_temp.check('P6: after Send too (the interview page''s start returns the reads, never the private parts)',
  not exists (select 1 from p6_out where out like '%SENTINEL%')
  and exists (select 1 from p6_out where fn = 'pre_screening_interview_start' and out like '%intake-gcash-1.jpg%'),
  (select string_agg(fn || ': ' || left(out, 160), ' | ') from p6_out where out like '%SENTINEL%' or fn = 'pre_screening_interview_start'));
-- And no other function the app's users can call reads the private column or the pairs (the list is the one above).
select pg_temp.check('P6: the only user-callable functions that read intake_pay or the pairs are the ones called above',
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
      and p.prosrc ~ '(intake_pay\M|intake_company_pairs\M|abroad_check)')
  <@ array['pre_screening_intake_save', 'intake_same_company', 'intake_company_pairs_list', 'intake_company_pair_remove', 'intake_payroll_counts'],
  (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
      and p.prosrc ~ '(intake_pay\M|intake_company_pairs\M|abroad_check)'));
delete from public.intake_company_pairs where said = 'SENTINEL-SAID Co.';

-- ════ review P7: a changed pay answer or company drops the history, its read and its check (as Part 1) ═════════════
select pg_temp.sw('signup_payroll_path', 'on');
do $$ begin perform pg_temp.start(432); end $$;
select pg_temp.sw('signup_payroll_path', 'off');
\set route_cases `cat fixtures/route_change_cases.json`
create or replace function pg_temp.p7_reset(p_route jsonb) returns void language sql as $$
  update public.pre_screenings set
    draft_intake = jsonb_build_object('work', 'job', 'payer', 'here', 'jobkind', jsonb_build_object('v', 'bpo', 'company', p_route->>'from'), 'payroute', p_route,
      'gcash', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'name', 'a.jpg', 'mime', 'image/jpeg', 'size', 1))),
      'paymatch', jsonb_build_object('v', 'ok', 'path', token || '/intake-gcash-1.jpg')),
    intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'status', 'read', 'readable', true, 'pay_key', '1-aa')),
    intake_pay = jsonb_build_object('gcash', jsonb_build_object('path', token || '/intake-gcash-1.jpg', 'check', jsonb_build_object('status', 'matched')), 'asked', true)
  where id = (pg_temp.row_of(432)).id $$;
create or replace function pg_temp.p7_run(c jsonb, base jsonb) returns text language plpgsql as $$
declare
  r text;
  s public.pre_screenings;
  gone boolean;
  kept boolean;
begin
  perform pg_temp.p7_reset(base);
  r := pg_temp.save(432, c->>'card', case when c->>'card' = 'jobkind' then jsonb_build_object('v', 'bpo', 'company', c->'value'->>'company') else base || (c->'value') end::text);
  if r <> 'saved' then return 'save: ' || r; end if;
  s := pg_temp.row_of(432);
  gone := not (s.draft_intake ? 'gcash') and not (s.draft_intake ? 'paymatch') and not (s.intake_reads ? 'gcash') and not (coalesce(s.intake_pay, '{}'::jsonb) ? 'gcash');
  kept := (s.draft_intake ? 'gcash') and (s.draft_intake ? 'paymatch') and (s.intake_reads ? 'gcash') and (s.intake_pay ? 'gcash');
  if s.intake_pay->'asked' is distinct from 'true'::jsonb then return 'asked lost'; end if;
  return case when (c->'drops')::boolean and gone then 'ok' when not (c->'drops')::boolean and kept then 'ok' else format('drops=%s gone=%s kept=%s', c->'drops', gone, kept) end;
end $$;
select pg_temp.check('P7 (with this file): ' || (c->>'why') || case when (c->'drops')::boolean then ' → dropped in the same save' else ' → kept' end, r = 'ok', r)
  from (select c, pg_temp.p7_run(c, (:'route_cases')::jsonb->'base') r from jsonb_array_elements((:'route_cases')::jsonb->'cases') c) x;

-- ════ review P5 / P9: the database's words of a name = the phone's (shared cases) ════════════════════════════════
select pg_temp.check('P5: joiners kept: "S&R" ≠ "S-R", "J & T" = "J&T", "S - R" = "S-R", "7-Eleven" one word',
  app_private.intake_company_key('S&R') = 's&r' and app_private.intake_company_key('S-R Trading') = 's-r trading'
  and app_private.intake_company_key('J & T Express Inc') = 'j&t express' and app_private.intake_company_key('J &T') = 'j&t'
  and app_private.intake_company_key('S - R') = 's-r' and app_private.intake_company_key('7-Eleven Inc') = '7-eleven',
  app_private.intake_company_key('S - R') || ' / ' || app_private.intake_company_key('J &T'));
select pg_temp.check('P9: invisible and control characters out before anything else',
  app_private.intake_company_key('J' || chr(65279) || '&' || chr(8203) || 'T' || chr(8206)) = 'j&t'
  and app_private.intake_company_key('Bright' || chr(173) || 'line' || chr(1) || ' LLC') = 'brightline'
  and app_private.intake_name_left_ok('J' || chr(8205) || '&' || chr(8204) || 'T')
  and app_private.intake_plain_chars('a' || chr(133) || 'b' || chr(9) || 'c') = 'a b c');

-- ════ the counts ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('counts: not an admin', pg_temp.counts(403)->>'error' = 'Admins only');
-- The fixture rows, each a stamped row of its own; plus an old one, an unstamped one and one not sent yet (no result).
insert into public.users (id, cs, created_at) select pg_temp.u(n), 15, '2026-11-20+07' from generate_series(500, 520) n;
delete from public.pre_screenings;
insert into public.pre_screenings (user_id, intake_flow, intake_reads, intake_result, created_at)
select pg_temp.u(500 + n::int), true, '{"rules": {"payroll": true}}'::jsonb, x->'intake_result', now() - interval '1 day'
  from jsonb_array_elements(:'fx'::jsonb) with ordinality t(x, n);
insert into public.pre_screenings (user_id, intake_flow, intake_reads, intake_result, created_at) values
  (pg_temp.u(515), true, '{"rules": {"payroll": true}}', (:'fx'::jsonb)->0->'intake_result', now() - interval '31 days'),
  (pg_temp.u(516), true, '{"rules": {"full_list": true}}', (:'fx'::jsonb)->0->'intake_result', now() - interval '1 day'),
  (pg_temp.u(517), true, '{"rules": {"payroll": true}}', null, now() - interval '1 day');
select pg_temp.check('counts: the fixture has every bucket once, plus the review A2 rows (a seller, family money, found but held for betting)',
  (select jsonb_agg(x->>'expect' order by x->>'expect') from jsonb_array_elements(:'fx'::jsonb) x)
  = '["abroad", "cash", "changed", "employer", "found_name", "found_name", "found_payslip", "no_history", "not_as_said", "not_counted", "not_counted", "other", "short_history"]'::jsonb);
select pg_temp.check('counts: as the fixture says (sellers and family money not counted; found but held for betting = found, not waiting)',
  pg_temp.counts(440) = '{"signups": 11, "found": 3, "found_name": 2, "found_payslip": 1, "waiting": 8,
     "reasons": {"not_as_said": 1, "cash": 1, "no_history": 1, "short_history": 1, "changed": 1, "employer": 1, "abroad": 1, "other": 1}}'::jsonb,
  pg_temp.counts(440)::text);
-- One stamped row alone (or none): its counts.
create or replace function pg_temp.counts_one(p_result jsonb) returns jsonb language plpgsql as $$
begin
  delete from public.pre_screenings;
  if p_result is not null then
    insert into public.pre_screenings (user_id, intake_flow, intake_reads, intake_result, created_at)
    values (pg_temp.u(500), true, '{"rules": {"payroll": true}}', p_result, now() - interval '1 day');
  end if;
  return pg_temp.counts(440);
end $$;
select pg_temp.check('counts: each row in the bucket it says (one row at a time)',
  (select bool_and(ok) from (
     select (case when x->>'expect' = 'not_counted' then (c->>'signups')::int = 0
                  when x->>'expect' like 'found_%' then (c->>(x->>'expect'))::int = 1 and (c->>'waiting')::int = 0
                  else (c->'reasons'->>(x->>'expect'))::int = 1 and (c->>'waiting')::int = 1 end) as ok
       from jsonb_array_elements(:'fx'::jsonb) x,
            lateral (select pg_temp.counts_one(x->'intake_result')) cc(c)) t));
select pg_temp.check('counts: nothing stamped = zero sign-ups (the page shows nothing)',
  (select pg_temp.counts_one(null)->>'signups' = '0'));
-- Review A2: a hold that is not about the pay never makes a row "waiting"; a pay hold on a found row makes it waiting.
select pg_temp.check('A2: matched, held for betting only: found, not waiting',
  (select c->>'found' = '1' and c->>'waiting' = '0' from (select pg_temp.counts_one('{"outcome":"held","holds":["bet"],"flags":[],"payroll":{"why":"matched"}}') c) t));
select pg_temp.check('A2: no pay reason, held for betting: a sign-up, neither found nor waiting',
  (select c->>'signups' = '1' and c->>'found' = '0' and c->>'waiting' = '0' from (select pg_temp.counts_one('{"outcome":"held","holds":["bet"],"flags":[],"payroll":{"why":null}}') c) t));
select pg_temp.check('A2: a seller row (no payroll part) is not a sign-up',
  (select c->>'signups' = '0' from (select pg_temp.counts_one('{"outcome":"held","holds":["paycheck"],"flags":[],"moneyIn":{"group":"sell"}}') c) t));

select name || ': ' || case when ok then 'ok' else 'FAIL ' || coalesce(detail, '') end from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ════ part 1: what Part 1's chain does not have ════════════════════════════════════════════════════════
alter table public.users add column if not exists display_name text;
alter table public.users add column if not exists username text;
alter table public.pre_screenings add column if not exists status text;
\endif
