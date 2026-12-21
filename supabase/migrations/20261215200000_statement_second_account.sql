-- A quiet account (2026-12-15): a history that shows little money (a full GCash month with ₱0 in was "All set")
-- still helps us, but it is not where their money moves. Before Send the phone asks once for the account they use
-- most (src/lib/statement/machine.ts askSecondAccount); its pages join the same statement.
--   second_account = the app they added (maya, bpi…), or 'none' = "This is the only one I use". Null = never asked.
-- The team card (supabase/functions/_shared/statementCard.ts) reads it.
--
-- DEPLOY ORDER: this migration first, then kyc-cross-check (its card selects the new column) and check-loan-input
-- (the read reply's `seen`). The app before the migration is safe: an unknown mark is refused and ignored.
--
-- statement_mark below is the LIVE body (pg_get_functiondef, 2026-12-15) with only the 'second_account' branch added.

alter table public.borrower_statements add column if not exists second_account text;

create or replace function public.statement_mark(p_id uuid, p_what text, p_value text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id and s.user_id = v_uid;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- The follow-up answer comes after Send (within the hour); everything else only while it is open.
  if p_what = 'followup' then
    if p_value is null or p_value not in ('bet_yes', 'bet_less', 'bet_more', 'bet_not_me') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if v_row.submitted_at is null or v_row.submitted_at < now() - interval '1 hour' then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set followup = p_value where s.id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  if v_row.status <> 'open' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if p_what = 'problem' then
    -- read_failed (fix round 2026-11-30): our read itself failed (an error / timeout, not the file) twice after
    -- the first try, and they went on; a person looks (the team line says "could not check").
    if p_value is null or p_value not in ('wrong_doc', 'unreadable', 'blank', 'other_name', 'locked', 'old', 'picker_blocked', 'no_screenshot', 'password_failed', 'upload_failed', 'read_failed') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s
       set problems = case when p_value = any (s.problems) then s.problems else s.problems || p_value end
     where s.id = p_id;
  elsif p_what = 'route' then
    if p_value is null or p_value not in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set route = p_value where s.id = p_id;
  elsif p_what = 'source_app' then
    if p_value is null or p_value !~ '^[a-z0-9_]{2,20}$' then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set source_app = p_value where s.id = p_id;
  elsif p_what = 'second_account' then
    -- Little money in the first account: the app they add as well, or 'none' ("This is the only one I use").
    if p_value is null or p_value !~ '^[a-z0-9_]{2,20}$' then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set second_account = p_value where s.id = p_id;
  elsif p_what = 'howto' then
    if p_value is null or p_value not in ('asked', 'idle_60s', 'wrong_doc') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set howto = coalesce(s.howto, p_value) where s.id = p_id;
  elsif p_what = 'that_is_all' then
    update public.borrower_statements s set that_is_all = true where s.id = p_id;
  elsif p_what = 'holder_mine' then
    update public.borrower_statements s set holder_said_mine = true where s.id = p_id;
  elsif p_what = 'alternative' then
    if p_value is null or p_value not in ('passbook', 'remittance', 'atm_receipts', 'employer_chat_deposits') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set alternative = p_value, route = 'alternative' where s.id = p_id;
  elsif p_what = 'no_statement' then
    -- "I can't do any of these" / "None of these": a person decides. Closes the statement.
    update public.borrower_statements s
       set status = 'no_statement', alternative = coalesce(s.alternative, 'none'), submitted_at = now()
     where s.id = p_id
     returning * into v_row;
    delete from public.borrower_statement_drafts d where d.statement_id = p_id;
    perform app_private.statement_intake_person(v_row);
    return jsonb_build_object('ok', true, 'status', 'no_statement');
  else
    raise exception 'bad_what' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;
