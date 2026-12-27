-- Local test for 20261224100000_old_loan_plan.sql, 20261224180000_old_loan_start_at_15.sql, 20261225130000_old_loan_contract.sql and 20261225160000_old_loan_closed_note.sql. Made-up people only. Run with supabase/tests/old_loan_plan.sh.
\if :{?run_tests}
\else
create schema if not exists auth;
create schema if not exists app_private;
create schema if not exists net;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
grant usage on schema auth, public to authenticated, anon;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table net.sent (body jsonb);
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int default 5000) returns bigint language sql
as $$ insert into net.sent values (body); select 1::bigint $$;
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('loans_due_chat_id', '-1');
create or replace function public.get_telegram_api_token() returns text language sql as $$ select 'TOKEN' $$;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.users (id uuid primary key, display_name text, facebook_name text, username text, market text, loan_access_status text,
   is_didit text, walt_address text, walt_ready_at timestamptz, telegram_username text, loan_requests_blocked boolean, cs integer);
create table public.borrower_loan_caps (user_id uuid primary key, cap_usd numeric, soft boolean);
create table public.admin_audit_logs (actor_user_id uuid, action text, target_table text, target_id uuid, target_user_id uuid, metadata jsonb);
create or replace function app_private.effective_limit(p_cs numeric) returns numeric language sql immutable set search_path to ''
as $$ select case when p_cs is null or p_cs <= 0 then 15::numeric else least(greatest(p_cs, 10), 135) end $$;
create or replace function app_private.paced_limit_at(p_user uuid, p_now timestamptz, p_requesting boolean default false) returns numeric language sql stable
as $$ select app_private.effective_limit(u.cs) from public.users u where u.id = p_user $$;
-- "Your limit went up", as private.notify_limit_up sends it
create table public.limit_up_sent (user_id uuid, to_cs integer);
create or replace function public.note_limit_up() returns trigger language plpgsql as $$
begin if coalesce(current_setting('moodeng.limit_claiming', true), '') <> '1' then insert into public.limit_up_sent values (new.id, new.cs); end if; return new; end $$;
create trigger zz_limit_up after update of cs on public.users for each row when (new.cs > greatest(coalesce(old.cs, 15), 10)) execute function public.note_limit_up();
create table public.admin_users (user_id uuid, active boolean, role text);
create table public.loans (id uuid primary key default gen_random_uuid(), tracking_id text, borrower_user_id uuid references public.users (id),
   lender_user_id uuid, loan_amount numeric not null, repaid_amount numeric default 0, total_repayment_amount numeric not null, reason text,
   loan_status public.loan_status default 'Requested', repayment_status public.repayment_status default 'Unpaid', created_at timestamptz default now(),
   due_date timestamptz, funded_at timestamptz, repaid_at timestamptz, refunded_at timestamptz, refund_reason text, refunded_by uuid, refund_hash text,
   offplatform_settled_at timestamptz, offplatform_settlement_note text, offplatform_settled_by uuid, on_hold_reason text, market text,
   repay_idr numeric, fx_rate_at_request numeric, repaid_idr numeric default 0, fx_alerted_at timestamptz, usd_total_at_request numeric,
   credit_limit_at_repayment numeric, vault_address text, repayment_schedule jsonb);
alter table public.loans enable row level security;
create policy own_insert on public.loans for insert to authenticated with check (borrower_user_id = auth.uid());
create policy own_select on public.loans for select to authenticated using (borrower_user_id = auth.uid());
create policy own_delete on public.loans for delete to authenticated using (borrower_user_id = auth.uid());
grant select, insert, delete on public.loans to authenticated;
create policy own_user on public.users for select to authenticated using (id = auth.uid());
alter table public.users enable row level security;
grant select on public.users to authenticated;
create table app_private.loan_private_notes (loan_id uuid primary key, refund_reason text, offplatform_settlement_note text, updated_at timestamptz);
create table public.loan_fee_discounts (loan_id uuid, amount numeric, state text);
create or replace function app_private.fixed_loan_repayment(p_amount numeric, p_split boolean) returns numeric language sql immutable set search_path to ''
as $$ select greatest(ceil(round(p_amount * (1 + 0.1 * case when p_split then 0.75 else 1 end) * 1000000) / 10000) / 100, round(p_amount + 1, 2)) $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $$ select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active and au.role in ('owner', 'admin', 'support')) $$;
create or replace function app_private.payday_split_first(u uuid, a date, b date) returns date language sql as $$ select a + (b - a) / 2 $$;
create or replace function public.current_usd_idr() returns numeric language sql as $$ select 16000::numeric $$;
create or replace function public.get_id_loan_rules() returns jsonb language sql as $$ select '{"maxTermDays":30,"amounts":[5,10]}'::jsonb $$;
create or replace function app_private.divert_loan_private_notes() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.refund_reason is not null or new.offplatform_settlement_note is not null then
    insert into app_private.loan_private_notes values (new.id, new.refund_reason, new.offplatform_settlement_note, now()) on conflict (loan_id) do nothing;
    new.refund_reason := null; new.offplatform_settlement_note := null;
  end if;
  return new;
