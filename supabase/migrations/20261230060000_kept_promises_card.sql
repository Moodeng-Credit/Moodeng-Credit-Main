-- "What you keep up" card: asked once over the loan request form. The payments they make every month, how long they have
-- kept the longest one up, when they last paid it, their turn in a paluwagan, and whether they help out in a local group, with proof
-- if they have it. Self-reported. Team only; nothing here approves, rejects, grades or changes a limit.
--
-- WHICH group it is, is never asked and never saved: it could tell someone's faith. Every kind of group counts the same.
--
-- Pieces:
--   public.kept_promises                             one row a person (its own table: a users row travels too widely)
--   kept_promises_state() / save_kept_promises()     show the card? / save my own answer (checked here)
--   admin_user_dossier                               + kept_promises (patched in place)
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   kept_promises_card   off | on

create table if not exists public.kept_promises (
  user_id uuid primary key references public.users (id) on delete cascade,
  answers jsonb not null,
  proof text[] not null default '{}',
  answered_at timestamptz not null default now()
);
comment on table public.kept_promises is 'Answers of the "What you keep up" card. Team only. Never the name or kind of a group. Decides nothing.';
alter table public.kept_promises enable row level security;
revoke all on public.kept_promises from public, anon, authenticated;
grant select, insert, update, delete on public.kept_promises to service_role;

create or replace function public.kept_promises_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('show', coalesce(
    coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'kept_promises_card'), 'off') = 'on'
    and exists (select 1 from public.users u where u.id = auth.uid())
    and not exists (select 1 from public.kept_promises k where k.user_id = auth.uid()),
    false));
$$;

-- The same shape as validKeptPromises in src/lib/keptPromises.ts. Only these eight keys are kept.
create or replace function public.save_kept_promises(p_answers jsonb, p_proof text[] default '{}')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_proof text[] := coalesce(p_proof, '{}');
  v_pays jsonb;
  v_count int;
  v_helps boolean;
  v_longest text := p_answers ->> 'longest';
  v_for text := p_answers ->> 'kept_for';
  v_last text := p_answers ->> 'last_paid';
  v_pot text := p_answers ->> 'pot';
  v_role text := p_answers ->> 'role';
  v_role_for text := p_answers ->> 'role_for';
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object'
     or jsonb_typeof(p_answers -> 'pays') is distinct from 'array'
     or jsonb_typeof(p_answers -> 'helps') is distinct from 'boolean' then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  v_pays := p_answers -> 'pays';
  v_helps := (p_answers ->> 'helps')::boolean;

  select count(distinct e) into v_count from jsonb_array_elements(v_pays) e
   where jsonb_typeof(e) = 'string' and (e #>> '{}') in ('rent', 'bills', 'family', 'paluwagan', 'savings', 'other');
  if v_count <> jsonb_array_length(v_pays) then raise exception 'bad answer' using errcode = '22023'; end if;

  if v_count = 0 then
    if v_longest is not null or v_for is not null or v_last is not null then
      raise exception 'bad answer' using errcode = '22023';
    end if;
  elsif v_longest is null or not v_pays ? v_longest
     or v_for is null or v_for not in ('lt6', '6to12', 'gt12')
     or v_last is null or v_last not in ('week', 'month', 'older') then
    raise exception 'bad answer' using errcode = '22023';
  end if;

  if v_pays ? 'paluwagan' then
    if v_pot is null or v_pot not in ('waiting', 'paying', 'finished') then raise exception 'bad answer' using errcode = '22023'; end if;
  elsif v_pot is not null then
    raise exception 'bad answer' using errcode = '22023';
  end if;

  if v_helps then
    if v_role is null or v_role not in ('organise', 'help', 'teach', 'money', 'join')
       or v_role_for is null or v_role_for not in ('lt6', '6to12', 'gt12') then
      raise exception 'bad answer' using errcode = '22023';
    end if;
  elsif v_role is not null or v_role_for is not null or cardinality(v_proof) > 0 then
    raise exception 'bad answer' using errcode = '22023';
  end if;

  -- Proof: up to 3 files, in their own community folder, really there.
  if cardinality(v_proof) > 3 or exists (
    select 1 from unnest(v_proof) p
     where p is null or p not like v_uid::text || '/community/%'
        or not exists (select 1 from storage.objects o where o.bucket_id = 'income-docs' and o.name = p)) then
    raise exception 'file not found' using errcode = '22023';
  end if;

  if not exists (select 1 from public.users u where u.id = v_uid) then return false; end if;
  insert into public.kept_promises (user_id, answers, proof)
  values (v_uid, jsonb_build_object('pays', v_pays, 'longest', v_longest, 'kept_for', v_for, 'last_paid', v_last, 'pot', v_pot,
                                    'helps', v_helps, 'role', v_role, 'role_for', v_role_for), v_proof)
  on conflict (user_id) do update set answers = excluded.answers, proof = excluded.proof, answered_at = now();
  return true;
end;
$$;

revoke all on function public.kept_promises_state() from public, anon;
revoke all on function public.save_kept_promises(jsonb, text[]) from public, anon;
grant execute on function public.kept_promises_state() to authenticated;
grant execute on function public.save_kept_promises(jsonb, text[]) to authenticated;

-- The person page. Patches the live admin_user_dossier in place so nothing newer in it is overwritten.
do $do$
declare
  v_def text;
  v_key constant text := '''pay_answers_at'', u.pay_answers_at';
begin
  if to_regproc('public.admin_user_dossier') is null then
    raise notice 'admin_user_dossier not found, kept promises not added';
    return;
  end if;
  select pg_get_functiondef('public.admin_user_dossier'::regproc) into v_def;
  if position('''kept_promises''' in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_key, '')) <> length(v_key) then
    raise exception 'kept_promises_card: pay_answers_at not found once in admin_user_dossier';
  end if;
  execute replace(v_def, v_key, v_key
    || ', ''kept_promises'', (select to_jsonb(k) - ''user_id'' from public.kept_promises k where k.user_id = u.id)');
end;
$do$;
