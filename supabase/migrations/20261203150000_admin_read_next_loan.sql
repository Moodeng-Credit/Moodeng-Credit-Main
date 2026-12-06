-- Admin "Repaid → next loan" tab (2026-12-03): admins read the AI's "ready for the next loan?" verdicts and
-- the limit spins still waiting, so the tab can show them next to each repaid borrower. Read only.
drop policy if exists repay_next_loan_reads_admin_read on public.repay_next_loan_reads;
create policy repay_next_loan_reads_admin_read on public.repay_next_loan_reads
   for select to authenticated using ((select app_private.is_moodeng_admin()));

drop policy if exists limit_boost_spins_admin_read on public.limit_boost_spins;
create policy limit_boost_spins_admin_read on public.limit_boost_spins
   for select to authenticated using ((select app_private.is_moodeng_admin()));
