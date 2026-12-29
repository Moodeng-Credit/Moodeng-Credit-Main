-- Behaviour tests for 20261226040000_partner_money_only, on ONE throwaway LOCAL database: this file's stand-ins
-- (the \else block), then the migration twice (it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Call a function as a person (null = anonymous visitor): its answer, or the error's message.
create or replace function pg_temp.ask(p_as uuid, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql into r;
  exception when others then
    r := jsonb_build_object('error', sqlerrm, 'state', sqlstate);
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;
create or replace function pg_temp.dash(n int) returns jsonb language sql as $$ select pg_temp.ask(pg_temp.u(n), 'select public.my_affiliate_dashboard()') $$;
create or replace function pg_temp.sum_(n int) returns jsonb language sql as $$ select pg_temp.dash(n) -> 'summary' $$;

-- Paydays, Bangkok.
select pg_temp.check('last payday ' || at, app_private.affiliate_last_payday(at::timestamptz) = want::date, app_private.affiliate_last_payday(at::timestamptz)::text)
from (values
  ('2026-12-25 12:00+07', '2026-12-15'), ('2026-12-15 00:00+07', '2026-12-15'), ('2026-12-14 23:59+07', '2026-11-30'),
  ('2026-12-29 23:59+07', '2026-12-15'), ('2026-12-30 00:00+07', '2026-12-30'), ('2026-12-31 09:00+07', '2026-12-30'),
  ('2027-01-05 09:00+07', '2026-12-30'), ('2027-02-28 09:00+07', '2027-02-28'), ('2027-02-27 09:00+07', '2027-02-15'),
  ('2027-03-10 09:00+07', '2027-02-28'), ('2028-02-29 09:00+07', '2028-02-29'), ('2028-02-28 09:00+07', '2028-02-15')) v(at, want);
select pg_temp.check('every day: the next payday comes after the last one, at most 17 days on',
  bool_and(app_private.affiliate_payday(l + 1) > l and app_private.affiliate_payday(l + 1) - l between 13 and 17 and l <= d and app_private.affiliate_payday(l + 1) > d))
from (select d::date d, app_private.affiliate_last_payday(d::timestamp at time zone 'Asia/Bangkok') l from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d) x;

-- 1 = partner with code PART, 2 = everyday borrower with a personal code, 3 = closed partner, 9 = the team.
insert into public.users (id, username, display_name, created_at, wallet_address)
select pg_temp.u(n), 'user' || n, 'Person Number' || n, now() - interval '90 days', '0xabc' from generate_series(1, 9) n;
insert into private.admins values (pg_temp.u(9));
insert into public.referral_codes (id, code, owner_user_id, payout_amount) values (pg_temp.u(101), 'PART', pg_temp.u(1), 5), (pg_temp.u(103), 'SHUT', pg_temp.u(3), 5);
insert into app_private.affiliate_dashboard_off (user_id) values (pg_temp.u(3));
insert into public.borrower_invite_codes values (pg_temp.u(2), 'MINE12345');
-- Six friends used PART: five long ago, one after the last payday.
insert into public.users (id, username, display_name, created_at, redeemed_referral_code_id)
select pg_temp.u(n), 'friend' || n, 'Secret Name' || n, now() - interval '80 days', pg_temp.u(101) from generate_series(11, 16) n;
insert into public.referral_redemptions (user_id, referral_code_id, code, redeemed_at)
select pg_temp.u(n), pg_temp.u(101), 'PART', case when n = 16 then now() else now() - interval '70 days' end from generate_series(11, 16) n;
-- Two paid, one unpaid from before the last payday, one unpaid from after it.
insert into public.referral_code_payouts (id, referral_code_id, code, owner_user_id, referred_user_id, status, amount, paid_at, created_at, earned_on) values
  (pg_temp.u(201), pg_temp.u(101), 'PART', pg_temp.u(1), pg_temp.u(11), 'paid', 5, app_private.affiliate_cutoff() - interval '30 days', app_private.affiliate_cutoff() - interval '40 days', 'repaid'),
  (pg_temp.u(202), pg_temp.u(101), 'PART', pg_temp.u(1), pg_temp.u(12), 'paid', 5, app_private.affiliate_cutoff() - interval '30 days', app_private.affiliate_cutoff() - interval '39 days', 'repaid'),
  (pg_temp.u(203), pg_temp.u(101), 'PART', pg_temp.u(1), pg_temp.u(13), 'unpaid', 5, null, app_private.affiliate_cutoff() - interval '1 second', 'repaid'),
  (pg_temp.u(204), pg_temp.u(101), 'PART', pg_temp.u(1), pg_temp.u(14), 'unpaid', 5, null, app_private.affiliate_cutoff(), 'funded'),
  (pg_temp.u(205), pg_temp.u(103), 'SHUT', pg_temp.u(3), pg_temp.u(15), 'unpaid', 5, null, app_private.affiliate_cutoff() - interval '9 days', 'repaid');
insert into public.affiliate_payments (owner_user_id, amount, tx_hash, sent_at, note) values (pg_temp.u(1), 10, '0xt', app_private.affiliate_cutoff() - interval '30 days', 'for Secret Name11 + Secret Name12');

-- The rules come first.
select pg_temp.check('a partner signs before the page opens', pg_temp.dash(1) ->> 'rules_needed' = 'true' and pg_temp.dash(1) -> 'summary' is null and pg_temp.dash(1) -> 'rules' ->> 'en' like 'My promise%');
select pg_temp.check('an everyday borrower is never asked', pg_temp.dash(2) -> 'rules_needed' is null);
select pg_temp.check('one word is not a name', pg_temp.ask(pg_temp.u(1), 'select public.partner_rules_sign(''Ana'')') ->> 'reason' = 'name');
select pg_temp.check('still asked', pg_temp.ask(pg_temp.u(1), 'select public.partner_rules_state()') ->> 'needed' = 'true');
select pg_temp.check('a visitor cannot sign', pg_temp.ask(null, 'select public.partner_rules_sign(''Ana Cruz'')') ->> 'state' = '42501');
select pg_temp.check('signed', pg_temp.ask(pg_temp.u(1), 'select public.partner_rules_sign('' Ana  Cruz '', ''fil'')') ->> 'ok' = 'true');
select pg_temp.check('what we keep', (select signed_name || '|' || lang || '|' || (body = app_private.partner_rules_text('fil')) from public.partner_agreements) = 'Ana Cruz|fil|true');
select pg_temp.check('a second signature changes nothing', pg_temp.ask(pg_temp.u(1), 'select public.partner_rules_sign(''Other Person'')') ->> 'ok' = 'true' and (select count(*) || max(signed_name) from public.partner_agreements) = '1Ana Cruz');
select pg_temp.check('they cannot read the table', pg_temp.ask(pg_temp.u(1), 'select to_jsonb(count(*)) from public.partner_agreements') = '0');
select pg_temp.check('the team can', pg_temp.ask(pg_temp.u(9), 'select to_jsonb(count(*)) from public.partner_agreements') = '1');

-- The page: totals, no people.
select pg_temp.check('five joined (the sixth waits for the payday)', pg_temp.sum_(1) ->> 'joined' = '5', pg_temp.sum_(1)::text);
select pg_temp.check('earned 15, paid 10, coming 5', (pg_temp.sum_(1) ->> 'earned')::numeric = 15 and (pg_temp.sum_(1) ->> 'paid')::numeric = 10 and (pg_temp.sum_(1) ->> 'coming')::numeric = 5, pg_temp.sum_(1)::text);
select pg_temp.check('friends are numbers, newest first', pg_temp.sum_(1) -> 'friends' = '[{"n": 3, "unit": "usd", "amount": 5, "status": "coming"}, {"n": 2, "unit": "usd", "amount": 5, "status": "paid"}, {"n": 1, "unit": "usd", "amount": 5, "status": "paid"}]', (pg_temp.sum_(1) -> 'friends')::text);
select pg_temp.check('the days', pg_temp.sum_(1) ->> 'as_of' = app_private.affiliate_last_payday()::text and (pg_temp.sum_(1) ->> 'next_update')::date > (now() at time zone 'Asia/Bangkok')::date);
select pg_temp.check('no name, username or account id anywhere', pg_temp.dash(1)::text !~* 'secret|friend1|0000000000(1[1-6])"' and pg_temp.dash(1) -> 'referrals' = '[]', pg_temp.dash(1)::text);
select pg_temp.check('how often each code was used', pg_temp.dash(1) -> 'codes' -> 0 ->> 'uses' = '5', (pg_temp.dash(1) -> 'codes')::text);
select pg_temp.check('late and due soon: always empty', pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_overdue_friends()') = '[]' and pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_due_soon_friends()') = '[]');
select pg_temp.check('payments: no note', pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_payments()') -> 'payments' -> 0 = (select jsonb_build_object('amount', 10, 'tx_hash', '0xt', 'sent_at', app_private.affiliate_cutoff() - interval '30 days')), pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_payments()')::text);

