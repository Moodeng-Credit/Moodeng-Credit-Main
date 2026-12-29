-- Three ticks on every photo and PDF (George, 29 Dec 2026: "when i tap on it, it should have 1) not ai 2) not fake
-- address or numbers 3) not fake due dates").
--
-- 1) public.file_checks: one row per file and check. A file is known by its CONTENT (the eTag storage keeps, an MD5): the
--    same photo sent on Messenger, copied to the Documents page and sent again on a proof link is one file with one result.
--      kind     ai       a stamp or a maker's name in the file
--               numbers  the name, employee number, address and reference numbers on it
--               dates    the dates on it
--      state    ok (nothing found) | look (a person should look) | bad (can't be real) | cannot (looked, could not tell)
--    No row = nobody checked it. The page says so, it never shows a tick for that.
-- 2) public.save_file_checks(p_rows, p_by, p_version): the only way in. From the paper readers ('code') and in bulk for the
--    old files ('claude'). A row names its file by etag, or by path (bucket optional):
--      [{"etag": "…", "ai": {"state": "ok"}, "numbers": {"state": "bad", "reason": "…"}, "dates": {"state": "ok"}}]
--    A check that is left out is not touched. Every state but ok needs a reason.
--    THE WORSE ONE STAYS: a new ok or cannot never takes a look or bad away. The same file sent again weeks later has no day
--    "still to come" any more, and that must not clean it. Only a newer version of the same checker can. A wrong red that has
--    to go: delete its row.
-- 3) public.admin_file_checks(p_files): what the page shows. Admins only.
--
-- For the team's eyes only. Nothing reads it to decide anything: no score, limit, hold, approval or message, and no borrower
-- sees it. A reason can quote a name or an address, so a row goes in the night after the last copy of its file is gone.
--
-- Edge functions: kyc-cross-check, check-loan-input (_shared/fileChecks.ts). Without this migration they only log that the
-- result was not saved. Safe to run twice. Doc: docs/FILE_CHECKS.md. Tests: supabase/tests/file_checks.test.sql
-- ROLLBACK: select cron.unschedule('file-checks-gone'); drop function public.admin_file_checks(jsonb),
--           public.save_file_checks(jsonb, text, int), app_private.file_check_rank(text); drop table public.file_checks;

create table if not exists public.file_checks (
  etag text not null check (etag ~ '^[0-9a-f]{32}(-[0-9]{1,5})?$'),
  kind text not null check (kind in ('ai', 'numbers', 'dates')),
  state text not null check (state in ('ok', 'look', 'bad', 'cannot')),
  reason text check (length(reason) between 1 and 400),
  checked_by text not null check (checked_by in ('code', 'claude')),
  version int not null check (version > 0),
  checked_at timestamptz not null default now(),
  primary key (etag, kind),
  constraint file_checks_says_why check (state = 'ok' or reason is not null)
);
comment on table public.file_checks is 'Is this file real? One row per file (by content) and check: ai, numbers, dates. Shown to the team, decides nothing.';
alter table public.file_checks enable row level security;
revoke all on public.file_checks from public, anon, authenticated;
grant select on public.file_checks to service_role;

create or replace function app_private.file_check_rank(p_state text)
returns int
language sql
immutable
set search_path = ''
as $$ select array_position(array['cannot', 'ok', 'look', 'bad'], p_state) $$;
revoke all on function app_private.file_check_rank(text) from public, anon, authenticated;

