-- DRY RUN for 20270101233000_locked_pdfs_end.sql: what the first sweep of lockedPdfEnd.ts will write. Only reads; runs before and after the migration.
-- asked = asked_elsewhere_at, told = team_told_at, TELL = one line to the team, now. Nobody turned down is in it, nothing older than 14 days, and
-- no borrower gets a message.
with l as (
  select k.* from public.locked_pdfs k join public.users u on u.id = k.user_id
   where k.opened_at is null and k.found_at between now() - interval '14 days' and now() - interval '30 minutes' and coalesce(u.loan_access_status::text, '') <> 'rejected')
select left(l.user_id::text, 8) as person, l.source, l.found_at::date as found, case l.source
  when 'income_doc' then (select case when d.decision is not null then 'told' when d.status in ('pending', 'processing') then 'wait'
      when d.verdict = 'resend' and d.resend_reason = 'password_protected' then
        case when exists (select 1 from public.income_documents x where x.user_id = d.user_id and x.created_at > d.created_at) then 'TELL' else 'asked' end
      when d.error ~* 'password-protected' then 'told' else 'TELL' end from public.income_documents d where d.id = l.source_id)
  when 'statement' then (select case when s.submitted_at is null then 'asked'
      when (s.unlock = 'failed' or 'locked' = any (s.problems)) and s.team_posted_at is not null then 'told' else 'TELL' end from public.borrower_statements s where s.id = l.source_id)
  when 'proof_request' then (select case when l.asked_at is not null then 'nothing (asked)' when p.status = 'submitted' or (p.status = 'open' and p.expires_at > now()) then 'asked'
      when p.reviewed_at is not null then 'told' else 'TELL' end from public.proof_requests p where p.id = l.source_id)
  when 'pre_screening' then (select case when l.asked_at is not null then 'nothing (asked)' when p.grade ->> 'pdf_unlock_asked_at' is not null then 'asked'
      when p.team_decision is not null then 'told' else 'TELL' end from public.pre_screenings p where p.id = l.source_id) end as ends
from l order by l.found_at;
