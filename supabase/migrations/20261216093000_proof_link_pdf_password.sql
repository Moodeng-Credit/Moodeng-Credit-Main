-- A locked PDF sent through a proof link is asked about on the website too (George, 2026-12-15). Until now only the
-- Messenger chat asked. The password itself goes to check-loan-input {kind: 'proof_pdf_password'}.
--   app_private.link_pdf_waits(request)  that link's PDFs nothing opened yet: what they are (the asked item's words, never
--                                        the file name) and the tries left (shared with the chat, MAX_CHAT_TRIES = 10)
--   proof_link_locked(token)             the same for the /proof page, which needs no sign-in
--   my_info_needed()                     gains locked_link for the home screen and their paused request
-- With no tries left we ask for screenshots on /documents; the ask ends once a readable paper of that sort came in there.
create or replace function app_private.link_pdf_waits(p_request uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select case when count(*) > 0 then jsonb_build_object(
      'files', coalesce(jsonb_agg(distinct w.label) filter (where w.label is not null), '[]'::jsonb),
      'tries_left', greatest(0, 10 - min(w.tries))) end
  from (
    select k.tries, (select i->>'label' from jsonb_array_elements(p.files) f join jsonb_array_elements(p.items) i on i->>'id' = f->>'item'
                     where f->>'path' = k.path limit 1) as label, k.found_at, p.user_id
    from public.proof_requests p
    join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    join public.locked_pdfs k on k.bucket = 'proof-requests' and k.source_id = p.id and k.opened_at is null and k.found_at > now() - interval '14 days'
    where p.id = p_request and p.status in ('open', 'submitted')
  ) w
  where not exists (
    select 1 from public.income_documents d
    where d.user_id = w.user_id and d.created_at > w.found_at and d.status = 'done' and coalesce(d.verdict, 'resend') <> 'resend'
      and case when w.label ~* 'histor|gcash|maya|bank|remittance' then d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
               when w.label ~* 'payslip|your company' then d.doc_type in ('payslip', 'coe', 'contract', 'salary_notice')
               else false end);
$$;
revoke all on function app_private.link_pdf_waits(uuid) from public, anon, authenticated;

create or replace function public.proof_link_locked(p_token text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select app_private.link_pdf_waits(p.id) from public.proof_requests p where length(p_token) >= 20 and p.token = p_token;
$$;
revoke all on function public.proof_link_locked(text) from public;
grant execute on function public.proof_link_locked(text) to anon, authenticated;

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
               from doc),
    'locked_link', (select w.waits || jsonb_build_object('token', w.token) from (
        select p.token, app_private.link_pdf_waits(p.id) as waits, coalesce(p.sent_at, p.created_at) as at
        from public.proof_requests p join me on me.id = p.user_id
        where p.status in ('open', 'submitted')) w
      where w.waits is not null order by w.at desc limit 1)
  );
$$;
revoke all on function public.my_info_needed() from public, anon;
grant execute on function public.my_info_needed() to authenticated;