create or replace function public.save_file_checks(p_rows jsonb, p_by text, p_version int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'p_rows must be a list' using errcode = '22023'; end if;
  with files as materialized (
    select o.bucket_id, o.name, btrim(o.metadata ->> 'eTag', '"') as etag
      from storage.objects o
     where o.bucket_id in ('income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments')
  ), given as (
    select r.j, nullif(lower(btrim(r.j ->> 'etag', '" ')), '') as etag, r.j ->> 'path' as path, r.j ->> 'bucket' as bucket
      from jsonb_array_elements(p_rows) as r(j)
  ), keyed as (
    select g.j, coalesce(g.etag, g.path, '?') as given, f.etag
      from given g
      left join lateral (
        select x.etag from files x
         where case when g.etag is not null then x.etag = g.etag else x.name = g.path and (g.bucket is null or x.bucket_id = g.bucket) end
         limit 1
      ) f on true
  ), checks as (
    -- The same file can be twice in one list: the worse one counts.
    select distinct on (k.etag, c.kind) k.etag, c.kind, k.j -> c.kind ->> 'state' as state, left(nullif(btrim(k.j -> c.kind ->> 'reason'), ''), 400) as reason
      from keyed k
      cross join (values ('ai'), ('numbers'), ('dates')) as c(kind)
     where k.etag is not null and jsonb_typeof(k.j -> c.kind) = 'object'
       -- By path, a locked PDF can have been read from the copy we opened, and that copy lost the maker's name.
       and not (c.kind = 'ai' and k.j -> c.kind ->> 'state' = 'ok' and nullif(btrim(k.j ->> 'etag', '" '), '') is null
                and exists (select 1 from public.locked_pdfs l where l.path = k.given))
     order by k.etag, c.kind, app_private.file_check_rank(k.j -> c.kind ->> 'state') desc nulls first
  ), saved as (
    insert into public.file_checks as old (etag, kind, state, reason, checked_by, version, checked_at)
    select c.etag, c.kind, c.state, c.reason, p_by, p_version, now() from checks c
    on conflict (etag, kind) do update
      set state = excluded.state, reason = excluded.reason, checked_by = excluded.checked_by, version = excluded.version, checked_at = excluded.checked_at
      where app_private.file_check_rank(excluded.state) >= app_private.file_check_rank(old.state)
         or (excluded.checked_by = old.checked_by and excluded.version > old.version)
    returning 1
  )
  select jsonb_build_object(
           'checks', (select count(*) from checks),
           'saved', (select count(*) from saved),
           'no_file', (select coalesce(jsonb_agg(distinct k.given), '[]'::jsonb) from keyed k where k.etag is null))
    into v_out;
  return v_out;
end;
$$;
revoke all on function public.save_file_checks(jsonb, text, int) from public, anon, authenticated;
grant execute on function public.save_file_checks(jsonb, text, int) to service_role;

-- p_files: [{"bucket": "income-docs", "path": "…"}], at most 300. Gives each file we still have, with the checks it has.
-- chat = the same bytes came through Messenger, which takes an AI stamp out of a photo: the page then says "can't tell".
create or replace function public.admin_file_checks(p_files jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return (
    with asked as (
      select distinct j ->> 'bucket' as bucket, j ->> 'path' as path
        from jsonb_array_elements(case when jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end) as j
       limit 300
    ), own as (
      select a.bucket, a.path, btrim(o.metadata ->> 'eTag', '"') as etag
        from asked a join storage.objects o on o.bucket_id = a.bucket and o.name = a.path
       where a.bucket in ('income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments')
    ), keys as (
      select bucket, path, etag, false as copy from own
      union all
      -- A locked PDF: what was found on its copy without a password counts for it.
      select w.bucket, w.path, btrim(o.metadata ->> 'eTag', '"'), true
        from own w
        join public.locked_pdfs l on l.bucket = w.bucket and l.path = w.path and l.open_path is not null
        join storage.objects o on o.bucket_id = l.bucket and o.name = l.open_path
    ), best as (
      select distinct on (k.bucket, k.path, c.kind) k.bucket, k.path, c.kind, c.state, c.reason, c.checked_by, c.checked_at
        from keys k join public.file_checks c on c.etag = k.etag
       -- We made that copy ourselves: "no AI stamp" in it says nothing about the file they sent.
       where not (k.copy and c.kind = 'ai' and c.state in ('ok', 'cannot'))
       order by k.bucket, k.path, c.kind, app_private.file_check_rank(c.state) desc, c.checked_at desc
    ), chat as (
      select distinct btrim(o.metadata ->> 'eTag', '"') as etag from storage.objects o where o.bucket_id = 'messenger-attachments'
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'bucket', w.bucket, 'path', w.path,
             'chat', exists (select 1 from chat c where c.etag = w.etag),
             'checks', (select coalesce(jsonb_object_agg(b.kind, jsonb_build_object('state', b.state, 'reason', b.reason, 'by', b.checked_by, 'at', b.checked_at)), '{}'::jsonb)
                          from best b where b.bucket = w.bucket and b.path = w.path)
           )), '[]'::jsonb)
      from own w
  );
end;
$$;
revoke all on function public.admin_file_checks(jsonb) from public, anon;
grant execute on function public.admin_file_checks(jsonb) to authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('file-checks-gone', '43 19 * * *', $job$
  delete from public.file_checks c
   where not exists (select 1 from storage.objects o
                      where o.bucket_id in ('income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments')
                        and btrim(o.metadata ->> 'eTag', '"') = c.etag)
  $job$);
  end if;
end;
$cron$;
