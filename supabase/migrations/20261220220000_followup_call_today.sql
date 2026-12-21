-- The follow-up helper may use the "Call today" list (George 2026-12-20: "let keyaa into the call today page").
-- Needs 20261220150000_followup_contract.sql and 20261220200000_call_queue.sql first. Run alone, stop here.
do $$
begin
  if to_regprocedure('app_private.followup_contract_for(uuid)') is null
     or to_regprocedure('app_private.call_page_allowed()') is null
     or to_regclass('public.call_outcomes') is null then
    raise exception 'Apply 20261220150000_followup_contract.sql and 20261220200000_call_queue.sql first';
  end if;
end $$;

-- Two pieces:
--   app_private.call_page_allowed()   admins, as before; and a follow-up helper (a row in app_private.followup_helpers)
--                                     whose contract is not waiting for her signature (same rule as her own lists:
--                                     no contract text at all = allowed; a text = she must have signed the newest).
--   app_private.followup_call_copy()  trigger on call_outcomes: a tap by a helper (reached / no answer / wrong number)
--                                     about someone who is on her lists is also saved as one of her contacts
--                                     (app_private.followup_contacts, channel 'call'), so her log, her "one try a
--                                     day" and her pay count it exactly like a call logged from her own tabs.
--                                     reached -> will_pay + the promised day; no_answer; wrong_number. A 'call'
--                                     contact of hers for that person from the last 30 minutes with no result yet
--                                     takes the result instead of a second row. Taps by admins, 'number_right'
--                                     rows and people who are not on her lists copy nothing. A failed copy never
--                                     blocks the tap.
-- Nothing else changes: the page's rows, the taps and the switch (call_queue) are 20261220200000's.
--
-- Safe to run twice. ROLLBACK:
--   drop trigger if exists call_outcomes_followup_copy on public.call_outcomes;
--   drop function if exists app_private.followup_call_copy();
--   then re-create app_private.call_page_allowed() from 20261220200000_call_queue.sql (admins only).

create or replace function app_private.call_page_allowed()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_contract jsonb;
begin
  if v_me is null then return false; end if;
  if app_private.is_moodeng_admin() then return true; end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then return false; end if;
  v_contract := app_private.followup_contract_for(v_me);
  return coalesce((v_contract ->> 'enabled')::boolean, false) = false
      or coalesce((v_contract ->> 'signed')::boolean, false);
exception when others then
  return false;
end;
$$;
revoke all on function app_private.call_page_allowed() from public, anon, authenticated;

create or replace function app_private.followup_call_copy()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_overdue boolean;
  v_soon boolean;
  v_left numeric;
  v_n integer;
  v_result text;
  v_id bigint;
begin
  if new.called_by is null or new.outcome not in ('reached', 'no_answer', 'wrong_number')
     or not exists (select 1 from app_private.followup_helpers h where h.user_id = new.called_by) then
    return new;
  end if;
  select count(*), coalesce(bool_or(o.is_overdue), false), coalesce(bool_or(o.is_soon), false),
         round(sum(o.total_left)::numeric, 2)
    into v_n, v_overdue, v_soon, v_left
  from app_private.followup_open_loans(new.called_by) o
  where o.user_id = new.user_id and (o.is_overdue or o.is_soon or o.is_new);
  if v_n = 0 then return new; end if;

  v_result := case new.outcome when 'reached' then 'will_pay' else new.outcome end;
  select c.id into v_id
  from app_private.followup_contacts c
  where c.helper_user_id = new.called_by and c.borrower_user_id = new.user_id and c.channel = 'call'
    and c.result is null and c.created_at >= now() - interval '30 minutes'
  order by c.created_at desc, c.id desc
  limit 1;
  if v_id is not null then
    update app_private.followup_contacts
       set result = v_result, promise_date = new.promised_on, note = nullif(btrim(coalesce(new.note, '')), ''), result_at = now()
     where id = v_id;
  else
    insert into app_private.followup_contacts
      (helper_user_id, borrower_user_id, channel, list, left_then, result, promise_date, note, result_at)
    values
      (new.called_by, new.user_id, 'call', case when v_overdue then 'overdue' when v_soon then 'soon' else 'new' end,
       v_left, v_result, new.promised_on, nullif(btrim(coalesce(new.note, '')), ''), now());
  end if;
  return new;
exception when others then
  raise warning 'followup_call_copy skipped: %', sqlerrm;
  return new;
end;
$$;
revoke all on function app_private.followup_call_copy() from public, anon, authenticated;

drop trigger if exists call_outcomes_followup_copy on public.call_outcomes;
create trigger call_outcomes_followup_copy
  after insert on public.call_outcomes
  for each row execute function app_private.followup_call_copy();
