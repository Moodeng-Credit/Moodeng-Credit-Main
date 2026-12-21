-- Whose name is on the bill (George 2026-12-18: another name on a bill is quite normal; "just ask what name it is under and
-- the relationship if it is not the same").
--
-- The bill reader (evidenceCardRead.ts) says on each bill whose name it is, against the name on their ID check:
--   value.name_is = own | other | unsure (no ID name to compare with) | none (no name could be read)
-- The loan form then asks one question under a bill that is not "own": who is that to you? One tap. Never a reason to turn
-- anything down, and the papers rule, holds, links and reminders know nothing about it.
--   * bill_names keeps the answer per NAME, so next month's bill of the same landlord is not asked again.
--   * The answer sits on the bill itself (value.whose), where the team's page and post already look.
-- A bill read before this has no name_is: nothing is asked about it.
-- Bills only: a prescription or hospital bill is not asked about.
--
-- OFF: telegram_bot_settings 'bill_whose_name' = off (no row = on). ROLLBACK: that, or my_papers as 20261217160000.
-- Tests: supabase/tests/bill_whose_name.test.sql

create table if not exists public.bill_names (
  user_id uuid not null references public.users(id) on delete cascade,
  -- the name as bill_name_key() writes it; '@<file>' for a bill whose name could not be read
  name_key text not null check (char_length(name_key) between 1 and 300),
  name text check (char_length(name) <= 80),
  who text not null check (who in ('me', 'parent', 'spouse', 'sibling', 'child', 'landlord', 'other')),
  words text check (char_length(words) <= 80),
  said_at timestamptz not null default now(),
  primary key (user_id, name_key)
);
alter table public.bill_names enable row level security;
revoke all on public.bill_names from public, anon, authenticated;
grant select on public.bill_names to service_role;

-- What the answer is kept under: the name, whatever its capitals, dots and spaces; no name = this one file. Null = not asked.
create or replace function app_private.bill_name_key(p_value jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value->'readable' is distinct from 'true'::jsonb or coalesce(p_value->>'name_is', '') not in ('other', 'unsure', 'none') then null
    when p_value->>'name_is' <> 'none' and btrim(regexp_replace(lower(coalesce(p_value->>'name', '')), '[[:space:].,]+', ' ', 'g')) <> ''
      then btrim(regexp_replace(lower(p_value->>'name'), '[[:space:].,]+', ' ', 'g'))
    when coalesce(p_value->>'path', '') <> '' then '@' || (p_value->>'path')
  end;
$$;

-- A new bill under a name they already told us about carries that answer. Never stops a bill from being saved.
create or replace function app_private.bill_name_known()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_whose jsonb;
begin
  begin
    if new.key in ('bills:bill', 'bills:loan_bill') and app_private.bill_name_key(new.value) is not null then
      select jsonb_strip_nulls(jsonb_build_object('who', b.who, 'name', b.name, 'words', b.words)) into v_whose
      from public.bill_names b where b.user_id = new.user_id and b.name_key = app_private.bill_name_key(new.value);
      new.value := case when v_whose is null then new.value - 'whose' else new.value || jsonb_build_object('whose', v_whose) end;
    end if;
  exception when others then
    raise warning 'bill_name_known(%): %', new.user_id, sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists bill_name_known on public.borrower_evidence;
create trigger bill_name_known before insert or update of value on public.borrower_evidence
  for each row execute function app_private.bill_name_known();

-- The question next to the bill row it belongs to: {key, read, name, who, words}; read = we read the name
-- (else they type it); who is missing while it is open. A bill that does for
-- two rows is asked about once. Any surprise = the papers exactly as they were.
create or replace function app_private.papers_with_names(p_user uuid, p_papers jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  x jsonb;
  v jsonb;
  v_key text;
  v_seen text[] := '{}';
  out jsonb := '[]'::jsonb;
begin
  if lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'bill_whose_name'), 'on'))) <> 'on' then
    return p_papers;
  end if;
  for x in select * from jsonb_array_elements(p_papers) loop
    if x->>'id' in ('papers_bill', 'papers_electric') and x->>'state' = 'done' and x->>'kind' is distinct from 'medical' then
      v := null;
      select e.key, e.value into v_key, v
      from public.borrower_evidence e
      where e.user_id = p_user and e.updated_at > now() - interval '90 days' and e.value->'readable' = 'true'::jsonb
        and case when x->>'id' = 'papers_electric' then e.key = 'bills:bill'
                 else e.key in ('bills:loan_bill', 'bills:bill') end
      order by (e.key = 'bills:loan_bill') desc limit 1;
      if v is not null and app_private.bill_name_key(v) is not null and not v_key = any(v_seen) then
        v_seen := v_seen || v_key;
        x := x || jsonb_build_object('whose', jsonb_strip_nulls(jsonb_build_object(
          'key', v_key, 'read', v->>'name_is' <> 'none',
          'name', case when v->>'name_is' <> 'none' then v->>'name' else v->'whose'->>'name' end,
          'who', v->'whose'->>'who', 'words', v->'whose'->>'words')));
      end if;
    end if;
    out := out || jsonb_build_array(x);
  end loop;
  return out;
