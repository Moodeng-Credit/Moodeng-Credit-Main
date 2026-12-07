-- Evidence record (team request, 2026-12-07): "This is wrong" on the recap after the statement step keeps its own row.
-- Behind the evidence_signup switch (default off). The phone (IntakeFlow, statement recap) writes key seen:gcash
-- instead of the proof card's seen:proof, so a payslip recap answered later ("ok" on seen:proof) never wipes it.
--
-- The only change: public.evidence_signup_save also takes key seen:gcash, with the same value check as seen:proof
-- ({answer: ok | wrong, tries: 0..9}) and the same claim ('pay'). Both functions are copied from their latest (and
-- only) definition, 20261207120000_evidence_signup_save.sql; nothing else in them changes:
--   app_private.evidence_signup_value: when 'seen:proof'  →  when 'seen:proof', 'seen:gcash'
--   public.evidence_signup_save:       the claim case gets  when 'seen:gcash' then 'pay'
-- public.intake_save_read is NOT rebuilt: it never clears seen:proof when a new proof is read (latest definition
-- 20261207180000_evidence_apps_recording.sql), so it does not clear seen:gcash either.
--
-- Additive and order-safe: every key the phone sends today is checked and stored exactly as before; until the new
-- phone code ships nobody sends seen:gcash. Apply before merging the phone change (an older function answers
-- seen:gcash with {ok: false, reason: 'bad_value'}, which the phone ignores). DIFF LIVE BEFORE APPLYING: if either live
-- function differs from 20261207120000, stop and merge by hand.
--
-- SECURITY DEFINER (the writer), search_path ''. Safe to run twice. No edge function of its own.
-- ROLLBACK: re-create both functions from 20261207120000_evidence_signup_save.sql parts 1 and 2 (seen:gcash rows that
--           were written stay, harmless; to remove them: delete from public.borrower_evidence where key = 'seen:gcash').
-- Tests: supabase/tests/evidence_seen_gcash.test.sql.

-- 1) The value check (as 20261207120000, plus seen:gcash) ---------------------------------------------------------
create or replace function app_private.evidence_signup_value(p_key text, p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path to ''
as $function$
declare
  only_keys boolean;
begin
  if p_key is null or p_value is null or jsonb_typeof(p_value) <> 'object' or length(p_value::text) > 500 then
    return null;
  end if;
  case p_key
    when 'job_start:band' then
      only_keys := not exists (select 1 from jsonb_object_keys(p_value) k where k <> 'band');
      if only_keys and jsonb_typeof(p_value->'band') = 'string' and p_value->>'band' in ('lt4', '4to12', 'gt12') then
        return jsonb_build_object('band', p_value->>'band');
      end if;
    when 'pay_lands:where' then
      only_keys := not exists (select 1 from jsonb_object_keys(p_value) k where k <> 'where');
      if only_keys and jsonb_typeof(p_value->'where') = 'string' and p_value->>'where' in ('gcash', 'maya', 'bank', 'cash') then
        return jsonb_build_object('where', p_value->>'where');
      end if;
    when 'debts:gcredit' then
      only_keys := not exists (select 1 from jsonb_object_keys(p_value) k where k <> 'uses');
      if only_keys and jsonb_typeof(p_value->'uses') = 'string' and p_value->>'uses' in ('yes', 'no', 'unsure') then
        return jsonb_build_object('uses', p_value->>'uses');
      end if;
    when 'debts:gscore' then
      only_keys := not exists (select 1 from jsonb_object_keys(p_value) k where k <> 'status');
      if only_keys and jsonb_typeof(p_value->'status') = 'string' and p_value->>'status' in ('cant', 'call') then
        return jsonb_build_object('status', p_value->>'status', 'shown_in_call_needed', true);
      end if;
    when 'seen:proof', 'seen:gcash' then
      only_keys := not exists (select 1 from jsonb_object_keys(p_value) k where k not in ('answer', 'tries'));
      if only_keys and jsonb_typeof(p_value->'answer') = 'string' and p_value->>'answer' in ('ok', 'wrong')
         and jsonb_typeof(p_value->'tries') = 'number' and (p_value->>'tries') in ('0', '1', '2', '3', '4', '5', '6', '7', '8', '9') then
        return jsonb_build_object('answer', p_value->>'answer', 'tries', (p_value->>'tries')::int);
      end if;
    else
      return null;
  end case;
  return null;
end;
$function$;

revoke all on function app_private.evidence_signup_value(text, jsonb) from public, anon, authenticated;

-- 2) The writer the phone calls (as 20261207120000, plus the claim for seen:gcash) --------------------------------
create or replace function public.evidence_signup_save(p_key text, p_value jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_value jsonb;
  v_claim text;
  v_ps uuid;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not app_private.evidence_switch_on('evidence_signup', v_me) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  -- Philippines only: the Indonesia track sees nothing new and records nothing here.
  if exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_value := app_private.evidence_signup_value(p_key, p_value);
  if v_value is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_value');
  end if;
  v_claim := case p_key
    when 'job_start:band' then 'job_start'
    when 'pay_lands:where' then 'pay_lands'
    when 'debts:gcredit' then 'debts'
    when 'debts:gscore' then 'debts'
    when 'seen:proof' then 'pay'
    when 'seen:gcash' then 'pay'
  end;
  select p.id into v_ps from public.pre_screenings p
   where p.user_id = v_me and p.status = 'open'
   order by p.created_at desc
   limit 1;
  insert into public.borrower_evidence (user_id, pre_screening_id, claim, key, value, source)
  values (v_me, v_ps, v_claim, p_key, v_value, 'signup')
  on conflict (user_id, key) do update
     set value = excluded.value,
         claim = excluded.claim,
         source = 'signup',
         pre_screening_id = coalesce(excluded.pre_screening_id, public.borrower_evidence.pre_screening_id),
         updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_signup_save(text, jsonb) from public, anon;
grant execute on function public.evidence_signup_save(text, jsonb) to authenticated;
