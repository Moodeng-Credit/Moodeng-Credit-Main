-- DRY RUN of 20270103060000_family_changes. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is rolled
-- back and the answer comes back in the error text. Only counts, never an answer of theirs.
--
-- One person who answered both parts changes the numbers, sends the same again, and changes them back. Each of these MUST be true: "saved", "kept_one",
-- "page_has_it" (the team's page), "page_same" (the page without the new key is as before), "back_two", "closed". "answered" = people with both parts.
do $dry$
declare
  v_id uuid; k int; o int; v_out jsonb := '{}'; v_before jsonb; v_after jsonb;
begin
  select id, about_kids, about_others into v_id, k, o from public.users where about_kids is not null and about_others is not null order by about_others_at desc nulls last limit 1;
  v_before := to_jsonb(pg_get_functiondef('public.admin_user_dossier'::regproc));
  execute $mig$-- Who lives on their money: asked once, and a change is kept (2027-01-02). Sign-up's "About you" asks kids and other people (two numbers), the interview
-- asked again in three steps (nobody, 1 or 2, 3 or more): of 45 people who answered both in 45 days, 21 did not fit, and nothing compared the two. The
-- interview now shows her own numbers and asks "Still right?". When she changes them:
--
--   change_family(p_kids, p_others)   signed in, her own row: the new numbers go to users.about_kids / about_others, and what was there goes to
--   public.family_changes             kids_was, others_was, was_at (when she had said that) next to the new ones and the time. Closed to everyone but the
--                                     server: not even she reads or writes it, so the team's line can be trusted.
--   admin_user_dossier                + family_changes, oldest first (patched in place after about_others_at)
--
-- The same numbers again, or a first answer, writes no row. Nothing here decides anything. save_about_you and save_family are as they were.
-- Back, in this order: do $$ declare d text := pg_get_functiondef('public.admin_user_dossier'::regproc); begin execute regexp_replace(d,
--   ', ''family_changes'', \(select jsonb_agg.*? where f\.user_id = u\.id\)', ''); end $$; drop function public.change_family(integer, integer);
--   drop table public.family_changes;   (the website then keeps the interview answer and saves no change; the changes kept so far are gone)
set lock_timeout = '3s';

create table if not exists public.family_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  kids_was smallint, others_was smallint, was_at timestamptz,
  kids smallint not null, others smallint not null,
  at timestamptz not null default now()
);
create index if not exists family_changes_user_idx on public.family_changes (user_id, id);
alter table public.family_changes enable row level security;
revoke all on public.family_changes from public, anon, authenticated;
grant select on public.family_changes to service_role;

create or replace function public.change_family(p_kids integer, p_others integer)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  u record;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_kids is null or p_others is null or p_kids not between 0 and 20 or p_others not between 0 and 20 then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select x.about_kids, x.about_others, x.about_you_at, x.about_others_at into u from public.users x where x.id = auth.uid() for update;
  if not found then
    return false;
  end if;
  -- Sent twice (a slow phone), or nothing new: nothing to keep.
  if u.about_kids is not distinct from p_kids and u.about_others is not distinct from p_others then
    return true;
  end if;
  -- A part she was never asked is no earlier answer: only a different number is a change.
  if (u.about_kids is not null and u.about_kids <> p_kids) or (u.about_others is not null and u.about_others <> p_others) then
    insert into public.family_changes (user_id, kids_was, others_was, was_at, kids, others)
    values (auth.uid(), u.about_kids, u.about_others, coalesce(u.about_others_at, u.about_you_at), p_kids, p_others);
  end if;
  update public.users set about_kids = p_kids, about_others = p_others, about_others_at = now() where id = auth.uid();
  return true;
end;
$$;
revoke all on function public.change_family(integer, integer) from public, anon;
grant execute on function public.change_family(integer, integer) to authenticated;

-- The team's page: the changes next to the answer. In place, so nothing newer in the function is lost.
do $do$
declare
  v_def text := pg_get_functiondef('public.admin_user_dossier'::regproc);
  v_at constant text := '''about_others_at'', u.about_others_at';
begin
  if position('family_changes' in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_at, ''))) / length(v_at) <> 1 then
    raise exception 'admin_user_dossier: about_others_at is not there exactly once';
  end if;
  execute replace(v_def, v_at, v_at || ', ''family_changes'', (select jsonb_agg(jsonb_build_object(''kids_was'', f.kids_was, ''others_was'', f.others_was, ''was_at'', f.was_at, ''kids'', f.kids, ''others'', f.others, ''at'', f.at) order by f.id) from public.family_changes f where f.user_id = u.id)');
end;
$do$;
$mig$;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', 'authenticated')::text, true);
  v_out := v_out || jsonb_build_object('saved', public.change_family((k + 1) % 5, o) and public.change_family((k + 1) % 5, o));
  v_out := v_out || jsonb_build_object('kept_one', (select count(*) = 1 and bool_and(kids_was = k and others_was = o) from public.family_changes where user_id = v_id));
  v_after := to_jsonb(pg_get_functiondef('public.admin_user_dossier'::regproc));
  v_out := v_out || jsonb_build_object(
    'page_has_it', position('family_changes' in v_after #>> '{}') > 0,
    'page_same', regexp_replace(v_after #>> '{}', ', ''family_changes'', \(select jsonb_agg.*? where f\.user_id = u\.id\)', '') = v_before #>> '{}');
  perform public.change_family(k, o);
  v_out := v_out || jsonb_build_object(
    'back_two', (select count(*) = 2 from public.family_changes where user_id = v_id) and exists (select 1 from public.users where id = v_id and about_kids = k and about_others = o),
    'closed', not has_table_privilege('authenticated', 'public.family_changes', 'select') and not has_function_privilege('anon', 'public.change_family(integer, integer)', 'execute'),
    'answered', (select count(*) from public.users where about_kids is not null and about_others is not null));
  raise exception 'DRYRUN %', v_out;
end
$dry$;
