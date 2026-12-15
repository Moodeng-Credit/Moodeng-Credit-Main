-- Fixes to 20261216093000 from its bug check (2026-12-15).
--   link_pdf_waits     a readable file sent through the link AFTER the locked one, for the same thing, ends the ask;
--                      so does a paper of that sort on /documents (a remittance or a COE too). Not on an expired link.
--   proof_link_locked  also {checking: true} while the files they just sent are still being looked at, so the page never
--                      says "nothing else to do" before we know
--   add_proof_files    screenshots of a PDF nobody can open, through the same link, no sign-in, also once it was sent.
--                      proof_request_open lets those uploads in only while a locked PDF waits.
--   proof_sent_elsewhere  a password that opened their PDF counts as an answer: after "Ask again" the proof guard removed
--                      the loan request although the PDF was open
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
    select 1 from public.income_documents d
    where d.user_id = w.user_id and d.created_at > w.found_at and d.status = 'done' and coalesce(d.verdict, 'resend') <> 'resend'
      and case when w.label ~* 'histor|gcash|maya|bank|remittance|abroad|arrives' then d.doc_type in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
               when w.label ~* 'payslip|your company|you earn' then d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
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
  select coalesce(app_private.link_pdf_waits(p.id),
    case when p.status = 'submitted' and p.submitted_at > now() - interval '2 minutes'
              and (p.ai_read is null or coalesce((p.ai_read->>'at')::timestamptz, '-infinity') < p.submitted_at)
              and exists (select 1 from jsonb_array_elements(p.files) f where f->>'mime' = 'application/pdf'
                          and not exists (select 1 from public.locked_pdfs k where k.bucket = 'proof-requests' and k.path = f->>'path'))
         then '{"checking": true}'::jsonb end)
  from public.proof_requests p where length(p_token) >= 20 and p.token = p_token;
$$;
revoke all on function public.proof_link_locked(text) from public;
grant execute on function public.proof_link_locked(text) to anon, authenticated;

create or replace function app_private.proof_request_open(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.proof_requests r
    where r.token = p_token
      and ((r.status = 'open' and r.expires_at > now()) or (r.status = 'submitted' and app_private.link_pdf_waits(r.id) is not null))
  );
$$;
revoke all on function app_private.proof_request_open(text) from public;
grant execute on function app_private.proof_request_open(text) to anon, authenticated;

create or replace function public.add_proof_files(p_token text, p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.proof_requests;
  f jsonb;
  v_item text;
  clean jsonb := '[]'::jsonb;
begin
  if p_token is null or length(p_token) < 20 then raise exception 'link not found'; end if;
  select * into r from public.proof_requests where token = p_token for update;
  if not found then raise exception 'link not found'; end if;
  if app_private.link_pdf_waits(r.id) is null then raise exception 'nothing waits'; end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) = 0 then raise exception 'no files'; end if;
  if jsonb_array_length(r.files) + jsonb_array_length(p_files) > 30 then raise exception 'too many files'; end if;
  -- They are pages of the PDF that waits (the first one found, when two do).
  select x->>'item' into v_item
  from public.locked_pdfs k join jsonb_array_elements(r.files) x on x->>'path' = k.path
  where k.bucket = 'proof-requests' and k.source_id = r.id and k.opened_at is null
    -- not one already answered by a readable file sent later
    and not exists (
      select 1 from jsonb_array_elements(r.files) y join storage.objects o on o.bucket_id = 'proof-requests' and o.name = y->>'path'
      where y->>'item' = x->>'item' and y->>'path' <> k.path and o.created_at > k.found_at
        and not exists (select 1 from public.locked_pdfs z where z.bucket = 'proof-requests' and z.path = y->>'path' and z.opened_at is null))
  order by k.found_at limit 1;
  if v_item is null then raise exception 'nothing waits'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if (f->>'path') not like p_token || '/%'
       or exists (select 1 from jsonb_array_elements(r.files) x where x->>'path' = f->>'path')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'proof-requests' and o.name = f->>'path') then
      raise exception 'file not found';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object(
      'item', v_item, 'path', f->>'path', 'name', left(coalesce(f->>'name', 'file'), 200), 'mime', f->>'mime', 'size', (f->>'size')::bigint));
  end loop;
  update public.proof_requests
  set files = r.files || clean, status = 'submitted', submitted_at = now(), submit_count = submit_count + 1
  where id = r.id;
  perform app_private.proof_request_call('proof_request', r.id);
end;
$$;
revoke all on function public.add_proof_files(text, jsonb) from public;
grant execute on function public.add_proof_files(text, jsonb) to anon, authenticated;

create or replace function app_private.proof_sent_elsewhere(p_user uuid, p_since timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.income_documents d where d.user_id = p_user and d.created_at > p_since)
      or exists (select 1 from public.messenger_attachments m
                 where m.user_id = p_user and coalesce(m.sent_at, m.created_at) > p_since and m.kind in ('image', 'file')
                   and m.skipped is distinct from 'not_relevant')
      or exists (select 1 from public.borrower_statements b
                 where b.user_id = p_user and b.submitted_at > p_since and b.context is distinct from 'loan_request')
      -- The password of a PDF they sent on a link: it is open now, for the team to look at.
      or exists (select 1 from public.locked_pdfs k
                 where k.user_id = p_user and k.bucket = 'proof-requests' and k.opened_at > p_since and k.opened_how in ('typed', 'chat'));
$$;
revoke all on function app_private.proof_sent_elsewhere(uuid, timestamptz) from public, anon, authenticated;
