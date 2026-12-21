-- What a borrower still has to send, for their own screens (George, 2026-12-15: "the screens she needs to see must
-- ask these things too"). A parked request only said "Send my info", and a locked PDF was asked for on /documents only.
-- Read-only, the caller's own rows only:
--   amount   their request that waits off the board for info (null = none)
--   token    their open proof link; items = what it asks for, not sent yet
--   locked   their newest proof-of-income send waits for its PDF password (same rule as waitsForPassword in
--            _shared/incomeDocPassword.ts, 5 tries), with the file's name so they know which one
-- It does not mark the link as opened (get_proof_request does). Nobody turned down is asked for anything.
create or replace function public.my_info_needed()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with me as (
    select u.id from public.users u
    where u.id = auth.uid() and coalesce(u.loan_access_status::text, '') <> 'rejected'
  ),
  link as (
    select n.* from (
      select p.status, p.expires_at, p.token, p.items from public.proof_requests p join me on me.id = p.user_id
      order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) n
    where n.status = 'open' and n.expires_at > now()
  ),
  doc as (
    select n.* from (
      select d.id, d.files, d.decision, d.verdict, d.resend_reason, d.password_tries
      from public.income_documents d join me on me.id = d.user_id
      order by d.created_at desc limit 1) n
    where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected' and coalesce(n.password_tries, 0) < 5
  )
  select jsonb_build_object(
    'amount', (select l.loan_amount from public.loans l join me on me.id = l.borrower_user_id
               where l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null
               order by l.created_at desc limit 1),
    'token', (select token from link),
    'items', coalesce((select jsonb_agg(jsonb_build_object('label', i->>'label', 'hint', i->>'hint') order by o)
                       from link, jsonb_array_elements(link.items) with ordinality t(i, o)), '[]'::jsonb),
    'locked', (select jsonb_build_object('doc', doc.id, 'files', coalesce(
                 (select jsonb_agg(p.name order by p.name) from (
                    select distinct f->>'name' as name from jsonb_array_elements(doc.files) f
                    join public.locked_pdfs k on k.path = f->>'path' and k.opened_at is null) p where p.name is not null), '[]'::jsonb))
               from doc)
  );
$$;
revoke all on function public.my_info_needed() from public, anon;
grant execute on function public.my_info_needed() to authenticated;
