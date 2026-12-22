-- Tests for 20261223090000_followup_mahjid.sql. Run with supabase/tests/followup_mahjid.sh. Expected last line
-- "N/N passed". Made-up people and numbers only.
\set ON_ERROR_STOP 1
\if :{?stand_ins}
create table public.referral_codes (id uuid primary key default gen_random_uuid(), code text unique not null);
alter table public.users add column redeemed_referral_code_id uuid references public.referral_codes(id),
  add column account_status text not null default 'active';
\endif
\if :{?run_tests}
create temp table results (name text, ok boolean);
grant all on results to public;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n int) returns text language sql immutable as $$ select md5(pg_temp.u(n)::text || 'followup') $$;
create function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$ insert into results values (p_name, coalesce(p_ok, false)) $$;
create function pg_temp.me(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create function pg_temp.row_of(n int) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.followup_mahjid_list() -> 'rows') r where r ->> 'key' = pg_temp.k(n) $$;
create function pg_temp.fails(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return sqlstate = p_code; end $$;
create function pg_temp.loan(n int, p_in int) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, funded_at)
  values (pg_temp.u(n), 'Lent', 'Unpaid', 15, 16.5, 0, ((now() at time zone 'Asia/Manila')::date + p_in)::timestamp at time zone 'UTC', 'Asia/Manila', now() - interval '20 days') $$;

insert into public.referral_codes (code) values ('MAHJID'), ('OTHER');
insert into public.users (id, username, display_name, whatsapp_number, whatsapp_verified_at)
select pg_temp.u(n), 'p' || n, 'Person' || n || ' Sample', '63917000' || lpad(n::text, 4, '0'), now()
from generate_series(200, 212) n;
update public.users set redeemed_referral_code_id = (select id from public.referral_codes where code = 'MAHJID')
 where id in (select pg_temp.u(n) from generate_series(201, 208) n) or id = pg_temp.u(200);
update public.users set redeemed_referral_code_id = (select id from public.referral_codes where code = 'OTHER') where id = pg_temp.u(209);
update public.users set account_status = 'banned' where id = pg_temp.u(206);
update public.users set is_test = true where id = pg_temp.u(207);
update public.users set whatsapp_number = null, whatsapp_verified_at = null where id = pg_temp.u(204);
insert into app_private.followup_helpers (user_id) values (pg_temp.u(200));
insert into app_private.followup_hidden (user_id) values (pg_temp.u(208));
select pg_temp.loan(201, -3); select pg_temp.loan(202, 5); select pg_temp.loan(205, 25); select pg_temp.loan(209, 1);
-- 209 did not use his code and 205 did: both already contacted by the team (210).
insert into app_private.followup_mahjid_calls (helper_user_id, user_id, result, by_name) values
  (pg_temp.u(210), pg_temp.u(209), 'contacted', null), (pg_temp.u(210), pg_temp.u(205), 'contacted', 'Hana');

select pg_temp.me(200);
create temp table l as select r, n from jsonb_array_elements(public.followup_mahjid_list() -> 'rows') with ordinality x(r, n);
select pg_temp.ok('his people with a loan first, soonest due first, then the rest; not herself, banned, test or hidden',
  (select string_agg(r ->> 'username', ',' order by n) from l) = 'p201,p209,p202,p205,p203,p204');
select pg_temp.ok('what a late one owes', (select (r ->> 'owed')::numeric = 16.5 and (r ->> 'days_late')::int = 3 and r ->> 'phone' = '639170000201' and (r ->> 'phone_ok')::boolean from l where r ->> 'username' = 'p201'));
select pg_temp.ok('no loan: nothing owed', (select r -> 'owed' = 'null'::jsonb and r -> 'result' = 'null'::jsonb from l where r ->> 'username' = 'p203'));
select pg_temp.ok('no user id goes out', not exists (select 1 from l where r::text like '%00000000-0000%'));
select pg_temp.ok('already contacted: says who', pg_temp.row_of(209) ->> 'by' = 'Person210' and pg_temp.row_of(209) ->> 'result' = 'contacted' and pg_temp.row_of(205) ->> 'by' = 'Hana');
select pg_temp.ok('already contacted: cannot be saved over', pg_temp.fails(format('select public.followup_mahjid_save(%L, ''not_paid'')', pg_temp.k(209)), 'P0002'));

