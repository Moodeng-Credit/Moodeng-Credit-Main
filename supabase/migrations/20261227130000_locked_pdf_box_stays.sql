-- A locked PDF on a proof link keeps its password box until the month is really there (George, 2026-12-27).
--
-- Somebody was asked for one month of history, sent a locked PDF, and then two screenshots of 8 days. Any later history
-- counted as "sent it another way", so the box went away: the PDF stayed closed, the month stayed missing, and nobody
-- asked for either. Now, for the fixed asks for a month or more of history (papers_history, and the call sheet's wallet,
-- bank and cf_bank), later histories replace the locked PDF only when together they span a month (27 days between the
-- first and last date: February has 28), or when a date could not be read (as before: a person looks). Every other ask,
-- the ones the team writes by hand included, is as it was.
--
-- Only the second "not exists" of app_private.link_pdf_waits changes. Read by /proof, Home, the stuck list.

create or replace function app_private.link_pdf_waits(p_request uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select case when count(*) > 0 then jsonb_build_object(
      'files', coalesce(jsonb_agg(distinct w.label) filter (where w.label is not null), '[]'::jsonb),
      'tries_left', greatest(0, 10 - min(w.tries))) end
  from (
    select k.tries, k.found_at, p.user_id, p.files, f.item, k.path,
           (select i->>'label' from jsonb_array_elements(p.items) i where i->>'id' = f.item limit 1) as label
    from public.proof_requests p
    join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    join public.locked_pdfs k on k.bucket = 'proof-requests' and k.source_id = p.id and k.opened_at is null and k.found_at > now() - interval '14 days'
    left join lateral (select x->>'item' as item from jsonb_array_elements(p.files) x where x->>'path' = k.path limit 1) f on true
    where p.id = p_request and (p.status = 'submitted' or (p.status = 'open' and p.expires_at > now()))
  ) w
  where not exists (
    select 1 from jsonb_array_elements(w.files) x
    join storage.objects o on o.bucket_id = 'proof-requests' and o.name = x->>'path'
    where x->>'item' = w.item and x->>'path' <> w.path and o.created_at > w.found_at
      and not exists (select 1 from public.locked_pdfs z where z.bucket = 'proof-requests' and z.path = x->>'path' and z.opened_at is null))
  and not exists (
    select 1 from (
      select case when pg_input_is_valid(d.extracted->>'period_start', 'date') then (d.extracted->>'period_start')::date end as from_day,
             case when pg_input_is_valid(d.extracted->>'period_end', 'date') then (d.extracted->>'period_end')::date end as to_day
      from public.income_documents d
      where d.user_id = w.user_id and d.created_at > w.found_at and d.status = 'done' and coalesce(d.verdict, 'resend') <> 'resend'
        and case when w.label ~* 'histor|gcash|maya|bank|remittance|abroad|arrives' then d.doc_type in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
                 when w.label ~* 'payslip|your company|you earn' then d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
                 else false end) d
    having count(*) > 0
       and (coalesce(w.item, '') not in ('papers_history', 'wallet', 'bank', 'cf_bank')
            or bool_or(d.from_day is null or d.to_day is null)
            or max(d.to_day) - min(d.from_day) >= 27));
$$;
revoke all on function app_private.link_pdf_waits(uuid) from public, anon, authenticated;
