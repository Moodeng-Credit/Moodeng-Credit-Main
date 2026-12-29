-- "Proof of income approved, one more step: send your request" went out while papers were still missing, so the form could
-- not send anything (George, 2026-12-26). Before the bot says it, it asks here (incomeDocs.ts notifyIncomeDecision):
--   go    is sending a loan request their next step at all? Not while they repay (unless they have a form open), not once a
--         request is with us or on the board, not for a closed account, not before the sign-up lets them in, and not when we
--         would turn it down at once.
--   rows  what the loan form still waits for, by the same rule as stage_papers: 'theirs' = they send it, anything else =
--         our AI is reading it, or (only when the form refuses until then) our team has to look.
-- Read only: nothing is asked, sent or written.
create or replace function public.before_request(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_at jsonb := app_private.person_stage(p_user);
  v_stage text := v_at ->> 'stage';
  -- With the proof guard on, a paper that only waits for our look does not stop the form: it sends, and we look then.
  v_park boolean := coalesce((select g.is_on from app_private.proof_guard_settings() g), false);
  v_go boolean;
begin
  v_go := case
    when v_stage is null or v_stage in ('form', 'papers') then true
    when v_stage in ('closed', 'board', 'team_check') then false
    -- Repaid everything: the next loan is theirs to ask for.
    when v_at ->> 'blocker' = 'no_open_loan' then true
    when v_stage = 'active' then exists (
      select 1 from public.loan_request_drafts d
       where d.user_id = p_user and d.sent_at is null and d.updated_at > now() - interval '7 days'
         and not exists (select 1 from public.loans n where n.borrower_user_id = p_user and n.created_at >= d.updated_at))
    else not coalesce(public.needs_pre_kyc_gate(p_user), false) end;
  -- A request we would turn down the moment it arrives (request_decline): never "send it".
  if v_go and (select c.mode from app_private.request_decline_settings() c) = 'on' then
    v_go := jsonb_array_length(coalesce(app_private.request_decline_reasons(p_user) -> 'reasons', '[]'::jsonb)) = 0;
  end if;
  if not v_go then
    return jsonb_build_object('go', false, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('go', true, 'rows', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('label', x ->> 'label', 'code', x ->> 'code', 'tone', x ->> 'tone')) order by o)
      from jsonb_array_elements(app_private.person_papers(p_user) -> 'rows') with ordinality t(x, o)
     where x ->> 'tone' in ('theirs', 'reading')
        or (x ->> 'tone' = 'ours' and not v_park and coalesce(x ->> 'none', '') <> 'said' and coalesce(x ->> 'cash', '') <> 'said')), '[]'::jsonb));
end;
$$;
revoke all on function public.before_request(uuid) from public, anon, authenticated;
grant execute on function public.before_request(uuid) to service_role;
comment on function public.before_request(uuid) is
  'Can they send a loan request now, and what does the form still wait for? Read only. Used before the bot says "send your request".';
