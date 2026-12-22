-- Checks for migration 20261222020000_peso_repay.sql. Throwaway database only. Everyone here is made up.
--
--   createdb peso
--   psql -d peso -f supabase/tests/followup_board.test.sql                      -- its stand-ins
--   psql -d peso -f supabase/tests/peso_repay.test.sql                          -- the extra stand-ins
--   psql -d peso -f supabase/migrations/20261220030000_followup_board.sql
--   psql -d peso -f supabase/migrations/20261220150000_followup_contract.sql
--   (then, as live has them: followup_call_today.test.sql stand_ins + 20261220220000, followup_hidden.test.sql
--    stand_ins + 20261220250000, which redefines followup_open_loans)
--   psql -d peso -f supabase/migrations/20261222020000_peso_repay.sql           -- twice
--   psql -d peso -v run_tests=1 -f supabase/tests/peso_repay.test.sql
--
-- Expected final line: "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
-- Runs a statement as user n; true when it raised an error.
create or replace function pg_temp.fails(n int, p_sql text) returns boolean language plpgsql as $$
begin
  perform pg_temp.as_user(n);
  execute p_sql;
  return false;
exception when others then
  return true;
end $$;
create or replace function pg_temp.mode(p text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('peso_repay', p)
  on conflict (key) do update set value = excluded.value $$;

-- Helper (1), another helper (2), admin (90), borrowers 11-14, a test borrower (15).
insert into public.users (id, username, display_name, wallet_address, is_test)
select pg_temp.u(n), 'user' || n, 'Person ' || n, '0x' || lpad(n::text, 40, '0'), n = 15
from unnest(array[1, 2, 90, 11, 12, 13, 14, 15]) n;
insert into public.admins (user_id) values (pg_temp.u(90));
insert into public.admin_users (user_id, role, active) values (pg_temp.u(90), 'admin', true);
insert into app_private.followup_helpers (user_id) values (pg_temp.u(1)), (pg_temp.u(2));
-- 11 late, 12 due in 3 days, 13 due in 25 days (on no list), 15 a test user late.
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at, borrower_wallet, is_test)
values
  (pg_temp.u(511), pg_temp.u(11), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '3 days', 'Asia/Manila', now() - interval '33 days', '0x' || repeat('a', 40), false),
  (pg_temp.u(512), pg_temp.u(12), 'Lent', 'Partial', 20, 22, 5, now() + interval '3 days', 'Asia/Manila', now() - interval '27 days', '0x' || repeat('b', 40), false),
  (pg_temp.u(513), pg_temp.u(13), 'Lent', 'Unpaid', 15, 16.5, 0, now() + interval '25 days', 'Asia/Manila', now() - interval '20 days', '0x' || repeat('c', 40), false),
  (pg_temp.u(514), pg_temp.u(14), 'Lent', 'Paid', 15, 16.5, 16.5, now() - interval '3 days', 'Asia/Manila', now() - interval '33 days', '0x' || repeat('d', 40), false),
  (pg_temp.u(515), pg_temp.u(15), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '3 days', 'Asia/Manila', now() - interval '33 days', '0x' || repeat('e', 40), false);
insert into public.auto_repay_grants (loan_id, status, valid_until) values (pg_temp.u(512), 'active', now() + interval '30 days');
insert into public.telegram_bot_settings (key, value) values ('peso_repay_rate', '58.5'), ('auto_repay', 'on');

