-- Behaviour tests for 20261224230000_first_loan_agreement, on ONE throwaway LOCAL database: this file's stand-ins
-- (the \else block), then the migration twice (it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Call a function as a person (null = anonymous visitor): its answer, or the error's SQLSTATE.
create or replace function pg_temp.ask(p_as uuid, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql into r;
  exception when others then
    r := jsonb_build_object('error', sqlstate);
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;
create or replace function pg_temp.needed(n int) returns text language sql as $$
  select pg_temp.ask(pg_temp.u(n), 'select public.first_loan_agreement_state()') ->> 'needed' $$;
create or replace function pg_temp.sign(n int, p_name text, p_lang text default 'en') returns jsonb language sql as $$
  select pg_temp.ask(pg_temp.u(n), format('select public.first_loan_agreement_sign(%L, %L)', p_name, p_lang)) $$;

insert into public.users (id, market) values (pg_temp.u(1), null), (pg_temp.u(2), 'ID'), (pg_temp.u(3), 'PH'), (pg_temp.u(4), null), (pg_temp.u(5), null), (pg_temp.u(9), null);
insert into public.loans (borrower_user_id, funded_at) values (pg_temp.u(3), now()), (pg_temp.u(4), null);
insert into private.admins values (pg_temp.u(9));

select pg_temp.check('switch starts on', (select value from public.telegram_bot_settings where key = 'first_loan_agreement') = 'on');
select pg_temp.check('a new person is asked', pg_temp.needed(1) = 'true');
select pg_temp.check('Indonesia is not', pg_temp.needed(2) = 'false');
select pg_temp.check('someone who had a loan is not', pg_temp.needed(3) = 'false');
select pg_temp.check('a request that was never paid out still asks', pg_temp.needed(4) = 'true');
select pg_temp.check('no such account: not asked', pg_temp.needed(77) = 'false');
select pg_temp.check('visitors cannot call it', pg_temp.ask(null, 'select public.first_loan_agreement_state()') ->> 'error' = '42501');
select pg_temp.check('visitors cannot sign', pg_temp.ask(null, 'select public.first_loan_agreement_sign(''Ana Cruz'')') ->> 'error' = '42501');
select pg_temp.check('the words and the rate come along',
  (select r -> 'text' ->> 'en' = app_private.papers_agreement_text('en') and r -> 'text' ->> 'fil' = app_private.papers_agreement_text('fil') and (r ->> 'rate')::numeric = 58.12
   from pg_temp.ask(pg_temp.u(1), 'select public.first_loan_agreement_state()') r));
select pg_temp.check('the two languages differ', app_private.papers_agreement_text('en') <> app_private.papers_agreement_text('fil'));
select pg_temp.check('the amounts are in both', (select bool_and(t like '%$15%' and t like '%$16.50%' and t like '%10\%%') from unnest(array[app_private.papers_agreement_text('en'), app_private.papers_agreement_text('fil')]) t));

select pg_temp.check('one word is not a full name', pg_temp.sign(1, 'Ana') = '{"ok": false, "reason": "name"}');
select pg_temp.check('the same word twice is not', pg_temp.sign(1, 'ana ANA') ->> 'reason' = 'name');
select pg_temp.check('empty is not', pg_temp.sign(1, null) ->> 'reason' = 'name');
select pg_temp.check('nothing saved yet', (select count(*) from public.papers_agreements) = 0);
select pg_temp.check('a full name signs', pg_temp.sign(1, '  Ana   Peña Cruz ', 'fil') ->> 'ok' = 'true');
select pg_temp.check('what we keep', (select signed_name || '|' || lang || '|' || (body = app_private.papers_agreement_text('fil')) || '|' || (signed_at is not null) from public.papers_agreements) = 'Ana Peña Cruz|fil|true|true');
select pg_temp.check('not asked again', pg_temp.needed(1) = 'false');
select pg_temp.check('a second tap keeps the first', pg_temp.sign(1, 'Someone Else') ->> 'ok' = 'true' and (select signed_name from public.papers_agreements) = 'Ana Peña Cruz');
select pg_temp.check('a borrower reads no signatures', pg_temp.ask(pg_temp.u(1), 'select to_jsonb(count(*)) from public.papers_agreements') = '0');
select pg_temp.check('the team does', pg_temp.ask(pg_temp.u(9), 'select to_jsonb(count(*)) from public.papers_agreements') = '1');
select pg_temp.check('nobody writes it directly', pg_temp.ask(pg_temp.u(5), 'insert into public.papers_agreements (user_id, signed_name, lang, body) values (null, ''A B C'', ''en'', ''x'') returning ''1''::jsonb') ->> 'error' = '42501');
delete from public.users where id = pg_temp.u(1);
select pg_temp.check('the record stays when the account goes', (select count(*) from public.papers_agreements where user_id is null) = 1);
update public.telegram_bot_settings set value = 'off' where key = 'first_loan_agreement';
select pg_temp.check('off: nobody is asked', pg_temp.needed(4) = 'false');

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema if not exists auth; create schema if not exists app_private; create schema if not exists private;
grant usage on schema auth, private, public to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, market text);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, funded_at timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
create table private.admins (id uuid);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from private.admins a where a.id = auth.uid()) $$;
create or replace function public.get_usd_php_rate() returns jsonb language sql stable as $$ select '{"rate": 58.12, "rateOn": "2026-12-24"}'::jsonb $$;
create or replace function app_private.name_words(p text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(
    regexp_replace(translate(lower(coalesce(p, '')), 'áàâäãåéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ', 'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc'), '[^a-z]+', ' ', 'g'), ' ') w
  where length(w) >= 2;
$$;
\endif