exception when others then
  raise warning 'papers_with_names(%): %', p_user, sqlerrm;
  return p_papers;
end;
$$;

-- As 20261217160000, plus the names.
create or replace function public.my_papers(p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not app_private.papers_rule_on() then return jsonb_build_object('on', false); end if;
  if exists (select 1 from public.users u where u.id = v_uid and (coalesce(u.is_test, false) or u.market is not distinct from 'ID')) then
    return jsonb_build_object('on', false);
  end if;
  if app_private.papers_pass(v_uid) then return jsonb_build_object('on', false, 'pass', true); end if;
  -- ("Fund anyway" was for that one loan: a new request follows the rule.)
  return jsonb_build_object('on', true, 'pass', false,
    'park', coalesce((select s.is_on from app_private.proof_guard_settings() s), false),
    'papers', app_private.papers_with_names(v_uid, app_private.papers_with_questions(v_uid, app_private.paper_states(v_uid, p_reason))));
end;
$$;

-- Their answer. p_name only when the bill's name could not be read; p_words only for 'other' ("my aunt").
create or replace function public.say_bill_name(p_key text, p_who text, p_name text default null, p_words text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
  v_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 80), '');
  v_words text := nullif(left(btrim(regexp_replace(coalesce(p_words, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 80), '');
  v_id text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if p_who is null or p_who not in ('me', 'parent', 'spouse', 'sibling', 'child', 'landlord', 'other') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  select e.value into v from public.borrower_evidence e
  where e.user_id = v_uid and e.key = p_key and e.key in ('bills:bill', 'bills:loan_bill');
  v_id := app_private.bill_name_key(v);
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'not_needed'); end if;
  if v_id not like '@%' then v_name := left(v->>'name', 80); end if;
  if p_who = 'me' then
    v_words := null;
  elsif coalesce(char_length(v_name), 0) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'say_name');
  elsif p_who = 'other' and coalesce(char_length(v_words), 0) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'say_who');
  end if;
  insert into public.bill_names as b (user_id, name_key, name, who, words, said_at)
  values (v_uid, v_id, v_name, p_who, case when p_who = 'other' then v_words end, now())
  on conflict (user_id, name_key) do update set name = excluded.name, who = excluded.who, words = excluded.words, said_at = excluded.said_at;
  -- bill_name_known puts it on every bill under that name; updated_at stays (a bill counts for 90 days from its own day).
  update public.borrower_evidence e set value = e.value
  where e.user_id = v_uid and e.key in ('bills:bill', 'bills:loan_bill') and app_private.bill_name_key(e.value) = v_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function app_private.bill_name_key(jsonb), app_private.bill_name_known(), app_private.papers_with_names(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.say_bill_name(text, text, text, text), public.my_papers(text) from public, anon;
grant execute on function public.say_bill_name(text, text, text, text), public.my_papers(text) to authenticated;
