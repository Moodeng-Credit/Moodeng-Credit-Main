-- "Proof of income approved, one more step: send your request" went out while papers were still missing, so the form could
-- not send anything (George, 2026-12-26). Before the bot says it, it asks here (incomeDocs.ts notifyIncomeDecision):
--   go    is sending a loan request their next step at all? Not while they repay (unless they have a form open), not once a
--         request is with us or on the board, not for a closed account, and not before the sign-up lets them in.
--   rows  what the loan form still waits for, by the form's own check: 'theirs' = they send it, anything else = with us.
-- Read only: nothing is asked, sent or written.
create or replace function public.before_request(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stage text := app_private.person_stage(p_user) ->> 'stage';
  v_go boolean;
begin
  v_go := case
    when v_stage is null or v_stage in ('form', 'papers') then true
    when v_stage in ('closed', 'board', 'team_check') then false
    when v_stage = 'active' then exists (
      select 1 from public.loan_request_drafts d
       where d.user_id = p_user and d.sent_at is null and d.updated_at > now() - interval '7 days'
         and not exists (select 1 from public.loans n where n.borrower_user_id = p_user and n.created_at >= d.updated_at))
    else not coalesce(public.needs_pre_kyc_gate(p_user), false) end;
  if not v_go then
    return jsonb_build_object('go', false, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('go', true, 'rows', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('label', x ->> 'label', 'code', x ->> 'code', 'tone', x ->> 'tone')) order by o)
      from jsonb_array_elements(app_private.person_papers(p_user) -> 'rows') with ordinality t(x, o)
     where x ->> 'tone' is distinct from 'done'), '[]'::jsonb));
end;
$$;
revoke all on function public.before_request(uuid) from public, anon, authenticated;
grant execute on function public.before_request(uuid) to service_role;
comment on function public.before_request(uuid) is
  'Can they send a loan request now, and what does the form still wait for? Read only. Used before the bot says "send your request".';