end $$;
create trigger zz_divert before insert or update on public.loans for each row execute function app_private.divert_loan_private_notes();
create schema if not exists private;
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active) $$;
grant usage on schema private to authenticated;
create table public.kyc_identities (user_id uuid, full_name text, session_status text, session_created_at timestamptz default now());
create or replace function app_private.name_words(p text) returns text[] language sql immutable set search_path to '' as $$
  select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(regexp_replace(lower(coalesce(p, '')), '[^a-z]+', ' ', 'g'), ' ') w where length(w) >= 2 $$;
-- the team's notes (20261223220000) and the changes log (20261011170000)
create table public.team_notes (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users (id), source text not null,
   lines jsonb not null, reason text, made_by uuid, created_at timestamptz not null default now(), done_at timestamptz, done_by uuid,
   constraint team_notes_source_check check (source in ('approved', 'person')));
create table public.logged (seq serial, ref_id text, from_state text, to_state text, meta jsonb);
create or replace function private.state_event_admin_actor() returns text language sql as $$ select null::text $$;
create or replace function private.log_state_event(kind text, ref_id text, user_id uuid, from_state text, to_state text, actor text, meta jsonb) returns void language sql
as $$ insert into public.logged (ref_id, from_state, to_state, meta) values (ref_id, from_state, to_state, meta) $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
\o /dev/null
create trigger trg_enforce_new_loan_terms before insert on public.loans for each row execute function app_private.enforce_new_loan_terms();
alter table public.admin_users add column if not exists display_name text;
create trigger log_loan_state_events after update on public.loans for each row execute function private.log_loan_state_events();
create temp table results (n serial, name text, ok boolean, detail text);
grant all on results to authenticated;
grant all on sequence results_n_seq to authenticated;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ok(p text, b boolean, d text default null) returns void language sql as $$ insert into results (name, ok, detail) values (p, coalesce(b, false), d) $$;
create or replace function pg_temp.raises(p text, q text, e text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then insert into results (name, ok, detail) values (p, position(e in sqlerrm) > 0, sqlerrm); return; end;
  insert into results (name, ok, detail) values (p, false, 'no error');
end $$;
create or replace function pg_temp.me(n int) returns void language sql as $$ select set_config('test.uid', case when n = 0 then '' else pg_temp.u(n)::text end, false) $$;
-- The borrower's own request, as the app sends it.
create or replace function pg_temp.ask(n int, amount numeric, total numeric, sched text default 'null') returns text language sql as $$
  select format('insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, repayment_schedule) values (%L, auth.uid(), %s, %s, %L, now() + interval ''30 days'', %s)',
    pg_temp.u(n), amount, total, repeat('Groceries and rent. ', 3), case when sched = 'null' then 'null' else quote_literal(sched) end) $$;

-- 1 plan person ($16.50 left), 2 nobody's plan, 3 plan for a part-paid loan ($0.60 left), 4 repays the old loan before starting, 9 admin
insert into public.users (id, display_name, username, market, loan_access_status) select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'PH', 'approved' from generate_series(1, 9) n;
insert into public.admin_users values (pg_temp.u(9), true, 'owner');
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, due_date, vault_address)
values (pg_temp.u(101), 'OLD1', pg_temp.u(1), 15, 16.5, 0, 'Lent', 'Unpaid', now() - interval '40 days', now() - interval '9 days', '0xv'),
       (pg_temp.u(103), 'OLD3', pg_temp.u(3), 10, 11, 10.4, 'Lent', 'Partial', now() - interval '40 days', now() - interval '9 days', '0xv'),
       (pg_temp.u(104), 'OLD4', pg_temp.u(4), 10, 11, 0, 'Lent', 'Unpaid', now() - interval '40 days', now() + interval '9 days', '0xv');

