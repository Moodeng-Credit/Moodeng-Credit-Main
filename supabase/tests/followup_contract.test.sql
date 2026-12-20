-- Checks for migration 20261220150000_followup_contract.sql (the contract inside /follow-up). Throwaway database only.
--
--   createdb contract
--   psql -d contract -f supabase/tests/followup_board.test.sql                          -- stand-ins (no run_tests)
--   psql -d contract -f supabase/migrations/20261220030000_followup_board.sql
--   psql -d contract -f supabase/migrations/20261220150000_followup_contract.sql
--   psql -d contract -f supabase/migrations/20261220150000_followup_contract.sql        -- again
--   psql -d contract -v run_tests=1 -f supabase/tests/followup_contract.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.person(n int, p_name text) returns void language sql as $$
  insert into public.users (id, username, display_name, facebook_name, whatsapp_number, whatsapp_verified_at, email, wallet_address)
  values (pg_temp.u(n), 'user' || n, p_name, p_name, '6391700000' || lpad(n::text, 2, '0'), now(), 'user' || n || '@example.com', '0xabc' || n) $$;
-- The error code a statement raises ('' when it raises none).
create or replace function pg_temp.code_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return '';
exception when others then
  return sqlstate;
end $$;

-- The helper (1), a second helper (3), someone with no row (2), an admin (90), one late borrower (11).
select pg_temp.person(1, 'Helper Hana');
select pg_temp.person(2, 'Nobody Special');
select pg_temp.person(3, 'Helper Two');
select pg_temp.person(90, 'Team Admin');
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id, since, note, fixed_usd, per_loan_usd, on_time_bonus_usd, on_time_bonus_pct, backlog_pct, cap_usd)
values (pg_temp.u(1), timestamptz '2026-12-20 08:17:59+00', 'test', 40, 0.75, 15, 95, 10, 100),
       (pg_temp.u(3), timestamptz '2026-12-01 00:00:00+00', 'test', 20, 1.5, 0, 95, 0, 50);
select pg_temp.person(11, 'Ana Late');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at)
values (pg_temp.u(11), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '3 days', 'Asia/Manila', now() - interval '20 days');


-- 1. No contract yet: nothing changes.
select pg_temp.as_user(1);
select pg_temp.check('no contract: the helper gets her lists, no contract asked',
  (select (b->>'allowed')::boolean and b ? 'overdue' and jsonb_array_length(b->'overdue') = 1
     and not (b ? 'contract_needed') and (b->'contract'->>'enabled')::boolean = false
   from (select public.my_followup_board() as b) x), public.my_followup_board()::text);
select pg_temp.check('no contract: signing says there is none (P0002)',
  pg_temp.code_of($q$ select public.sign_followup_contract(1, 'x', 'Hana Helper') $q$) = 'P0002');

-- 2. A contract is added.
insert into app_private.followup_contract_versions (title, body, company_signer)
values ('Work and confidentiality agreement', E'# Part A\n\nThis agreement is with @{{username}}. It starts on {{start_date}}.\n\n## 3. Pay\n\n'
  || E'- Never more than US$ {{cap_usd}} in one month.\n- Fixed pay: US$ {{fixed_usd}} a month.\n- US$ {{per_loan_usd}} per repaid loan.\n'
  || E'- Bonus: US$ {{bonus_usd}} at {{bonus_pct}}%.\n- Old overdue loans: {{backlog_pct}}%.\n\n'
  || repeat('Filler so the text is long enough. ', 6), 'Test Signer, CEO, Test Company LLC');

select pg_temp.as_user(1);
create temp table first_read as select public.my_followup_board() as b;
select pg_temp.check('contract waiting: the helper gets the contract and NO lists, pay or log',
  (select (b->>'allowed')::boolean and (b->>'contract_needed')::boolean
     and not (b ? 'overdue') and not (b ? 'due_soon') and not (b ? 'new_funded') and not (b ? 'pay') and not (b ? 'log')
   from first_read), (select b::text from first_read));
select pg_temp.check('contract waiting: nothing about any borrower is in the answer',
  (select position('Ana' in b::text) = 0 and position('63917' in b::text) = 0 from first_read));
select pg_temp.check('the text carries her own pay and start day (Manila), no marks left',
  (select b->'contract'->>'body' like '%@user1. It starts on 20 December 2026.%'
     and b->'contract'->>'body' like '%more than US$ 100 in%' and b->'contract'->>'body' like '%Fixed pay: US$ 40 a month%'
     and b->'contract'->>'body' like '%US$ 0.75 per repaid%' and b->'contract'->>'body' like '%US$ 15 at 95\%%'
     and b->'contract'->>'body' like '%loans: 10\%.%' and position('{{' in b->'contract'->>'body') = 0
   from first_read), (select b->'contract'->>'body' from first_read));
select pg_temp.check('the answer has version, title, company signer and the sha256 of the text',
  (select (b->'contract'->>'version')::int = 1 and b->'contract'->>'title' = 'Work and confidentiality agreement'
     and b->'contract'->>'company_signer' = 'Test Signer, CEO, Test Company LLC'
     and b->'contract'->>'sha256' = encode(sha256(convert_to(b->'contract'->>'body', 'UTF8')), 'hex')
     and not (b->'contract' ? 'signed_name')
   from first_read));
