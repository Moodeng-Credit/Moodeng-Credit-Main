-- Follow-up questions after pre-screening: photos now go on the website link instead of the Messenger chat
-- (20261216190000_send_links, George 2026-12-16). While a round waits for their answers, what they add on the link is
-- also an answer of that round, the same as a photo sent in the chat was (preScreeningAsk.handlePreScreeningPhotos):
-- without this the round would close on them as "no answer". The 30-minute sweep reads it with their typed answers.
-- Same rule as waitingRow() there: asked in the last 24 hours, has its team card, no team decision, loop not stopped.

create or replace function app_private.send_link_answers_followup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select p.id into v_id from (
    select x.* from public.pre_screenings x
     where x.user_id = new.user_id and x.followup_sent_at is not null
     order by x.followup_sent_at desc limit 1
  ) p
  where p.followup_sent_at > now() - interval '24 hours'
    and p.followup_card is not null
    and p.team_decision is null
    and coalesce(p.asks->'_loop'->>'stopped', '') = '';
  if v_id is not null then
    update public.pre_screenings
       set followup_answers = coalesce(followup_answers, '[]'::jsonb) || (
         select jsonb_agg(jsonb_build_object('photo', f->>'path', 'at', to_jsonb(now())))
           from jsonb_array_elements(new.files) f)
     where id = v_id;
  end if;
  return null;
exception when others then
  -- Never stops a send: the paper itself is in and read either way.
  raise warning 'send link follow-up answer failed: %', sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.send_link_answers_followup() from public, anon, authenticated;

drop trigger if exists send_link_answers_followup on public.income_documents;
create trigger send_link_answers_followup
  after insert on public.income_documents
  for each row when (new.note = 'Sent on the website link')
  execute function app_private.send_link_answers_followup();

-- 10 files a send, as the chat took (a whole month of GCash screens is often more than 6: messengerPhotoIntake.MAX_FILES),
-- and 80 a link (8 sends a day). Nothing else in these two changed since 20261216190000.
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
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) not between 1 and 10 then
    raise exception 'send 1 to 10 files';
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
             where o.bucket_id = 'income-docs' and o.name like l.user_id::text || '/link-' || l.token || '/%') < 80
  );
$$;
