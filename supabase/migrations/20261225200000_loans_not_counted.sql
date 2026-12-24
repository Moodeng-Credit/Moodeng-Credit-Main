-- Admin -> Users, "Late right now" (George 2026-12-25): not every late loan belongs in the late number.
--   * A loan the team marks here is left out of that number and named under it, with why:
--       separate      money kept apart for one person, not part of the lending we report on
--       written_down  we no longer expect it back
--       scam          we count it as a scam on us
--   * The mark is for the team's own pages only. The loan itself, what is owed, its due date, its reminders, the
--     vault and what the borrower sees all stay exactly as they are.
--   * Its own table, team only: borrowers can read their own rows in public.loans, so the mark must not live there.
--   * admin_loan_labels() also says whose money each open loan is (BitRepo's, our own, a lender's on the app), so
--     the page can label it. Read by src/app/admin/loanLabels.ts.

create table if not exists public.loan_not_counted (
   loan_id uuid primary key references public.loans(id) on delete cascade,
   kind text not null check (kind in ('separate', 'written_down', 'scam')),
   note text,
   marked_by uuid,
   marked_at timestamptz not null default now()
);

alter table public.loan_not_counted enable row level security;

drop policy if exists loan_not_counted_admin_read on public.loan_not_counted;
create policy loan_not_counted_admin_read on public.loan_not_counted
   for select to authenticated
   using ((select app_private.is_moodeng_admin()));

-- Read by the team only; written only through admin_set_loan_not_counted.
revoke all on public.loan_not_counted from public, anon, authenticated;
grant select on public.loan_not_counted to authenticated;

-- Whose money an open loan is, and its mark. One row for every real loan that is funded and not paid back.
create or replace function public.admin_loan_labels()
returns table (loan_id uuid, money text, not_counted text)
language sql
stable
security definer
set search_path = ''
as $$
   select l.id,
          case
             when l.vault_address is not null
                  or l.funding_method = 'credit_line'
                  or exists (select 1 from public.credit_facility_loans c where c.loan_id = l.id) then 'bitrepo'
             when l.lender_user_id in (select f.lender_user_id from public.credit_facilities f)
                  or l.lender_user_id in (select a.user_id from public.admin_users a where a.active) then 'own'
             else 'lender'
          end,
          n.kind
     from public.loans l
     left join public.loan_not_counted n on n.loan_id = l.id
    where app_private.is_moodeng_admin()
      and l.funded_at is not null
      and l.repayment_status is distinct from 'Paid'
      and coalesce(l.is_test, false) = false
      and l.refunded_at is null;
$$;
revoke all on function public.admin_loan_labels() from public, anon;
grant execute on function public.admin_loan_labels() to authenticated;

-- Set or clear the mark on one loan (p_kind null = count it again). Kept in the team's change log.
create or replace function public.admin_set_loan_not_counted(p_loan uuid, p_kind text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_borrower uuid;
   v_before text;
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   if p_kind is not null and p_kind not in ('separate', 'written_down', 'scam') then
      raise exception 'Unknown mark.' using errcode = 'P0001';
   end if;
   select l.borrower_user_id into v_borrower from public.loans l where l.id = p_loan;
   if not found then
      raise exception 'Loan not found.' using errcode = 'P0001';
   end if;
   select n.kind into v_before from public.loan_not_counted n where n.loan_id = p_loan;
   if v_before is not distinct from p_kind then
      return;
   end if;
   if p_kind is null then
      delete from public.loan_not_counted where loan_id = p_loan;
   else
      insert into public.loan_not_counted (loan_id, kind, note, marked_by, marked_at)
      values (p_loan, p_kind, nullif(trim(coalesce(p_note, '')), ''), auth.uid(), now())
      on conflict (loan_id) do update
         set kind = excluded.kind, note = excluded.note, marked_by = excluded.marked_by, marked_at = excluded.marked_at;
   end if;
   insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
   values (auth.uid(), 'loan_not_counted', 'loans', p_loan, v_borrower,
           jsonb_build_object('before', v_before, 'after', p_kind));
end;
$$;
revoke all on function public.admin_set_loan_not_counted(uuid, text, text) from public, anon;
grant execute on function public.admin_set_loan_not_counted(uuid, text, text) to authenticated;
