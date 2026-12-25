-- Tests for 20261225212020_request_and_send_checks.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/request_and_send_checks.test.sql; dropdb scratch
-- The functions it starts from are the live texts of 25 December 2026 (checked first); the tables are small stand-ins
-- and everyone is made up. It runs the migration twice, then the tests. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
alter role service_role bypassrls;
create schema auth; create schema private; create schema app_private;
grant usage on schema public, auth, private to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- One text back from p_sql, asked as p_role with the account p_n (null = signed out).
create function pg_temp.ask(p_role text, p_n int, p_sql text, p_guest boolean default false) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', case when p_n is null then '' else jsonb_build_object('sub', pg_temp.u(p_n), 'is_anonymous', p_guest)::text end, true);
  execute format('set local role %I', p_role);
  execute p_sql into v;
  reset role;
  return coalesce(v, '(null)');
exception when others then
  return 'ERROR ' || sqlerrm;
end $$;
create schema storage; create schema net; create schema vault;
create table public.users (id uuid primary key, display_name text, facebook_name text, username text, cs numeric, redeemed_referral_code_id uuid,
  referral_boost_amount numeric, updated_at timestamptz);
create table public.loans (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(), updated_at timestamptz default now(),
  on_hold_since timestamptz, on_hold_reason text, funding_method text, repayment_schedule_late_at timestamptz,
  tracking_id text not null unique, coin text not null, borrower_user_id uuid);
grant select, insert, update on public.loans to authenticated, service_role;
create table public.old_loan_plans (id uuid primary key, user_id uuid, status text, owed numeric);
create table public.old_loan_contracts (plan_id uuid unique);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.friend_referrals (referred_user_id uuid);
create table public.referral_codes (id uuid primary key default gen_random_uuid(), code text, boost_amount numeric, is_active boolean default true,
  max_uses int, current_uses int default 0, expires_at timestamptz, updated_at timestamptz);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, files jsonb, note text, requested_amount numeric,
  requested_repay numeric, created_at timestamptz default now());
create table public.paper_sends (doc_id uuid primary key, user_id uuid, paper text);
create table storage.objects (bucket_id text, name text);
create table vault.decrypted_secrets (name text, decrypted_secret text);
-- Stand-ins for what the four functions call.
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ select 1::bigint $$;
create function private.telegram_outbox_add(text, text, text) returns void language sql as $$ select $$;
create function app_private.start_old_loan_plan(p_plan uuid, p_via text, p_by uuid) returns void language sql as $$
  update public.old_loan_plans set status = 'active', owed = 20 where id = p_plan $$;
create function public.my_old_loan_plan() returns jsonb language sql stable as $$
  select jsonb_build_object('status', status) from public.old_loan_plans where user_id = auth.uid() $$;
create function app_private.old_loan_contract_on() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.telegram_bot_settings s where s.key = 'old_loan_contract' and s.value = 'on') $$;
create function app_private.invite_code_is_blocked(text) returns boolean language sql as $$ select false $$;

-- Live texts.
CREATE OR REPLACE FUNCTION public.accept_old_loan_plan()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
   v_uid uuid := auth.uid();
   v_plan public.old_loan_plans;
   v_who text;
   v_owed numeric;
begin
   if v_uid is null then
      raise exception 'Sign in first.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where user_id = v_uid and status <> 'cancelled' for update;
   if not found then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   if v_plan.status = 'offered' then
      perform app_private.start_old_loan_plan(v_plan.id, 'app', null);
      begin
         select owed into v_owed from public.old_loan_plans where id = v_plan.id;
         select coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), 'A borrower')
                || coalesce(' @' || nullif(btrim(u.username), ''), '') into v_who
           from public.users u where u.id = v_uid;
         perform private.telegram_outbox_add('old_loan_plan', 'loans_due_chat_id',
            '🤝 ' || v_who || ' said yes to the old loan plan. Their old loan is closed on our side: pay the vault $'
            || to_char(v_owed, 'FM999990.00') || E'.\nhttps://moodeng.app/admin/credit-line');
      exception when others then
         raise warning 'accept_old_loan_plan: the team line was not sent: %', sqlerrm;
      end;
   end if;
   return public.my_old_loan_plan();
end;
$function$;
create or replace function app_private.new_request_server_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not SECURITY DEFINER on purpose: current_user must be the role that is saving.
  if current_user in ('authenticated', 'anon') then
    new.id := gen_random_uuid();
    new.created_at := now();
    new.updated_at := now();
    new.on_hold_since := null;
    new.on_hold_reason := null;
    new.funding_method := null;
    new.repayment_schedule_late_at := null;
  end if;
  return new;