select pg_temp.as_user(3);
select pg_temp.check('another helper gets her own pay in the text',
  (select b->'contract'->>'body' like '%@user3. It starts on 1 December 2026.%' and b->'contract'->>'body' like '%Fixed pay: US$ 20 a month%'
     and b->'contract'->>'body' like '%US$ 1.5 per repaid%' and b->'contract'->>'body' like '%more than US$ 50 in%'
   from (select public.my_followup_board() as b) x));

-- 3. Who is never asked.
select pg_temp.as_user(90);
select pg_temp.check('an admin is never asked to sign and still gets the lists',
  (select (b->>'allowed')::boolean and not (b ? 'contract_needed') and b ? 'overdue' and (b->'contract'->>'enabled')::boolean = false
   from (select public.my_followup_board() as b) x));
select pg_temp.check('an admin cannot sign (42501)',
  pg_temp.code_of($q$ select public.sign_followup_contract(1, 'x', 'Team Admin') $q$) = '42501');
select pg_temp.check('admin view of a helper who has not signed: her lists, and her contract shown as not signed',
  (select b ? 'overdue' and b->>'viewing' = 'user1' and (b->'contract'->>'enabled')::boolean and not (b->'contract'->>'signed')::boolean
   from (select public.admin_followup_board('user1') as b) x));
select pg_temp.as_user(2);
select pg_temp.check('someone who is not a helper: not allowed, no contract text',
  (select b = jsonb_build_object('allowed', false) from (select public.my_followup_board() as b) x));
select pg_temp.check('someone who is not a helper cannot sign (42501)',
  pg_temp.code_of($q$ select public.sign_followup_contract(1, 'x', 'Nobody Special') $q$) = '42501');
select pg_temp.as_user(null);
select pg_temp.check('signed out: cannot sign (42501)',
  pg_temp.code_of($q$ select public.sign_followup_contract(1, 'x', 'Nobody Special') $q$) = '42501');

-- 4. Signing: what is refused.
select pg_temp.as_user(1);
create temp table sig as select (b->'contract'->>'sha256') as sha from first_read;
select pg_temp.check('a wrong hash is refused (P0002)',
  pg_temp.code_of($q$ select public.sign_followup_contract(1, 'abc', 'Hana Helper') $q$) = 'P0002');
select pg_temp.check('a wrong version is refused (P0002)',
  pg_temp.code_of(format($q$ select public.sign_followup_contract(2, %L, 'Hana Helper') $q$, (select sha from sig))) = 'P0002');
select pg_temp.check('names that are not a full name are refused (22023)',
  (select bool_and(pg_temp.code_of(format($q$ select public.sign_followup_contract(1, %L, %L) $q$, (select sha from sig), n)) = '22023')
   from unnest(array['Hana', '', '   ', 'H H', 'Hana 123', 'Hana <b>', 'a b c', repeat('Hana Helper ', 8), '-Hana Helper', 'Hana Helper-', 'Hana_Helper Cruz', 'Hana Helper!', 'Dr. J. P.', '.. --']) n));
select pg_temp.check('nothing was saved by the refused tries',
  pg_temp.code_of($q$ select 1 $q$) = '' and (select (public.my_followup_board()->>'contract_needed')::boolean));

-- 5. Signing.
create temp table signed as
  select public.sign_followup_contract(1, (select sha from sig), '  Hana   Maria  de la Cruz-Helper ', 'Test Browser 1.0') as c;
select pg_temp.check('signing returns the signed contract with her name (spaces tidied) and the time',
  (select (c->>'signed')::boolean and c->>'signed_name' = 'Hana Maria de la Cruz-Helper' and (c->>'signed_at')::timestamptz > now() - interval '1 minute'
     and (c->>'version')::int = 1 from signed), (select c::text from signed));
select pg_temp.check('after signing: the lists come back, with the signed contract',
  (select b ? 'overdue' and jsonb_array_length(b->'overdue') = 1 and not (b ? 'contract_needed')
     and (b->'contract'->>'signed')::boolean and b->'contract'->>'signed_name' = 'Hana Maria de la Cruz-Helper'
     and b->'contract'->>'body' = (select b->'contract'->>'body' from first_read)
   from (select public.my_followup_board() as b) x));
select pg_temp.check('signing again changes nothing (same name, one row)',
  (select c->>'signed_name' = 'Hana Maria de la Cruz-Helper'
   from (select public.sign_followup_contract(1, (select sha from sig), 'Someone Else') as c) x));
select pg_temp.as_user(90);
select pg_temp.check('admin view shows that she signed, and what',
  (select (b->'contract'->>'signed')::boolean and b->'contract'->>'signed_name' = 'Hana Maria de la Cruz-Helper'
   from (select public.admin_followup_board('user1') as b) x));
select pg_temp.as_user(3);
select pg_temp.check('the other helper is still asked',
  (select (b->>'contract_needed')::boolean and not (b ? 'overdue') from (select public.my_followup_board() as b) x));