-- Offering
select pg_temp.me(1);
select pg_temp.raises('a borrower can''t add a plan', $q$ select public.admin_old_loan_plan_add('sample1') $q$, 'not authorized');
select pg_temp.raises('a borrower can''t list plans', $q$ select public.admin_old_loan_plans() $q$, 'not authorized');
select pg_temp.raises('a borrower can''t start a plan', $q$ select public.admin_old_loan_plan_set(gen_random_uuid(), 'start') $q$, 'not authorized');
select pg_temp.me(9);
select public.admin_old_loan_plan_add(' @Sample1 ');
select public.admin_old_loan_plan_add('old3');
select public.admin_old_loan_plan_add(pg_temp.u(104)::text);
select pg_temp.raises('no open loan', $q$ select public.admin_old_loan_plan_add('sample2') $q$, 'No open loan');
select pg_temp.raises('not twice', $q$ select public.admin_old_loan_plan_add('sample1') $q$, 'already have a plan');
select pg_temp.ok('three people listed', jsonb_array_length(public.admin_old_loan_plans()) = 3);
select pg_temp.ok('one person''s list', jsonb_array_length(public.admin_old_loan_plans(pg_temp.u(1))) = 1);
select pg_temp.ok('offering changes nothing on the loan', (select repayment_status = 'Unpaid' and refunded_at is null from public.loans where id = pg_temp.u(101)));

select pg_temp.me(1);
select pg_temp.ok('offered: they see what is left', public.my_old_loan_plan() @> '{"status":"offered","owed":16.5,"left":16.5,"extra":0}', public.my_old_loan_plan()::text);
select pg_temp.me(2);
select pg_temp.ok('no plan: nothing', public.my_old_loan_plan() is null);
select pg_temp.raises('no plan: nothing to accept', $q$ select public.accept_old_loan_plan() $q$, 'no longer there');

-- Saying yes in the app, twice
select pg_temp.me(1);
set role authenticated;
select pg_temp.ok('yes: active, $1 on the next loan', public.accept_old_loan_plan() @> '{"status":"active","owed":16.5,"paid":0,"left":16.5,"extra":1}');
select public.accept_old_loan_plan();
reset role;
select pg_temp.ok('old loan closed, due date untouched', (select repayment_status = 'Paid' and repaid_amount = 16.5 and repaid_at is null and refunded_at is not null
  and offplatform_settled_at is not null and due_date::date = (now() - interval '9 days')::date from public.loans where id = pg_temp.u(101)));
select pg_temp.ok('one team line with the amount', (select count(*) = 1 and bool_and(body ->> 'text' like '%Sample 1 @sample1%$16.50%') from net.sent), (select string_agg(body::text, ' ') from net.sent));
select pg_temp.ok('reason kept in the private notes', exists (select 1 from app_private.loan_private_notes where loan_id = pg_temp.u(101) and refund_reason like '%$1.00%'));

-- The new loan
set role authenticated;
select pg_temp.raises('old app without the extra: told the right total', pg_temp.ask(201, 15, 16.5), '$1.00 for your old loan ($17.50 back)');
select pg_temp.raises('not more than the extra', pg_temp.ask(201, 15, 18.5), '$17.50 back');
select pg_temp.raises('the tables are closed to the app', 'select * from public.old_loan_plans', 'permission denied');
do $$ begin execute pg_temp.ask(201, 15, 17.5); end $$;
reset role;
select pg_temp.ok('$17.50 goes in and carries $1', (select amount = 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(201)));
select pg_temp.ok('not paid yet', public.my_old_loan_plan() @> '{"paid":0,"left":16.5}');

-- Editing it: lower amount, 2 parts not possible here, extra stays
set role authenticated;
select pg_temp.ok('edit to $10: $12 back', public.edit_loan_request(pg_temp.u(201), 10, (now() + interval '20 days')::date, repeat('Groceries and rent. ', 3), false) @> '{"total_repayment_amount":12}');
reset role;
select pg_temp.ok('still carries $1', (select amount = 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(201)));

-- A request deleted: the dollar is free again
set role authenticated;
delete from public.loans where id = pg_temp.u(201);
do $$ begin execute pg_temp.ask(202, 15, 17.5); end $$;
reset role;
select pg_temp.ok('deleted request leaves no dollar', (select count(*) = 1 from public.old_loan_plan_loans));

-- Repaid in full: the dollar counts
update public.loans set loan_status = 'Lent', funded_at = now(), repaid_amount = 17, repayment_status = 'Partial' where id = pg_temp.u(202);
select pg_temp.ok('part paid: not yet', public.my_old_loan_plan() @> '{"paid":0}');
update public.loans set repaid_amount = 17.5, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.u(202);
select pg_temp.ok('repaid: $1 off the old loan', public.my_old_loan_plan() @> '{"paid":1,"left":15.5,"status":"active"}', public.my_old_loan_plan()::text);

