-- "Find partners" (/recruit): one page for a person who looks for good affiliates and writes to them (George, 2026-12-29:
-- "finding affiliates and messaging, creating that as a dashboard too"; "Yes, build it").
--
-- OFF UNTIL SET UP BY HAND. Nobody sees anything until there is a row in app_private.recruiters. After that the person
-- first signs the newest text in app_private.recruiter_contracts (no text = nothing to do yet), and can only write once
-- app_private.recruit_texts has texts George said yes to. The commands are at the bottom.
--
-- WHAT THE PERSON NEVER GETS: anything about a borrower, what a partner earns, or that a page belongs to a member of
-- ours. A page that matches an account is shown to the team only (admin_recruit_board).
--
-- ONE PERSON, ONE JOB. Somebody who holds borrowers' contacts (app_private.followup_helpers) or owns a working partner
-- code gets a closed page, whichever came first, unless also_follow_up is set by hand. An earlier partner used a contact
-- list to collect money from borrowers.
--
-- NOTHING IS SENT FROM HERE. They copy the text, write from their own inbox and tap "Sent". A tap cannot be proven.
--
-- HOW LONG WE KEEP IT: 90 days after the last change, unless the person applied. "Do not write" and "Not a fit" go at
-- once. What stays is a fingerprint of the link (recruit_do_not_contact), so nobody writes to them again, and the
-- history row without its text, for the counts.
--
-- ROLLBACK: select cron.unschedule('find-partners-clean'); drop function public.my_recruit_board(),
--   public.sign_recruiter_contract(integer, text, text, text), public.recruit_check_link(text), public.recruit_add(jsonb),
--   public.recruit_sent(uuid, bigint, text), public.recruit_move(uuid, text), public.recruit_warned(text),
--   public.creator_apply_source(uuid, text), public.admin_recruit_board(), public.admin_recruit_stop(uuid);
--   drop function app_private.recruit_clean(), app_private.recruit_forget(uuid, text), app_private.recruit_access(uuid),
--   app_private.recruit_me(), app_private.recruit_state(uuid), app_private.recruit_link_known(text),
--   app_private.recruit_words_problem(text), app_private.recruit_link(text), app_private.recruiter_contract_for(uuid);
--   drop table app_private.recruit_history, app_private.recruit_prospects, app_private.recruit_texts,
--   app_private.recruit_do_not_contact, app_private.recruit_warnings, app_private.recruiter_signatures,
--   app_private.recruiter_contracts, app_private.recruiters;
--   alter table public.creator_applications drop column source_ref;

create table if not exists app_private.recruiters (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- How they call themselves in the texts: "Hi, I'm ...".
  shown_name text not null check (char_length(btrim(shown_name)) between 2 and 40),
  daily_cap integer not null default 10 check (daily_cap between 1 and 30),
  -- George allows this person to keep the follow-up list (borrowers' contacts) or a partner code as well.
  also_follow_up boolean not null default false,
  since timestamptz not null default now(),
  note text
);
comment on table app_private.recruiters is 'Who may open /recruit (find partners). Added and removed by hand.';

create table if not exists app_private.recruiter_contracts (
  version integer generated always as identity primary key,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  body text not null check (char_length(body) between 200 and 40000),
  company_signer text not null check (char_length(btrim(company_signer)) between 3 and 200),
  published_at timestamptz not null default now()
);
comment on table app_private.recruiter_contracts is 'Contract texts for /recruit. The newest must be signed first. The text is not in the repository. Never edit a signed one, add a new row.';

create table if not exists app_private.recruiter_signatures (
  id bigint generated always as identity primary key,
  user_id uuid references public.users(id) on delete set null,
  username text,
  version integer not null references app_private.recruiter_contracts(version),
  signed_name text not null check (char_length(signed_name) between 5 and 80),
  signed_at timestamptz not null default now(),
  body text not null,
  body_sha256 text not null,
  user_agent text check (char_length(user_agent) <= 400),
  unique (user_id, version)
);

create table if not exists app_private.recruit_texts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('first', 'follow_up', 'details')),
  lang text not null default 'en' check (lang in ('en', 'fil')),
  label text not null check (char_length(btrim(label)) between 2 and 60),
  -- {{name}} their page, {{me}} the recruiter, {{line}} the personal line (first only), {{form}} the application link.
  body text not null check (char_length(body) between 20 and 1200),
  is_on boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'first' or position('{{line}}' in body) > 0),
  check (kind <> 'details' or position('{{form}}' in body) > 0)
);
comment on table app_private.recruit_texts is 'The texts a recruiter may send, each with George''s yes. Changing one = a new row and is_on = false on the old one.';

