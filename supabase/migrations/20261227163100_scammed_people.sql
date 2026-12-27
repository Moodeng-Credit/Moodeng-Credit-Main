-- Admin -> Home, "Are people paying us back?" (George 2026-12-27): people who got scammed do not belong in those numbers.
--   * public.borrower_categories already holds the people in the program for scammed borrowers ('mahjid_program', it follows
--     old_loan_plans by itself). Not everyone who got scammed is in that program, so there is a second group, 'scammed',
--     set by the team on a person: Users -> Manage.
--   * Only the four numbers on Home read it (src/app/admin/repaymentData.ts). The person's loans, what they owe, their
--     reminders, the overdue counts and what they see all stay exactly as they are.
-- ROLLBACK: delete the 'scammed' rows, put the old check back and drop the function.
set lock_timeout = '5s';

alter table public.borrower_categories drop constraint if exists borrower_categories_category_check;
alter table public.borrower_categories add constraint borrower_categories_category_check check (category in ('mahjid_program', 'scammed'));
comment on table public.borrower_categories is 'Special groups of borrowers, for the team only. mahjid_program = has a row in old_loan_plans that is not cancelled. scammed = gave money to a scammer, set by the team. Both are left out of the repayment numbers on admin Home.';

-- Put someone in the group, or take them out. Kept in the team's change log.
create or replace function public.admin_set_scammed(p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   if p_on is null or not exists (select 1 from public.users u where u.id = p_user) then
      raise exception 'Person not found.' using errcode = 'P0001';
   end if;
   if p_on then
      insert into public.borrower_categories (user_id, category) values (p_user, 'scammed') on conflict do nothing;
   else
      delete from public.borrower_categories where user_id = p_user and category = 'scammed';
   end if;
   if found then
      insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
      values (auth.uid(), 'borrower_scammed', 'borrower_categories', p_user, p_user, jsonb_build_object('after', p_on));
   end if;
end;
$$;
revoke all on function public.admin_set_scammed(uuid, boolean) from public, anon;
grant execute on function public.admin_set_scammed(uuid, boolean) to authenticated;