-- 2 parts: no extra
set role authenticated;
do $$ begin execute pg_temp.ask(203, 100, 107.5, '[{"due":"2027-01-01","amount":53.75},{"due":"2027-01-20","amount":53.75}]'); end $$;
reset role;
select pg_temp.ok('2 parts: no extra', not exists (select 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(203)));
delete from public.loans where id = pg_temp.u(203);

-- A request that ran out no longer holds a dollar; a funded one does
set role authenticated;
do $$ begin execute pg_temp.ask(204, 15, 17.5); end $$;
reset role;
select pg_temp.ok('a live request holds its dollar', (select attached = 2 from app_private.old_loan_plan_sums((select id from public.old_loan_plans where user_id = pg_temp.u(1)))));
update public.loans set created_at = now() - interval '8 days' where id = pg_temp.u(204);
select pg_temp.ok('a run-out request does not', (select attached = 1 from app_private.old_loan_plan_sums((select id from public.old_loan_plans where user_id = pg_temp.u(1)))));

-- Undo is refused once a new loan carries the extra
select pg_temp.me(9);
select pg_temp.raises('no undo after a new loan', format('select public.admin_old_loan_plan_set(%L, ''cancel'')', (select id from public.old_loan_plans where user_id = pg_temp.u(1))), 'can''t be undone');

-- Person 3: $0.60 left, started by the team
select public.admin_old_loan_plan_set((select id from public.old_loan_plans where user_id = pg_temp.u(3)), 'start');
select pg_temp.ok('the team''s start sends no line', (select count(*) = 1 from net.sent));
select pg_temp.me(3);
select pg_temp.ok('the last piece is only what is left', public.my_old_loan_plan() @> '{"extra":0.6,"owed":0.6}', public.my_old_loan_plan()::text);
set role authenticated;
do $$ begin execute pg_temp.ask(301, 10, 11.6); end $$;
select pg_temp.ok('nothing more on a second request', public.my_old_loan_extra() = 0);
select pg_temp.ok('the request being edited keeps its own', public.my_old_loan_plan(pg_temp.u(301)) @> '{"extra":0.6}');
reset role;
update public.loans set loan_status = 'Lent', repaid_amount = 11.6, repayment_status = 'Paid' where id = pg_temp.u(301);
select pg_temp.ok('paid off: done, no extra', public.my_old_loan_plan() @> '{"status":"done","left":0,"extra":0}');

-- Undo before any new loan: the old loan is back exactly
select pg_temp.me(9);
select public.admin_old_loan_plan_set((select id from public.old_loan_plans where user_id = pg_temp.u(4)), 'start');
create temp table before4 as select to_jsonb(l) - 'updated_at' j from public.loans l where id = pg_temp.u(104);
select public.admin_old_loan_plan_set((select id from public.old_loan_plans where user_id = pg_temp.u(4)), 'cancel');
select pg_temp.ok('undo opens the old loan again', (select repayment_status = 'Unpaid' and repaid_amount = 0 and refunded_at is null and offplatform_settled_at is null from public.loans where id = pg_temp.u(104)));
select public.admin_old_loan_plan_add('sample4');
update public.loans set repayment_status = 'Paid', repaid_amount = 11, repaid_at = now() where id = pg_temp.u(104);
select pg_temp.raises('repaid by themselves first: can''t start', format('select public.admin_old_loan_plan_set(%L, ''start'')', (select id from public.old_loan_plans where user_id = pg_temp.u(4) and status = 'offered')), 'not open any more');
select pg_temp.ok('and the list says closed', public.admin_old_loan_plans(pg_temp.u(4)) -> 0 ->> 'status' = 'closed');
select pg_temp.me(4);
select pg_temp.ok('and they see nothing', public.my_old_loan_plan() is null);