end;
$$;
CREATE OR REPLACE FUNCTION public.redeem_referral_code(code_input text)
 RETURNS TABLE(id uuid, code text, boost_amount numeric, previous_limit numeric, new_limit numeric, already_redeemed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  clean_code text := upper(trim(code_input));
  current_user_id uuid := auth.uid();
  referral_row public.referral_codes%rowtype;
  user_row public.users%rowtype;
  limit_value numeric;
begin
  if current_user_id is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if clean_code is null or clean_code = '' then
    raise exception 'Referral code required' using errcode = '22023';
  end if;

  select * into user_row from public.users where public.users.id = current_user_id for update;

  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  limit_value := coalesce(user_row.cs, 0);

  if user_row.redeemed_referral_code_id is not null then
    select * into referral_row from public.referral_codes
    where public.referral_codes.id = user_row.redeemed_referral_code_id;

    if not found then
      raise exception 'Redeemed referral code not found' using errcode = 'P0002';
    end if;

    return query select referral_row.id, referral_row.code, 0::numeric, limit_value, limit_value, true;
    return;
  end if;

  -- Already credited to a friend's personal invite: one inviter per person, so nobody is paid twice.
  if exists (select 1 from public.friend_referrals fr where fr.referred_user_id = current_user_id) then
    raise exception 'Your account already has a friend who invited you.' using errcode = 'P0001';
  end if;

  select * into referral_row
  from public.referral_codes
  where public.referral_codes.code = clean_code
    and not app_private.invite_code_is_blocked(clean_code)
    and public.referral_codes.is_active = true
    and (public.referral_codes.expires_at is null or public.referral_codes.expires_at > now())
    and (public.referral_codes.max_uses is null or public.referral_codes.current_uses < public.referral_codes.max_uses)
  for update;

  if not found then
    raise exception 'Referral code incorrect. If you have issues, contact support.' using errcode = 'P0001';
  end if;

  update public.users
  set
    redeemed_referral_code_id = referral_row.id,
    referral_boost_amount = 0,
    updated_at = now()
  where public.users.id = current_user_id;

  update public.referral_codes
  set
    current_uses = public.referral_codes.current_uses + 1,
    updated_at = now()
  where public.referral_codes.id = referral_row.id;

  return query select referral_row.id, referral_row.code, 0::numeric, limit_value, limit_value, false;
end;
$function$;
create or replace function public.submit_income_document(
  p_files jsonb,
  p_note text default null,
  p_amount numeric default null,
  p_repay numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  new_id uuid;
  f jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) not between 1 and 10 then
    raise exception 'send 1 to 10 files';
  end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if (f->>'path') not like uid::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'income-docs' and o.name = f->>'path') then
      raise exception 'file not found';
    end if;
  end loop;
  if (select count(*) from public.income_documents where user_id = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too many sends today';
  end if;

  insert into public.income_documents (user_id, files, note, requested_amount, requested_repay)
  values (
    uid, p_files, nullif(left(trim(p_note), 300), ''),
    case when p_amount > 0 and p_amount < 100000 then p_amount end,
    case when p_repay > 0 and p_repay < 100000 then p_repay end
  )
  returning id into new_id;

  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1)
      || '/functions/v1/kyc-cross-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
    ),
    body := jsonb_build_object('income_doc', new_id),
    timeout_milliseconds := 150000
  );
  return new_id;
