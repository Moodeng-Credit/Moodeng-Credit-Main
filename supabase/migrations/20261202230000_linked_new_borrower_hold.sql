-- One new borrower per home (George 2026-12-02): an applicant linked (same home internet, device, WhatsApp,
-- Facebook, wallet, payout address, ID-check address…) to a borrower who has a loan but no strong record yet
-- is put ON HOLD — no call booking — until that borrower has a strong record, then let through on their own.
-- Strong = at least p_strong loans repaid on time, none repaid late, nothing past due now.
--
-- linked_hold_links(user) = the linked accounts that hold them (empty = nothing holds them). Bad links
-- (rejected, ghosted, overdue 3+ days…) are not here: those stay with linked_accounts / the auto-reject.
-- Affiliates (an active code with 10+ uses, or an ambassador) are skipped: people sign up on their Wi-Fi.
create or replace function public.linked_hold_links(p_user uuid, p_strong int default 2)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with links as (
    select (x->>'user_id')::uuid as other, x->>'username' as username, x->'via' as via
      from jsonb_array_elements(public.linked_accounts(p_user)) x
     where not coalesce((x->>'bad')::boolean, false)
  ),
  stats as (
    select k.other, k.username, k.via,
      (select count(*) from public.loans l
        where l.borrower_user_id = k.other and l.funded_at is not null and l.refunded_at is null and not coalesce(l.is_test, false)) as funded,
      (select count(*) from public.loans l
        where l.borrower_user_id = k.other and app_private.is_loan_repaid_on_time(l)) as on_time,
      (select count(*) from public.loans l
        where l.borrower_user_id = k.other and app_private.is_loan_fully_repaid(l) and not app_private.is_loan_repaid_on_time(l)) as late,
      exists (select 1 from public.loans l
        where l.borrower_user_id = k.other and l.loan_status = 'Lent' and l.repayment_status::text <> 'Paid'
          and l.refunded_at is null and not coalesce(l.is_test, false) and app_private.loan_past_due_at(l) < now()) as overdue
      from links k
     where not exists (select 1 from public.referral_codes rc
                        where rc.owner_user_id = k.other and rc.is_active
                          and (coalesce(rc.current_uses, 0) >= 10 or coalesce(rc.is_ambassador, false)))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', other, 'username', username, 'via', via,
           'funded', funded, 'on_time', on_time, 'late', late, 'overdue', overdue)), '[]'::jsonb)
    from stats
   where funded > 0
     and not (on_time >= greatest(p_strong, 1) and late = 0 and not overdue);
$$;
revoke all on function public.linked_hold_links(uuid, int) from public, anon, authenticated;
grant execute on function public.linked_hold_links(uuid, int) to service_role;

-- The hold lives here (team-only table), not on users, so nobody can lift it from the app.
alter table public.linked_account_alerts
  add column if not exists hold_at timestamptz,
  add column if not exists hold_released_at timestamptz,
  add column if not exists hold_observed_at timestamptz,
  add column if not exists hold_detail jsonb;
create index if not exists linked_account_alerts_on_hold
  on public.linked_account_alerts (user_id) where hold_at is not null and hold_released_at is null;

-- hold | observe (team hears who it WOULD hold, nobody is held) | off. Starts in observe.
insert into public.telegram_bot_settings (key, value) values ('linked_new_hold', 'observe') on conflict (key) do nothing;
-- How many on-time loans make a record strong.
insert into public.telegram_bot_settings (key, value) values ('linked_hold_strong_loans', '2') on conflict (key) do nothing;
