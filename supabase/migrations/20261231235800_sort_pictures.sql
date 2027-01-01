-- Add all your papers at once, we sort them (George, 2026-12-31). A borrower picked 41 screenshots, the form took 20 at most
-- and kept none; two months of history is 15 screenshots for most people and 60 for some apps.
--
-- 1. picture_looks: one row per picture they added on the papers step and what one small look said it is (function
--    sort-pictures). Only for sorting on the screen and for finding the pictures again after a reload. It decides nothing.
-- 2. my_unsent_pictures: the pictures of the last day that are in no paper yet.
-- 3. 10 sends a day stays, but a history sent in one go counts once: 100 screenshots are ten sends of ten.
-- Undo: drop the table and the three functions; put "10 then" back in submit_income_document.

create table if not exists public.picture_looks (
  path text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  mime text not null,
  size integer not null,
  hash text not null,
  kind text not null,
  app text,
  day_from date,
  day_to date,
  created_at timestamptz not null default now()
);
create index if not exists picture_looks_user_at on public.picture_looks (user_id, created_at desc);
alter table public.picture_looks enable row level security;
revoke all on public.picture_looks from anon, authenticated;
comment on table public.picture_looks is 'Papers step: what each added picture looks like, to sort it. Decides nothing; the paper readers do.';

create or replace function public.unsent_pictures_of(p_user uuid)
returns setof public.picture_looks
language sql stable security definer set search_path to '' as $$
  select l.* from public.picture_looks l
   where l.user_id = p_user and l.created_at > now() - interval '1 day'
     and not exists (select 1 from public.income_documents d
                      where d.user_id = p_user and d.created_at > now() - interval '2 days'
                        and d.files @> jsonb_build_array(jsonb_build_object('path', l.path)))
   order by l.created_at, l.path;
$$;
revoke all on function public.unsent_pictures_of(uuid) from public, anon, authenticated;
grant execute on function public.unsent_pictures_of(uuid) to service_role;

-- The very same file is in a paper of theirs that we read and did not send back.
create or replace function public.picture_is_in(p_user uuid, p_hash text)
returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.income_documents d
                  where d.user_id = p_user and d.created_at > now() - interval '60 days'
                    and d.status = 'done' and d.verdict is distinct from 'resend' and coalesce(d.decision, '') <> 'declined'
                    and d.file_hashes @> array[p_hash]);
$$;
revoke all on function public.picture_is_in(uuid, text) from public, anon, authenticated;
grant execute on function public.picture_is_in(uuid, text) to service_role;

create or replace function public.my_unsent_pictures()
returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('path', p.path, 'name', p.name, 'mime', p.mime, 'size', p.size, 'hash', p.hash, 'kind', p.kind,
                                               'app', p.app, 'from', p.day_from, 'to', p.day_to, 'have', public.picture_is_in(p.user_id, p.hash))
                            order by p.created_at, p.path), '[]'::jsonb)
    from public.unsent_pictures_of(auth.uid()) p;
$$;
revoke all on function public.my_unsent_pictures() from public, anon;
grant execute on function public.my_unsent_pictures() to authenticated;

do $do$
declare
  v_def text := pg_get_functiondef('public.submit_income_document(jsonb,text,numeric,numeric)'::regprocedure);
  v_old text := $o$  if (select count(*) from public.income_documents where user_id = uid and created_at > now() - interval '1 day') >= 10 then$o$;
begin
  if position('one sitting' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'submit_income_document is not as expected'; end if;
  execute replace(v_def, v_old, $n$  -- The batches of one sitting (a history in tens, back to back: history_batch) are one send. 60 in all, whatever they are.
  if (select count(*) >= 60 or count(*) filter (where not exists (
              select 1 from public.paper_sends s join public.paper_sends b on b.user_id = s.user_id and b.paper = s.paper and b.doc_id <> s.doc_id
               where s.doc_id = d.id and s.paper = 'papers_history' and b.created_at < s.created_at and b.created_at >= s.created_at - interval '2 minutes')) >= 10
        from public.income_documents d where d.user_id = uid and d.created_at > now() - interval '1 day') then$n$);
end
$do$;