-- The invoice.
select pg_temp.check('invoice: the same number, no name', (select (i ->> 'amount')::numeric = 5 and i -> 'items' = '[{"n": 3, "label": "Friend 3", "amount": 5, "source": "code"}]' from pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_invoice()') i), pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_invoice()')::text);
select pg_temp.check('the team still sees who', app_private.affiliate_invoice_state(pg_temp.u(1)) -> 'items' -> 0 ->> 'label' = 'PART: Secret Name13 repaid');
insert into public.affiliate_invoices (owner_user_id, month, owed, ahead, amount, items) values (pg_temp.u(1), '2026-11-01', 5, 0, 5, '[{"source":"code","id":"00000000-0000-0000-0000-000000000201","label":"PART: Secret Name11 repaid","amount":5}]');
select pg_temp.check('older invoices: no lines', (select i -> 'invoices' -> 0 -> 'items' is null and i -> 'invoices' -> 0 ->> 'paid' = 'true' from pg_temp.ask(pg_temp.u(1), 'select public.my_affiliate_invoice()') i));
select pg_temp.check('nor by reading the table', pg_temp.ask(pg_temp.u(1), 'select to_jsonb(count(*)) from public.affiliate_invoices') = '0' and pg_temp.ask(pg_temp.u(9), 'select to_jsonb(count(*)) from public.affiliate_invoices') = '1');

