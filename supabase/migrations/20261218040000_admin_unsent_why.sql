-- Admin → Requests → "Started, not sent": why each person has not sent (George, 2026-12-18: "cant it tell us
-- where they were stopped and when and why, so we can approve or reject").
--
-- One call for the whole list. Per person: account status, limit, the papers the loan form still wants (the same
-- chain as public.my_papers, read for them instead of auth.uid(), with the reason they typed), the team's pass if
-- any, a request they already sent that is still waiting (and why it is off the board), and a loan still out.
-- Read only. Admins only. No borrower is told anything.
--
-- ROLLBACK: drop function public.admin_unsent_why(uuid[]);

create or replace function public.admin_unsent_why(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb := '{}'::jsonb;
  u public.users;
  v_reason text;
  v_rule boolean;
  v_park boolean;
  v_pass jsonb;
  v_papers jsonb;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  v_rule := coalesce(app_private.papers_rule_on(), false);
  v_park := coalesce((select s.is_on from app_private.proof_guard_settings() s), false);
  for u in select * from public.users x where x.id = any(coalesce(p_users, '{}'::uuid[])) limit 200 loop
    select d.reason into v_reason from public.loan_request_drafts d where d.user_id = u.id;
    select jsonb_build_object('reason', p.reason, 'ends_at', p.ends_at,
             'by', (select coalesce(g.display_name, g.username) from public.users g where g.id = p.given_by))
      into v_pass
      from public.paper_passes p
      where p.user_id = u.id and p.cancelled_at is null and now() < p.ends_at
      order by p.created_at desc limit 1;
    v_papers := null;
    if v_rule and v_pass is null and not coalesce(u.is_test, false) and u.market is distinct from 'ID' then
      begin
        v_papers := app_private.papers_with_names(u.id,
          app_private.papers_with_questions(u.id, app_private.paper_states(u.id, coalesce(v_reason, ''))));
      exception when others then
        raise warning 'admin_unsent_why(%): %', u.id, sqlerrm;
        v_papers := null;
      end;
    end if;
    out := out || jsonb_build_object(u.id::text, jsonb_build_object(
      'access', u.loan_access_status,
      'limit', u.cs,
      'rule_on', v_rule,
      'park', v_park,
      'pass', v_pass,
      'papers', v_papers,
      'sent', (select jsonb_build_object('id', l.id, 'amount', l.loan_amount, 'hold', l.on_hold_reason,
                 'hold_since', l.on_hold_since, 'created_at', l.created_at)
               from public.loans l
               where l.borrower_user_id = u.id and l.loan_status = 'Requested' and not coalesce(l.is_test, false)
               order by l.created_at desc limit 1),
      'out', (select jsonb_build_object('id', l.id, 'amount', l.loan_amount, 'repay', l.total_repayment_amount,
                'due_date', l.due_date)
              from public.loans l
              where l.borrower_user_id = u.id and l.funded_at is not null and l.repaid_at is null
                and l.repayment_status is distinct from 'Paid' and not coalesce(l.is_test, false)
              order by l.created_at desc limit 1)
    ));
  end loop;
  return out;
end;
$$;

revoke all on function public.admin_unsent_why(uuid[]) from public, anon;
grant execute on function public.admin_unsent_why(uuid[]) to authenticated;
