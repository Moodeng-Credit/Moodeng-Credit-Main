-- Old loan plan (20261224100000), George 2026-12-24: "everyone starts at the beginning now, $15".
--
-- 1. Starting a plan puts a limit above $15 back to $15 (a lower one stays: $10 is $10). It grows again like any
--    other limit. Undo gives the old limit back, without telling the borrower their limit went up.
-- 2. my_old_loan_plan also says what they can borrow, so the card shows their own numbers ($15 -> $17.50, $10 -> $12).
-- 3. admin_old_loan_plans also lists the limit now, before, and the start limit.
-- Plans already started are not touched. No table changes.

create or replace function app_private.old_loan_start_limit()
returns integer
language sql immutable set search_path = ''
as $$ select 15 $$;
revoke all on function app_private.old_loan_start_limit() from public, anon, authenticated;

-- What a new loan can be: before their yes, what it will be right after it; then what public.my_borrow_again offers.
create or replace function app_private.old_loan_borrow(p_user uuid, p_before_yes boolean)
returns numeric
language sql stable security definer set search_path = ''
as $$
   select floor(least(
             case when p_before_yes then least(app_private.effective_limit(u.cs), app_private.old_loan_start_limit())
                  else app_private.paced_limit_at(u.id, now(), true) end,
             c.cap_usd))
     from public.users u
     left join public.borrower_loan_caps c on c.user_id = u.id and not coalesce(c.soft, false)
    where u.id = p_user;
$$;
revoke all on function app_private.old_loan_borrow(uuid, boolean) from public, anon, authenticated;

