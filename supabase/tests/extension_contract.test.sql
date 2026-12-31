-- Tests for 20261231100000_extension_contract.sql + 20261231101000_extension_only_signed.sql. Run with
-- supabase/tests/extension_contract.sh (the made-up people come from paid_extension.test.sql). Expected: "N/N passed".
\set ON_ERROR_STOP 1
\if :{?setup}
create schema if not exists private;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select auth.uid() = '00000000-0000-0000-0000-000000000007'::uuid $$;
create table public.kyc_identities (user_id uuid, session_status text, full_name text, session_created_at timestamptz default now());
create function app_private.name_words(p text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(regexp_replace(lower(coalesce(p, '')), '[^a-z]+', ' ', 'g'), ' ') w where length(w) >= 2 $$;
insert into public.kyc_identities (user_id, session_status, full_name) values
  ('00000000-0000-0000-0000-000000000060', 'Approved', 'PIA MARIE DELA CRUZ'),
  ('00000000-0000-0000-0000-000000000061', 'Approved', 'QUIN REYES BAUTISTA');
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$
  select (due_date at time zone 'Asia/Manila')::date from public.loans where id = p_loan $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
-- As the app: the signed in person, with the app's own role.
create or replace function pg_temp.app(p_user int, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(p_user);
  set local role authenticated;
  execute 'select to_jsonb(' || p_sql || ')' into v;
  reset role;
  return v;
exception when others then
  return jsonb_build_object('error', sqlstate, 'text', sqlerrm);
end $$;
create or replace function pg_temp.sign(p_user int, p_loan uuid, p_kind text, p_fee numeric, p_owed numeric, p_name text, p_lang text default 'en', p_seen date default null) returns jsonb language sql as $$
  select pg_temp.app(p_user, format('public.sign_my_extension(%L, %L, %L, %L, %L, %L, %L, %L)', p_loan, p_kind, coalesce(p_seen, pg_temp.due_on(p_loan)), p_fee, p_owed, 'pay_late', p_name, p_lang)) $$;
create or replace function pg_temp.offer(p_user int, p_loan uuid) returns jsonb language sql as $$
  select pg_temp.app(p_user, 'public.reminder_answer_state()') -> 'paid' -> p_loan::text $$;
create or replace function pg_temp.n(p_loan uuid) returns text language sql as $$
  select (select count(*) from public.loan_paid_extensions where loan_id = p_loan) || ' ' || (select count(*) from public.loan_extension_contracts where loan_id = p_loan) $$;
select pg_temp.sw('paid_extension', 'on'), pg_temp.sw('reminder_answers', 'on'), pg_temp.sw('move_due_date', 'off');

-- ── The words ──
select pg_temp.check('words en: numbers and days filled in', t like '%I still have $22 to pay on my loan. Its due date is ' || app_private.contract_day('en', pg_temp.due_on(pg_temp.l(100))) || '%'
    and t like '%The extension fee is $1. It is added to my loan%' and t like '%I now pay $23 in total%' and t like '%I ask for 7 more days to pay%' and t !~ '[{}]', t)
  from (select pg_temp.app(60, format('public.my_extension_contract(%L, %L)', pg_temp.l(100), 'week')) ->> 'en' t) x;
select pg_temp.check('words fil: filled in', t like '%Ang extension fee ay $3.%' and t like '%$25 na ang kabuuang babayaran ko%' and t like '%Humihingi ako ng 30 araw pa%' and t !~ '[{}]', t)
  from (select pg_temp.app(60, format('public.my_extension_contract(%L, %L)', pg_temp.l(100), 'month')) ->> 'fil' t) x;
select pg_temp.check('days in both languages', app_private.contract_day('en', '2027-01-06') = 'January 6, 2027' and app_private.contract_day('fil', '2027-09-30') = 'Setyembre 30, 2027');
select pg_temp.check('words: someone else''s loan refused', pg_temp.app(61, format('public.my_extension_contract(%L, %L)', pg_temp.l(100), 'week')) ->> 'error' = '42501');
select pg_temp.check('words: a late loan has none', pg_temp.app(61, format('public.my_extension_contract(%L, %L)', pg_temp.l(101), 'week')) = '{"status": "late"}');

-- ── Signing ──
select pg_temp.check('the unsigned way is closed to the app',
  pg_temp.app(60, format('public.extend_my_loan_paid(%L, %L, %L, 1, %L)', pg_temp.l(100), 'week', pg_temp.due_on(pg_temp.l(100)), 'other')) ->> 'error' = '42501');
select pg_temp.check('one word is no name', pg_temp.sign(60, pg_temp.l(100), 'week', 1, 23, 'Pia') = '{"status": "name"}');
select pg_temp.check('not the name on the ID', pg_temp.sign(60, pg_temp.l(100), 'week', 1, 23, 'Someone Else') = '{"status": "name"}');
select pg_temp.check('another total than they read: nothing', pg_temp.sign(60, pg_temp.l(100), 'week', 1, 22, 'Pia Cruz') ->> 'status' = 'changed');
select pg_temp.check('another fee than they read: nothing', pg_temp.sign(60, pg_temp.l(100), 'week', 2, 23, 'Pia Cruz') ->> 'status' = 'changed');
select pg_temp.check('someone else''s loan', pg_temp.sign(61, pg_temp.l(100), 'week', 1, 23, 'Quin Bautista') ->> 'error' = '42501');
select pg_temp.check('nothing moved so far', pg_temp.n(pg_temp.l(100)) = '0 0', pg_temp.n(pg_temp.l(100)));
create temp table before as select pg_temp.due_on(pg_temp.l(100)) d, pg_temp.app(60, format('public.my_extension_contract(%L, %L)', pg_temp.l(100), 'week')) paper;
select pg_temp.check('signed: extended', r ->> 'status' = 'extended' and (r ->> 'owed')::numeric = 23 and (r ->> 'due_on')::date = (select d from before) + 7, r::text)
  from (select pg_temp.sign(60, pg_temp.l(100), 'week', 1, 23, '  pia   dela cruz ', 'fil') r) x;
select pg_temp.check('kept: the name, the ID name, the numbers, the exact words they read',
    c.signed_name = 'pia dela cruz' and c.id_name = 'PIA MARIE DELA CRUZ' and c.lang = 'fil' and c.owed_before = 22 and c.fee = 1 and c.owed_after = 23
    and c.old_due_on = b.d and c.new_due_on = b.d + 7 and c.body = b.paper ->> 'fil', to_jsonb(c)::text)
  from public.loan_extension_contracts c, before b where c.loan_id = pg_temp.l(100);
select pg_temp.check('the loan has the new day and total', pg_temp.due_on(l.id) = b.d + 7 and l.total_repayment_amount = 23) from public.loans l, before b where l.id = pg_temp.l(100);
select pg_temp.check('a second tap: already, still one', pg_temp.sign(60, pg_temp.l(100), 'week', 1, 23, 'Pia Cruz', 'en', (select d from before)) ->> 'status' = 'already' and pg_temp.n(pg_temp.l(100)) = '1 1', pg_temp.n(pg_temp.l(100)));
select pg_temp.check('no ID on file: two words are enough', pg_temp.sign(67, pg_temp.l(107), 'week', 2, 35, 'Wil Ramos') ->> 'status' = 'extended');

-- ── A late loan: closed, unless the team opens it ──
select pg_temp.check('late: not offered', pg_temp.offer(61, pg_temp.l(101)) is null);
select pg_temp.check('late: cannot be signed', pg_temp.sign(61, pg_temp.l(101), 'week', 1, 23, 'Quin Bautista') ->> 'status' = 'late' and pg_temp.n(pg_temp.l(101)) = '0 0');
select pg_temp.check('a borrower cannot open it', pg_temp.app(61, format('public.admin_open_extension(%L, %L)', pg_temp.l(101), 'week')) ->> 'error' = '42501'
  and pg_temp.app(61, format('public.admin_extension_in_app(%L)', pg_temp.l(101))) ->> 'error' = '42501' and pg_temp.app(61, format('public.admin_close_extension(%L)', pg_temp.l(101))) ->> 'error' = '42501');
select pg_temp.check('a borrower cannot write or read the offers', pg_temp.app(61, '(select count(*) from public.loan_extension_offers)') ->> 'error' = '42501');
select pg_temp.check('contracts: the borrower reads none, an admin reads them', pg_temp.app(60, '(select count(*) from public.loan_extension_contracts)') = '0' and pg_temp.app(7, '(select count(*) from public.loan_extension_contracts)') = '2');
select pg_temp.check('a loan that is not late is not opened', pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(102), 'week')) ->> 'error' = '22023');
select pg_temp.check('two payments: not opened', pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(104), 'week')) ->> 'error' = '22023');
select pg_temp.check('the team opens a week', r ->> 'opened' = 'week' and (r ->> 'late')::boolean and r -> 'offer' ->> 'opened' = 'true', r::text)
  from (select pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(101), 'week')) r) x;