-- Money sent ahead.
insert into public.affiliate_payments (owner_user_id, amount, sent_at) values (pg_temp.u(1), 8, app_private.affiliate_cutoff() - interval '2 days');
select pg_temp.check('ahead covers what is owed: nothing coming, friend 3 reads paid, 3 left', (select (s ->> 'coming')::numeric = 0 and (s ->> 'ahead_left')::numeric = 3 and (s ->> 'paid')::numeric = 18 and (s ->> 'earned')::numeric = 15 and s -> 'friends' -> 0 ->> 'status' = 'paid' from pg_temp.sum_(1) s), pg_temp.sum_(1)::text);

-- Payday post for the team.
select pg_temp.check('payday: names for the team, the closed partner is left out', (select jsonb_array_length(d) = 1 and d -> 0 ->> 'username' = 'user1' and d -> 0 -> 'items' -> 0 ->> 'label' = 'PART: Secret Name13 repaid' and (d -> 0 ->> 'amount')::numeric = 0 and d -> 0 ->> 'rules_missing' = 'false' from public.affiliate_payday_due() d), public.affiliate_payday_due()::text);
select pg_temp.check('nobody else can ask', pg_temp.ask(pg_temp.u(1), 'select public.affiliate_payday_due()') ->> 'state' = '42501' and pg_temp.ask(pg_temp.u(9), 'select public.affiliate_payday_due()') ->> 'state' = '42501');

-- Names they typed: a yes and a no read the same.
insert into public.referral_claims (id, owner_user_id, referral_code_id, friend_name, status, matched_user_id, decided_at) values
  (pg_temp.u(301), pg_temp.u(1), pg_temp.u(101), 'Typed A', 'pending', null, null),
  (pg_temp.u(302), pg_temp.u(1), pg_temp.u(101), 'Typed B', 'approved', pg_temp.u(8), now()),
  (pg_temp.u(303), pg_temp.u(1), pg_temp.u(101), 'Typed C', 'rejected', null, now());
select pg_temp.check('claims', (select string_agg(c ->> 'friend_name' || ':' || (c ->> 'status'), ' ' order by c ->> 'friend_name') from jsonb_array_elements(pg_temp.dash(1) -> 'claims') c) = 'Typed A:pending Typed B:checked Typed C:checked');
select pg_temp.check('a yes today moves nothing today', pg_temp.sum_(1) ->> 'joined' = '5');
update public.referral_claims set decided_at = app_private.affiliate_cutoff() - interval '1 hour' where id = pg_temp.u(302);
select pg_temp.check('after the payday it counts', pg_temp.sum_(1) ->> 'joined' = '6');

