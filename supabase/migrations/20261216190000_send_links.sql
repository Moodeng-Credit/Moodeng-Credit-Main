-- Papers go through the website, never the Messenger chat (George, 2026-12-16: "i want it to stop being sent to
-- messenger… it must be via the website… and if u can't do it via the website … it must be through chrome").
--
-- moodeng.app/send/<token>: one page where a borrower adds their papers with no sign-in, so it works in any
-- browser (Chrome opened from Facebook has none of Facebook's sign-in). The token belongs to one borrower and can
-- only ADD files: it signs nobody in and shows nothing about them except how their own send is going.
-- A send becomes an income document exactly like /documents (submit_income_document): same AI read, same team card.
--
-- Switch: telegram_bot_settings.website_uploads = 'on' | 'off' (no row = on). Off: no new links are made; the app
-- then offers the camera and "open this page in Chrome", and the bot keeps its old wording.

create table if not exists public.send_links (
  token text primary key default encode(extensions.gen_random_bytes(12), 'hex'),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Which row of the loan form's papers step this is for (paper_sends), or null = any paper.
  paper text check (paper is null or paper in ('papers_history', 'papers_payslips', 'papers_pay_lands')),
  -- Where the link was made: 'app' | 'bot'. For counting only.
  source text not null default 'app',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  opened_at timestamptz,
  sends integer not null default 0
);
create index if not exists send_links_user_idx on public.send_links (user_id, created_at desc);
alter table public.send_links enable row level security;
revoke all on public.send_links from public, anon, authenticated;
grant all on public.send_links to service_role;

create or replace function app_private.website_uploads_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select lower(trim(value)) from public.telegram_bot_settings where key = 'website_uploads'), 'on') <> 'off';
$$;

-- Can this person still add papers? Not a lender, and not someone we turned down: they are told "you don't need to send
-- anything more" (closedWords.ts, 2026-12-16), so no link is made for them and one they already have is closed.
create or replace function app_private.send_link_owner_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.users u
                  where u.id = p_user and u.user_role is distinct from 'lender'
                    and u.loan_access_status is distinct from 'rejected');
$$;

