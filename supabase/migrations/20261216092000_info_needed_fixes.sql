-- Fixes to my_info_needed (20261216090000) and proof_link_pdf_locked (20261216091000), from a review:
--   * a link the team opened again ("ask again") listed every paper, the sent ones too: now only the team's note;
--   * after the 5th wrong password both went quiet, so the screens said "our team is checking": the PDF still
--     waits, tries_left = 0 tells the screens to ask for screenshots instead.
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
      select p.status, p.expires_at, p.token, p.items, p.review, p.review_note from public.proof_requests p join me on me.id = p.user_id
      order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) n
    where n.status = 'open' and n.expires_at > now()
  ),
  doc as (
    select n.* from (
      select d.id, d.files, d.decision, d.verdict, d.resend_reason, d.password_tries
      from public.income_documents d join me on me.id = d.user_id
      order by d.created_at desc limit 1) n
    where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected'
  )
  select jsonb_build_object(
    'amount', (select l.loan_amount from public.loans l join me on me.id = l.borrower_user_id
               where l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null
               order by l.created_at desc limit 1),
    'token', (select token from link),
    'items', coalesce(
      (select jsonb_build_array(jsonb_build_object('label', 'One more thing for our team', 'hint', link.review_note))
       from link where link.review = 'ask_again' and coalesce(link.review_note, '') <> ''),
      (select jsonb_agg(jsonb_build_object('label', i->>'label', 'hint', i->>'hint') order by o)
       from link, jsonb_array_elements(link.items) with ordinality t(i, o)), '[]'::jsonb),
    'locked', (select jsonb_build_object('doc', doc.id, 'tries_left', greatest(0, 5 - coalesce(doc.password_tries, 0)), 'files', coalesce(
                 (select jsonb_agg(p.name order by p.name) from (
                    select distinct f->>'name' as name from jsonb_array_elements(doc.files) f
                    join public.locked_pdfs k on k.path = f->>'path' and k.opened_at is null) p where p.name is not null), '[]'::jsonb))
               from doc)
  );
$$;
revoke all on function public.my_info_needed() from public, anon;
grant execute on function public.my_info_needed() to authenticated;

create or replace function public.proof_link_pdf_locked(p_token text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select d.decision is null and d.verdict = 'resend' and d.resend_reason = 'password_protected'
    from public.proof_requests p
    join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    join public.income_documents d on d.user_id = p.user_id
    where p.token = p_token and p.expires_at > now()
    order by d.created_at desc limit 1), false);
$$;
revoke all on function public.proof_link_pdf_locked(text) from public;
grant execute on function public.proof_link_pdf_locked(text) to anon, authenticated;