-- Everyday borrower: one friend repaid. Nothing before a payday; Pandesal on the payday; once.
insert into public.friend_referrals (id, referrer_user_id, referred_user_id, code, created_at) values
  (pg_temp.u(401), pg_temp.u(2), pg_temp.u(5), 'MINE12345', now() - interval '60 days'), (pg_temp.u(402), pg_temp.u(2), pg_temp.u(6), 'MINE12345', now());
insert into public.loans (borrower_user_id, lender_user_id, repayment_status) values (pg_temp.u(5), pg_temp.u(9), 'Paid');
select pg_temp.check('a repayment gives nothing by itself', app_private.queue_interest_refunds(pg_temp.u(2)) = 0 and not exists (select 1 from public.pandesal_rewards));
select pg_temp.check('borrower page before', (select s ->> 'joined' = '1' and s -> 'friends' = '[]' from pg_temp.sum_(2) s), pg_temp.sum_(2)::text);
select pg_temp.check('the payday gives it, once', app_private.give_invite_pandesal() = 1 and app_private.give_invite_pandesal() = 0);
select pg_temp.check('borrower page after', (select s -> 'friends' = '[{"n": 1, "unit": "pandesal", "amount": 30, "status": "waiting"}]' and s ->> 'pandesal' = '30' and (s ->> 'earned')::numeric = 0 from pg_temp.sum_(2) s), pg_temp.sum_(2)::text);
select pg_temp.check('the invite card: numbers, no friends', (select r -> 'friends' = '[]' and r ->> 'stamps' = '1' and jsonb_array_length(r -> 'pandesalWaiting') = 1 from pg_temp.ask(pg_temp.u(2), 'select public.get_my_interest_refunds()') r), pg_temp.ask(pg_temp.u(2), 'select public.get_my_interest_refunds()')::text);
select pg_temp.check('rewards: no live repaid count', (select r ->> 'invitedCount' = '1' and r -> 'qualifiedCount' is null from pg_temp.ask(pg_temp.u(2), 'select public.get_my_rewards()') r), pg_temp.ask(pg_temp.u(2), 'select public.get_my_rewards()')::text);
insert into app_private.overdue_people values (pg_temp.u(2));
select pg_temp.check('an inviter who is late waits', not app_private.can_earn_invites(pg_temp.u(2)));
delete from app_private.overdue_people;

-- Cash mode: the row is made at once for the team, and shown after the payday.
update public.telegram_bot_settings set value = 'cash' where key = 'invite_reward';
insert into public.loans (borrower_user_id, lender_user_id, repayment_status) values (pg_temp.u(6), pg_temp.u(9), 'Paid');
select pg_temp.check('cash: queued at once', app_private.queue_interest_refunds(pg_temp.u(2)) = 1);
select pg_temp.check('cash: not shown yet', (pg_temp.sum_(2) ->> 'earned')::numeric = 0 and pg_temp.ask(pg_temp.u(2), 'select public.get_my_interest_refunds()') ->> 'stamps' = '1' and (pg_temp.ask(pg_temp.u(2), 'select public.get_my_interest_refunds()') ->> 'owedUsd')::numeric = 0);
update public.interest_refunds set created_at = app_private.affiliate_cutoff() - interval '1 minute';
select pg_temp.check('cash: shown after, with what the voucher needs', (select (s ->> 'coming')::numeric = 2 and s -> 'friends' @> jsonb_build_array(jsonb_build_object('status', 'coming', 'ref', pg_temp.u(402))) from pg_temp.sum_(2) s), pg_temp.sum_(2)::text);

-- Direct reads.
select pg_temp.check('an inviter reads no friend rows', pg_temp.ask(pg_temp.u(2), 'select to_jsonb(count(*)) from public.friend_referrals') = '0');
select pg_temp.check('the friend reads their own', pg_temp.ask(pg_temp.u(5), 'select to_jsonb(count(*)) from public.friend_referrals') = '1');
select pg_temp.check('nor reward rows', pg_temp.ask(pg_temp.u(2), 'select to_jsonb(count(*)) from public.interest_refunds') = '0' and pg_temp.ask(pg_temp.u(9), 'select to_jsonb(count(*)) from public.interest_refunds') = '1');