-- Everyone starts at the beginning: $15, or less when their limit is lower
insert into public.users (id, display_name, username, market, loan_access_status, cs)
select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'PH', 'approved', c from (values (11, 35), (12, 10), (13, null), (14, 25), (15, 25)) x (n, c);
insert into public.borrower_loan_caps values (pg_temp.u(11), 25, true);
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, repayment_status, funded_at, due_date)
select pg_temp.u(100 + n), 'OLD' || n, pg_temp.u(n), a, a * 1.1, 'Lent', 'Unpaid', now(), now() + interval '9 days' from (values (11, 25), (12, 10), (13, 15), (14, 25), (15, 25)) x (n, a);
select pg_temp.me(9);
select public.admin_old_loan_plan_add('sample' || n) from generate_series(11, 15) n;
create or replace function pg_temp.plan(n int) returns uuid language sql as $$ select id from public.old_loan_plans where user_id = pg_temp.u(n) and status <> 'cancelled' $$;
create or replace function pg_temp.cs(n int) returns int language sql as $$ select cs from public.users where id = pg_temp.u(n) $$;
select pg_temp.ok('offering leaves the limit alone', pg_temp.cs(11) = 35 and pg_temp.cs(14) = 25);
select pg_temp.me(11);
select pg_temp.ok('$35 limit: offered $15', public.my_old_loan_plan() @> '{"status":"offered","limit":35,"borrow":15}', public.my_old_loan_plan()::text);
set role authenticated;
select pg_temp.ok('$35 limit: $15 after the yes', public.accept_old_loan_plan() @> '{"status":"active","limit":15,"borrow":15,"extra":1}');
select public.accept_old_loan_plan();
do $$ begin execute pg_temp.ask(311, 15, 17.5); end $$;
reset role;
select pg_temp.ok('the drop is written down once', (select count(*) = 1 and bool_and(metadata @> '{"from":35,"to":15}') from public.admin_audit_logs where target_user_id = pg_temp.u(11)));
select pg_temp.me(12);
select pg_temp.ok('$10 limit: offered $10', public.my_old_loan_plan() @> '{"limit":10,"borrow":10}');
set role authenticated;
select pg_temp.ok('$10 limit stays $10', public.accept_old_loan_plan() @> '{"status":"active","limit":10,"borrow":10}');
do $$ begin execute pg_temp.ask(312, 10, 12); end $$;
reset role;
select pg_temp.ok('$10 -> $12 carries the $1', (select amount = 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(312)) and pg_temp.cs(12) = 10);
select pg_temp.me(13);
select pg_temp.ok('no limit saved = $15', public.my_old_loan_plan() @> '{"limit":15,"borrow":15}');
set role authenticated;
select public.accept_old_loan_plan();
reset role;
select pg_temp.ok('and nothing is written for it', pg_temp.cs(13) is null and not exists (select 1 from public.admin_audit_logs where target_user_id = pg_temp.u(13)));
update public.users set cs = 25 where id = pg_temp.u(12);
select pg_temp.me(12);
select pg_temp.ok('it grows again, and the card follows', public.my_old_loan_plan() @> '{"limit":25,"borrow":25}');
insert into public.borrower_loan_caps values (pg_temp.u(12), 20, false);
select pg_temp.ok('never more than a hard cap', public.my_old_loan_plan() @> '{"borrow":20}');
delete from public.limit_up_sent;
select pg_temp.me(9);
select public.admin_old_loan_plan_set(pg_temp.plan(14), 'start');
select pg_temp.ok('the list: limit now, before, start', public.admin_old_loan_plans(pg_temp.u(14)) -> 0 @> '{"limit":15,"limit_before":25,"start_limit":15}');
select pg_temp.ok('the list before a start: no old limit', public.admin_old_loan_plans(pg_temp.u(15)) -> 0 @> '{"limit":25,"limit_before":null}', (public.admin_old_loan_plans(pg_temp.u(15)) -> 0)::text);
select public.admin_old_loan_plan_set(pg_temp.plan(14), 'cancel');
select pg_temp.ok('undo: the old limit is back, no message', pg_temp.cs(14) = 25 and not exists (select 1 from public.limit_up_sent));
select public.admin_old_loan_plan_set(pg_temp.plan(15), 'start');
update public.users set cs = 20 where id = pg_temp.u(15);
select public.admin_old_loan_plan_set(pg_temp.plan(15), 'cancel');
select pg_temp.ok('undo leaves a limit the team changed since', pg_temp.cs(15) = 20);

-- Everyone else: the plain 10%
select pg_temp.me(2);
set role authenticated;
select pg_temp.raises('no plan: old message, old total', pg_temp.ask(401, 15, 17.5), 'with 10% on top ($16.50 back)');
do $$ begin execute pg_temp.ask(401, 15, 16.5); end $$;
select pg_temp.ok('no plan: edit as before', public.edit_loan_request(pg_temp.u(401), 10, (now() + interval '20 days')::date, repeat('Groceries and rent. ', 3), false) @> '{"total_repayment_amount":11}');
reset role;
select pg_temp.ok('no plan: nothing attached', not exists (select 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(401)));

