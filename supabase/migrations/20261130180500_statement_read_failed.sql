-- Statement step, fix round 2026-11-30 (browser run B2): statement_mark also takes problem 'read_failed'.
-- Additive on top of 20261130160500_statement_step.sql (which may already be applied): the same function, one
-- more allowed value. Until this runs the client's read_failed mark is refused (and ignored by the client), the
-- borrower still goes on, and the team card reads "🧾 no statement — none" instead of "🧾 could not check".
-- statement_save_read needs no change: read_failed is marked just before no_statement closes the row.

create or replace function public.statement_mark(p_id uuid, p_what text, p_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke all on function public.statement_mark(uuid, text, text) from public, anon;
grant execute on function public.statement_mark(uuid, text, text) to authenticated;
