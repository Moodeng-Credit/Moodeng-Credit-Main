-- Weekly bills: one list of what the team owes right now, paid from Admin → Finance → Bills in one tap
-- and pinged to the team chat on Sundays 18:00 BKK.
--
--   affiliates     unpaid referral_code_payouts + pending interest_refunds whose pay day has come
--                  (funded-rule rows wait for the 15th / 30th, app_private.affiliate_payday).
--   lender_covers  loans funded by someone outside the team (admin_users) that are 7+ days late:
--                  we pay that lender the full amount the borrower still owes, then later repayments
--                  come to us instead (lender_wallet → the wallet that paid).
--   vault_loans    open BitRepo vault loans; the card / ping read what the vault is owed on Base.

create table if not exists public.lender_covers (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null unique references public.loans(id) on delete cascade,
  lender_user_id uuid null references public.users(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  paid_to_wallet text not null,
  new_lender_wallet text null,
  tx_hash text null,
  covered_by uuid null references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.lender_covers enable row level security;
revoke all on public.lender_covers from anon, authenticated;
grant select on public.lender_covers to authenticated;
drop policy if exists lender_covers_admin_read on public.lender_covers;
create policy lender_covers_admin_read on public.lender_covers
  for select to authenticated using (app_private.is_moodeng_admin());

create or replace function app_private.bills_due(p_cover_after_days int default 7)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with today as (select (now() at time zone 'Asia/Bangkok')::date d),
  person as (select id, username, display_name, wallet_address from public.users),
  aff_items as (
    select p.owner_user_id as user_id, 'code'::text as source, p.id, coalesce(p.amount, rc.payout_amount, 0)::numeric as amount,
           p.code || ': ' || coalesce(nullif(btrim(r.display_name), ''), '@' || r.username, 'a friend')
             || case when p.earned_on = 'funded' then ' funded' else ' repaid' end as label,
           p.created_at,
           case when p.earned_on = 'funded'
                then app_private.affiliate_payday((p.created_at at time zone 'Asia/Bangkok')::date)
                else (p.created_at at time zone 'Asia/Bangkok')::date end as pay_on
      from public.referral_code_payouts p
      join public.referral_codes rc on rc.id = p.referral_code_id
      left join person r on r.id = p.referred_user_id
     where p.status = 'unpaid'
    union all
    select ir.user_id, 'refund', ir.id, ir.amount_usd::numeric,
           case ir.kind when 'bonus' then 'Shark Fighter bonus: 10 friends repaid on time'
                        when 'cash' then 'Invite link: a friend repaid'
                        else 'Old interest refund' end,
           ir.created_at, (ir.created_at at time zone 'Asia/Bangkok')::date
      from public.interest_refunds ir
     where ir.status = 'pending'
  ),
  aff as (
    select i.user_id, u.username, u.display_name, u.wallet_address,
           app_private.affiliate_paid_ahead(i.user_id) as ahead,
           round(sum(i.amount), 2) as owed,
           jsonb_agg(jsonb_build_object('source', i.source, 'id', i.id, 'amount', i.amount, 'label', i.label,
                                        'created_at', i.created_at, 'pay_on', i.pay_on) order by i.created_at) as items
      from aff_items i
      join person u on u.id = i.user_id
      cross join today
     where i.amount > 0 and i.pay_on <= today.d
     group by i.user_id, u.username, u.display_name, u.wallet_address
  ),
  covers as (
    select l.id as loan_id, l.tracking_id, l.lender_user_id, u.username as lender_username, u.display_name as lender_name,
           l.lender_wallet, round(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 2) as owed,
           l.loan_amount, l.total_repayment_amount, l.due_date,
           (today.d - (l.due_date at time zone 'Asia/Bangkok')::date) as days_late
      from public.loans l
      join person u on u.id = l.lender_user_id, today
     where l.funded_at is not null and l.loan_status = 'Lent' and l.repaid_at is null
       and l.refunded_at is null and l.offplatform_settled_at is null and coalesce(l.is_test, false) = false
       and l.vault_address is null and l.due_date is not null
       and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
       and (today.d - (l.due_date at time zone 'Asia/Bangkok')::date) >= p_cover_after_days
       and not exists (select 1 from public.admin_users au where au.user_id = l.lender_user_id)
       and not exists (select 1 from public.lender_covers c where c.loan_id = l.id)
  ),
  vault as (
    select l.id, l.tracking_id, l.loan_amount, l.total_repayment_amount, coalesce(l.repaid_amount, 0) as repaid_amount,
           l.due_date, l.lender_wallet
      from public.loans l
     where l.vault_address is not null and l.funded_at is not null and l.refunded_at is null
       and coalesce(l.is_test, false) = false
       and l.due_date < now() + interval '60 days'
       and l.funded_at > now() - interval '180 days'
  )
  select jsonb_build_object(
    'today', (select d from today),
    'cover_after_days', p_cover_after_days,
    'affiliates', coalesce((select jsonb_agg(to_jsonb(a) order by a.owed desc) from aff a), '[]'::jsonb),
    'lender_covers', coalesce((select jsonb_agg(to_jsonb(c) order by c.days_late desc) from covers c), '[]'::jsonb),
    'vault_loans', coalesce((select jsonb_agg(to_jsonb(v) order by v.due_date) from vault v), '[]'::jsonb)
  );
$$;
revoke all on function app_private.bills_due(int) from public, anon, authenticated;
grant execute on function app_private.bills_due(int) to service_role;

create or replace function public.admin_bills_due()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return app_private.bills_due(7);
end;
$$;
revoke all on function public.admin_bills_due() from public, anon;
grant execute on function public.admin_bills_due() to authenticated;

-- The Sunday ping (loan-weekly-digest runs as service role).
create or replace function public.bills_due_for_digest()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$ select app_private.bills_due(7); $$;
revoke all on function public.bills_due_for_digest() from public, anon, authenticated;
grant execute on function public.bills_due_for_digest() to service_role;

-- After the lender is paid: record it, and point the loan's repayments at the wallet that paid, so a late
-- borrower payment comes to us, not to the lender a second time. lender_user_id stays (their history,
-- and changing it would re-run the funding triggers). The wallet-usage row the lender_wallet change logs
-- against the lender is removed if this update created it: our wallet isn't theirs.
create or replace function public.admin_record_lender_cover(p_loan uuid, p_amount numeric, p_paid_to text, p_tx text, p_new_wallet text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_loan public.loans%rowtype;
  v_new text := lower(btrim(coalesce(p_new_wallet, '')));
  v_had_log boolean;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not (p_amount > 0) then raise exception 'amount must be > 0'; end if;
  if v_new !~ '^0x[0-9a-f]{40}$' then raise exception 'new lender wallet looks wrong'; end if;
  select * into v_loan from public.loans where id = p_loan for update;
  if not found then raise exception 'loan not found'; end if;

  insert into public.lender_covers (loan_id, lender_user_id, amount, paid_to_wallet, new_lender_wallet, tx_hash, covered_by)
  values (p_loan, v_loan.lender_user_id, round(p_amount, 2), lower(btrim(p_paid_to)), v_new, nullif(btrim(coalesce(p_tx, '')), ''), auth.uid())
  on conflict (loan_id) do nothing;
  if not found then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select exists (select 1 from public.wallet_usage_log where user_id = v_loan.lender_user_id and wallet_address = v_new) into v_had_log;
  update public.loans set lender_wallet = v_new, updated_at = now() where id = p_loan;
  if not v_had_log then
    delete from public.wallet_usage_log where user_id = v_loan.lender_user_id and wallet_address = v_new;
  end if;
  return jsonb_build_object('ok', true, 'already', false);
end;
$$;
revoke all on function public.admin_record_lender_cover(uuid, numeric, text, text, text) from public, anon;
grant execute on function public.admin_record_lender_cover(uuid, numeric, text, text, text) to authenticated;

-- Sunday 18:00 Bangkok = 11:00 UTC: the bills ping to the team chat (nothing due = no message).
do $$
begin
  perform cron.unschedule('weekly-bills-ping');
exception
  when others then null;
end $$;

select cron.schedule(
  'weekly-bills-ping',
  '0 11 * * 0',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := jsonb_build_object('event', 'bills'),
    timeout_milliseconds := 60000
  )
  $cron$
);