create or replace function public.my_old_loan_plan(p_loan uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
   select jsonb_build_object(
      'status', case when p.status = 'active' and p.owed - s.paid <= 0 then 'done' else p.status end,
      'owed', x.owed,
      'paid', s.paid,
      'left', greatest(x.owed - s.paid, 0),
      'per_loan', p.per_loan,
      'extra', app_private.old_loan_extra(p.user_id, p_loan),
      -- what the card shows: the limit now, and what they can borrow (once they say yes, or by now)
      'limit', floor(app_private.effective_limit(u.cs)),
      'borrow', app_private.old_loan_borrow(p.user_id, p.status = 'offered'))
     from public.old_loan_plans p
     join public.loans l on l.id = p.old_loan_id
     join public.users u on u.id = p.user_id
     cross join lateral app_private.old_loan_plan_sums(p.id) s
     cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
    where p.user_id = auth.uid()
      and (p.status = 'active'
           or (p.status = 'offered' and l.loan_status::text = 'Lent' and l.repayment_status::text <> 'Paid' and l.refunded_at is null));
$$;

create or replace function app_private.start_old_loan_plan(p_plan uuid, p_via text, p_by uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan public.old_loan_plans;
   v_loan public.loans;
   v_owed numeric;
   v_cs integer;
begin
   select * into v_plan from public.old_loan_plans where id = p_plan for update;
   if not found or v_plan.status = 'cancelled' then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   if v_plan.status = 'active' then
      return; -- a second tap
   end if;
   select * into v_loan from public.loans where id = v_plan.old_loan_id for update;
   if v_loan.loan_status::text is distinct from 'Lent' or v_loan.repayment_status::text = 'Paid' or v_loan.refunded_at is not null then
      raise exception 'The old loan is not open any more.' using errcode = 'P0001';
   end if;
   v_owed := round(v_loan.total_repayment_amount - coalesce(v_loan.repaid_amount, 0), 2);
   if v_owed <= 0 then
      raise exception 'There is nothing left to pay on the old loan.' using errcode = 'P0001';
   end if;

   -- They start at the beginning: a higher limit goes back to the start limit, a lower one stays. Undo needs the old one.
   select u.cs into v_cs from public.users u where u.id = v_plan.user_id for update;

   update public.old_loan_plans
      set status = 'active', owed = v_owed, started_at = now(), started_via = p_via, updated_by = p_by,
          loan_before = jsonb_build_object('repayment_status', v_loan.repayment_status, 'repaid_amount', v_loan.repaid_amount, 'cs', v_cs)
    where id = v_plan.id;

   update public.loans
      set repayment_status = 'Paid',
          repaid_amount = total_repayment_amount,
          refunded_at = now(),
          refund_reason = 'Old loan plan: covered by Moodeng, paid back $' || to_char(v_plan.per_loan, 'FM999990.00') || ' with each new loan',
          refunded_by = p_by,
          offplatform_settled_at = now(),
          offplatform_settlement_note = 'Old loan plan',
          offplatform_settled_by = p_by
    where id = v_loan.id;

   if app_private.effective_limit(v_cs) > app_private.old_loan_start_limit() then
      update public.users set cs = app_private.old_loan_start_limit() where id = v_plan.user_id;
      insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
      values (p_by, 'credit_level_shift', 'users', v_plan.user_id,
         jsonb_build_object('from', v_cs, 'to', app_private.old_loan_start_limit(), 'note', 'Old loan plan: starts at the beginning'));
   end if;
end;
$$;

create or replace function public.admin_old_loan_plans(p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   return coalesce((
      select jsonb_agg(jsonb_build_object(
         'id', p.id, 'user_id', p.user_id,
         'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username, left(u.id::text, 8)),
         'username', u.username,
         'status', case when p.status = 'active' and x.owed - s.paid <= 0 then 'done'
                        when p.status = 'offered' and (l.repayment_status::text = 'Paid' or l.refunded_at is not null) then 'closed'
                        else p.status end,
         'owed', x.owed, 'paid', s.paid, 'left', greatest(x.owed - s.paid, 0), 'per_loan', p.per_loan,
         'offered_at', p.offered_at, 'started_at', p.started_at, 'started_via', p.started_via,
         'blocked', coalesce(u.loan_requests_blocked, false),
         'limit', floor(app_private.effective_limit(u.cs)),
         'limit_before', case when p.loan_before ->> 'cs' is not null then floor(app_private.effective_limit((p.loan_before ->> 'cs')::numeric)) end,
         'start_limit', app_private.old_loan_start_limit(),
         'old_loan', jsonb_build_object('id', l.id, 'tracking_id', l.tracking_id, 'amount', l.loan_amount,
            'total', l.total_repayment_amount, 'due_date', l.due_date, 'vault', l.vault_address is not null),
         'loans', coalesce((select jsonb_agg(jsonb_build_object('loan_id', n.id, 'amount', n.loan_amount, 'total', n.total_repayment_amount,
               'extra', a.amount, 'due_date', n.due_date, 'funded', n.funded_at is not null, 'paid', n.repayment_status::text = 'Paid')
               order by a.created_at desc)
             from public.old_loan_plan_loans a join public.loans n on n.id = a.loan_id
            where a.plan_id = p.id and app_private.old_loan_plan_counts(n)), '[]'::jsonb))
         order by p.offered_at desc, p.id)
        from public.old_loan_plans p
        join public.users u on u.id = p.user_id
        join public.loans l on l.id = p.old_loan_id
        cross join lateral app_private.old_loan_plan_sums(p.id) s
        cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
       where p.status <> 'cancelled' and (p_user is null or p.user_id = p_user)
   ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_old_loan_plan_set(p_plan uuid, p_action text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan public.old_loan_plans;
   v_cs integer;
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   if p_action = 'start' then
      perform app_private.start_old_loan_plan(p_plan, 'team', auth.uid());
      return;
   end if;
   if p_action is distinct from 'cancel' then
      raise exception 'Unknown action.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where id = p_plan for update;
   if not found or v_plan.status = 'cancelled' then
      return;
   end if;
   if v_plan.status = 'active' then
      if exists (select 1 from public.old_loan_plan_loans a join public.loans l on l.id = a.loan_id
                  where a.plan_id = v_plan.id and app_private.old_loan_plan_counts(l)) then
         raise exception 'A new loan already carries the extra, so this can''t be undone.' using errcode = 'P0001';
      end if;
      update public.loans
         set repayment_status = (v_plan.loan_before ->> 'repayment_status')::public.repayment_status,
             repaid_amount = coalesce((v_plan.loan_before ->> 'repaid_amount')::numeric, 0),
             refunded_at = null, refunded_by = null, offplatform_settled_at = null, offplatform_settled_by = null
       where id = v_plan.old_loan_id;
      update app_private.loan_private_notes set refund_reason = null, offplatform_settlement_note = null, updated_at = now()
       where loan_id = v_plan.old_loan_id;
      -- the limit they had, unless somebody changed it since; without the "your limit went up" message
      v_cs := (v_plan.loan_before ->> 'cs')::integer;
      if app_private.effective_limit(v_cs) > app_private.old_loan_start_limit() then
         perform set_config('moodeng.limit_claiming', '1', true);
         update public.users set cs = v_cs where id = v_plan.user_id and cs = app_private.old_loan_start_limit();
         if found then
            insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
            values (auth.uid(), 'credit_level_shift', 'users', v_plan.user_id,
               jsonb_build_object('from', app_private.old_loan_start_limit(), 'to', v_cs, 'note', 'Old loan plan undone'));
         end if;
         perform set_config('moodeng.limit_claiming', '', true);
      end if;
   end if;
   update public.old_loan_plans set status = 'cancelled', cancelled_at = now(), updated_by = auth.uid() where id = v_plan.id;
end;
$$;