-- Off (no row) → nothing for anyone.
select pg_temp.as_user(11);
select pg_temp.ok('off: borrower sees nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(1);
select pg_temp.ok('off: helper sees nothing', public.my_peso_repays() = '{"enabled": false}'::jsonb);
select pg_temp.ok('off: no address', pg_temp.fails(1, $q$select public.followup_repay_target(md5(pg_temp.u(11)::text || 'followup'))$q$));

select pg_temp.mode('on');
select pg_temp.as_user(11);
select pg_temp.ok('on but no approved details: nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
insert into app_private.peso_repay_payees (helper_user_id, method, provider, account_name, account_number, approved_by)
values (pg_temp.u(1), 'gcash', 'GCash', 'Helper One', '09170000000', null);
select pg_temp.ok('details not approved yet: nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
update app_private.peso_repay_payees set approved_by = pg_temp.u(90);

-- The add-on: nobody's GCash shows and no helper gets the peso part until she signed the newest text.
select pg_temp.ok('approved but she signed nothing: nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(1);
select pg_temp.ok('no text added: no offer', public.my_peso_offer() = '{"enabled": false}'::jsonb);
select pg_temp.ok('no text added: helper has no peso part', public.my_peso_repays() = '{"enabled": false}'::jsonb);
select pg_temp.ok('a text with an open point is refused', pg_temp.fails(1, $q$insert into app_private.peso_repay_terms (title, body, company_signer)
  values ('Pesos', repeat('Words here. ', 30) || '[TO AGREE: pay]', 'Sample Person')$q$));
insert into app_private.peso_repay_terms (title, body, company_signer)
values ('Pesos', 'For @{{username}}. Rate {{rate}}. ' || repeat('Words here. ', 30), 'Sample Person, Sample Company');
select pg_temp.as_user(1);
create temp table t1 as select public.my_peso_offer() j;
grant select on t1 to authenticated;
select pg_temp.ok('offer: her name and the rate are filled in',
  (select j->>'signed' = 'false' and j->>'body' like 'For @user1. Rate 58.50.%' and length(j->>'sha256') = 64 from t1));
select pg_temp.as_user(11);
select pg_temp.ok('a borrower gets no offer', public.my_peso_offer() = '{"enabled": false}'::jsonb);
select pg_temp.ok('a borrower cannot sign', pg_temp.fails(11, $q$select public.sign_peso_offer((select (j->>'version')::int from t1), (select j->>'sha256' from t1), 'Sample Person')$q$));
select pg_temp.ok('a changed text cannot be signed', pg_temp.fails(1, $q$select public.sign_peso_offer((select (j->>'version')::int from t1), 'abc', 'Sample Person')$q$));
select pg_temp.ok('one word is not a full name', pg_temp.fails(1, $q$select public.sign_peso_offer((select (j->>'version')::int from t1), (select j->>'sha256' from t1), 'Sample')$q$));
select pg_temp.ok('a number is not a name', pg_temp.fails(1, $q$select public.sign_peso_offer((select (j->>'version')::int from t1), (select j->>'sha256' from t1), 'Sample Person 2')$q$));
select pg_temp.as_user(1);
create temp table t2 as select public.sign_peso_offer((select (j->>'version')::int from t1), (select j->>'sha256' from t1), '  Maria  Niña O''Sample ', 'test') j;
select pg_temp.ok('signed: her name, tidy, and the text she saw',
  (select t2.j->>'signed' = 'true' and t2.j->>'signed_name' = 'Maria Niña O''Sample' and t2.j->>'body' = t1.j->>'body' from t1, t2));
select pg_temp.ok('signing twice keeps the first', public.sign_peso_offer((select (j->>'version')::int from t1), 'x', 'Other Name')->>'signed_name' = 'Maria Niña O''Sample');
select pg_temp.ok('now she has the peso part', (public.my_peso_repays()->>'enabled')::boolean);
select pg_temp.as_user(2);
select pg_temp.ok('a helper who did not sign has not', public.my_peso_repays() = '{"enabled": false}'::jsonb);
insert into app_private.peso_repay_signatures (user_id, version, signed_name, body, body_sha256) values (pg_temp.u(2), (select (j->>'version')::int from t1), 'Helper Two', 'x', 'x');
-- A newer text stops both sides until it is signed too.
insert into app_private.peso_repay_terms (title, body, company_signer) values ('Pesos 2', repeat('Words here. ', 30), 'Sample Person');
select pg_temp.as_user(1);
select pg_temp.ok('newer text: helper part stops', public.my_peso_repays() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(11);
select pg_temp.ok('newer text: borrower sees nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
delete from app_private.peso_repay_terms where title = 'Pesos 2';
select pg_temp.as_user(11);
create temp table o as select public.peso_repay_options() j;
grant select on o to authenticated;
select pg_temp.ok('on: the approved GCash details and the rate',
  (select j->>'enabled' = 'true' and (j->>'rate')::numeric = 58.5 and j->'payee'->>'account_number' = '09170000000'
     and j->'open' = '[]'::jsonb from o));
update public.telegram_bot_settings set value = 'abc' where key = 'peso_repay_rate';
select pg_temp.ok('a bad rate turns it off', public.peso_repay_options() = '{"enabled": false}'::jsonb);
update public.telegram_bot_settings set value = '58.5' where key = 'peso_repay_rate';

-- Borrower says they sent it.
select pg_temp.ok('someone else''s loan: refused', pg_temp.fails(11, $q$select public.peso_repay_sent(pg_temp.u(512), 1000)$q$));
select pg_temp.ok('a paid loan: refused', pg_temp.fails(14, $q$select public.peso_repay_sent(pg_temp.u(514), 1000)$q$));
select pg_temp.ok('more than double the amount: refused', pg_temp.fails(11, $q$select public.peso_repay_sent(pg_temp.u(511), 2000)$q$));
select pg_temp.ok('sent: saved', not pg_temp.fails(11, $q$select public.peso_repay_sent(pg_temp.u(511), 966, 'ref 123')$q$));
select pg_temp.ok('a second one while waiting: refused', pg_temp.fails(11, $q$select public.peso_repay_sent(pg_temp.u(511), 966)$q$));
select pg_temp.ok('the row: amount, owed, rate, USDC to send, status sent',
  (select amount_php = 966 and owed_usd = 16.5 and rate = 58.5 and usd = 16.5 and status = 'sent' and reference = 'ref 123'
   from app_private.peso_repays where loan_id = pg_temp.u(511)));
select pg_temp.ok('the loan is untouched',
  (select repaid_amount = 0 and repayment_status = 'Unpaid' and due_date < now() from public.loans where id = pg_temp.u(511)));
select pg_temp.as_user(11);
select pg_temp.ok('the borrower sees it waiting', (select public.peso_repay_options()->'open'->0->>'status' = 'sent'));

-- Helper side.
select pg_temp.as_user(1);
create temp table mine as select public.my_peso_repays() j;
grant select on mine to authenticated;
select pg_temp.ok('the helper sees it with the card key',
  (select j->'rows'->0->>'key' = md5(pg_temp.u(11)::text || 'followup') and (j->'rows'->0->>'amount_php')::numeric = 966 from mine));
select pg_temp.as_user(2);
select pg_temp.ok('another helper does not see it', (select jsonb_array_length(public.my_peso_repays()->'rows') = 0));
select pg_temp.ok('another helper cannot mark it',
  pg_temp.fails(2, $q$select public.mark_peso_repay((select id from app_private.peso_repays limit 1), 'received')$q$));
select pg_temp.ok('usdc_sent before received: refused',
  pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays limit 1), 'usdc_sent', '0x' || repeat('1', 64))$q$));
select pg_temp.ok('received', not pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays limit 1), 'received')$q$));
select pg_temp.ok('usdc_sent needs a real hash',
  pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays limit 1), 'usdc_sent', 'abc')$q$));
