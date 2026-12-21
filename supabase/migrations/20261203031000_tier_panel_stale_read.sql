-- The Fund popup's AI read said "no proof of income" for a borrower who had sent (and got approved) a
-- payslip the evening before (2026-12-03): the read was the nightly one, made before the document and her
-- repayment. review.stale = the read is older than their newest document, funded loan, repayment or team
-- tier change; the panel (BorrowerTierPanel) then reads again by itself. Only the 'stale' key is new.
create or replace function public.admin_borrower_tier_panel(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_review jsonb;
  v_changed timestamptz;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select greatest(
      (select max(greatest(d.created_at, coalesce(d.decided_at, d.created_at))) from public.income_documents d where d.user_id = p_user and d.status = 'done'),
      (select max(greatest(coalesce(l.funded_at, '-infinity'::timestamptz), coalesce(l.repaid_at, '-infinity'::timestamptz))) from public.loans l where l.borrower_user_id = p_user),
      (select c.set_at from public.borrower_limit_ceilings c where c.user_id = p_user))
  into v_changed;
  select jsonb_build_object(
      'tier_suggested', r.tier_suggested, 'tier_now', r.tier_now, 'repay_chance', r.repay_chance,
      'verdict', r.verdict, 'summary', r.summary, 'reasons', r.reasons, 'flags', r.flags,
      'lessons_live', r.lessons_live, 'made_by', r.made_by, 'at', r.created_at,
      'stale', coalesce(v_changed > r.created_at, false))
  into v_review
  from public.borrower_ai_reviews r where r.user_id = p_user order by r.created_at desc limit 1;
  return jsonb_build_object(
    'input', app_private.borrower_review_input(p_user),
    'review', v_review,
    'tiers', jsonb_build_array(
      jsonb_build_object('id', 'g1', 'name', 'No loan', 'cap', 10, 'band', 'under ₱10,000'),
      jsonb_build_object('id', 'g2', 'name', 'Starter', 'cap', 25, 'band', '₱10,000–14,000'),
      jsonb_build_object('id', 'g3', 'name', 'Core', 'cap', 35, 'band', '₱14,000–20,000'),
      jsonb_build_object('id', 'g4', 'name', 'Growth', 'cap', 60, 'band', '₱20,000–25,000'),
      jsonb_build_object('id', 'g5', 'name', 'Prime', 'cap', 80, 'band', 'over ₱25,000')));
end;
$$;
revoke all on function public.admin_borrower_tier_panel(uuid) from public, anon;
grant execute on function public.admin_borrower_tier_panel(uuid) to authenticated;
