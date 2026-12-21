-- Admin "Repaid → next loan" tab: admins see limit raises a borrower earned and hasn't claimed. Read only.
drop policy if exists limit_claims_admin_read on public.limit_claims;
create policy limit_claims_admin_read on public.limit_claims
   for select to authenticated using ((select app_private.is_moodeng_admin()));