select pg_temp.ok('usdc_sent with the hash',
  not pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays limit 1), 'usdc_sent', '0x' || repeat('A', 64))$q$));
select pg_temp.ok('still not paid: only the vault payment pays it',
  (select repaid_amount = 0 and repayment_status = 'Unpaid' from public.loans where id = pg_temp.u(511)));
select pg_temp.ok('after usdc_sent they can send again (₱300 of it)', not pg_temp.fails(11, $q$select public.peso_repay_sent(pg_temp.u(511), 300)$q$));
select pg_temp.ok('a part payment sends part of the USDC',
  (select usd = 5.13 from app_private.peso_repays where id = (select max(id) from app_private.peso_repays)));
select pg_temp.ok('not there', not pg_temp.fails(1, $q$select public.mark_peso_repay((select max(id) from app_private.peso_repays), 'not_received')$q$));
select pg_temp.ok('came late after all: back to received',
  not pg_temp.fails(1, $q$select public.mark_peso_repay((select max(id) from app_private.peso_repays), 'received')$q$));

-- Repay for them.
select pg_temp.as_user(1);
create temp table t as select public.followup_repay_target(md5(pg_temp.u(12)::text || 'followup')) j;
grant select on t to authenticated;
select pg_temp.ok('the wallet, what is owed and auto-pay for someone due soon',
  (select j->>'wallet' = '0x' || repeat('b', 40) and (j->>'owed')::numeric = 17 and j->>'auto_pay' = 'true' from t));