-- The borrower's live link (the same one again while it has 2 days left), or null: switch off, a lender, turned down.
create or replace function app_private.send_link_for(p_user uuid, p_paper text, p_source text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_paper text := case when p_paper in ('papers_history', 'papers_payslips', 'papers_pay_lands') then p_paper end;
  v_token text;
begin
  if p_user is null or not app_private.website_uploads_on() then
    return null;
  end if;
  if not app_private.send_link_owner_open(p_user) then
    return null;
  end if;
  select l.token into v_token from public.send_links l
   where l.user_id = p_user and l.paper is not distinct from v_paper and l.expires_at > now() + interval '2 days'
   order by l.created_at desc limit 1;
  if v_token is null then
    insert into public.send_links (user_id, paper, source) values (p_user, v_paper, left(coalesce(p_source, 'app'), 20))
    returning token into v_token;
  end if;
  return v_token;
end;
$$;

-- The app: the signed-in borrower's own link.
create or replace function public.my_send_link(p_paper text default null)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select app_private.send_link_for(auth.uid(), p_paper, 'app');
$$;

-- The bot (service role only): the link for a borrower it is talking to.
create or replace function public.send_link_for_user(p_user uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select app_private.send_link_for(p_user, null, 'bot');
$$;

-- Uploads: <user id>/link-<token>/<file> in income-docs, while the link is live, at most 40 files per link.
create or replace function app_private.send_link_takes(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.send_links l
     where l.token = substr(split_part(p_name, '/', 2), 6)
       and split_part(p_name, '/', 1) = l.user_id::text
       and split_part(p_name, '/', 2) like 'link-%'
       and split_part(p_name, '/', 4) = ''
       and l.expires_at > now()
       and app_private.send_link_owner_open(l.user_id)
       and (select count(*) from storage.objects o
             where o.bucket_id = 'income-docs' and o.name like l.user_id::text || '/link-' || l.token || '/%') < 40
  );
$$;

drop policy if exists "send links: upload to live link" on storage.objects;
create policy "send links: upload to live link" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'income-docs' and app_private.send_link_takes(name));

-- The page: is the link live, where do the files go, and how is the last send through THIS link going.
-- stage of the last send: 'checking' | 'got' | 'unclear' (read, but not usable: send a clearer one) | 'locked'.
create or replace function public.get_send_link(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.send_links;
  d public.income_documents;
  v_open boolean;
begin
  select * into l from public.send_links where token = p_token;
  if not found then
    return null;
  end if;
  if l.opened_at is null then
    update public.send_links set opened_at = now() where token = l.token;
  end if;
  select * into d from public.income_documents x
   where x.user_id = l.user_id and x.created_at >= l.created_at
     and x.files->0->>'path' like l.user_id::text || '/link-' || l.token || '/%'
   order by x.created_at desc limit 1;
  v_open := l.expires_at > now() and app_private.send_link_owner_open(l.user_id);
  return jsonb_build_object(
    'stage', case when v_open then 'open' else 'expired' end,
    'folder', case when v_open then l.user_id::text || '/link-' || l.token end,
    'paper', l.paper,
    'last', case when d.id is null then null else jsonb_build_object(
      'sent_at', d.created_at,
      'files', jsonb_array_length(d.files),
      'stage', case
        when d.status in ('pending', 'processing') then 'checking'
        when d.verdict = 'resend' and d.resend_reason = 'password_protected' then 'locked'
        when d.verdict = 'resend' then 'unclear'
        -- Read, or our own reader failed (a person looks): either way we have it, nothing to do again.
        else 'got' end
    ) end
  );
end;
$$;

-- Send: the same checks, read and daily cap as submit_income_document, for the link's owner.
create or replace function public.submit_send_link(p_token text, p_files jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.send_links;
  f jsonb;
  v_files jsonb := '[]'::jsonb;
  v_id uuid;
begin
  select * into l from public.send_links where token = p_token for update;
  if not found or l.expires_at <= now() or not app_private.send_link_owner_open(l.user_id) then raise exception 'link closed'; end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) not between 1 and 6 then
    raise exception 'send 1 to 6 files';
  end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if coalesce(f->>'path', '') not like l.user_id::text || '/link-' || l.token || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'income-docs' and o.name = f->>'path') then
      raise exception 'file not found';
    end if;
    v_files := v_files || jsonb_build_array(jsonb_build_object(
      'path', f->>'path', 'name', left(coalesce(f->>'name', 'file'), 200), 'mime', left(coalesce(f->>'mime', ''), 60),
      'size', case when f->>'size' ~ '^[0-9]{1,12}$' then (f->>'size')::bigint end));
  end loop;
  if (select count(*) from public.income_documents where user_id = l.user_id and created_at > now() - interval '1 day') >= 8 then
    raise exception 'too many sends today';
  end if;
  insert into public.income_documents (user_id, files, note) values (l.user_id, v_files, 'Sent on the website link')
  returning id into v_id;
  if l.paper is not null then
    insert into public.paper_sends (doc_id, user_id, paper) values (v_id, l.user_id, l.paper) on conflict (doc_id) do nothing;
  end if;
  update public.send_links set sends = sends + 1 where token = l.token;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1)
      || '/functions/v1/kyc-cross-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
    ),
    body := jsonb_build_object('income_doc', v_id),
    timeout_milliseconds := 150000
  );
end;
$$;

revoke all on function app_private.website_uploads_on() from public, anon, authenticated;
revoke all on function app_private.send_link_owner_open(uuid) from public, anon, authenticated;
revoke all on function app_private.send_link_for(uuid, text, text) from public, anon, authenticated;
revoke all on function app_private.send_link_takes(text) from public;
grant execute on function app_private.send_link_takes(text) to anon, authenticated;
revoke all on function public.my_send_link(text) from public, anon;
grant execute on function public.my_send_link(text) to authenticated;
revoke all on function public.send_link_for_user(uuid) from public, anon, authenticated;
grant execute on function public.send_link_for_user(uuid) to service_role;
revoke all on function public.get_send_link(text) from public;
grant execute on function public.get_send_link(text) to anon, authenticated;
revoke all on function public.submit_send_link(text, jsonb) from public;
grant execute on function public.submit_send_link(text, jsonb) to anon, authenticated;

insert into public.telegram_bot_settings (key, value) values ('website_uploads', 'on') on conflict (key) do nothing;
