-- The "your raise is waiting" message must not say "Tap to claim" to a borrower whose raise waits for proof
-- (George, 2026-12-14: "fix the tap to claim message too"). admin-messenger (limit_up, claim: true) asks this
-- before it words the message: {"state": "ok" | "checking" | "send", "parts": {...} | null}.
-- parts = app_private.raise_proof_parts_for_card (null when one proof is asked, raise_proof_need = one).
-- Server only: no borrower can call it. Never raises (a failed read = ok = the words as before).
create or replace function public.raise_proof_for_message(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_state text;
begin
  v_state := app_private.raise_proof_state(p_user);
  return jsonb_build_object('state', v_state,
    'parts', case when v_state <> 'ok' then app_private.raise_proof_parts_for_card(p_user) end);
exception when others then
  return jsonb_build_object('state', 'ok', 'parts', null);
end;
$function$;

revoke all on function public.raise_proof_for_message(uuid) from public, anon, authenticated;
grant execute on function public.raise_proof_for_message(uuid) to service_role;