select pg_temp.ok('late with no auto-pay',
  (select j->>'auto_pay' = 'false' and (j->>'owed')::numeric = 16.5 from (select public.followup_repay_target(md5(pg_temp.u(11)::text || 'followup')) j) x));
update public.telegram_bot_settings set value = 'off' where key = 'auto_repay';
select pg_temp.as_user(1);
select pg_temp.ok('auto-pay switched off: never says it pays by itself',
  (select j->>'auto_pay' = 'false' from (select public.followup_repay_target(md5(pg_temp.u(12)::text || 'followup')) j) x));
update public.telegram_bot_settings set value = 'on' where key = 'auto_repay';
select pg_temp.ok('someone on no list: refused', pg_temp.fails(1, $q$select public.followup_repay_target(md5(pg_temp.u(13)::text || 'followup'))$q$));
insert into app_private.peso_repays (loan_id, borrower_user_id, payee_id, amount_php, owed_usd, rate, usd)
  select pg_temp.u(513), pg_temp.u(13), id, 966, 16.5, 58.5, 16.5 from app_private.peso_repay_payees limit 1;
select pg_temp.as_user(1);
select pg_temp.ok('not on her lists but waiting on her pesos: the wallet',
  (select j->>'wallet' = '0x' || repeat('c', 40) and (j->>'owed')::numeric = 16.5
   from (select public.followup_repay_target(md5(pg_temp.u(13)::text || 'followup')) j) x));
select pg_temp.ok('another helper: still refused', pg_temp.fails(2, $q$select public.followup_repay_target(md5(pg_temp.u(13)::text || 'followup'))$q$));
select pg_temp.ok('a made-up key: refused', pg_temp.fails(1, $q$select public.followup_repay_target('nope')$q$));
select pg_temp.ok('a borrower cannot ask', pg_temp.fails(11, $q$select public.followup_repay_target(md5(pg_temp.u(12)::text || 'followup'))$q$));
select pg_temp.ok('every address shown is logged', (select count(*) = 4 from app_private.peso_repay_reveals where helper_user_id = pg_temp.u(1)));

-- A contract waiting to be signed stops the helper part.
insert into app_private.followup_contract_versions (title, body, company_signer) values ('Contract', repeat('Text. ', 50), 'Moodeng');
select pg_temp.as_user(1);
select pg_temp.ok('unsigned contract: no helper part', public.my_peso_repays() = '{"enabled": false}'::jsonb);
delete from app_private.followup_contract_versions;

-- Paused while she still holds pesos: she keeps those rows and can finish them, and nothing else.
create or replace function pg_temp.paused_ok() returns boolean language plpgsql as $$
begin
  perform pg_temp.as_user(1);
  return (select j->>'enabled' = 'true' and j->>'paused' = 'true' from (select public.my_peso_repays() j) x)
    and not pg_temp.fails(1, $q$select public.followup_repay_target(md5(pg_temp.u(13)::text || 'followup'))$q$)
    and pg_temp.fails(1, $q$select public.followup_repay_target(md5(pg_temp.u(12)::text || 'followup'))$q$);
