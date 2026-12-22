-- LAST MONTH'S FULL STATEMENT IS ENOUGH (George, 2026-12-23). SeaBank / MariBank, ShopeePay and CIMB make a statement
-- per calendar month, after the month ends: on 23 December there is no December file to send. The read
-- (check-loan-input, statementCoverage.monthShown) counts one PDF of the whole of last month as its 28 to 30 days; Send
-- must agree with it. Days this high with an older end only come from that rule: the usual count looks at the last 35
-- days, where 28 days or more always reach the last week or the week before it.
create or replace function public.statement_submit(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_status text;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id and s.user_id = v_uid;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status = 'open' then
    v_status := case
      when v_row.alternative is not null and v_row.alternative <> 'none' and v_row.files_count > 0 then 'alternative'
      -- Enough days AND the most recent week is not all missing (the same rule as the read, statementCoverage.ts).
      when coalesce(v_row.days_covered, 0) >= v_min and v_row.date_to >= v_today - 6 then 'complete'
      -- Or one PDF of the whole of last month (monthShown).
      when coalesce(v_row.days_covered, 0) >= v_min and exists (
        select 1 from jsonb_array_elements(coalesce(v_row.files, '[]'::jsonb)) f
         where f->>'mime' = 'application/pdf' and coalesce(f->>'problem', '') not in ('wrong_doc', 'unreadable', 'locked', 'upload_failed')
           and f->>'from' <= to_char(date_trunc('month', v_today) - interval '1 month', 'YYYY-MM-DD')
           and f->>'to' >= to_char(date_trunc('month', v_today) - interval '1 day', 'YYYY-MM-DD')) then 'complete'
      when v_row.that_is_all and v_row.files_count > 0 then 'partial'
      else null end;
    if v_status is null then
      raise exception 'not_enough' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set status = v_status, submitted_at = now() where s.id = p_id returning * into v_row;
    delete from public.borrower_statement_drafts d where d.statement_id = p_id;
    if v_status = 'alternative' then
      perform app_private.statement_intake_person(v_row);
    end if;
  end if;
  return jsonb_build_object(
    'status', v_row.status, 'income_in_php', v_row.income_in_php, 'days_covered', v_row.days_covered,
    'date_from', v_row.date_from, 'date_to', v_row.date_to, 'bet_total_php', v_row.bet_total_php,
    'bet_name', v_row.bet_names[1]);
end;
$function$;