create table if not exists app_private.recruit_prospects (
  id uuid primary key default gen_random_uuid(),
  recruiter_id uuid references public.users(id) on delete set null,
  platform text not null check (platform in ('facebook', 'tiktok', 'youtube', 'instagram')),
  link text not null check (char_length(link) <= 300),
  -- One page, one key: "https://m.facebook.com/Some.Page/?x=1" and "facebook.com/some.page" are the same.
  link_key text not null unique,
  name text not null check (char_length(name) between 2 and 80),
  followers text not null default 'unknown' check (followers in ('unknown', 'under_1k', '1k_10k', '10k_50k', '50k_up')),
  why text not null check (char_length(why) between 5 and 300),
  stage text not null default 'checked' check (stage in ('checked', 'contacted', 'replied', 'handed_over', 'no_reply', 'stopped')),
  -- In the application link (/creator?r=...). Says nothing about who it is.
  ref text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  wrote_at timestamptz,
  followed_up_at timestamptz,
  next_on date,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now()
);
create index if not exists recruit_prospects_recruiter_idx on app_private.recruit_prospects (recruiter_id, stage);

create table if not exists app_private.recruit_history (
  id bigint generated always as identity primary key,
  -- Null once the person is forgotten; what is left is only good for counting.
  prospect_id uuid references app_private.recruit_prospects(id) on delete set null,
  actor_id uuid references public.users(id) on delete set null,
  what text not null check (what in ('added', 'first', 'follow_up', 'replied', 'handed_over', 'not_a_fit', 'do_not_write', 'no_reply', 'team_stop')),
  text_id bigint references app_private.recruit_texts(id) on delete set null,
  text_sent text check (char_length(text_sent) <= 1800),
  at timestamptz not null default now()
);
create index if not exists recruit_history_actor_idx on app_private.recruit_history (actor_id, what, at desc);
create index if not exists recruit_history_prospect_idx on app_private.recruit_history (prospect_id);

create table if not exists app_private.recruit_do_not_contact (
  link_hash text primary key,
  reason text not null check (reason in ('not_a_fit', 'asked', 'no_reply', 'team')),
  at timestamptz not null default now()
);

create table if not exists app_private.recruit_warnings (
  recruiter_id uuid not null references public.users(id) on delete cascade,
  platform text not null check (platform in ('facebook', 'tiktok', 'youtube', 'instagram')),
  on_day date not null,
  at timestamptz not null default now(),
  primary key (recruiter_id, platform, on_day)
);

alter table public.creator_applications add column if not exists source_ref text check (char_length(source_ref) <= 40);
comment on column public.creator_applications.source_ref is 'The ref of the app_private.recruit_prospects row whose link they applied with. Null: they came by themselves.';