-- The contract and the category (20261225130000). 21 and 22 offered ($16.50 / $11 left), 23 started by the team, 24 nobody's plan
insert into public.users (id, display_name, username, market, loan_access_status) select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'PH', 'approved' from generate_series(21, 24) n;
insert into public.kyc_identities (user_id, full_name, session_status) values (pg_temp.u(21), 'ANA MARIE SAMPLE CRUZ', 'Approved');
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, due_date, vault_address)
select pg_temp.u(500 + n), 'OLD' || n, pg_temp.u(n), 15, 16.5, 0, 'Lent', 'Unpaid', now() - interval '40 days', now() - interval '9 days', '0xv' from generate_series(21, 23) n;
create or replace function pg_temp.signed(n int) returns int language sql as $$ select count(*)::int from public.old_loan_contracts where user_id = pg_temp.u(n) $$;
select pg_temp.me(9);
select public.admin_old_loan_plan_add('sample' || n) from generate_series(21, 23) n;
select pg_temp.ok('in the category when offered', (select count(*) = 3 from public.borrower_categories where category = 'mahjid_program' and user_id in (pg_temp.u(21), pg_temp.u(22), pg_temp.u(23))));
select pg_temp.ok('nobody else is in it', not exists (select 1 from public.borrower_categories where user_id in (pg_temp.u(2), pg_temp.u(24))));
select public.admin_old_loan_plan_set(pg_temp.plan(22), 'cancel');
select pg_temp.ok('gone from it when removed', not exists (select 1 from public.borrower_categories where user_id = pg_temp.u(22)));
select public.admin_old_loan_plan_add('sample22');
select pg_temp.ok('and back in when added again', exists (select 1 from public.borrower_categories where user_id = pg_temp.u(22)));

-- switch off: as before
select public.admin_old_loan_plan_set(pg_temp.plan(23), 'start');
select pg_temp.me(23);
select pg_temp.ok('switch off: no contract', public.my_old_loan_plan() -> 'contract' is null);
select pg_temp.ok('switch off: nothing is stopped', not public.my_old_loan_unsigned());
update public.telegram_bot_settings set value = 'on' where key = 'old_loan_contract';

-- started, not signed: no new request
select pg_temp.ok('the contract, with their numbers', public.my_old_loan_plan() -> 'contract' ->> 'en' like '%do not pay the $16.50 all at once%$1 more, until the $16.50 is paid. Example: a $15 loan pays back $17.50%police report%');
select pg_temp.ok('in Filipino too', public.my_old_loan_plan() -> 'contract' ->> 'fil' like '%$16.50%$17.50%police report%');
select pg_temp.ok('no gaps left in the words', not (public.my_old_loan_plan() -> 'contract')::text like '%{%}%{%', (public.my_old_loan_plan() -> 'contract')::text);
set role authenticated;
select pg_temp.raises('no request without it', pg_temp.ask(601, 15, 17.5), 'sign the agreement about your old loan first');
select pg_temp.ok('one name is not enough', public.sign_old_loan_contract('Sample') = '{"ok": false, "reason": "name"}');
select pg_temp.ok('no ID name on file: two names do', public.sign_old_loan_contract('  Sample   Person ', 'fil') @> '{"ok":true,"plan":{"status":"active","extra":1}}');
select public.sign_old_loan_contract('Other Name');
do $$ begin execute pg_temp.ask(601, 15, 17.5); end $$;
reset role;
select pg_temp.ok('signed: the request goes in, with the $1', (select amount = 1 from public.old_loan_plan_loans where loan_id = pg_temp.u(601)));
select pg_temp.ok('one signature, the first, the words they read', pg_temp.signed(23) = 1 and (select signed_name = 'Sample Person' and lang = 'fil'
  and body = app_private.old_loan_contract_text('fil', 16.5, 1) and owed = 16.5 from public.old_loan_contracts where user_id = pg_temp.u(23)));
select pg_temp.ok('nothing left to sign', public.my_old_loan_plan() -> 'contract' is null);

-- offered: the signature is the yes
select pg_temp.me(21);
select pg_temp.ok('offered: the contract is there', public.my_old_loan_plan() ->> 'status' = 'offered' and public.my_old_loan_plan() -> 'contract' ->> 'en' <> '');
set role authenticated;
select pg_temp.ok('not the name on the ID', public.sign_old_loan_contract('Ben Tester') @> '{"ok":false,"reason":"name"}');
reset role;
select pg_temp.ok('and then nothing changed', pg_temp.signed(21) = 0 and (select repayment_status = 'Unpaid' from public.loans where id = pg_temp.u(521)));
delete from net.sent;
set role authenticated;
select pg_temp.ok('part of the ID name is fine, and it starts', public.sign_old_loan_contract('ana cruz') @> '{"ok":true,"plan":{"status":"active","extra":1}}');
select public.sign_old_loan_contract('ana cruz');
reset role;
select pg_temp.ok('old loan closed, the ID name kept, one team line', (select repayment_status = 'Paid' from public.loans where id = pg_temp.u(521))
  and pg_temp.signed(21) = 1 and (select id_name = 'ANA MARIE SAMPLE CRUZ' from public.old_loan_contracts where user_id = pg_temp.u(21)) and (select count(*) = 1 from net.sent));

