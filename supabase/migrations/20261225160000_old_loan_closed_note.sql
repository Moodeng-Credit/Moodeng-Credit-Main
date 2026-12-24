-- Old loan plan: the old loan is closed, not refunded (George, 2026-12-24: "we dont refund those loans we just cloe them
-- and put an ote that they still need to be repaid").
--
-- 1. The team note writes itself. While a plan is active and something is left, the person has one open note in
--    public.team_notes (source 'old_loan') with what is left. It follows the repayments, and is done when the old loan
--    is paid or the plan is undone. A note somebody marked done by hand stays done.
-- 2. The changes log. Starting a plan logged two rows, "repaid" and "refunded", and the team card kept whichever landed
--    last. Now it is one row, marked old_loan_plan, and the card says "closed, still to repay" (_shared/stateEvents.ts).
-- 3. The six notes added by hand on Dec 24 become this kind, so they follow the repayments too.
-- No loan, limit or borrower message changes. Undo: drop the two triggers, delete the 'old_loan' notes, and put back
-- private.log_loan_state_events from 20261011170000.

alter table public.team_notes drop constraint if exists team_notes_source_check;
alter table public.team_notes add constraint team_notes_source_check check (source in ('approved', 'person', 'old_loan'));

update public.team_notes n set source = 'old_loan'
 where n.source = 'person' and n.made_by is null and n.done_at is null
   and n.lines -> 0 ->> 'text' like 'Old loan closed on % not refunded. They still need to repay it: %'
   and exists (select 1 from public.old_loan_plans p where p.user_id = n.user_id and p.status = 'active');

-- What the note says now; null = no note (not started, undone, or all paid).
create or replace function app_private.old_loan_note_text(p_plan uuid)
returns text
language sql stable security definer set search_path = ''
as $$
   select 'Old loan closed on ' || to_char(p.started_at at time zone 'Asia/Bangkok', 'Mon FMDD') || ', not refunded. They still need to repay it: $'
          || to_char(p.owed - s.paid, 'FM999990.00') || case when s.paid > 0 then ' left of $' || to_char(p.owed, 'FM999990.00') else '' end
          || ', $' || regexp_replace(to_char(p.per_loan, 'FM999990.00'), '\.00$', '') || ' with each new loan (Mahjid program).'
     from public.old_loan_plans p
     cross join lateral app_private.old_loan_plan_sums(p.id) s
    where p.id = p_plan and p.status = 'active' and p.owed - s.paid > 0;
$$;
revoke all on function app_private.old_loan_note_text(uuid) from public, anon, authenticated;

-- Puts the note in step with the plan. Never stops a plan or a repayment.
create or replace function app_private.sync_old_loan_note(p_plan uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan public.old_loan_plans;
   v_text text := app_private.old_loan_note_text(p_plan);
   v_lines jsonb;
begin
   select * into v_plan from public.old_loan_plans where id = p_plan;
   if not found then return; end if;
   if v_text is null then
      update public.team_notes set done_at = now() where user_id = v_plan.user_id and source = 'old_loan' and done_at is null;
      return;
   end if;
   v_lines := jsonb_build_array(jsonb_build_object('key', 'old_loan', 'text', v_text));
   update public.team_notes set lines = v_lines where user_id = v_plan.user_id and source = 'old_loan' and done_at is null;
   if found then return; end if;
   if exists (select 1 from public.team_notes where user_id = v_plan.user_id and source = 'old_loan' and done_by is not null
                 and created_at >= v_plan.started_at) then
      return; -- somebody marked it done
   end if;
   insert into public.team_notes (user_id, source, lines) values (v_plan.user_id, 'old_loan', v_lines);
exception when others then
   raise warning 'sync_old_loan_note(%): %', p_plan, sqlerrm;
end;
$$;
revoke all on function app_private.sync_old_loan_note(uuid) from public, anon, authenticated;

create or replace function app_private.tg_old_loan_note()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan uuid;
begin
   if tg_table_name = 'old_loan_plans' then
      perform app_private.sync_old_loan_note(new.id);
   else
      -- a new loan that carries the extra was repaid, refunded or put back
      select a.plan_id into v_plan from public.old_loan_plan_loans a where a.loan_id = new.id;
      if v_plan is not null then
         perform app_private.sync_old_loan_note(v_plan);
      end if;
   end if;
   return null;
exception when others then
   raise warning 'tg_old_loan_note: %', sqlerrm;
   return null;
end;
$$;
revoke all on function app_private.tg_old_loan_note() from public, anon, authenticated;

drop trigger if exists old_loan_plans_note on public.old_loan_plans;
create trigger old_loan_plans_note after insert or update of status on public.old_loan_plans
   for each row execute function app_private.tg_old_loan_note();

drop trigger if exists zz_old_loan_note on public.loans;
create trigger zz_old_loan_note after update of repayment_status, refunded_at on public.loans
   for each row when (old.repayment_status is distinct from new.repayment_status or old.refunded_at is distinct from new.refunded_at)
   execute function app_private.tg_old_loan_note();

-- Active plans get theirs now (the six from Dec 24 already have one: it is only updated).
select app_private.sync_old_loan_note(p.id) from public.old_loan_plans p where p.status = 'active';

-- As on live before this, plus v_old_loan.
create or replace function private.log_loan_state_events()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  admin_actor text := private.state_event_admin_actor();
  lender_name text;
  refunder text;
  was_overdue boolean;
  v_old_loan boolean; -- closed by the old loan plan: both times are stamped at once, a real refund never does that
begin
  if tg_op = 'DELETE' then
    perform private.log_state_event('loan', old.id::text, old.borrower_user_id,
      lower(old.loan_status::text), 'deleted', admin_actor,
      jsonb_build_object('tracking_id', old.tracking_id));
    return old;
  end if;
  v_old_loan := old.refunded_at is null and new.refunded_at is not null and new.refunded_at is not distinct from new.offplatform_settled_at;
  if old.loan_status is distinct from new.loan_status and new.loan_status::text = 'Lent' then
    select '@' || username into lender_name from public.users where id = new.lender_user_id;
    perform private.log_state_event('loan', new.id::text, new.borrower_user_id,
      'requested', 'funded', coalesce(admin_actor, lender_name),
      jsonb_build_object('lender_user_id', new.lender_user_id, 'lender', lender_name, 'tracking_id', new.tracking_id));
  end if;
  if not v_old_loan and old.repayment_status is distinct from new.repayment_status and new.repayment_status::text in ('Paid', 'Partial') then
    was_overdue := new.due_date is not null and new.due_date < coalesce(new.repaid_at, now());
    perform private.log_state_event('loan', new.id::text, new.borrower_user_id,
      lower(coalesce(old.repayment_status::text, 'unpaid')),
      case when new.repayment_status::text = 'Paid' then 'repaid' else 'partial' end,
      admin_actor,
      jsonb_build_object('late', was_overdue, 'repaid_amount', new.repaid_amount, 'tracking_id', new.tracking_id));
  end if;
  if old.refunded_at is null and new.refunded_at is not null then
    select display_name into refunder from public.admin_users where user_id = new.refunded_by limit 1;
    perform private.log_state_event('loan', new.id::text, new.borrower_user_id,
      lower(coalesce(new.repayment_status::text, 'unpaid')), 'refunded', coalesce(admin_actor, refunder),
      jsonb_build_object('reason', new.refund_reason, 'tracking_id', new.tracking_id)
        || case when v_old_loan then '{"old_loan_plan": true}'::jsonb else '{}'::jsonb end);
  end if;
  return new;
end;
$function$;