do $$ declare t text; begin
  foreach t in array array['recruiters', 'recruiter_contracts', 'recruiter_signatures', 'recruit_texts', 'recruit_prospects',
                           'recruit_history', 'recruit_do_not_contact', 'recruit_warnings'] loop
    execute format('alter table app_private.%I enable row level security', t);
    execute format('revoke all on app_private.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- A public page link, as {platform, key, link}; null when it is not the page of one person, page or group on a site we know
-- (a post, a video, a share link, another site).
create or replace function app_private.recruit_link(p_link text)
returns jsonb
language plpgsql
immutable
set search_path to ''
as $$
declare
  v text := btrim(coalesce(p_link, ''));
  v_host text;
  v_path text;
  v_query text;
  v_seg text[];
  v_first text;
  v_id text;
begin
  if char_length(v) > 500 or v ~ '\s' then return null; end if;
  v := regexp_replace(v, '^https?://', '', 'i');
  if v ~ '^[a-zA-Z][a-zA-Z0-9+.-]*://' then return null; end if;
  v_host := lower(split_part(split_part(split_part(v, '/', 1), '?', 1), '#', 1));
  v_host := regexp_replace(v_host, '^(www|m|mobile|web|mbasic|en-gb|l)\.', '');
  v_query := split_part(split_part(v, '#', 1), '?', 2);
  v_path := substr(split_part(split_part(v, '#', 1), '?', 1), char_length(split_part(v, '/', 1)) + 2);
  v_seg := array_remove(string_to_array(v_path, '/'), '');
  v_first := lower(coalesce(v_seg[1], ''));
  if v_first = '' or v_path !~ '^[A-Za-z0-9._@/%-]+$' then return null; end if;

  if v_host in ('facebook.com', 'fb.com') then
    if v_first = 'profile.php' then
      v_id := substring(v_query from '(?:^|&)id=([0-9]{5,25})(?:&|$)');
      if v_id is null then return null; end if;
      return jsonb_build_object('platform', 'facebook', 'key', 'facebook.com/' || v_id, 'link', 'https://www.facebook.com/profile.php?id=' || v_id);
    elsif v_first in ('people', 'p') then
      v_id := substring(case when v_first = 'people' then coalesce(v_seg[3], '') else coalesce(v_seg[2], '') end from '([0-9]{5,25})$');
      if v_id is null then return null; end if;
      return jsonb_build_object('platform', 'facebook', 'key', 'facebook.com/' || v_id, 'link', 'https://www.facebook.com/profile.php?id=' || v_id);
    elsif v_first = 'groups' then
      if coalesce(v_seg[2], '') !~ '^[A-Za-z0-9._-]{3,80}$' then return null; end if;
      return jsonb_build_object('platform', 'facebook', 'key', 'facebook.com/groups/' || lower(v_seg[2]), 'link', 'https://www.facebook.com/groups/' || v_seg[2]);
    elsif v_first in ('share', 'sharer', 'sharer.php', 'watch', 'reel', 'reels', 'story.php', 'stories', 'photo', 'photo.php', 'photos', 'events',
                      'marketplace', 'permalink.php', 'login', 'login.php', 'help', 'search', 'hashtag', 'gaming', 'l.php', 'pages', 'home.php')
          or v_first !~ '^[a-z0-9.]{3,80}$'
          or lower(coalesce(v_seg[2], '')) in ('posts', 'videos', 'photos', 'reels') then
      return null;
    end if;
    return jsonb_build_object('platform', 'facebook', 'key', 'facebook.com/' || v_first, 'link', 'https://www.facebook.com/' || v_seg[1]);
  elsif v_host = 'tiktok.com' then
    if v_first !~ '^@[a-z0-9._]{2,40}$' or lower(coalesce(v_seg[2], '')) in ('video', 'photo', 'live') then return null; end if;
    return jsonb_build_object('platform', 'tiktok', 'key', 'tiktok.com/' || v_first, 'link', 'https://www.tiktok.com/' || v_seg[1]);
  elsif v_host = 'instagram.com' then
    if v_first in ('p', 'reel', 'reels', 'stories', 'explore', 'tv', 'accounts', 'direct') or v_first !~ '^[a-z0-9._]{2,40}$' then return null; end if;
    return jsonb_build_object('platform', 'instagram', 'key', 'instagram.com/' || v_first, 'link', 'https://www.instagram.com/' || v_seg[1]);
  elsif v_host = 'youtube.com' then
    if v_first ~ '^@[a-z0-9._%-]{2,120}$' then
      return jsonb_build_object('platform', 'youtube', 'key', 'youtube.com/' || v_first, 'link', 'https://www.youtube.com/' || v_seg[1]);
    elsif v_first in ('channel', 'c', 'user') and coalesce(v_seg[2], '') ~ '^[A-Za-z0-9_%-]{2,120}$' then
      -- A channel id is the only one where capitals count.
      return jsonb_build_object('platform', 'youtube',
        'key', 'youtube.com/' || v_first || '/' || case when v_first = 'channel' then v_seg[2] else lower(v_seg[2]) end,
        'link', 'https://www.youtube.com/' || v_first || '/' || v_seg[2]);
    end if;
    return null;
  end if;
  return null;
end;
$$;

-- Why we don't write to this one, from their page's link, name or the note. Null = fine.
create or replace function app_private.recruit_words_problem(p_text text)
returns text
language sql
immutable
set search_path to ''
as $$
  select substring(lower(coalesce(p_text, '')) from
    '(pautang|utangan|loan ?-?apps?|lending|casino|scatter|sugal|sabong|betting|jackpot|tongits|\mslots?\M)')
$$;

-- Do we know this page already? 'listed', 'applied', 'do_not_write' or null. NEVER says whether it is a member's page.
create or replace function app_private.recruit_link_known(p_key text)
returns text
language sql
stable
set search_path to ''
as $$
  select case
    when exists (select 1 from app_private.recruit_do_not_contact d
                  where d.link_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')) then 'do_not_write'
    when exists (select 1 from app_private.recruit_prospects p where p.link_key = p_key) then 'listed'
    when exists (select 1 from public.creator_applications a
                  where a.status <> 'unverified'
                    and p_key in (app_private.recruit_link(a.facebook_url) ->> 'key', app_private.recruit_link(a.tiktok_url) ->> 'key',
                                  app_private.recruit_link(a.youtube_url) ->> 'key', app_private.recruit_link(a.instagram_url) ->> 'key')) then 'applied'
  end
$$;

-- 'none' = not a recruiter. 'two_jobs' = also holds borrowers' contacts or a partner code, and George did not allow both.
create or replace function app_private.recruit_access(p_user uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select coalesce((
    select case when not r.also_follow_up
                 and (exists (select 1 from app_private.followup_helpers h where h.user_id = r.user_id)
                      or exists (select 1 from public.referral_codes c where c.owner_user_id = r.user_id and c.is_active)) then 'two_jobs'
                else 'ok' end
      from app_private.recruiters r where r.user_id = p_user), 'none')
$$;

create or replace function app_private.recruiter_contract_for(p_user uuid)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select jsonb_build_object('enabled', true, 'signed', s.id is not null, 'version', c.version, 'title', c.title,
           'body', coalesce(s.body, c.body), 'company_signer', c.company_signer, 'signed_name', s.signed_name, 'signed_at', s.signed_at,
           'sha256', case when s.id is null then encode(sha256(convert_to(c.body, 'UTF8')), 'hex') end)
    from app_private.recruiter_contracts c
    left join app_private.recruiter_signatures s on s.version = c.version and s.user_id = p_user
   order by c.version desc limit 1
$$;

-- Where someone really is: the application and its answer are read from their own tables, so nobody has to tick them.
create or replace function app_private.recruit_state(p_id uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select coalesce((
    select case a.status when 'pending' then 'applied' when 'approved' then 'approved' else 'not_accepted' end
      from public.creator_applications a
     where a.source_ref = p.ref and a.status <> 'unverified'
     order by (a.status = 'approved') desc, (a.status = 'pending') desc, a.created_at desc limit 1), p.stage)
    from app_private.recruit_prospects p where p.id = p_id
$$;

-- The signed-in recruiter, or an error. Every button below starts with it.
create or replace function app_private.recruit_me()
returns app_private.recruiters
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v app_private.recruiters%rowtype;
begin
  if app_private.recruit_access(auth.uid()) <> 'ok'
     or coalesce((app_private.recruiter_contract_for(auth.uid()) ->> 'signed')::boolean, false) is not true then
    raise exception 'recruit_closed' using errcode = '42501';
  end if;
  select * into v from app_private.recruiters where user_id = auth.uid();
  return v;
end;
$$;

create or replace function public.my_recruit_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_me uuid := auth.uid();
  v_access text := app_private.recruit_access(v_me);
  v_contract jsonb;
  v_r app_private.recruiters%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if v_me is null or v_access = 'none' then return jsonb_build_object('allowed', false); end if;
  if v_access = 'two_jobs' then return jsonb_build_object('allowed', false, 'waiting', true); end if;
  v_contract := app_private.recruiter_contract_for(v_me);
  if v_contract is null then return jsonb_build_object('allowed', false, 'waiting', true); end if;
  if not (v_contract ->> 'signed')::boolean then
    return jsonb_build_object('allowed', true, 'contract_needed', true, 'contract', v_contract);
  end if;
  select * into v_r from app_private.recruiters where user_id = v_me;
  return jsonb_build_object(
    'allowed', true, 'contract', v_contract, 'me', v_r.shown_name, 'cap', v_r.daily_cap, 'today', v_today,
    'first_today', (select count(*) from app_private.recruit_history h
                     where h.actor_id = v_me and h.what = 'first' and (h.at at time zone 'Asia/Manila')::date = v_today),
    'stopped_today', coalesce((select jsonb_agg(w.platform order by w.platform) from app_private.recruit_warnings w
                                where w.recruiter_id = v_me and w.on_day = v_today), '[]'::jsonb),
    'texts', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'lang', t.lang, 'label', t.label, 'body', t.body) order by t.id)
                         from app_private.recruit_texts t where t.is_on), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', p.id, 'platform', p.platform, 'link', p.link, 'name', p.name, 'followers', p.followers, 'why', p.why,
                  'stage', app_private.recruit_state(p.id), 'ref', p.ref, 'wrote_at', p.wrote_at, 'followed_up', p.followed_up_at is not null,
                  'next_on', p.next_on, 'changed_at', p.changed_at) order by p.changed_at, p.id)
                 from app_private.recruit_prospects p where p.recruiter_id = v_me), '[]'::jsonb));
