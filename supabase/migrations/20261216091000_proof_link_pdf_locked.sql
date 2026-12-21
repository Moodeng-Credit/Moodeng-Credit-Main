-- /proof/<token> opened without signing in (from the email): does this person's proof of income wait for a PDF
-- password? Yes or no only, for whoever holds the link, so the page can point them to /documents, where they sign in and
-- type it. Same rule as my_info_needed (20261216090000). Read-only; nobody turned down is asked.
create or replace function public.proof_link_pdf_locked(p_token text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select d.decision is null and d.verdict = 'resend' and d.resend_reason = 'password_protected' and coalesce(d.password_tries, 0) < 5
    from public.proof_requests p
    join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    join public.income_documents d on d.user_id = p.user_id
    where p.token = p_token and p.expires_at > now()
    order by d.created_at desc limit 1), false);
$$;
revoke all on function public.proof_link_pdf_locked(text) from public;
grant execute on function public.proof_link_pdf_locked(text) to anon, authenticated;
