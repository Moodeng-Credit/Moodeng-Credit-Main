-- Voucher issuing, end to end, on made-up people. Run on the chain WITHOUT and WITH the Pandesal economy
-- (switch voucher_rewards = vouchers): the printed result must be identical.
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.loan(p_loan int, p_user int, p_funded timestamptz, p_paid timestamptz, p_due timestamptz default null) returns void language plpgsql as $$
begin
  insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
  values (pg_temp.l(p_loan), pg_temp.u(p_user), 15, 16.5, 'Lent', p_funded, p_funded, coalesce(p_due, p_funded + interval '30 days'));
  if p_paid is not null then
    update public.loans set repayment_status = 'Paid', repaid_at = p_paid, repaid_amount = 16.5, updated_at = p_paid where id = pg_temp.l(p_loan);
  end if;
end $$;
insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
select pg_temp.u(n), 15, '10_14k', 'full-time', timestamptz '2026-09-10+07', 'approved', false from generate_series(1, 8) n;
-- 1: one on-time repayment in the second half. 2: three in a row. 3: five in a row. 4: one early (first half).
-- 5: one late. 6: on time once, and now overdue. 7: on time once, voucher-blocked. 8: Moo-Spin prizes.
select pg_temp.loan(11, 1, now() - interval '40 days', now() - interval '20 days');
select pg_temp.loan(20 + i, 2, now() - interval '90 days' + i * interval '1 day', now() - interval '65 days' + i * interval '1 day') from generate_series(1, 3) i;
select pg_temp.loan(30 + i, 3, now() - interval '90 days' + i * interval '1 day', now() - interval '65 days' + i * interval '1 day') from generate_series(1, 5) i;
select pg_temp.loan(41, 4, now() - interval '40 days', now() - interval '37 days');
select pg_temp.loan(51, 5, now() - interval '60 days', now() - interval '20 days');
select pg_temp.loan(61, 6, now() - interval '90 days', now() - interval '65 days');
select pg_temp.loan(62, 6, now() - interval '40 days', null, now() - interval '5 days');
select pg_temp.loan(71, 7, now() - interval '40 days', now() - interval '20 days');
insert into app_private.voucher_blocked_users (user_id) values (pg_temp.u(7));
insert into public.spin_tickets (id, user_id, source, used_at) values (pg_temp.l(801), pg_temp.u(8), 'welcome', now()), (pg_temp.l(802), pg_temp.u(8), 'extra', now()), (pg_temp.l(803), pg_temp.u(8), 'extra', now());
insert into public.spins (id, user_id, ticket_id, source, segment, prize, amount_php, is_test, expires_at, created_at) values
  (pg_temp.l(811), pg_temp.u(8), pg_temp.l(801), 'welcome', 'new', 'food50', 50, false, now() + interval '10 days', now() - interval '1 day'),
  (pg_temp.l(812), pg_temp.u(8), pg_temp.l(802), 'extra', 'new', 'grab100', 100, false, now() + interval '10 days', now() - interval '1 hour'),
  (pg_temp.l(813), pg_temp.u(8), pg_temp.l(803), 'extra', 'new', 'locked50', 50, false, now() + interval '60 days', now() - interval '1 hour');
create temp table out (ord serial, line text);
grant all on out to authenticated; grant usage on sequence out_ord_seq to authenticated;
create or replace function pg_temp.strip(j jsonb) returns text language sql as $$
  select regexp_replace(regexp_replace(j::text, '"(id|sentAt|receivedAt|receiptIssueAt|createdAt|expiresAt|nextAt)": ("[^"]*"|null)', '"\1": "-"', 'g'), '"rewardFrom": "[^"]*"', '"rewardFrom": "-"', 'g') $$;
create or replace function pg_temp.try_claim(p_reward text, p_brand text default 'food') returns text language plpgsql as $$
begin
  perform public.submit_voucher_claim(p_reward, null, 'Test Person', '+639170000000', 'p@example.com', p_brand);
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create or replace function pg_temp.try_spin(p_spin uuid, p_brand text default 'food') returns text language plpgsql as $$
begin
  perform public.claim_spin_prize(p_spin, 'Test Person', '+639170000000', 'p@example.com', p_brand);
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
set role authenticated;
do $$
declare n int; r text;
begin
  for n in 1..8 loop
    perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
    insert into out (line) values (n || ' rewards before: ' || pg_temp.strip(public.get_my_rewards()));
    foreach r in array array['first_on_time_repayment', 'streak_3', 'streak_5', 'tier_rising', 'tier_prime', 'tier_apex', 'referral_inviter', 'bogus', 'first_on_time_repayment'] loop
      insert into out (line) values (n || ' claim ' || r || ': ' || pg_temp.try_claim(r));
    end loop;
    insert into out (line) values (n || ' rewards after: ' || pg_temp.strip(public.get_my_rewards()));
  end loop;
  perform set_config('request.jwt.claim.sub', pg_temp.u(8)::text, false);
  insert into out (line) values ('8 spin state: ' || pg_temp.strip(public.get_spin_state() - 'potLeft'));
  insert into out (line) values ('8 spin food50: ' || pg_temp.try_spin(pg_temp.l(811)));
  insert into out (line) values ('8 spin food50 again: ' || pg_temp.try_spin(pg_temp.l(811)));
  insert into out (line) values ('8 spin grab100 as grabmart: ' || pg_temp.try_spin(pg_temp.l(812), 'grabmart'));
  insert into out (line) values ('8 spin locked50: ' || pg_temp.try_spin(pg_temp.l(813)));
  perform set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
  insert into out (line) values ('1 someone else''s spin: ' || pg_temp.try_spin(pg_temp.l(812)));
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
reset role;
insert into out (line)
select 'row: ' || right(c.user_id::text, 2) || ' ' || c.reward || ' ' || c.amount_php || ' ' || c.status || ' ' || c.brand || ' ' || coalesce(c.email, '-')
from public.voucher_claims c order by c.user_id, c.reward, c.amount_php;
insert into out (line) select 'spins linked: ' || count(*) filter (where voucher_claim_id is not null) || ' of ' || count(*) from public.spins;
insert into out (line) select 'digest: ' || regexp_replace((select jsonb_object_agg(k, jsonb_array_length(v)) from jsonb_each(public.voucher_daily_digest()) x(k, v))::text, '\s+', ' ', 'g');
insert into out (line) select 'previews: ' || string_agg(right(user_id::text, 1) || '=' || pg_temp.strip(preview), ' ' order by user_id) from public.repay_reward_previews(array(select pg_temp.u(n) from generate_series(1, 8) n));
insert into out (line) select 'points: ' || string_agg(right(user_id::text, 1) || '=' || points_total, ' ' order by user_id) from public.user_trust_points;
select line from out order by ord;