end;
$$;

-- Errors: 42501 not a recruiter, P0002 the text changed (read it again), 22023 not a full name.
create or replace function public.sign_recruiter_contract(p_version integer, p_sha256 text, p_name text, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_me uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_c jsonb;
begin
  if app_private.recruit_access(v_me) <> 'ok' then raise exception 'recruit_closed' using errcode = '42501'; end if;
  v_c := app_private.recruiter_contract_for(v_me);
  if v_c is null or (v_c ->> 'version')::integer is distinct from p_version then raise exception 'the contract changed' using errcode = 'P0002'; end if;
  if (v_c ->> 'signed')::boolean then return v_c; end if;
  if (v_c ->> 'sha256') is distinct from lower(btrim(coalesce(p_sha256, ''))) then raise exception 'the contract changed' using errcode = 'P0002'; end if;
  -- The same rule as sign_followup_contract.
  if char_length(v_name) < 5 or char_length(v_name) > 80
     or v_name ~ '[0-9<>@#$%^&*()_+=\[\]{}|\\/:;",?!~`]' or v_name ~ '^[.''-]' or v_name ~ '[''-]$'
     or (select count(*) from regexp_split_to_table(v_name, ' ') w where char_length(regexp_replace(w, '[.''-]', '', 'g')) >= 2) < 2 then
    raise exception 'type your full name' using errcode = '22023';
  end if;
  insert into app_private.recruiter_signatures (user_id, username, version, signed_name, body, body_sha256, user_agent)
  select v_me, nullif(btrim(u.username), ''), p_version, v_name, v_c ->> 'body', v_c ->> 'sha256', nullif(left(btrim(coalesce(p_user_agent, '')), 400), '')
    from public.users u where u.id = v_me
  on conflict (user_id, version) do nothing;
  return app_private.recruiter_contract_for(v_me);
end;
$$;

-- {ok, platform} or {ok: false, why: 'link' | 'words' | 'listed' | 'applied' | 'do_not_write'}.
create or replace function public.recruit_check_link(p_link text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_l jsonb;
  v_why text;
begin
  perform app_private.recruit_me();
  v_l := app_private.recruit_link(p_link);
  if v_l is null then return jsonb_build_object('ok', false, 'why', 'link'); end if;
  v_why := case when app_private.recruit_words_problem(v_l ->> 'key') is not null then 'words' else app_private.recruit_link_known(v_l ->> 'key') end;
  if v_why is not null then return jsonb_build_object('ok', false, 'why', v_why); end if;
  return jsonb_build_object('ok', true, 'platform', v_l ->> 'platform');
end;
$$;

-- p: link, name, followers, why, checked (true = all four looks were done).
create or replace function public.recruit_add(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_r app_private.recruiters%rowtype := app_private.recruit_me();
  v_l jsonb := app_private.recruit_link(p ->> 'link');
  v_name text := regexp_replace(btrim(coalesce(p ->> 'name', '')), '\s+', ' ', 'g');
  v_reason text := regexp_replace(btrim(coalesce(p ->> 'why', '')), '\s+', ' ', 'g');
  v_why text;
  v_id uuid;
begin
  if v_l is null then return jsonb_build_object('ok', false, 'why', 'link'); end if;
  if char_length(v_name) not between 2 and 80 then return jsonb_build_object('ok', false, 'why', 'name'); end if;
  if char_length(v_reason) not between 5 and 300 then return jsonb_build_object('ok', false, 'why', 'reason'); end if;
  if coalesce(p ->> 'checked', '') <> 'true' then return jsonb_build_object('ok', false, 'why', 'checks'); end if;
  if app_private.recruit_words_problem(concat_ws(' ', v_l ->> 'key', v_name, v_reason)) is not null then return jsonb_build_object('ok', false, 'why', 'words'); end if;
  v_why := app_private.recruit_link_known(v_l ->> 'key');
  if v_why is not null then return jsonb_build_object('ok', false, 'why', v_why); end if;
  if (select count(*) from app_private.recruit_history h where h.actor_id = v_r.user_id and h.what = 'added' and h.at > now() - interval '1 day') >= 60 then
    return jsonb_build_object('ok', false, 'why', 'many');
  end if;
  insert into app_private.recruit_prospects (recruiter_id, platform, link, link_key, name, followers, why)
  values (v_r.user_id, v_l ->> 'platform', v_l ->> 'link', v_l ->> 'key', v_name,
          case when p ->> 'followers' in ('under_1k', '1k_10k', '10k_50k', '50k_up') then p ->> 'followers' else 'unknown' end, v_reason)
  on conflict (link_key) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'why', 'listed'); end if;
  insert into app_private.recruit_history (prospect_id, actor_id, what) values (v_id, v_r.user_id, 'added');
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- They wrote (first message) or wrote again (one follow-up, four days later). The text is filled here again, so what we
-- keep is a text George said yes to plus their own line, never something else.
create or replace function public.recruit_sent(p_id uuid, p_text bigint, p_line text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_r app_private.recruiters%rowtype := app_private.recruit_me();
  v_p app_private.recruit_prospects%rowtype;
  v_t app_private.recruit_texts%rowtype;
  v_line text := regexp_replace(btrim(coalesce(p_line, '')), '\s+', ' ', 'g');
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  -- One at a time per recruiter, so two quick taps cannot pass the cap together.
  perform 1 from app_private.recruiters where user_id = v_r.user_id for update;
  select * into v_p from app_private.recruit_prospects where id = p_id and recruiter_id = v_r.user_id for update;
  select * into v_t from app_private.recruit_texts where id = p_text and is_on;
  if v_p.id is null or v_t.id is null then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if exists (select 1 from app_private.recruit_warnings w where w.recruiter_id = v_r.user_id and w.platform = v_p.platform and w.on_day = v_today) then
    return jsonb_build_object('ok', false, 'why', 'stopped');
  end if;
  if v_t.kind = 'first' and v_p.stage = 'checked' then
    if char_length(v_line) not between 10 and 300 then return jsonb_build_object('ok', false, 'why', 'line'); end if;
    -- No money, no promise of a loan, never as if they were Moodeng itself.
    if v_line ~* '([$₱€]|\m(php|usd|usdc|pesos?|dollars?|piso)\M|[0-9]+ ?%|guarantee|sure approval|loan officer|agent of moodeng|i am moodeng|we are moodeng)' then
      return jsonb_build_object('ok', false, 'why', 'line_words');
    end if;
    if (select count(*) from app_private.recruit_history h where h.actor_id = v_r.user_id and h.what = 'first'
                                                             and (h.at at time zone 'Asia/Manila')::date = v_today) >= v_r.daily_cap then
      return jsonb_build_object('ok', false, 'why', 'cap');
    end if;
    update app_private.recruit_prospects set stage = 'contacted', wrote_at = now(), next_on = v_today + 4, changed_at = now() where id = v_p.id;
  elsif v_t.kind = 'follow_up' and v_p.stage = 'contacted' and v_p.followed_up_at is null and v_p.next_on <= v_today then
    v_line := '';
    update app_private.recruit_prospects set followed_up_at = now(), next_on = null, changed_at = now() where id = v_p.id;
  else
    return jsonb_build_object('ok', false, 'why', 'not_now');
  end if;
  insert into app_private.recruit_history (prospect_id, actor_id, what, text_id, text_sent)
  values (v_p.id, v_r.user_id, v_t.kind, v_t.id,
          replace(replace(replace(v_t.body, '{{name}}', v_p.name), '{{me}}', v_r.shown_name), '{{line}}', v_line));
  return jsonb_build_object('ok', true);
end;
$$;

-- Forget a person: the row and every word go, the fingerprint of the link stays.
create or replace function app_private.recruit_forget(p_id uuid, p_reason text)
returns void
language plpgsql
set search_path to ''
as $$
begin
  insert into app_private.recruit_do_not_contact (link_hash, reason)
  select encode(sha256(convert_to(p.link_key, 'UTF8')), 'hex'), p_reason from app_private.recruit_prospects p where p.id = p_id
  on conflict (link_hash) do nothing;
  update app_private.recruit_history set text_sent = null where prospect_id = p_id;
  delete from app_private.recruit_prospects where id = p_id;
end;
$$;

-- What happened: 'replied', 'handed_over' (interested, the team talks about the pay), 'not_a_fit', 'do_not_write'.
create or replace function public.recruit_move(p_id uuid, p_to text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_r app_private.recruiters%rowtype := app_private.recruit_me();
  v_p app_private.recruit_prospects%rowtype;
begin
  select * into v_p from app_private.recruit_prospects where id = p_id and recruiter_id = v_r.user_id for update;
  if v_p.id is null then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if p_to = 'replied' and v_p.stage in ('contacted', 'no_reply') then
    update app_private.recruit_prospects set stage = 'replied', next_on = null, changed_at = now() where id = v_p.id;
  elsif p_to = 'handed_over' and v_p.stage = 'replied' then
    update app_private.recruit_prospects set stage = 'handed_over', changed_at = now() where id = v_p.id;
  -- Once they applied, the team decides.
  elsif p_to in ('not_a_fit', 'do_not_write') and app_private.recruit_state(v_p.id) = v_p.stage then
    null;
  else
    return jsonb_build_object('ok', false, 'why', 'not_now');
  end if;
  insert into app_private.recruit_history (prospect_id, actor_id, what) values (v_p.id, v_r.user_id, p_to);
  if p_to in ('not_a_fit', 'do_not_write') then
    perform app_private.recruit_forget(v_p.id, case p_to when 'not_a_fit' then 'not_a_fit' else 'asked' end);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- "I got a warning from Facebook": nothing more on that site today, and the team sees it.
create or replace function public.recruit_warned(p_platform text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_r app_private.recruiters%rowtype := app_private.recruit_me();
begin
  if p_platform is null or p_platform not in ('facebook', 'tiktok', 'youtube', 'instagram') then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  insert into app_private.recruit_warnings (recruiter_id, platform, on_day)
  values (v_r.user_id, p_platform, (now() at time zone 'Asia/Manila')::date) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- /creator?r=REF: the page calls this right after the form is saved. It answers nothing, so it cannot be used to try refs.
create or replace function public.creator_apply_source(p_id uuid, p_ref text)
returns void
language sql
security definer
set search_path to ''
as $$
  update public.creator_applications a set source_ref = p.ref
    from app_private.recruit_prospects p
   where a.id = p_id and p.ref = lower(btrim(coalesce(p_ref, ''))) and a.source_ref is null
     and a.status = 'unverified' and a.created_at > now() - interval '1 hour'
$$;

create or replace function public.admin_recruit_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'recruiters', coalesce((select jsonb_agg(jsonb_build_object('name', r.shown_name, 'username', u.username, 'cap', r.daily_cap,
                      'access', app_private.recruit_access(r.user_id),
                      'signed', coalesce((app_private.recruiter_contract_for(r.user_id) ->> 'signed')::boolean, false)) order by r.since)
                    from app_private.recruiters r join public.users u on u.id = r.user_id), '[]'::jsonb),
    'has_contract', exists (select 1 from app_private.recruiter_contracts),
    'has_texts', (select count(distinct t.kind) = 3 from app_private.recruit_texts t where t.is_on),
    'warnings', coalesce((select jsonb_agg(jsonb_build_object('platform', w.platform, 'by', r.shown_name, 'at', w.at) order by w.at desc)
                    from app_private.recruit_warnings w join app_private.recruiters r on r.user_id = w.recruiter_id
                   where w.at > now() - interval '7 days'), '[]'::jsonb),
    -- Everyone who said something, until they are decided. "member" is for the team only.
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'name', x.name, 'platform', x.platform, 'link', x.link,
                      'followers', x.followers, 'why', x.why, 'stage', x.state, 'by', x.by_name, 'changed_at', x.changed_at, 'app_number', x.app_number,
                      'member', exists (select 1 from public.users u
                                         where (u.facebook_profile_url is not null and app_private.recruit_link(u.facebook_profile_url) ->> 'key' = x.link_key)
                                            or lower(u.email) = x.app_email)) order by x.changed_at)
                    from (select p.*, app_private.recruit_state(p.id) as state, r.shown_name as by_name,
                                 (select lower(a.email) from public.creator_applications a where a.source_ref = p.ref and a.status <> 'unverified'
                                   order by a.created_at desc limit 1) as app_email,
                                 (select a.app_number from public.creator_applications a where a.source_ref = p.ref and a.status <> 'unverified'
                                   order by a.created_at desc limit 1) as app_number
                            from app_private.recruit_prospects p left join app_private.recruiters r on r.user_id = p.recruiter_id) x
                   where x.state in ('replied', 'handed_over', 'applied')), '[]'::jsonb),
    'counts', (select jsonb_build_object(
                 'added', count(*) filter (where h.what = 'added'), 'wrote', count(*) filter (where h.what = 'first'),
                 'replied', count(*) filter (where h.what = 'replied'), 'handed_over', count(*) filter (where h.what = 'handed_over'),
                 'asked_to_stop', count(*) filter (where h.what = 'do_not_write'))
                 from app_private.recruit_history h where h.at > now() - interval '30 days')
              || jsonb_build_object(
                 'approved', (select count(*) from public.creator_applications a where a.source_ref is not null and a.status = 'approved'
                                                                                   and a.decided_at > now() - interval '30 days'),
                 -- All time: approved partners we found who brought at least one friend that earned them a reward.
                 'active', (select count(*) from public.creator_applications a where a.source_ref is not null and a.status = 'approved'
                             and exists (select 1 from public.referral_code_payouts o where o.code = a.referral_code))));