-- A new partner: no code before the rules.
insert into public.referral_codes (id, code, payout_amount) values (pg_temp.u(104), 'NEWP', 5);
insert into public.affiliate_invites (token, referral_code_id) values ('tok', pg_temp.u(104));
select pg_temp.check('no code yet', pg_temp.ask(pg_temp.u(7), 'select public.claim_affiliate_invite(''tok'')') ->> 'error' = 'invite_rules_first' and (select owner_user_id is null from public.referral_codes where code = 'NEWP'));
select pg_temp.check('a wrong link still says so', pg_temp.ask(pg_temp.u(7), 'select public.claim_affiliate_invite(''nope'')') ->> 'error' = 'invite_not_found');
select pg_temp.check('sign, then the code', pg_temp.ask(pg_temp.u(7), 'select public.partner_rules_sign(''Ben Reyes'')') ->> 'ok' = 'true' and pg_temp.ask(pg_temp.u(7), 'select public.claim_affiliate_invite(''tok'')') ->> 'code' = 'NEWP');
delete from public.partner_agreements;
update public.telegram_bot_settings set value = 'off' where key = 'partner_rules';
select pg_temp.check('switch off: nobody is asked', pg_temp.dash(1) -> 'rules_needed' is null and pg_temp.ask(pg_temp.u(1), 'select public.partner_rules_state()') ->> 'needed' = 'false');

-- Everyone else.
select pg_temp.check('closed partner: as before', pg_temp.dash(3) ->> 'closed' = 'true' and pg_temp.dash(3) -> 'summary' is null);
select pg_temp.check('signed out: empty', pg_temp.ask(null, 'select public.my_affiliate_dashboard()') ->> 'state' = '42501');
select pg_temp.check('helpers are private', not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app_private' and p.proname in ('affiliate_earned', 'affiliate_partner_view', 'affiliate_invoice_state', 'give_invite_pandesal', 'queue_interest_refunds', 'can_earn_invites', 'partner_rules_text')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema auth; create schema app_private; create schema private; create schema vault; create schema net;
grant usage on schema auth, private, public, app_private to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create view vault.decrypted_secrets as select ''::text as name, ''::text as decrypted_secret where false;
create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ select 1::bigint $$;
create table public.users (id uuid primary key, username text, display_name text, email text, wallet_address text, created_at timestamptz default now(),
  redeemed_referral_code_id uuid, user_role text, prescreen_path boolean, loan_access_status text);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, lender_user_id uuid, repayment_status text, is_test boolean);