end;
$$;
create or replace function public.submit_my_paper(p_paper text, p_files jsonb, p_amount numeric default null, p_repay numeric default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if p_paper is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
    raise exception 'unknown paper';
  end if;
  -- Same checks, same read, same daily cap as a /documents send.
  v_id := public.submit_income_document(p_files, null, p_amount, p_repay);
  insert into public.paper_sends (doc_id, user_id, paper) values (v_id, v_uid, p_paper) on conflict (doc_id) do nothing;
  return v_id;
end;
$$;
revoke all on function public.accept_old_loan_plan() from public;
grant execute on function public.accept_old_loan_plan() to authenticated, service_role;
create trigger aa_new_request_server_fields before insert on public.loans for each row execute function app_private.new_request_server_fields();
-- Like sign_old_loan_contract(): the signature first, then the yes, in one go.
create function public.sign_like_live() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  insert into public.old_loan_contracts select id from public.old_loan_plans where user_id = auth.uid();
  return public.accept_old_loan_plan();
end $$;

select pg_temp.check('start: the functions are the live ones', v = 'accept_old_loan_plan 3af75bdf7decdec58e5859deb9bc96f3, '
    'new_request_server_fields 669228473f806e5e5fb217f1495e6ff1, redeem_referral_code 5f9ff74fa43012f9ee8b513b76d77b4f, '
    'submit_income_document 9031a2de2a06ab6767f11b7504257885, submit_my_paper 86eea2fb94c54fb062dfbe2a5915eb42', v)
  from (select string_agg(proname || ' ' || md5(prosrc), ', ' order by proname) v from pg_proc
    where proname in ('accept_old_loan_plan', 'new_request_server_fields', 'redeem_referral_code', 'submit_income_document', 'submit_my_paper')) x;

\i supabase/migrations/20261225212020_request_and_send_checks.sql
\i supabase/migrations/20261225212020_request_and_send_checks.sql

-- The old loan plan.
insert into public.users (id, display_name, cs) select pg_temp.u(n), 'Person ' || n, 15 from generate_series(1, 9) n;
insert into public.old_loan_plans select pg_temp.u(200 + n), pg_temp.u(n), 'offered', null from generate_series(1, 3) n;
insert into public.telegram_bot_settings values ('old_loan_contract', 'on');
select pg_temp.check('plan: no signature, no start', v = 'ERROR Sign the agreement first.', v) from pg_temp.ask('authenticated', 1, 'select public.accept_old_loan_plan()') v;
select pg_temp.check('plan: it stays offered', (select status from public.old_loan_plans where user_id = pg_temp.u(1)) = 'offered');
select pg_temp.check('plan: signing starts it', v like '%active%', v) from pg_temp.ask('authenticated', 1, 'select public.sign_like_live()') v;
select pg_temp.check('plan: a second yes answers the same', v like '%active%', v) from pg_temp.ask('authenticated', 1, 'select public.accept_old_loan_plan()') v;
update public.old_loan_plans set status = 'active' where user_id = pg_temp.u(2);
select pg_temp.check('plan: one the team started, not signed yet, still answers', v like '%active%', v) from pg_temp.ask('authenticated', 2, 'select public.accept_old_loan_plan()') v;
update public.telegram_bot_settings set value = 'off';
select pg_temp.check('plan: switch off, a yes is enough', v like '%active%', v) from pg_temp.ask('authenticated', 3, 'select public.accept_old_loan_plan()') v;

-- The loan code and the coin.
create function pg_temp.send(p_role text, p_code text, p_coin text default 'USDC') returns text language sql as $$
  select pg_temp.ask(p_role, null, format('insert into public.loans (tracking_id, coin) values (%L, %L) returning tracking_id || '' '' || coin', p_code, p_coin)) $$;
select pg_temp.check('code: the page''s own code is kept', v = 'LOAN-1786944883861-5le6mca USDC', v) from pg_temp.send('authenticated', 'LOAN-1786944883861-5le6mca') v;
select pg_temp.check('code: the shortest the page can make is kept', v = 'LOAN-1786944883862- USDC', v) from pg_temp.send('authenticated', 'LOAN-1786944883862-') v;
select pg_temp.check('code: another shape gets ours', v ~ '^LOAN-[0-9]{13}-[0-9a-f]{7} USDC$', c || ' -> ' || v)
  from unnest(array['hello', '', 'LOAN-1', 'LOAN_1786944883861', 'LOAN-1786944883861 5le6mca', 'x LOAN-1786944883861-5le6mca',
    E'LOAN-1786944883861-5le6mca\n', 'LOAN-' || repeat('a', 41)]) c, lateral pg_temp.send('authenticated', c) v;
select pg_temp.check('code: a missing one too', v ~ '^LOAN-[0-9]{13}-[0-9a-f]{7} USDC$', v) from pg_temp.send('authenticated', null) v;
select pg_temp.check('coin: always USDC from the app', v = 'LOAN-1786944883863-5le6mca USDC', v) from pg_temp.send('authenticated', 'LOAN-1786944883863-5le6mca', 'other') v;
select pg_temp.check('coin: a missing one is filled in', v = 'LOAN-1786944883864-5le6mca USDC', v) from pg_temp.send('authenticated', 'LOAN-1786944883864-5le6mca', null) v;
select pg_temp.check('server: keeps the code and coin it sends', v = 'TEAM-1 OTHER', v) from pg_temp.send('service_role', 'TEAM-1', 'OTHER') v;

-- The referral code.
insert into public.referral_codes (code, boost_amount) values ('TEAMCODE', 0);
insert into public.loans (tracking_id, coin, borrower_user_id) values ('r5', 'USDC', pg_temp.u(5));
create function pg_temp.redeem(p_n int) returns text language sql as $$
  select pg_temp.ask('authenticated', p_n, $q$select code || ' ' || already_redeemed from public.redeem_referral_code('teamcode')$q$) $$;
grant execute on function public.redeem_referral_code(text) to authenticated;
select pg_temp.check('referral: a new borrower adds it', v = 'TEAMCODE false', v) from pg_temp.redeem(4) v;
select pg_temp.check('referral: after a first request, no', v = 'ERROR Referral code incorrect. If you have issues, contact support.', v) from pg_temp.redeem(5) v;
-- LoanRequestModal.tsx and friendReferrals.ts take any answer with "already" in it as done, and show one with "Referral code".
select pg_temp.check('referral: the page reads that answer as "incorrect"', v !~* 'already' and v ~ 'Referral code' and v ~* 'incorrect', v) from pg_temp.redeem(5) v;
select pg_temp.check('referral: nothing was saved or counted', (select redeemed_referral_code_id is null from public.users where id = pg_temp.u(5))
  and (select current_uses from public.referral_codes) = 1);
insert into public.loans (tracking_id, coin, borrower_user_id) values ('r4', 'USDC', pg_temp.u(4));
select pg_temp.check('referral: who has a code keeps the same answer after a request', v = 'TEAMCODE true', v) from pg_temp.redeem(4) v;
insert into public.friend_referrals values (pg_temp.u(6));
insert into public.loans (tracking_id, coin, borrower_user_id) values ('r6', 'USDC', pg_temp.u(6));
select pg_temp.check('referral: invited by a friend still hears that first', v ~ 'already has a friend', v) from pg_temp.redeem(6) v;

-- The note on a paper.
insert into storage.objects values ('income-docs', pg_temp.u(7) || '/a.jpg');
create function pg_temp.files() returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('path', pg_temp.u(7) || '/a.jpg')) $$;
create function pg_temp.note(p text) returns text language plpgsql as $$
declare v text;
begin
  v := pg_temp.ask('authenticated', 7, format('select public.submit_income_document(%L, %L, 20, 22)', pg_temp.files(), p));
  if v like 'ERROR%' then return v; end if;
  select coalesce(note, '(empty)') || ' ' || requested_amount into v from public.income_documents where id = v::uuid;
  return v;
