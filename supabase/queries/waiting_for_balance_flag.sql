-- Who may still wait only because a balance on their paper "does not follow" (2026-12-31)? Papers of the last 60 days sent on the form that nobody
-- decided, whose only serious mark is about the balance. Only reads. Ids, no names: open the page of each. "newer_yes" = a later paper of theirs was
-- approved, "account" = what we said about them since: then nothing waits for this one any more.
-- Which of them would lose the mark today: compare "paper" with kyc-cross-check {"form_balance_dry": 60}, "papers" where "now" has no running_balance.
with d as (
  select i.id, i.user_id, i.doc_type, i.created_at, i.verdict,
         (select array_agg(distinct f ->> 'code') from jsonb_array_elements(i.flags) f where f ->> 'severity' in ('red', 'orange')) as serious,
         exists (select 1 from jsonb_array_elements(case when jsonb_typeof(i.files) = 'array' then i.files else '[]'::jsonb end) f where f ->> 'mime' = 'application/pdf') as pdf
    from public.income_documents i
   where i.status = 'done' and i.decision is null and i.verdict is distinct from 'resend' and i.created_at > now() - interval '60 days' and jsonb_typeof(i.flags) = 'array'
)
select left(d.id::text, 8) as paper, d.user_id, d.doc_type, d.pdf, d.created_at::date as day, d.serious,
       d.serious <@ array['running_balance', 'balance_math', 'read_unreliable', 'read_slips', 'rows_incomplete'] as only_the_balance,
       u.loan_access_status as account,
       exists (select 1 from public.income_documents n where n.user_id = d.user_id and n.created_at > d.created_at and n.decision = 'approved') as newer_yes,
       exists (select 1 from public.loans l where l.borrower_user_id = d.user_id and l.loan_status = 'Requested' and l.funded_at is null) as request_open
  from d join public.users u on u.id = d.user_id
 where d.serious && array['running_balance', 'read_unreliable', 'read_slips']
 order by only_the_balance desc, request_open desc, d.created_at desc;