end $$;
select pg_temp.as_user(1);
select pg_temp.ok('on and signed: not paused', public.my_peso_repays()->>'paused' = 'false');
select pg_temp.mode('off');
select pg_temp.ok('switch off: she keeps the open ones only', pg_temp.paused_ok());
select pg_temp.as_user(2);
select pg_temp.ok('switch off: a helper with none has nothing', public.my_peso_repays() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(12);
select pg_temp.ok('switch off: no new payments', public.peso_repay_options() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(13);
select pg_temp.ok('switch off: a borrower still sees what they sent, not her details',
  (select j->>'enabled' = 'false' and j->'open'->0->>'status' = 'sent' and not j ? 'payee' from (select public.peso_repay_options() j) x));
select pg_temp.ok('switch off: they cannot send more', pg_temp.fails(13, $q$select public.peso_repay_sent(pg_temp.u(513), 100)$q$));
select pg_temp.mode('on');
insert into app_private.peso_repay_terms (title, body, company_signer) values ('Pesos 3', repeat('Words here. ', 30), 'Sample Person');
select pg_temp.ok('newer text: she keeps the open ones only', pg_temp.paused_ok());
delete from app_private.peso_repay_terms where title = 'Pesos 3';
update app_private.peso_repay_payees set active = false;
select pg_temp.as_user(12);
select pg_temp.ok('payee inactive: no new payments', public.peso_repay_options() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(1);
select pg_temp.ok('payee inactive: her page as before', public.my_peso_repays()->>'paused' = 'false');
update app_private.peso_repay_payees set active = true;
select pg_temp.mode('off');
select pg_temp.ok('switch off: she can still finish one', not pg_temp.fails(1,
  $q$select public.mark_peso_repay((select id from app_private.peso_repays where loan_id = pg_temp.u(513)), 'received')$q$)
  and not pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays where loan_id = pg_temp.u(513)), 'usdc_sent', '0x' || repeat('B', 64))$q$)
  and not pg_temp.fails(1, $q$select public.mark_peso_repay((select id from app_private.peso_repays where status = 'received'), 'usdc_sent', '0x' || repeat('C', 64))$q$));
select pg_temp.as_user(1);
select pg_temp.ok('all done: nothing left on her page', public.my_peso_repays() = '{"enabled": false}'::jsonb);

-- Test mode: test users and admins only.
select pg_temp.mode('test');
select pg_temp.as_user(12);
select pg_temp.ok('test: a real borrower sees nothing', public.peso_repay_options() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(15);
select pg_temp.ok('test: a test user sees it', (select public.peso_repay_options()->>'enabled' = 'true'));
select pg_temp.as_user(1);
select pg_temp.ok('test: a helper sees nothing', public.my_peso_repays() = '{"enabled": false}'::jsonb);
select pg_temp.as_user(90);
select pg_temp.ok('test: an admin sees all', (select jsonb_array_length(public.my_peso_repays()->'rows') >= 1));
-- An admin's own account as the payee: only in test mode, before any helper signed.
delete from app_private.peso_repay_signatures;
select pg_temp.as_user(15);
select pg_temp.ok('test: an unsigned helper''s details never show', public.peso_repay_options() = '{"enabled": false}'::jsonb);
insert into app_private.peso_repay_payees (helper_user_id, method, provider, account_name, account_number, approved_by)
values (pg_temp.u(90), 'gcash', 'GCash', 'Admin One', '09180000000', pg_temp.u(90));
select pg_temp.ok('test: an admin''s own details show to a test user', public.peso_repay_options()->'payee'->>'account_name' = 'Admin One');
select pg_temp.mode('on');
select pg_temp.as_user(12);
select pg_temp.ok('on: an unsigned admin''s details do not show', public.peso_repay_options() = '{"enabled": false}'::jsonb);

reset role;
select pg_temp.ok('the tables are closed to app users',
  not has_table_privilege('authenticated', 'app_private.peso_repays', 'select')
  and not has_table_privilege('authenticated', 'app_private.peso_repay_payees', 'select')
  and not has_table_privilege('authenticated', 'app_private.peso_repay_terms', 'select')
  and not has_table_privilege('authenticated', 'app_private.peso_repay_signatures', 'select'));
select pg_temp.ok('no anon access', not has_function_privilege('anon', 'public.peso_repay_options()', 'execute')
  and not has_function_privilege('anon', 'public.my_peso_offer()', 'execute')
  and not has_function_privilege('anon', 'public.sign_peso_offer(integer, text, text, text)', 'execute'));
select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Extra stand-ins (after the ones in followup_board.test.sql).
alter table public.loans add column if not exists borrower_wallet text;
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create table if not exists public.admin_users (user_id uuid, role text, active boolean);
create table if not exists public.auto_repay_grants (
  id bigint generated always as identity primary key, loan_id uuid, status text, valid_until timestamptz);
grant usage on schema public to authenticated, anon;
\endif
