-- Someone in app_private.affiliate_dashboard_off gets a frozen summary instead of an empty "closed" page:
-- how many friends we paid for, what we paid, and each transfer.
-- Totals only: no friend's name, contact, loan or repayment. Unpaid money is left out too, because a new line
-- there would say a friend repaid; the team still sees it in Admin. Only friends counted before off_at are in it.
create or replace function app_private.affiliate_closed_summary(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'ended_at', o.off_at,
    'paid_friends', (select count(*) from public.referral_code_payouts p
                      where p.owner_user_id = o.user_id and p.status = 'paid' and p.created_at <= o.off_at),
    'sent', coalesce((select sum(a.amount) from public.affiliate_payments a where a.owner_user_id = o.user_id), 0),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', a.amount, 'tx_hash', a.tx_hash, 'sent_at', a.sent_at)
                                           order by a.sent_at desc)
                            from public.affiliate_payments a where a.owner_user_id = o.user_id), '[]'::jsonb)
  )
  from app_private.affiliate_dashboard_off o
  where o.user_id = p_user;
$function$;
revoke all on function app_private.affiliate_closed_summary(uuid) from public, anon, authenticated;

create or replace function public.my_affiliate_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb);
  end if;
  if app_private.affiliate_dashboard_is_off(v_me) then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb, 'closed', true,
                              'closed_summary', app_private.affiliate_closed_summary(v_me));
  end if;
  -- Every borrower has a personal code; make it on first visit.
  perform public.get_my_invite_code();
  return app_private.affiliate_dashboard_for(v_me);
end;
$function$;
