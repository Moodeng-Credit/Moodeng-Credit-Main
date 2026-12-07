-- Evidence record, phase 2b (team request, 2026-12-07): read, then ask. After a sign-up document is read, the borrower
-- gets up to 3 tap questions per document that the read cannot answer itself (who a big sender is, where cash put in
-- came from, whether a loan deduction on a payslip is still being paid). Behind the evidence_signup switch
-- (20261207100000; default off). No rule, limit, tier, score, pass mark or decision reads these rows.
--
-- The questions come from facts the SERVER worked out from the read and kept on the saved read
-- (pre_screenings.intake_reads.<card>.asks = {list: [{id, kind, php, date, text}], employer}; written by
-- check-loan-input → _shared/intakeRead.ts with the service role, only when the switch is on for that person).
--
-- 1) public.evidence_signup_answer(p_ask_id, p_option, p_text, p_amount) → jsonb {ok, reason?}. For the signed-in
--    person (auth.uid()) only, only when app_private.evidence_switch_on('evidence_signup', them) and not on the
--    Indonesia track. It takes ONLY the ask id, the option id, the "Something else" words (1–80 characters, only with
--    option 'other') and, for "A loan I am paying" / "A cash advance" on the lump question, the peso amount each payday
--    (optional, 1–9,999,999). It finds the ask in THAT person's newest open pre-screening's saved read and copies the
--    facts shown (amount, date, sender / label, the read's file) from there into the row: a tampered phone cannot
--    plant an amount, a sender or a date. Unknown ask ids and options are refused. Rows (upsert on user_id, key; source
--    'signup'):
--      income:sender:<card>:<n>     F-SENDER   claim pay   option employer | customer | family | me | other
--      income:cash_in:<card>:<n>    F-CASHIN   claim pay (debts for 'lent')   pay_cash | sales | lent | savings | other
--      debts:deduction:<card>:<n>   F-DEDUCT   claim debts  ongoing | ends_soon | finished
--      debts:deduction_lump:<card>  F-DEDUCT-LUMP claim debts  tax | loan | advance | unsure (+ amount for loan / advance)
-- 2) public.intake_save_read: a card read again clears that card's old follow-up answers and its job_start:paper row
--    (the start date a paper printed, written by the server), so no row points at a document that is gone. The rest
--    of the body is the same as 20261207120000. DIFF LIVE BEFORE APPLYING: if the live function differs from that
--    file, stop and merge by hand. With the switch off there are no such rows, so nothing is deleted.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function of its own (check-loan-input must be redeployed
-- for the asks to be written; until then nothing is asked).
-- ROLLBACK: drop function public.evidence_signup_answer(text, text, text, integer);
--           and re-create public.intake_save_read from 20261207120000 (rows already written are harmless; to remove them:
--           delete from public.borrower_evidence where key like 'income:sender:%' or key like 'income:cash_in:%'
--              or key like 'debts:deduction%' or key = 'job_start:paper';).
-- Tests: supabase/tests/evidence_followups.test.sql.

-- 1) The answer the phone sends ------------------------------------------------------------------------------------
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
       (v_kind = 'sender' and p_option in ('employer', 'customer', 'family', 'me', 'other'))
    or (v_kind = 'cash_in' and p_option in ('pay_cash', 'sales', 'lent', 'savings', 'other'))
    or (v_kind = 'deduct' and p_option in ('ongoing', 'ends_soon', 'finished'))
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

-- 2) A card read again: its old follow-up answers (and the paper date from it) go ---------------------------------
create or replace function public.intake_save_read(p_id uuid, p_card text, p_read jsonb)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
  v_saved boolean;
begin
  if p_card not in ('proof', 'bill', 'gcash', 'extra', 'gscore') or jsonb_typeof(p_read) <> 'object' or length(p_read::text) > 8000 then
    raise exception 'bad_read';
  end if;
  update public.pre_screenings
     set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object(p_card, p_read)
   where id = p_id and intake_flow
  returning user_id into v_user;
  v_saved := found;
  -- EVIDENCE (read-then-ask): the answers about the document this card had before are about a document that is gone.
  if v_saved and v_user is not null and p_card in ('proof', 'gcash', 'extra') then
    delete from public.borrower_evidence e
     where e.user_id = v_user
       and (e.key like 'income:sender:' || p_card || ':%'
         or e.key like 'income:cash_in:' || p_card || ':%'
         or e.key like 'debts:deduction:' || p_card || ':%'
         or e.key = 'debts:deduction_lump:' || p_card
         or (e.key = 'job_start:paper' and e.value ->> 'card' = p_card));
  end if;
  return v_saved;
end;
$function$;

-- As in 20261129200000: the service role only (restated; create or replace keeps the live grants anyway).
revoke all on function public.intake_save_read(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.intake_save_read(uuid, text, jsonb) to service_role;
