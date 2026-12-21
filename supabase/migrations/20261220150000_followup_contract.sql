-- The follow-up helper's contract inside /follow-up (George, 2026-12-20: "can the contract be inside of the
-- dashboard, when she opens it she accepts and types her name to sign it, and the contract will be a tab").
--
-- HOW IT WORKS
--   * The contract text is a row in app_private.followup_contract_versions, put there by hand. The text is NOT
--     in the repository: it names the company and the person who signs for it.
--   * While no version exists, nothing changes: /follow-up works as before and shows no Contract tab.
--   * Once a version exists, a helper who has not signed the newest version gets the contract and nothing else
--     from my_followup_board(): no borrower names, numbers or amounts until she signs. An admin is never asked.
--   * She ticks "I agree", types her full name and signs. We keep the exact text she saw, its sha256, her typed
--     name, the time and her browser. The Contract tab shows that kept text from then on.
--   * A newer version asks her to sign again. Her older signatures are kept.
--
-- THE TEXT. Plain text with three marks the page understands: "# " a part title, "## " a section title,
-- "- " a list item; a blank line ends a paragraph. These are filled in for each helper from her own row in
-- app_private.followup_helpers, so the pay in the contract is always the pay the page counts with:
--   {{username}} {{start_date}} {{fixed_usd}} {{per_loan_usd}} {{bonus_usd}} {{bonus_pct}} {{backlog_pct}} {{cap_usd}}
--
-- NOT GATED: log_followup_contact and save_followup_result. They return only a contact id, and a helper who
-- has not signed never receives the card keys they need.
--
-- TO ADD A CONTRACT (by hand, after George has read the text):
--   insert into app_private.followup_contract_versions (title, body, company_signer) values ('…', '…', '…');
-- TO TAKE THE GATE AWAY: delete the version rows that nobody signed, or all rows after copying the signatures.
-- TO UNDO THIS MIGRATION: re-run the two functions my_followup_board and admin_followup_board from
--   20261220030000_followup_board.sql, then
--   drop function public.sign_followup_contract(integer, text, text, text);
--   drop function app_private.followup_contract_for(uuid); drop function app_private.followup_contract_body(uuid, integer);
--   drop table app_private.followup_contract_signatures; drop table app_private.followup_contract_versions;

create table if not exists app_private.followup_contract_versions (
  version integer generated always as identity primary key,
  title text not null check (char_length(trim(title)) between 3 and 120),
  body text not null check (char_length(body) between 200 and 40000),
  -- Who signs for the company, as shown under the text: "George Lerner, CEO, Building Credit LLC".
  company_signer text not null check (char_length(trim(company_signer)) between 3 and 200),
  published_at timestamptz not null default now()
);
revoke all on app_private.followup_contract_versions from public, anon, authenticated;
comment on table app_private.followup_contract_versions is
  'Contract texts for follow-up helpers (/follow-up). The newest row is the one a helper must sign. Added by hand; never edit a row someone signed, add a new one.';

create table if not exists app_private.followup_contract_signatures (
  id bigint generated always as identity primary key,
  -- Kept when the account is deleted: the username stays as the record of who signed.
  user_id uuid references public.users(id) on delete set null,
  username text,
  version integer not null references app_private.followup_contract_versions(version),
  signed_name text not null check (char_length(signed_name) between 5 and 80),
  signed_at timestamptz not null default now(),
  -- Exactly what she saw, with her pay filled in.
  body text not null,
  body_sha256 text not null,
  user_agent text check (user_agent is null or char_length(user_agent) <= 400),
  unique (user_id, version)
);
revoke all on app_private.followup_contract_signatures from public, anon, authenticated;
comment on table app_private.followup_contract_signatures is
  'A follow-up helper signed a contract version in /follow-up: her typed name, when, and the exact text shown to her (with its sha256). Never changed afterwards.';

-- The contract text for one helper: the version's text with her own pay and start day filled in.
-- Null when she is not a helper or the version does not exist.
create or replace function app_private.followup_contract_body(p_user uuid, p_version integer)
returns text
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_body text;
  v_h app_private.followup_helpers%rowtype;
  v_username text;
  v_pair text[];
begin
  select body into v_body from app_private.followup_contract_versions where version = p_version;
  select * into v_h from app_private.followup_helpers where user_id = p_user;
  if v_body is null or v_h.user_id is null then
    return null;
  end if;
  select coalesce(nullif(trim(username), ''), 'your account') into v_username from public.users where id = p_user;
  foreach v_pair slice 1 in array array[
    array['{{username}}', coalesce(v_username, 'your account')],
    array['{{start_date}}', to_char(v_h.since at time zone 'Asia/Manila', 'FMDD FMMonth YYYY')],
    -- 40.00 → 40, 0.75 → 0.75, 12.50 → 12.5
    array['{{fixed_usd}}', trim(trailing '.' from trim(trailing '0' from round(v_h.fixed_usd, 2)::text))],
    array['{{per_loan_usd}}', trim(trailing '.' from trim(trailing '0' from round(v_h.per_loan_usd, 2)::text))],
    array['{{bonus_usd}}', trim(trailing '.' from trim(trailing '0' from round(v_h.on_time_bonus_usd, 2)::text))],
    array['{{bonus_pct}}', trim(trailing '.' from trim(trailing '0' from round(v_h.on_time_bonus_pct, 2)::text))],
    array['{{backlog_pct}}', trim(trailing '.' from trim(trailing '0' from round(v_h.backlog_pct, 2)::text))],
    array['{{cap_usd}}', trim(trailing '.' from trim(trailing '0' from round(v_h.cap_usd, 2)::text))]
  ] loop
    v_body := replace(v_body, v_pair[1], v_pair[2]);
  end loop;
  return v_body;
