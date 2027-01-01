-- Tests for 20270102220000_no_wallet_before_the_request.sql. supabase/tests/no_wallet_before_the_request.sh runs it. Everyone here is made up.
\if :{?stand_ins}
alter table public.users add column user_role text default 'borrower';
create table public.telegram_bot_settings (key text primary key, value text);
create function public.get_wallet_last() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(btrim(value)) = 'on' from public.telegram_bot_settings where key = 'wallet_last'), false) $$;
create table public.default_recovery_case_loans (id int, loan_id uuid, status text);
create table public.admin_account_restrictions (user_id uuid, status text);
create table public.admin_loan_request_reviews (loan_id uuid, status text);
create table public.admin_users (user_id uuid, active boolean);
create table public.admin_integrity_runs (id uuid primary key default gen_random_uuid(), status text, issue_count int, summary jsonb);
create table public.admin_user_notices (recipient_user_id uuid, audience text, notice_type text, title text, body text, metadata jsonb);
insert into public.telegram_bot_settings values ('wallet_last', 'on');
-- 1: verified, nothing asked yet. 2: a request. 3: a loan. 4: not verified. 5: a wallet.
update public.users set wallet_address = null where id in (public.u(1), public.u(2), public.u(3), public.u(4));
update public.users set is_world_id = 'INACTIVE' where id = public.u(4);
insert into public.loans (borrower_user_id, loan_status, due_date) values (public.u(2), 'Requested', now() + interval '9 days'), (public.u(3), 'Lent', now() + interval '9 days');
\endif

\if :{?before}
create table public.kept as select pg_get_functiondef('app_private.run_admin_integrity_check()'::regprocedure) as daily, pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure) as score,
  (select proacl::text from pg_proc where oid = 'public.compute_risk_score(uuid)'::regprocedure) as acl;
\endif

\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
-- volatile, in two steps: the run is only there after the function has made it.
create function pg_temp.missing() returns jsonb language plpgsql as $$ declare v uuid := app_private.run_admin_integrity_check(); begin
  return (select coalesce(summary -> 'issue_counts' -> 'verified_borrower_missing_wallet', '0') from public.admin_integrity_runs where id = v); end $$;
create function pg_temp.flag(n int) returns jsonb language sql as $$ select to_jsonb(s.signal_breakdown -> 'I' -> 'factors' ? 'no_wallet') from public.compute_risk_score(public.u(n)) s $$;
do $t$
begin
  perform pg_temp.check('on: only the request and the loan without a wallet', pg_temp.missing(), '2');
  perform pg_temp.check('on: no wallet is no mark in the score', jsonb_build_array(pg_temp.flag(1), pg_temp.flag(3)), '[false, false]');
  update public.telegram_bot_settings set value = 'off';
  perform pg_temp.check('off: as before, all three', pg_temp.missing(), '3');
  perform pg_temp.check('off: the mark is back, and not for somebody with a wallet', jsonb_build_array(pg_temp.flag(1), pg_temp.flag(5)), '[true, false]');
  delete from public.telegram_bot_settings;
  perform pg_temp.check('no row: as before', pg_temp.missing(), '3');
  perform pg_temp.check('every other line of both is as it was', (select jsonb_build_array(
    (select count(*) from (select unnest(string_to_array(daily, E'\n')) except all select unnest(string_to_array(pg_get_functiondef('app_private.run_admin_integrity_check()'::regprocedure), E'\n'))) x),
    (select count(*) from (select unnest(string_to_array(score, E'\n')) except all select unnest(string_to_array(pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure), E'\n'))) x),
    acl is not distinct from (select proacl::text from pg_proc where oid = 'public.compute_risk_score(uuid)'::regprocedure)) from public.kept), '[0, 1, true]');
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || detail end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