select public.followup_mahjid_save(pg_temp.k(201), 'paid_outside', 1060, (now() at time zone 'Asia/Manila')::date, ' by GCash ');
select pg_temp.ok('saved with amount, day and note', (select r ->> 'result' = 'paid_outside' and (r ->> 'amount_php')::numeric = 1060 and r ->> 'note' = 'by GCash' and r ->> 'by' = 'You' and (r ->> 'tries')::int = 1 from pg_temp.row_of(201) r));
select pg_temp.ok('also one contact on her Overdue list', (select count(*) = 1 and min(list) = 'overdue' and min(result) = 'talked' and min(note) = 'Mahjid call. by GCash'
  from app_private.followup_contacts where borrower_user_id = pg_temp.u(201)));
select public.followup_mahjid_save(pg_temp.k(203), 'not_paid', 500, null, null);
select pg_temp.ok('no loan: saved here only, and no amount when they paid nobody', (select r ->> 'result' = 'not_paid' and r -> 'amount_php' = 'null'::jsonb from pg_temp.row_of(203) r)
  and not exists (select 1 from app_private.followup_contacts where borrower_user_id = pg_temp.u(203)));
select public.save_followup_result((public.log_followup_contact(pg_temp.k(202), 'call', 'soon') ->> 'id')::bigint, 'will_pay', null, 'payday');
select public.followup_mahjid_save(pg_temp.k(202), 'no_answer');
select pg_temp.ok('a result she already saved for that call stays', (select count(*) = 1 and min(result) = 'will_pay' and min(note) = 'payday' from app_private.followup_contacts where borrower_user_id = pg_temp.u(202)));
select pg_temp.ok('refused: bad result, amount, future day, not on the list, set as contacted from the page',
  pg_temp.fails(format('select public.followup_mahjid_save(%L, ''x'')', pg_temp.k(201)), '22023')
  and pg_temp.fails(format('select public.followup_mahjid_save(%L, ''paid_outside'', -5)', pg_temp.k(201)), '22023')
  and pg_temp.fails(format('select public.followup_mahjid_save(%L, ''paid_outside'', 5, current_date + 3)', pg_temp.k(201)), '22023')
  and pg_temp.fails(format('select public.followup_mahjid_save(%L, ''no_answer'')', pg_temp.k(208)), 'P0002')
  and pg_temp.fails(format('select public.followup_mahjid_save(%L, ''contacted'')', pg_temp.k(203)), '22023'));
select pg_temp.ok('her board marks his people', (select j -> 'mahjid' ? pg_temp.k(201) and not j -> 'mahjid' ? pg_temp.k(209) and j ?& array['overdue', 'extend', 'stuck', 'open_calls'] from public.my_followup_board() j));
select pg_temp.ok('the Calls rows say yes or no', not exists (select 1 from jsonb_array_elements(coalesce(public.followup_call_list() -> 'rows', '[]')) r where jsonb_typeof(r -> 'mahjid') is distinct from 'boolean'));

select pg_temp.me(203);
select pg_temp.ok('a borrower gets nothing and saves nothing', public.followup_mahjid_list() = '{"allowed": false}'::jsonb
  and pg_temp.fails(format('select public.followup_mahjid_save(%L, ''no_answer'')', pg_temp.k(201)), '42501'));
select pg_temp.ok('inner functions and the table are closed', not has_function_privilege('authenticated', 'app_private.followup_mahjid_people(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.is_mahjid_referral(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.followup_mahjid_list()', 'execute')
  and not has_table_privilege('authenticated', 'app_private.followup_mahjid_calls', 'select'));
select 'FAILED: ' || name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
