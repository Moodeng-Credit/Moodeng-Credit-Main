-- Final check before a loan is funded (George 2026-12-02: "when they are about to be funded we need a
-- notification, check one final one, if it matches any other facebook or whatsapp"). The mule account on 12-01
-- shared its phone, WhatsApp and (after funding) GCrypto with an approved borrower, and nothing said so: the
-- linked-accounts check only speaks up when the other account is *bad*.
--
-- funding_links(user) = every other real account that shares something only one person normally has, whatever
-- that account's standing: same WhatsApp number, same Facebook (Messenger / profile link), same phone (device),
-- same wallet, same cash-out address (GCrypto etc., from withdrawals), or the ID check matched. Home internet is
-- left out (shared by households and phone networks). Each with how many loans they've had and what they owe now.
-- Shown on the team's "New loan request" card and in the Fund window, which asks for a tick before funding.

create or replace function public.funding_links(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with strong as (
    select (l ->> 'user_id')::uuid as other,
           array(select v from jsonb_array_elements_text(l -> 'via') v
                  where v in ('same WhatsApp number', 'same Facebook', 'same Facebook profile', 'same phone/device',
                              'same wallet', 'same payout address') or v like 'ID check:%') as vias
      from jsonb_array_elements(public.linked_accounts(p_user)) l
  ),
  cashout as (
    select w2.borrower_user_id as other, array['same cash-out address'] as vias
      from public.withdrawals w1
      join public.withdrawals w2
        on lower(w2.destination_address) = lower(w1.destination_address) and w2.borrower_user_id <> w1.borrower_user_id
     where w1.borrower_user_id = p_user
       and coalesce(btrim(w1.destination_address), '') <> ''
  ),
  links as (
    select other, array_agg(distinct v order by v) as vias
      from (select other, unnest(vias) v from strong union all select other, unnest(vias) from cashout) x
     where other is not null and other <> p_user
     group by other
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', u.id,
           'username', u.username,
           'name', coalesce(nullif(btrim(u.facebook_name), ''), u.display_name),
           'status', u.loan_access_status,
           'via', k.vias,
           'loans', (select count(*) from public.loans l where l.borrower_user_id = u.id and l.loan_status = 'Lent' and not coalesce(l.is_test, false)),
           'owed', (select coalesce(sum(greatest(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 0)), 0)
                      from public.loans l
                     where l.borrower_user_id = u.id and l.loan_status = 'Lent' and l.repayment_status::text <> 'Paid'
                       and l.refunded_at is null and not coalesce(l.is_test, false))
         ) order by u.created_at), '[]'::jsonb)
    from links k
    join public.users u on u.id = k.other
   where not coalesce(u.is_test, false)
     and not exists (select 1 from public.users me where me.id = p_user and coalesce(me.is_test, false));
$$;
revoke all on function public.funding_links(uuid) from public, anon, authenticated;
grant execute on function public.funding_links(uuid) to service_role;
