-- Behaviour tests for 20261220160000_signup_payroll_abroad (part 2 of the sign-up payroll path, switch signup_payroll_path),
-- on ONE throwaway database built by signup_payroll_abroad.sh: signup_payroll_path.sh's chain with 20261220120000, this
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
select pg_temp.check('intake_place unchanged by this file (no users.pay_route for a client abroad: it only takes who = employer)',
  (select md5(prosrc) = 'e2df2601aaa0743ea3e3d801b5a1a2cb' from pg_proc where oid = 'public.intake_place(uuid, jsonb, jsonb)'::regprocedure));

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
select pg_temp.check('anon cannot call the tap or the counts',
  not has_function_privilege('anon', 'public.intake_same_company(uuid)', 'execute') and not has_function_privilege('anon', 'public.intake_payroll_counts()', 'execute'));
select pg_temp.check('nobody outside calls the client-abroad check',
  not has_function_privilege('authenticated', 'app_private.intake_abroad_ok(jsonb)', 'execute') and not has_function_privilege('anon', 'app_private.intake_abroad_ok(jsonb)', 'execute'));

-- Rows held for another employer on the payslip (as the server leaves them), one unstamped, one without the flag.
update public.pre_screenings
   set intake = jsonb_build_object('jobkind', jsonb_build_object('v', 'bpo', 'company', 'Northwind Contact Co.')),
       intake_reads = intake_reads || '{"proof": {"employer": "HELIX OUTSOURCING SOLUTIONS INC"}}'::jsonb,
       intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: the company they typed is not the employer on the payslip"]}'::jsonb,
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
       intake_result = '{"outcome": "held", "holds": ["paycheck"], "flags": ["Pay check: the company they typed is not the employer on the payslip"]}'::jsonb
 where id = (pg_temp.row_of(401)).id;
create temp table before_tap as select id, to_jsonb(p) as row from public.pre_screenings p;
grant all on before_tap to authenticated;

select pg_temp.check('the tap: not an admin', pg_temp.tap(403, (pg_temp.row_of(403)).id) = 'Admins only');
select pg_temp.check('the tap: no one signed in', pg_temp.tap(null, (pg_temp.row_of(403)).id) = 'Admins only');
select pg_temp.check('the tap: an unstamped row', pg_temp.tap(440, (pg_temp.row_of(401)).id) = 'not a payroll-path row');
select pg_temp.check('the tap: a stamped row without the flag', pg_temp.tap(440, (pg_temp.row_of(404)).id) = 'not held for another employer on the payslip');
select pg_temp.check('the tap: a row that does not exist', pg_temp.tap(440, gen_random_uuid()) = 'not found');
select pg_temp.check('nothing saved by the refused taps', not exists (select 1 from public.intake_company_pairs));
select pg_temp.check('the tap: an admin on the held row', pg_temp.tap(440, (pg_temp.row_of(403)).id) = 'saved');
select pg_temp.check('the pair: the names as typed and as read, the row, who',
  (select said = 'Northwind Contact Co.' and seen = 'HELIX OUTSOURCING SOLUTIONS INC' and source_id = (pg_temp.row_of(403)).id
          and made_by = pg_temp.u(440) and made_by_name = 'Person 440' and made_at is not null
     from public.intake_company_pairs));
select pg_temp.check('the tap again: already, still one pair', pg_temp.tap(440, (pg_temp.row_of(403)).id) = 'already' and (select count(*) = 1 from public.intake_company_pairs));
select pg_temp.check('the tap changes no pre-screening (the held row stays held: the team decides it by hand)',
  not exists (select 1 from public.pre_screenings p join before_tap b using (id) where to_jsonb(p) is distinct from b.row));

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
select pg_temp.check('counts: the fixture has every bucket once',
  (select jsonb_agg(x->>'expect' order by x->>'expect') from jsonb_array_elements(:'fx'::jsonb) x)
  = '["abroad", "cash", "changed", "employer", "found_name", "found_payslip", "no_history", "not_as_said", "other", "short_history"]'::jsonb);
select pg_temp.check('counts: as the fixture says',
  pg_temp.counts(440) = '{"signups": 10, "found": 2, "found_name": 1, "found_payslip": 1, "waiting": 8,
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
     select (case when x->>'expect' like 'found_%' then (c->>(x->>'expect'))::int = 1 and (c->>'waiting')::int = 0
                  else (c->'reasons'->>(x->>'expect'))::int = 1 and (c->>'waiting')::int = 1 end) as ok
       from jsonb_array_elements(:'fx'::jsonb) x,
            lateral (select pg_temp.counts_one(x->'intake_result')) cc(c)) t));
select pg_temp.check('counts: nothing stamped = zero sign-ups (the page shows nothing)',
  (select pg_temp.counts_one(null)->>'signups' = '0'));

select name || ': ' || case when ok then 'ok' else 'FAIL ' || coalesce(detail, '') end from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ════ part 1: what Part 1's chain does not have ════════════════════════════════════════════════════════
alter table public.users add column if not exists display_name text;
alter table public.users add column if not exists username text;
alter table public.pre_screenings add column if not exists status text;
\endif