select pg_temp.check('now they see it: the week only', o ->> 'opened' = 'true' and (o -> 'week' ->> 'owed_after')::numeric = 23 and o -> 'month' = 'null'::jsonb
    and (o -> 'week' ->> 'new_due_on')::date = pg_temp.due_on(pg_temp.l(101)) + 7, o::text) from (select pg_temp.offer(61, pg_temp.l(101)) o) x;
select pg_temp.check('nobody else sees one: another late loan stays closed', pg_temp.offer(65, pg_temp.l(105)) is null);
select pg_temp.check('the month was not opened', pg_temp.sign(61, pg_temp.l(101), 'month', 3, 25, 'Quin Bautista') ->> 'status' = 'used_up');
select pg_temp.check('taken back: closed again', pg_temp.app(7, format('public.admin_close_extension(%L)', pg_temp.l(101))) -> 'opened' = 'null'::jsonb and pg_temp.offer(61, pg_temp.l(101)) is null);
select pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(101), 'week')) \g /dev/null
-- Opened, then the new day comes: over by itself.
update public.loans set due_date = due_date - interval '6 days' where id = pg_temp.l(101);
update public.loan_extension_offers set due_date = due_date - interval '6 days' where loan_id = pg_temp.l(101);
select pg_temp.check('the new day is today: no longer offered', pg_temp.offer(61, pg_temp.l(101)) is null and pg_temp.sign(61, pg_temp.l(101), 'week', 1, 23, 'Quin Bautista') ->> 'status' = 'late');
select pg_temp.check('and it can''t be opened then', pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(101), 'week')) ->> 'error' = '22023');
update public.loans set due_date = due_date + interval '6 days' where id = pg_temp.l(101);
update public.loan_extension_offers set due_date = due_date + interval '6 days' where loan_id = pg_temp.l(101);
select pg_temp.check('late, opened, signed: extended from the old due day', r ->> 'status' = 'extended' and (r ->> 'due_on')::date = pg_temp.today() + 6 and pg_temp.n(pg_temp.l(101)) = '1 1', r::text)
  from (select pg_temp.sign(61, pg_temp.l(101), 'week', 1, 23, 'Quin Reyes Bautista') r) x;