select pg_temp.check('the other helper cannot sign with the first helper''s hash (P0002)',
  pg_temp.code_of(format($q$ select public.sign_followup_contract(1, %L, 'Helper Two') $q$, (select sha from sig))) = 'P0002');
select pg_temp.check('names with a dot, an apostrophe, a hyphen or ñ are fine',
  (select (public.sign_followup_contract(1, b->'contract'->>'sha256', $n$Ma. Niña O'Brien-Peñaflor Jr.$n$)->>'signed')::boolean
   from (select public.my_followup_board() as b) x));

select pg_temp.check('the saved row has the text, its hash, username, browser',
  (select count(*) = 1 and bool_and(body_sha256 = encode(sha256(convert_to(body, 'UTF8')), 'hex') and username = 'user1'
     and user_agent = 'Test Browser 1.0' and body = (select b->'contract'->>'body' from first_read))
   from app_private.followup_contract_signatures where user_id = pg_temp.u(1)));
select pg_temp.check('two signatures in all', (select count(*) = 2 from app_private.followup_contract_signatures));

-- 6. Her pay changes after she signed: her signed text stays as it was.
update app_private.followup_helpers set fixed_usd = 55 where user_id = pg_temp.u(1);
select pg_temp.as_user(1);
select pg_temp.check('a pay change after signing does not change the signed text, and does not ask again',
  (select not (b ? 'contract_needed') and b->'contract'->>'body' like '%Fixed pay: US$ 40 a month%'
   from (select public.my_followup_board() as b) x));

-- 7. A pay change between reading and signing: refused, she reads the new text.
insert into app_private.followup_helpers (user_id, since, fixed_usd, cap_usd) values (pg_temp.u(2), now(), 10, 30);
select pg_temp.as_user(2);
create temp table read2 as select public.my_followup_board()->'contract' as c;
update app_private.followup_helpers set fixed_usd = 12 where user_id = pg_temp.u(2);
select pg_temp.check('pay changed between reading and signing: refused (P0002), nothing saved',
  pg_temp.code_of(format($q$ select public.sign_followup_contract(1, %L, 'Nobody Special') $q$, (select c->>'sha256' from read2))) = 'P0002'
  and (select (public.my_followup_board()->>'contract_needed')::boolean));
select pg_temp.check('the new text has the new pay and signs fine',
  (select b->'contract'->>'body' like '%Fixed pay: US$ 12 a month%'
     and (public.sign_followup_contract(1, b->'contract'->>'sha256', 'Nobody Special')->>'signed')::boolean
   from (select public.my_followup_board() as b) x));

-- 8. A newer version asks again; the old signature is kept.
insert into app_private.followup_contract_versions (title, body, company_signer)
values ('Agreement, second version', 'Second version for @{{username}}. Fixed pay US$ {{fixed_usd}}. ' || repeat('More filler text here. ', 10),
        'Test Signer, CEO, Test Company LLC');
select pg_temp.as_user(1);
select pg_temp.check('a newer version: she is asked again, with the new text and today''s pay, no lists',
  (select (b->>'contract_needed')::boolean and (b->'contract'->>'version')::int = 2 and not (b ? 'overdue')
     and b->'contract'->>'body' like 'Second version for @user1. Fixed pay US$ 55.%'
   from (select public.my_followup_board() as b) x));
select pg_temp.check('the old version can no longer be signed (P0002)',
  pg_temp.code_of(format($q$ select public.sign_followup_contract(1, %L, 'Hana Helper') $q$, (select sha from sig))) = 'P0002');
select pg_temp.check('signing the new version works',
  (select (public.sign_followup_contract(2, b->'contract'->>'sha256', 'Hana Helper')->>'signed')::boolean
   from (select public.my_followup_board() as b) x));
select pg_temp.check('both of her signatures are kept',
  (select count(*) = 2 and count(distinct version) = 2 from app_private.followup_contract_signatures where user_id = pg_temp.u(1)));

-- 9. Nobody outside reaches the tables or the inner functions.
select pg_temp.check('authenticated and anon cannot read the contract tables',
  not has_table_privilege('authenticated', 'app_private.followup_contract_versions', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_contract_signatures', 'select')
  and not has_table_privilege('anon', 'app_private.followup_contract_versions', 'select')
  and not has_table_privilege('anon', 'app_private.followup_contract_signatures', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_contract_signatures', 'insert'));
select pg_temp.check('authenticated and anon cannot call the inner functions; anon cannot sign or load',
  not has_function_privilege('authenticated', 'app_private.followup_contract_for(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_contract_body(uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.sign_followup_contract(integer, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.my_followup_board()', 'execute')
  and has_function_privilege('authenticated', 'public.sign_followup_contract(integer, text, text, text)', 'execute'));

-- 10. Deleting the account keeps the signature.
delete from public.users where id = pg_temp.u(3);
select pg_temp.check('a deleted account leaves the signature with the username',
  (select count(*) = 1 from app_private.followup_contract_signatures where user_id is null and username = 'user3'));

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\endif