end $$;
select pg_temp.check('note: kept as typed', v = 'my payslip 20', v) from pg_temp.note('  my payslip ') v;
select pg_temp.check('note: words about Messenger are kept', v = 'I also sent this on Messenger 20', v) from pg_temp.note('I also sent this on Messenger') v;
select pg_temp.check('note: the pickup''s marks are left empty, the paper is taken', v = '(empty) 20', n || ' -> ' || v)
  from unnest(array['Sent on Messenger', ' Sent on Messenger · unasked ']) n, lateral pg_temp.note(n) v;
select pg_temp.check('note: none stays none', pg_temp.note(null) = '(empty) 20' and pg_temp.note('') = '(empty) 20');
select pg_temp.check('paper step: still sends', v ~ '^[0-9a-f-]{36}$', v)
  from pg_temp.ask('authenticated', 7, format($$select public.submit_my_paper('papers_payslips', %L)$$, pg_temp.files())) v;
select pg_temp.check('paper step: saved with an empty note', (select count(*) = 1 and bool_and(d.note is null) from public.paper_sends p join public.income_documents d on d.id = p.doc_id));

select pg_temp.check('rights kept', not has_function_privilege('anon', 'public.accept_old_loan_plan()', 'execute')
  and has_function_privilege('authenticated', 'public.accept_old_loan_plan()', 'execute'));
select pg_temp.check('search path kept', (select string_agg(proconfig[1], ' ' order by proname) from pg_proc
  where proname in ('accept_old_loan_plan', 'new_request_server_fields', 'redeem_referral_code', 'submit_income_document'))
  = 'search_path="" search_path="" search_path=public search_path=""');
select pg_temp.check('the request trigger still runs as the one who saves', (select not prosecdef from pg_proc where proname = 'new_request_server_fields'));

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