-- Late again after the new day: the old opening does not count a second time.
update public.loans set due_date = due_date - interval '7 days' where id = pg_temp.l(101);
update public.loans set due_date = due_date + interval '1 day' where id = pg_temp.l(101);
update public.loans set due_date = ((pg_temp.today() - 2)::timestamp at time zone 'UTC') where id = pg_temp.l(101);
select pg_temp.check('late again: closed again', pg_temp.offer(61, pg_temp.l(101)) is null);
-- The switch.
select pg_temp.sw('paid_extension', 'off');
select pg_temp.check('switch off: no words, no signing, no opening', pg_temp.app(66, format('public.my_extension_contract(%L, %L)', pg_temp.l(106), 'week')) = '{"status": "off"}'
  and pg_temp.sign(66, pg_temp.l(106), 'week', 1, 12, 'Vic Torres') ->> 'status' = 'off'
  and pg_temp.app(7, format('public.admin_open_extension(%L, %L)', pg_temp.l(105), 'week')) ->> 'error' = '22023');
select pg_temp.sw('paid_extension', 'on');
select pg_temp.check('partly paid with a discount: the words name what is left', t like '%I still have $11 to pay%' and t like '%I now pay $12 in total%', t)
  from (select pg_temp.app(66, format('public.my_extension_contract(%L, %L)', pg_temp.l(106), 'week')) ->> 'en' t) x;
select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