end;
$$;
revoke all on function app_private.followup_contract_body(uuid, integer) from public, anon, authenticated;

-- What the page needs about one person's contract.
--   {enabled: false}                                    no contract exists, or she is not a helper
--   {enabled: true, signed: false, version, title, body, sha256, company_signer}
--   {enabled: true, signed: true,  version, title, body (the text she signed), signed_name, signed_at, company_signer}
create or replace function app_private.followup_contract_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_ver app_private.followup_contract_versions%rowtype;
  v_sig app_private.followup_contract_signatures%rowtype;
  v_body text;
begin
  if p_user is null or not exists (select 1 from app_private.followup_helpers h where h.user_id = p_user) then
    return jsonb_build_object('enabled', false);
  end if;
  select * into v_ver from app_private.followup_contract_versions order by version desc limit 1;
  if v_ver.version is null then
    return jsonb_build_object('enabled', false);
  end if;
  select * into v_sig from app_private.followup_contract_signatures s where s.user_id = p_user and s.version = v_ver.version;
  if v_sig.id is not null then
    return jsonb_build_object(
      'enabled', true, 'signed', true, 'version', v_ver.version, 'title', v_ver.title, 'body', v_sig.body,
      'signed_name', v_sig.signed_name, 'signed_at', v_sig.signed_at, 'company_signer', v_ver.company_signer);
  end if;
  v_body := app_private.followup_contract_body(p_user, v_ver.version);
  return jsonb_build_object(
    'enabled', true, 'signed', false, 'version', v_ver.version, 'title', v_ver.title, 'body', v_body,
    'sha256', encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), 'company_signer', v_ver.company_signer);
end;
$$;
revoke all on function app_private.followup_contract_for(uuid) from public, anon, authenticated;

-- Her board. New here: a helper with a contract waiting gets the contract and no lists.
create or replace function public.my_followup_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_contract jsonb;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    return jsonb_build_object('allowed', false);
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
    return jsonb_build_object('allowed', true, 'contract_needed', true, 'contract', v_contract);
  end if;
  return app_private.followup_board_for(v_me) || jsonb_build_object('allowed', true, 'contract', v_contract);
end;
$$;

revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;

-- Admin only: a helper's board, read-only. New here: her contract too (signed or still waiting), so the team
-- can see that she signed and what.
create or replace function public.admin_followup_board(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
  v_username text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id, username into v_id, v_username from public.users where id = v_who::uuid;
  else
    select id, username into v_id, v_username from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_id) then
    raise exception '% is not a follow-up helper', p_who using errcode = 'P0002';
  end if;
  return app_private.followup_board_for(v_id)
    || jsonb_build_object('allowed', true, 'viewing', coalesce(nullif(trim(v_username), ''), v_who),
                          'contract', app_private.followup_contract_for(v_id));
end;
$$;

revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;

-- She signs. p_sha256 is the hash that came with the text she read: if the text changed since (a newer
-- version, or her pay settings), nothing is saved and she is shown the new text.
-- Errors: 42501 not a helper; P0002 no contract or it changed (read again); 22023 the name is not a full name.
create or replace function public.sign_followup_contract(p_version integer, p_sha256 text, p_name text, p_user_agent text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_latest integer;
  v_body text;
  v_username text;
begin
  if v_me is null or not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then
    raise exception 'not a follow-up helper' using errcode = '42501';
  end if;
  select max(version) into v_latest from app_private.followup_contract_versions;
  if v_latest is null or p_version is distinct from v_latest then
    raise exception 'the contract changed' using errcode = 'P0002';
  end if;
  if exists (select 1 from app_private.followup_contract_signatures s where s.user_id = v_me and s.version = v_latest) then
    return app_private.followup_contract_for(v_me);
  end if;
  v_body := app_private.followup_contract_body(v_me, v_latest);
  if v_body is null or encode(sha256(convert_to(v_body, 'UTF8')), 'hex') is distinct from lower(trim(coalesce(p_sha256, ''))) then
    raise exception 'the contract changed' using errcode = 'P0002';
  end if;
  -- A full name: 5 to 80 characters, at least two words of two letters or more, no digits or symbols
  -- (a dot, an apostrophe and a hyphen are fine inside: "Ma. Niña O'Brien-Cruz Jr."). The check lists what is
  -- refused instead of what a letter is, so ñ and other letters work whatever the database's language setting.
  if char_length(v_name) < 5 or char_length(v_name) > 80
     or v_name ~ '[0-9<>@#$%^&*()_+=\[\]{}|\\/:;",?!~`]'
     or v_name ~ '^[.''-]' or v_name ~ '[''-]$'
     or (select count(*) from regexp_split_to_table(v_name, ' ') w
         where char_length(regexp_replace(w, '[.''-]', '', 'g')) >= 2) < 2 then
    raise exception 'type your full name' using errcode = '22023';
  end if;
  select nullif(trim(username), '') into v_username from public.users where id = v_me;
  insert into app_private.followup_contract_signatures (user_id, username, version, signed_name, body, body_sha256, user_agent)
  values (v_me, v_username, v_latest, v_name, v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
          nullif(left(trim(coalesce(p_user_agent, '')), 400), ''))
  on conflict (user_id, version) do nothing;
  return app_private.followup_contract_for(v_me);
end;
$$;

revoke all on function public.sign_followup_contract(integer, text, text, text) from public, anon;
grant execute on function public.sign_followup_contract(integer, text, text, text) to authenticated;