end;
$$;

-- The team says no before there is an application.
create or replace function public.admin_recruit_stop(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  if (select app_private.recruit_state(p.id) = p.stage from app_private.recruit_prospects p where p.id = p_id) is not true then
    raise exception 'They applied. Decide in the application card.';
  end if;
  insert into app_private.recruit_history (prospect_id, actor_id, what) values (p_id, auth.uid(), 'team_stop');
  perform app_private.recruit_forget(p_id, 'team');
end;
$$;

-- Once a day: no answer 14 days after the follow-up = closed; 90 days without a change and no application = forgotten.
create or replace function app_private.recruit_clean()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  with quiet as (
    update app_private.recruit_prospects p set stage = 'no_reply', changed_at = now()
     where p.stage = 'contacted' and p.followed_up_at < now() - interval '14 days' and app_private.recruit_state(p.id) = 'contacted'
    returning p.id, p.recruiter_id)
  insert into app_private.recruit_history (prospect_id, actor_id, what) select q.id, q.recruiter_id, 'no_reply' from quiet q;
  perform app_private.recruit_forget(p.id, 'no_reply') from app_private.recruit_prospects p
    where p.changed_at < now() - interval '90 days' and app_private.recruit_state(p.id) = p.stage;
end;
$$;

do $$ declare f text; begin
  foreach f in array array['app_private.recruit_link(text)', 'app_private.recruit_words_problem(text)', 'app_private.recruit_link_known(text)',
      'app_private.recruit_access(uuid)', 'app_private.recruiter_contract_for(uuid)', 'app_private.recruit_state(uuid)', 'app_private.recruit_me()',
      'app_private.recruit_forget(uuid, text)', 'app_private.recruit_clean()', 'public.my_recruit_board()',
      'public.sign_recruiter_contract(integer, text, text, text)', 'public.recruit_check_link(text)', 'public.recruit_add(jsonb)',
      'public.recruit_sent(uuid, bigint, text)', 'public.recruit_move(uuid, text)', 'public.recruit_warned(text)',
      'public.creator_apply_source(uuid, text)', 'public.admin_recruit_board()', 'public.admin_recruit_stop(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'public.%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
grant execute on function public.creator_apply_source(uuid, text) to anon;

select cron.schedule('find-partners-clean', '20 19 * * *', 'select app_private.recruit_clean()');

-- TO TURN IT ON FOR SOMEONE (by hand, each on George's yes):
--   insert into app_private.recruiter_contracts (title, body, company_signer) values ('...', '...', '...');
--   insert into app_private.recruit_texts (kind, lang, label, body) values ('first', 'en', '...', '...'), ('follow_up', ...), ('details', ...);
--   insert into app_private.recruiters (user_id, shown_name) values ('<user id>', '<first name>');
-- TO TURN IT OFF: delete from app_private.recruiters where user_id = '<user id>';
