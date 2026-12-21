-- Evidence record (team request, 2026-12-07): "Not sure" on the read-then-ask questions. A person who does not know who
-- sent a payment, where a cash-in came from, or whether a payslip deduction is still running can now say so instead of
-- guessing. Behind the evidence_signup switch (20261207100000; default off). No rule, limit, tier, score, pass mark or
-- decision reads these rows; the team sees "Not sure" in the Evidence view and a line for the call.
--
-- public.evidence_signup_answer is re-created from its CURRENT body (20261207150000_evidence_followups.sql), copied
-- whole. The ONLY change: the option whitelist also takes 'unsure' for the kinds sender, cash_in and deduct (it already
-- did for lump). 'unsure' is a plain option: no words (p_text) and no amount (p_amount) may come with it — the same
-- checks as before refuse them (bad_text / bad_amount). Additive: every call the old function took, this one takes the
-- same way, so the phone of today keeps working. Apply BEFORE the phone that shows "Not sure" ships.
-- DIFF LIVE BEFORE APPLYING: if the live function differs from 20261207150000, stop and merge by hand.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function of its own.
-- ROLLBACK: re-create public.evidence_signup_answer from 20261207150000_evidence_followups.sql (part 1 only). Rows
--           already saved with 'unsure' are harmless (the team view shows the option id); to remove them:
--           delete from public.borrower_evidence where value ->> 'option' = 'unsure'
--             and (key like 'income:sender:%' or key like 'income:cash_in:%' or key like 'debts:deduction:%');
-- Tests: supabase/tests/evidence_followups_unsure.test.sql.

create or replace function public.evidence_signup_answer(p_ask_id text, p_option text, p_text text default null, p_amount integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_card text;
  v_part text;
  v_kind text;
  v_ps uuid;
  v_read jsonb;
  v_ask jsonb;
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_key text;
  v_claim text;
  v_value jsonb;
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
  -- The ask id names the card and the kind: proof:s0..s2 (sender), c0..c2 (cash in), d0..d2 (deduction), proof:lump.
  if p_ask_id is null or p_ask_id !~ '^(proof|gcash|extra):([scd][0-2]|lump)$' then
    return jsonb_build_object('ok', false, 'reason', 'unknown_ask');
  end if;
  v_card := split_part(p_ask_id, ':', 1);
  v_part := split_part(p_ask_id, ':', 2);
  v_kind := case left(v_part, 1) when 's' then 'sender' when 'c' then 'cash_in' when 'd' then 'deduct' else 'lump' end;

  -- Their own newest open pre-screening's saved read for that card, and the ask on it.
  select p.id, p.intake_reads -> v_card into v_ps, v_read
    from public.pre_screenings p
   where p.user_id = v_me and p.status = 'open' and p.intake_flow
   order by p.created_at desc
   limit 1;
  if v_ps is null or v_read is null or jsonb_typeof(v_read) <> 'object' or jsonb_typeof(v_read -> 'asks' -> 'list') is distinct from 'array' then
    return jsonb_build_object('ok', false, 'reason', 'unknown_ask');
  end if;
  select x into v_ask from jsonb_array_elements(v_read -> 'asks' -> 'list') x
   where jsonb_typeof(x) = 'object' and x ->> 'id' = p_ask_id
   limit 1;
  if v_ask is null or v_ask ->> 'kind' is distinct from v_kind or jsonb_typeof(v_ask -> 'php') is distinct from 'number' then
    return jsonb_build_object('ok', false, 'reason', 'unknown_ask');
  end if;

  -- The option must be one of that question's; words only with "Something else"; an amount only for a lump loan / advance.
  if p_option is null or not (
       (v_kind = 'sender' and p_option in ('employer', 'customer', 'family', 'me', 'other', 'unsure'))
    or (v_kind = 'cash_in' and p_option in ('pay_cash', 'sales', 'lent', 'savings', 'other', 'unsure'))
    or (v_kind = 'deduct' and p_option in ('ongoing', 'ends_soon', 'finished', 'unsure'))
    or (v_kind = 'lump' and p_option in ('tax', 'loan', 'advance', 'unsure'))) then
    return jsonb_build_object('ok', false, 'reason', 'bad_option');
  end if;
  if p_option = 'other' then
    if v_text is null or length(v_text) > 80 then
      return jsonb_build_object('ok', false, 'reason', 'bad_text');
    end if;
  elsif p_text is not null then
    return jsonb_build_object('ok', false, 'reason', 'bad_text');
  end if;
  if p_amount is not null and not (v_kind = 'lump' and p_option in ('loan', 'advance') and p_amount between 1 and 9999999) then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;

  v_key := case v_kind
    when 'sender' then 'income:sender:' || v_card || ':' || right(v_part, 1)
    when 'cash_in' then 'income:cash_in:' || v_card || ':' || right(v_part, 1)
    when 'deduct' then 'debts:deduction:' || v_card || ':' || right(v_part, 1)
    else 'debts:deduction_lump:' || v_card
  end;
  v_claim := case
    when v_kind = 'sender' then 'pay'
    when v_kind = 'cash_in' and p_option = 'lent' then 'debts'
    when v_kind = 'cash_in' then 'pay'
    else 'debts'
  end;
  -- The facts come from the saved read only (the server wrote it); the phone sent ids, its own words and one amount.
  v_value := jsonb_build_object(
      'ask', p_ask_id,
      'card', v_card,
      'kind', v_kind,
      'option', p_option,
      'php', v_ask -> 'php',
      'date', case when jsonb_typeof(v_ask -> 'date') = 'string' then v_ask -> 'date' else 'null'::jsonb end,
      'label', case when jsonb_typeof(v_ask -> 'text') = 'string' then to_jsonb(left(v_ask ->> 'text', 60)) else 'null'::jsonb end,
      'path', case when jsonb_typeof(v_read -> 'path') = 'string' then to_jsonb(left(v_read ->> 'path', 200)) else 'null'::jsonb end)
    || case when p_option = 'other' then jsonb_build_object('text', v_text) else '{}'::jsonb end
    || case when p_amount is not null then jsonb_build_object('each_payday', p_amount) else '{}'::jsonb end;

  insert into public.borrower_evidence (user_id, pre_screening_id, claim, key, value, source)
  values (v_me, v_ps, v_claim, v_key, v_value, 'signup')
  on conflict (user_id, key) do update
     set value = excluded.value,
         claim = excluded.claim,
         source = 'signup',
         pre_screening_id = excluded.pre_screening_id,
         updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_signup_answer(text, text, text, integer) from public, anon;
grant execute on function public.evidence_signup_answer(text, text, text, integer) to authenticated;