create table public.loan_access_requests (user_id uuid);
create table public.telegram_bot_settings (key text primary key, value text not null);
insert into public.telegram_bot_settings values ('invite_reward', 'pandesal');
create table private.admins (id uuid);
create function private.current_user_is_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from private.admins a where a.id = auth.uid()) $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable security definer as $$ select exists (select 1 from private.admins a where a.id = auth.uid()) $$;
create table public.referral_codes (id uuid primary key, code text, owner_user_id uuid, payout_amount numeric, updated_at timestamptz);
create table public.referral_redemptions (user_id uuid primary key, referral_code_id uuid, code text, redeemed_at timestamptz);
create table public.affiliate_invites (token text primary key, referral_code_id uuid, claimed_by uuid, claimed_at timestamptz);
create table public.borrower_invite_codes (user_id uuid primary key, code text);
create table public.referral_code_payouts (id uuid primary key, referral_code_id uuid, code text, owner_user_id uuid, referred_user_id uuid, status text, amount numeric, paid_at timestamptz, created_at timestamptz, earned_on text);
create table public.affiliate_payments (id uuid default gen_random_uuid(), owner_user_id uuid, amount numeric, tx_hash text, sent_at timestamptz, note text);
create table public.affiliate_invoices (id uuid primary key default gen_random_uuid(), owner_user_id uuid, month date, owed numeric, ahead numeric, amount numeric, items jsonb, created_at timestamptz default now());
create table public.referral_claims (id uuid primary key, owner_user_id uuid, referral_code_id uuid, friend_name text, status text, matched_user_id uuid, decided_at timestamptz, created_at timestamptz default now());
create table public.friend_referrals (id uuid primary key, referrer_user_id uuid, referred_user_id uuid unique, code text, created_at timestamptz default now(), payout_eligible boolean not null default true);
create table public.interest_refunds (id uuid primary key default gen_random_uuid(), user_id uuid, friend_referral_id uuid unique, loan_id uuid unique, interest_usd numeric, amount_usd numeric, status text default 'pending', kind text, sent_at timestamptz, created_at timestamptz default now());
create table public.pandesal_rewards (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, ref text, amount bigint, claimed_at timestamptz, created_at timestamptz default now(), unique (user_id, kind, ref));
create table public.voucher_claims (id uuid, user_id uuid, reward text, friend_referral_id uuid, status text, brand text, amount_php int, sent_at timestamptz, received_at timestamptz, receipt_issue_at timestamptz, created_at timestamptz);
create table public.voucher_codes (claim_id uuid, code text, created_at timestamptz);
create table app_private.affiliate_dashboard_off (user_id uuid primary key, off_at timestamptz default now());
create table app_private.voucher_blocked_users (user_id uuid);
create table app_private.overdue_people (user_id uuid);
alter table public.friend_referrals enable row level security; alter table public.interest_refunds enable row level security; alter table public.affiliate_invoices enable row level security;
grant select on public.friend_referrals, public.interest_refunds, public.affiliate_invoices to authenticated;
create policy "Borrowers read their referrals" on public.friend_referrals for select to authenticated using (referrer_user_id = auth.uid() or referred_user_id = auth.uid());
create policy "Borrowers read their interest refunds" on public.interest_refunds for select to authenticated using (user_id = auth.uid());
create policy affiliate_invoices_own on public.affiliate_invoices for select to authenticated using (owner_user_id = auth.uid());
create policy affiliate_invoices_admin on public.affiliate_invoices for select to authenticated using (app_private.is_moodeng_admin());
-- Stand-ins for what this migration calls and does not change.
create function app_private.affiliate_dashboard_is_off(p uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from app_private.affiliate_dashboard_off where user_id = p) $$;
create function app_private.affiliate_closed_summary(p uuid) returns jsonb language sql stable as $$ select '{"sent": 0}'::jsonb $$;
create function app_private.has_overdue_loan(p uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from app_private.overdue_people where user_id = p) $$;
create function app_private.is_affiliate(p uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.is_fully_repaid_loan(l public.loans) returns boolean language sql stable as $$ select l.repayment_status = 'Paid' $$;
create function app_private.loan_counts_for_friend_reward(l public.loans) returns boolean language sql stable as $$ select true $$;
create function app_private.invite_reward_mode_for(p uuid) returns text language sql stable security definer as $$ select value from public.telegram_bot_settings where key = 'invite_reward' $$;
create function app_private.invite_pandesal_amount(k text) returns int language sql stable as $$ select case when k = 'invite_card' then 150 else 30 end $$;
create function app_private.friend_reward_usd() returns numeric language sql stable as $$ select 2 $$;
create function app_private.friend_bonus_usd() returns numeric language sql stable as $$ select 20 $$;
create function app_private.friend_bonus_every() returns int language sql stable as $$ select 10 $$;
create function app_private.invite_stamps(p uuid) returns int language sql stable security definer as $$ select (select count(*)::int from public.interest_refunds where user_id = p and kind = 'cash') + (select count(*)::int from public.pandesal_rewards where user_id = p and kind = 'invite_friend') $$;
create function app_private.invite_cards_given(p uuid) returns int language sql stable security definer as $$ select 0 $$;
create function app_private.queue_invite_pandesal(p uuid) returns int language plpgsql security definer as $$
declare v int; begin
  insert into public.pandesal_rewards (user_id, kind, ref, amount)
  select p, 'invite_friend', r.id::text, 30000000 from public.friend_referrals r
  where r.referrer_user_id = p and exists (select 1 from public.loans l where l.borrower_user_id = r.referred_user_id and l.repayment_status = 'Paid') on conflict do nothing;
  get diagnostics v = row_count; return v; end $$;
create function app_private.name_words(p text) returns text[] language sql immutable as $$ select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(regexp_replace(lower(coalesce(p, '')), '[^a-z]+', ' ', 'g'), ' ') w where length(w) >= 2 $$;
create function app_private.affiliate_payday(p_day date) returns date language sql immutable as $$
  with m as (select date_trunc('month', p_day)::date as first)
  select case when p_day <= first + 14 then first + 14
    when p_day <= least(first + 29, (first + interval '1 month - 1 day')::date) then least(first + 29, (first + interval '1 month - 1 day')::date)
    else (first + interval '1 month 14 days')::date end from m $$;
create function app_private.affiliate_invoice_month(p_at timestamptz default now()) returns date language sql stable as $$ select null::date $$;
create function app_private.affiliate_invoice_paid(p_items jsonb) returns boolean language sql stable security definer as $$
  select not exists (select 1 from jsonb_array_elements(p_items) i join public.referral_code_payouts p on p.id = (i ->> 'id')::uuid where p.status = 'unpaid') $$;
create function app_private.affiliate_paid_ahead(p uuid) returns numeric language sql stable security definer as $$
  select greatest(0, coalesce((select sum(amount) from public.affiliate_payments where owner_user_id = p), 0) - coalesce((select sum(amount) from public.referral_code_payouts where owner_user_id = p and status = 'paid'), 0)) $$;
create function app_private.affiliate_payments_for(p uuid) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('payments', coalesce((select jsonb_agg(jsonb_build_object('amount', amount, 'tx_hash', tx_hash, 'sent_at', sent_at, 'note', note) order by sent_at desc) from public.affiliate_payments where owner_user_id = p), '[]'::jsonb),
    'sent', coalesce((select sum(amount) from public.affiliate_payments where owner_user_id = p), 0), 'ahead', app_private.affiliate_paid_ahead(p)) $$;
create function app_private.affiliate_owed_items(p uuid) returns jsonb language sql stable security definer as $$
  select coalesce(jsonb_agg(x order by x ->> 'at'), '[]'::jsonb) from (
    select jsonb_build_object('source', 'code', 'id', q.id, 'amount', q.amount, 'label', q.code || ': ' || f.display_name || ' ' || q.earned_on, 'at', q.created_at) x
    from public.referral_code_payouts q join public.users f on f.id = q.referred_user_id where q.owner_user_id = p and q.status = 'unpaid'
    union all select jsonb_build_object('source', 'refund', 'id', r.id, 'amount', r.amount_usd, 'label', 'Invite link', 'at', r.created_at) from public.interest_refunds r where r.user_id = p and r.status = 'pending') s $$;
create function app_private.affiliate_dashboard_for(p uuid) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('unlocked', true, 'paused', false, 'voucher', '{"available": true, "amountPhp": 250}'::jsonb,
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'personal', false)) from public.referral_codes c where c.owner_user_id = p), '[]'::jsonb)
             || coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'personal', true)) from public.borrower_invite_codes b where b.user_id = p), '[]'::jsonb),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('full_name', u.display_name, 'username', u.username)) from public.users u join public.referral_codes c on c.id = u.redeemed_referral_code_id where c.owner_user_id = p), '[]'::jsonb),
    'claims', '[]'::jsonb) $$;
