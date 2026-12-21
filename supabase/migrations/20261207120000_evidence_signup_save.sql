-- Evidence record, phase 2 (team request, 2026-12-07): the sign-up evidence cards write their answers here. Behind
-- the evidence_signup switch (20261207100000; default off). Nothing else changes: no rule, limit, tier, score or
-- decision reads these rows, and the income questions' saved answers (draft_intake / intake) never carry them.
--
-- 1) public.evidence_signup_save(p_key, p_value) → jsonb {ok, reason?}. For the signed-in person (auth.uid()) only,
--    only when app_private.evidence_switch_on('evidence_signup', them) and they are not on the Indonesia track.
--    A fixed list of keys, each with its own value check; the function picks the claim itself and upserts on
--    (user_id, key) with source 'signup' and their newest open pre-screening (when there is one):
--      job_start:band   {band: lt4 | 4to12 | gt12}           → job_start
--      pay_lands:where  {where: gcash | maya | bank | cash}  → pay_lands
--      debts:gcredit    {uses: yes | no | unsure}             → debts
--      debts:gscore     {status: cant | call}                 → debts  (stored with shown_in_call_needed: true)
--      seen:proof       {answer: ok | wrong, tries: 0..9}     → pay    (the "Here is what I see" recap)
--    A GScore that WAS read is written by the server's reader (check-loan-input, _shared/intakeRead.ts) with the
--    service role, never through here, so a borrower cannot type a number in: status 'read' is refused here.
-- 2) public.intake_save_read also takes card 'gscore' (the GScore screenshot read; service role only). The body is
--    otherwise the same as 20261129200000. DIFF LIVE BEFORE APPLYING: if the live function differs from that file,
--    stop and merge by hand.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function of its own.
-- ROLLBACK: drop function public.evidence_signup_save(text, jsonb); drop function app_private.evidence_signup_value(text, jsonb);
--           and re-create public.intake_save_read from 20261129200000 (rows with intake_reads.gscore are harmless).
-- Tests: supabase/tests/evidence_signup_save.test.sql.

-- 1) The value check: the stored value for a key, or null when the key or the value is not allowed ----------------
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
    when 'seen:proof' then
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

-- 2) The writer the phone calls ----------------------------------------------------------------------------------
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

-- 3) The GScore read is kept with the other card reads (service role only, as before) ----------------------------
create or replace function public.intake_save_read(p_id uuid, p_card text, p_read jsonb)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_card not in ('proof', 'bill', 'gcash', 'extra', 'gscore') or jsonb_typeof(p_read) <> 'object' or length(p_read::text) > 8000 then
    raise exception 'bad_read';
  end if;
  update public.pre_screenings
     set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object(p_card, p_read)
   where id = p_id and intake_flow;
  return found;
end;
$function$;