-- who can read what
set role authenticated;
select pg_temp.ok('a borrower reads no contracts and no categories', (select count(*) = 0 from public.old_loan_contracts) and (select count(*) = 0 from public.borrower_categories));
select pg_temp.raises('and writes none', $q$ insert into public.borrower_categories (user_id, category) values (auth.uid(), 'mahjid_program') $q$, 'permission denied');
select pg_temp.raises('nor signs in the table', $q$ insert into public.old_loan_contracts (signed_name, lang, owed, per_loan, body) values ('Sample Person', 'en', 1, 1, 'x') $q$, 'permission denied');
reset role;
select pg_temp.me(24);
set role authenticated;
select pg_temp.raises('no plan: nothing to sign', $q$ select public.sign_old_loan_contract('Sample Person') $q$, 'no longer there');
do $$ begin execute pg_temp.ask(602, 15, 16.5); end $$;
reset role;
select pg_temp.me(9);
set role authenticated;
select pg_temp.ok('the team reads both', (select count(*) = 2 from public.old_loan_contracts) and (select count(*) >= 3 from public.borrower_categories));
reset role;
select pg_temp.ok('the list: who signed', public.admin_old_loan_plans(pg_temp.u(21)) -> 0 -> 'contract' ->> 'name' = 'ana cruz' and public.admin_old_loan_plans(pg_temp.u(22)) -> 0 -> 'contract' = 'null'::jsonb);

-- Got scammed, not in the program (20261227150000)
reset role;
select pg_temp.me(24);
set role authenticated;
select pg_temp.raises('a borrower marks nobody', $q$ select public.admin_set_scammed(auth.uid(), true) $q$, 'not authorized');
reset role;
select pg_temp.me(9);
set role authenticated;
select public.admin_set_scammed(pg_temp.u(24), true);
select public.admin_set_scammed(pg_temp.u(24), true);
select public.admin_set_scammed(pg_temp.u(21), true);
select pg_temp.raises('nobody by that id', $q$ select public.admin_set_scammed(gen_random_uuid(), true) $q$, 'Person not found');
select pg_temp.ok('the team marks people, in the program or not', (select count(*) = 2 from public.borrower_categories where category = 'scammed') and (select count(*) = 2 from public.borrower_categories where user_id = pg_temp.u(21)));
select public.admin_set_scammed(pg_temp.u(21), false);
select public.admin_set_scammed(pg_temp.u(21), false);
reset role;
select pg_temp.ok('taken off: the program group stays', (select string_agg(category, ',') = 'mahjid_program' from public.borrower_categories where user_id = pg_temp.u(21)));
select pg_temp.ok('each change is in the log once', (select count(*) = 3 from public.admin_audit_logs where action = 'borrower_scammed'));

-- Closed, not refunded (20261225160000). 31 follows the note through, 32 is undone, 33's note is marked done by hand, 34 real refund
create or replace function pg_temp.note(n int) returns text language sql as $$ select string_agg(lines -> 0 ->> 'text', ' | ') from public.team_notes where user_id = pg_temp.u(n) and source = 'old_loan' and done_at is null $$;
create or replace function pg_temp.log(n int) returns text language sql as $$ select string_agg(to_state || coalesce(':' || (meta ->> 'old_loan_plan'), ''), ',' order by seq) from public.logged where ref_id = pg_temp.u(n)::text $$;
update public.telegram_bot_settings set value = 'off' where key = 'old_loan_contract';
insert into public.users (id, display_name, username, market, loan_access_status) select pg_temp.u(n), 'Sample ' || n, 'sample' || n, 'PH', 'approved' from generate_series(31, 34) n;
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, due_date)
select pg_temp.u(700 + n), 'OLD' || n, pg_temp.u(n), 15, 16.5, case when n = 31 then 15 else 0 end, 'Lent', 'Unpaid', now() - interval '40 days', now() - interval '9 days' from generate_series(31, 34) n;
select pg_temp.me(9);
select public.admin_old_loan_plan_add('sample' || n) from generate_series(31, 33) n;
select pg_temp.ok('offered: no note yet', pg_temp.note(31) is null);
select public.admin_old_loan_plan_set(pg_temp.plan(n), 'start') from generate_series(31, 33) n;
select pg_temp.ok('started: one note, what is still to repay', pg_temp.note(32) = 'Old loan closed on ' || to_char(now() at time zone 'Asia/Bangkok', 'Mon FMDD')
  || ', not refunded. They still need to repay it: $16.50, $1 with each new loan (Mahjid program).', pg_temp.note(32));
