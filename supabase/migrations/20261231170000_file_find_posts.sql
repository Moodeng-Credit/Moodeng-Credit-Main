-- One short post to the team for a new file with something to look at (George, 2026-12-31: "My only concern is we may not
-- be aware or get notified", then: "One short post per new file, AI or can't-be-real findings only, never twice").
--
-- The three lines on a file (public.file_checks, docs/FILE_CHECKS.md) only show in the admin. A find on a NEW file now also
-- goes to the team's chat, once. It decides nothing: it only tells.
--
-- 1) public.file_find_posts: the files that were told, by their content (etag). The same content never posts again, also
--    when it is sent again or read again.
-- 2) public.take_file_finds(p_limit, p_claim): the new files to tell now. A file counts when
--      - one of its lines is "look" or "bad" on AI, or "bad" on anything (a "look" on numbers or dates alone does not post);
--      - it was saved in the last 3 days, and after the day this went live (file_find_posts_from): no post for old files that
--        are read again;
--      - it belongs to somebody with an account.
--    At most 3 posts about one person in 24 hours: twenty screenshots sent at once must not fill the chat. The rest of that
--    person's files are marked as told without a post; the admin still shows every one of them.
--    p_claim true = they are marked as told in the same step, so two runs never tell one file twice. false = only looks.
-- 3) public.untake_file_finds(p_etags): a post that did not go out is free again for the next run.
-- 4) Switch telegram_bot_settings.file_find_posts: 'on'. 'off' stops the posts at once.
-- 5) One row in team_post_rules, so the post is counted and marked as the other "please look" posts are.
--
-- The post itself: supabase/functions/_shared/fileFindPosts.ts, started every 15 minutes by loan-weekly-digest.
--
-- Undo: update public.telegram_bot_settings set value = 'off' where key = 'file_find_posts';
--       drop function public.take_file_finds(integer, boolean), public.untake_file_finds(text[]); drop table public.file_find_posts;
--       delete from public.team_post_rules where pattern = '^👀 A file to look at: ';

create table if not exists public.file_find_posts (
  etag text primary key,
  user_id uuid,
  told_at timestamptz not null default now()
);
alter table public.file_find_posts enable row level security;
revoke all on table public.file_find_posts from public, anon, authenticated;

insert into public.telegram_bot_settings (key, value, description) values
  ('file_find_posts', 'on', 'One team post for a new file with an AI find or a "can''t be real" find (file_checks). off = no posts.'),
  ('file_find_posts_from', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
   'Files saved before this moment never get a file-find post.')
on conflict (key) do nothing;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, note)
select 26, '^👀 A file to look at: ', 'act', 'files to look at', false, true,
       'A new file with an AI find or a "can''t be real" find (fileFindPosts.ts).'
where not exists (select 1 from public.team_post_rules where pattern = '^👀 A file to look at: ');

create or replace function public.take_file_finds(p_limit integer default 5, p_claim boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on text;
  v_from timestamptz;
  v_out jsonb;
begin
  select lower(btrim(value, E' "\n\r\t')) into v_on from public.telegram_bot_settings where key = 'file_find_posts';
  if p_claim and coalesce(v_on, 'off') <> 'on' then
    return '[]'::jsonb;
  end if;
  begin
    select nullif(btrim(value, E' "\n\r\t'), '')::timestamptz into v_from
    from public.telegram_bot_settings where key = 'file_find_posts_from';
  exception when others then
    v_from := null;
  end;
  -- No start day = nothing is new.
  if v_from is null then
    return '[]'::jsonb;
  end if;

  with finds as (
    select c.etag,
           jsonb_agg(jsonb_build_object('kind', c.kind, 'state', c.state, 'reason', c.reason)
                     order by (c.state = 'bad') desc, array_position(array['ai', 'numbers', 'dates'], c.kind)) as lines
    from public.file_checks c
    where ((c.kind = 'ai' and c.state in ('look', 'bad')) or c.state = 'bad')
      and not exists (select 1 from public.file_find_posts p where p.etag = c.etag)
    group by c.etag
  ), files as (
    -- One copy of the file: the one a paper was made of before a copy from the chat, the oldest first.
    select distinct on (f.etag) f.etag, f.lines, o.bucket_id, o.name, o.created_at
    from finds f
    join storage.objects o on btrim(o.metadata ->> 'eTag', '"') = f.etag
    where o.bucket_id in ('income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments')
      and o.created_at > greatest(now() - interval '3 days', v_from)
    order by f.etag, (o.bucket_id = 'messenger-attachments'), o.created_at
  ), who as (
    select f.*,
           case f.bucket_id
             when 'income-docs' then (select u.id from public.users u where u.id::text = split_part(f.name, '/', 1))
             when 'pre-screenings' then (select p.user_id from public.pre_screenings p where p.token = split_part(f.name, '/', 1) limit 1)
             when 'proof-requests' then (select p.user_id from public.proof_requests p where p.token = split_part(f.name, '/', 1) limit 1)
             else (select m.user_id from public.messenger_attachments m where m.path = f.name and m.user_id is not null limit 1)
           end as user_id,
           coalesce(
             (select s.doc_type from public.document_scans s where s.paths @> array[f.name] order by s.created_at desc limit 1),
             (select d.doc_type from public.income_documents d
               where d.files @> jsonb_build_array(jsonb_build_object('path', f.name)) order by d.created_at desc limit 1)
           ) as doc_type
    from files f
  ), ranked as (
    select w.*,
           (select count(*) from public.file_find_posts p
             where p.user_id = w.user_id and p.told_at > now() - interval '24 hours') as told_today,
           row_number() over (partition by w.user_id order by w.created_at) as nth
    from who w
    where w.user_id is not null
  ), picked as (
    select * from ranked where told_today + nth <= 3
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 5), 20))
  ), quiet as (
    -- Past the third post about one person in a day: marked as told, not posted.
    insert into public.file_find_posts (etag, user_id)
    select etag, user_id from ranked where p_claim and told_today + nth > 3
    on conflict (etag) do nothing
    returning etag
  ), claimed as (
    insert into public.file_find_posts (etag, user_id)
    select etag, user_id from picked where p_claim
    on conflict (etag) do nothing
    returning etag
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'etag', p.etag, 'user_id', p.user_id, 'bucket', p.bucket_id, 'path', p.name,
           'sent_at', p.created_at, 'doc_type', p.doc_type, 'lines', p.lines) order by p.created_at), '[]'::jsonb)
  into v_out
  from picked p
  where not p_claim or p.etag in (select c.etag from claimed c);
  return v_out;
end;
$$;

create or replace function public.untake_file_finds(p_etags text[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.file_find_posts where etag = any (p_etags) and told_at > now() - interval '15 minutes';
$$;

revoke all on function public.take_file_finds(integer, boolean) from public, anon, authenticated;
revoke all on function public.untake_file_finds(text[]) from public, anon, authenticated;
grant execute on function public.take_file_finds(integer, boolean) to service_role;
grant execute on function public.untake_file_finds(text[]) to service_role;