create function app_private.interest_refunds_base() returns jsonb language sql stable security definer as $$ select '{"friends": [{"repaid": true}], "stamps": 99, "bonusesEarned": 0, "owedUsd": 99, "rewardUsd": 2}'::jsonb $$;
create function app_private.voucher_amount(r text) returns int language sql stable as $$ select 0 $$;
create function app_private.voucher_rewards() returns text[] language sql stable as $$ select array[]::text[] $$;
create function app_private.voucher_eligible(p uuid, r text) returns boolean language sql stable as $$ select false $$;
create function app_private.repay_reward_preview(p uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function public.get_my_invite_code() returns text language sql as $$ select 'x'::text $$;
create function public.my_affiliate_dashboard() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.my_affiliate_invoice() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.my_affiliate_payments() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.my_affiliate_overdue_friends() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.my_affiliate_due_soon_friends() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.claim_affiliate_invite(p_token text) returns jsonb language sql as $$ select '{}'::jsonb $$;
revoke all on function public.my_affiliate_dashboard(), public.my_affiliate_invoice(), public.my_affiliate_payments(), public.my_affiliate_overdue_friends(), public.my_affiliate_due_soon_friends(), public.claim_affiliate_invite(text) from public;
grant execute on function public.my_affiliate_dashboard(), public.my_affiliate_invoice(), public.my_affiliate_payments(), public.my_affiliate_overdue_friends(), public.my_affiliate_due_soon_friends(), public.claim_affiliate_invite(text) to authenticated;
\endif
