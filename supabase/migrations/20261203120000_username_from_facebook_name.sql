-- Phone sign-ups get a made-up moodeng-ab12cd handle. Once their Facebook name is known (Messenger
-- verify, Facebook login, team link), swap that handle for one built from the name, the same way
-- the app does when they type a name (usernameCandidatesFromName in src/lib/phoneAuth.ts):
-- "Maria Santos" → mariasantos, then mariasantos2, mariasantos3… if taken. A long name uses first +
-- last word ("Juan Miguel Ramos Villanueva" → juanvillanueva). Names with no Latin letters (日本語,
-- Кирилл) keep the handle. Only moodeng-* handles are ever touched: a username someone chose stays.

create or replace function app_private.username_from_name(p_name text)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_words text[];
  v_full text;
  v_base text;
begin
  -- NFKD also turns fancy Facebook fonts (𝓜𝓪𝓻𝓲𝓪) into plain letters; then drop accents.
  select coalesce(array_agg(w order by ord), '{}')
    into v_words
    from unnest(regexp_split_to_array(
           lower(regexp_replace(normalize(coalesce(p_name, ''), NFKD), '[\u0300-\u036f]', '', 'g')),
           '\s+')) with ordinality as t(raw, ord),
         lateral (select regexp_replace(raw, '[^a-z0-9]', '', 'g') as w) c
   where c.w <> '';
  v_full := array_to_string(v_words, '');
  if length(v_full) > 18 and array_length(v_words, 1) > 1 then
    v_base := v_words[1] || v_words[array_length(v_words, 1)];
  else
    v_base := v_full;
  end if;
  -- 18 leaves room for a 2-digit suffix inside the app's 20-character username limit.
  v_base := left(v_base, 18);
  if length(v_base) < 3 or v_base like 'moodeng%' then
    return null;
  end if;
  return v_base;
end;
$$;

-- Definer: must see every username (RLS hides other people's rows) to skip taken ones.
create or replace function app_private.username_from_facebook_name()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_base text;
  v_candidate text;
begin
  if new.username is null or new.username not like 'moodeng-%' then
    return new;
  end if;
  v_base := app_private.username_from_name(new.facebook_name);
  if v_base is null then
    return new;
  end if;
  for i in 1..30 loop
    v_candidate := case when i = 1 then v_base else v_base || i end;
    if not exists (select 1 from public.users u where u.username = v_candidate and u.id <> new.id) then
      new.username := v_candidate;
      return new;
    end if;
  end loop;
  return new; -- all taken: keep the handle rather than fail the Facebook name save
end;
$$;

revoke all on function app_private.username_from_facebook_name() from public;

-- zz_: runs after trg_keep_facebook_name_server_only, which blanks borrower-set names on insert.
drop trigger if exists zz_username_from_facebook_name on public.users;
create trigger zz_username_from_facebook_name
  before insert or update of facebook_name on public.users
  for each row
  when (new.facebook_name is not null and new.username like 'moodeng-%')
  execute function app_private.username_from_facebook_name();

-- Backfill: phone sign-ups that already have a Facebook name. One at a time so each sees the
-- names taken before it.
do $$
declare
  r record;
begin
  for r in
    select id from public.users
     where username like 'moodeng-%' and nullif(trim(facebook_name), '') is not null
     order by created_at
  loop
    update public.users set facebook_name = facebook_name where id = r.id;
  end loop;
end;
$$;
