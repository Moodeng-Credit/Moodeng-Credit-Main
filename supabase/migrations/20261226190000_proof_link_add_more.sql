-- "Please submit it to the same link" (2026-12-26): a proof link the team sent takes more files after the first send too.
-- Before, it closed at the first send. The team asked for one more paper in the chat, and the borrower found a page with
-- no button. Only links a person made: the papers rule and the betting rule ask again by themselves.
--   proof_takes_more      the one rule: who may still add
--   add_more_proof        adds the files to one ask, counts as a new send (the team is told, our AI reads it again)
--   proof_request_open    lets those uploads in
--   proof_link_questions  tells the page (can_add)

create or replace function app_private.proof_takes_more(p_request uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.proof_requests r
    join public.users u on u.id = r.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    where r.id = p_request and r.status = 'submitted' and r.expires_at > now()
      and coalesce(r.created_by, '') not in ('Papers rule', 'Betting rule')
      and not app_private.link_asks(r.items, 'bet_promise')
      and jsonb_array_length(r.files) < 30
      and exists (select 1 from jsonb_array_elements(r.items) i where i->>'kind' = 'proof'));
$$;
revoke all on function app_private.proof_takes_more(uuid) from public;

create or replace function app_private.proof_request_open(p_token text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.proof_requests r
    where r.token = p_token
      and ((r.status = 'open' and r.expires_at > now())
        or (r.status = 'submitted' and app_private.link_pdf_waits(r.id) is not null)
        or (r.status = 'submitted' and exists (select 1 from jsonb_array_elements(app_private.proof_ask(r.id)->'open') q where q->>'kind' <> 'text'))
        or app_private.proof_takes_more(r.id))
  );
$$;

create or replace function public.proof_link_questions(p_token text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'ask', app_private.proof_ask(p.id),
    'can_add', app_private.proof_takes_more(p.id),
    'reading', p.status = 'submitted' and p.submitted_at > now() - interval '6 minutes'
               and coalesce((p.ai_ask->>'for')::int, 0) < p.submit_count
               and coalesce(u.loan_access_status::text, '') <> 'rejected'
               and app_private.link_pdf_waits(p.id) is null)
  from public.proof_requests p join public.users u on u.id = p.user_id
  where length(p_token) >= 20 and p.token = p_token
$$;

create or replace function public.add_more_proof(p_token text, p_item text, p_files jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare
  r public.proof_requests;
  f jsonb;
  clean jsonb := '[]'::jsonb;
begin
  if p_token is null or length(p_token) < 20 then raise exception 'link not found'; end if;
  select * into r from public.proof_requests where token = p_token for update;
  if not found then raise exception 'link not found'; end if;
  if not app_private.proof_takes_more(r.id) then raise exception 'link closed'; end if;
  if not exists (select 1 from jsonb_array_elements(r.items) i where i->>'id' = p_item and i->>'kind' = 'proof') then
    raise exception 'unknown item';
  end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) = 0 then raise exception 'no files'; end if;
  if jsonb_array_length(r.files) + jsonb_array_length(p_files) > 30 then raise exception 'too many files'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if (f->>'path') is null or left(f->>'path', length(p_token) + 1) <> p_token || '/'
       or exists (select 1 from jsonb_array_elements(r.files || clean) x where x->>'path' = f->>'path')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'proof-requests' and o.name = f->>'path') then
      raise exception 'file not found';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object(
      'item', p_item, 'path', f->>'path', 'name', left(coalesce(f->>'name', 'file'), 200), 'mime', f->>'mime', 'size', (f->>'size')::bigint));
  end loop;
  update public.proof_requests
  set files = r.files || clean, submitted_at = now(), submit_count = submit_count + 1
  where id = r.id;
  perform app_private.proof_request_call('proof_request', r.id);
end;
$$;
revoke all on function public.add_more_proof(text, text, jsonb) from public;
grant execute on function public.add_more_proof(text, text, jsonb) to anon, authenticated;