select pg_temp.ok('one line in the changes log, marked, no "repaid"', pg_temp.log(732) = 'refunded:true', pg_temp.log(732));

select pg_temp.me(31); -- $1.50 left: two loans
set role authenticated;
do $$ begin execute pg_temp.ask(731001, 15, 17.5); end $$;
reset role;
select pg_temp.ok('a request changes nothing in the note', pg_temp.note(31) like '%repay it: $1.50, $1 with%', pg_temp.note(31));
update public.loans set loan_status = 'Lent', funded_at = now(), repaid_amount = 17.5, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.u(731001);
select pg_temp.ok('a repaid loan: the note says what is left', pg_temp.note(31) like '%repay it: $0.50 left of $1.50, $1 with%', pg_temp.note(31));
select pg_temp.ok('an ordinary repayment is logged as before', pg_temp.log(731001) = 'funded,repaid', pg_temp.log(731001));
set role authenticated;
do $$ begin execute pg_temp.ask(731002, 15, 17); end $$;
reset role;
update public.loans set loan_status = 'Lent', funded_at = now(), repaid_amount = 17, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.u(731002);
select pg_temp.ok('all paid: the note is done, by itself', pg_temp.note(31) is null and (select count(*) = 1 and bool_and(done_at is not null and done_by is null) from public.team_notes where user_id = pg_temp.u(31)));

select pg_temp.me(9);
select public.admin_old_loan_plan_set(pg_temp.plan(32), 'cancel');
select pg_temp.ok('undone: the note is done', pg_temp.note(32) is null);
select public.admin_old_loan_plan_add('sample32');
select public.admin_old_loan_plan_set(pg_temp.plan(32), 'start');
select pg_temp.ok('started again: a new note', pg_temp.note(32) like '%$16.50, $1 with%');

update public.team_notes set done_at = now(), done_by = pg_temp.u(9) where user_id = pg_temp.u(33);
select pg_temp.me(33);
set role authenticated;
do $$ begin execute pg_temp.ask(733001, 15, 17.5); end $$;
reset role;
update public.loans set loan_status = 'Lent', funded_at = now(), repaid_amount = 17.5, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.u(733001);
select pg_temp.ok('marked done by hand stays done', pg_temp.note(33) is null and (select count(*) = 1 from public.team_notes where user_id = pg_temp.u(33)));

update public.loans set repayment_status = 'Paid', refunded_at = now() where id = pg_temp.u(734);
update public.loans set offplatform_settled_at = now() + interval '4 days' where id = pg_temp.u(734);
select pg_temp.ok('a real refund is logged as before, no note', pg_temp.log(734) = 'repaid,refunded' and pg_temp.note(34) is null, pg_temp.log(734));

-- A note typed by hand before this becomes the one that follows, once; other notes are left alone
update public.team_notes set source = 'person', lines = jsonb_set(lines, '{0,key}', '"typed"') where user_id = pg_temp.u(32) and done_at is null;
insert into public.team_notes (user_id, source, lines) values (pg_temp.u(32), 'person', '[{"key":"typed","text":"Call her after 6."}]');
\i supabase/migrations/20261225160000_old_loan_closed_note.sql
select pg_temp.ok('the hand note is taken over, not doubled', pg_temp.note(32) like '%$16.50, $1 with%' and pg_temp.note(32) not like '%|%'
  and (select count(*) = 1 from public.team_notes where user_id = pg_temp.u(32) and source = 'person' and done_at is null), pg_temp.note(32));

-- A broken note never stops a repayment
alter table public.team_notes add constraint broken check (source <> 'old_loan' or lines::text not like '%left of%') not valid;
select pg_temp.me(32);
set role authenticated;
do $$ begin execute pg_temp.ask(732001, 15, 17.5); end $$;
reset role;
update public.loans set loan_status = 'Lent', funded_at = now(), repaid_amount = 17.5, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.u(732001);
select pg_temp.ok('a broken note never stops a repayment', (select repayment_status = 'Paid' from public.loans where id = pg_temp.u(732001)));
\o
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
