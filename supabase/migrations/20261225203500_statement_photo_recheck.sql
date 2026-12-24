-- History photos nobody checked for betting get checked later (George 2026-12-25: "how can the ai miss that …
-- make sure that doesn't happen again").
--
-- The line-by-line betting read of history photos began on 2026-12-16 (20261216223000_photo_gambling_checks.sql).
-- Photos sent before that day carry no mark, and a read that failed was never tried again: 45 histories said
-- "couldn't be checked for gambling" and stayed that way. The edge side is _shared/statementPhotoRecheck.ts (the
-- 30-min sweep starts it). Here: how many times a history was tried, and the one way its marks are written.
--
-- DEPLOY ORDER: this file first, then kyc-cross-check. Alone it changes nothing: two empty columns and a function
-- only the service role may call. Nothing is read, decided, held or sent by this file.

alter table public.borrower_statements
  add column if not exists photo_check_tries smallint not null default 0,
  add column if not exists photo_check_at timestamptz;

comment on column public.borrower_statements.photo_check_tries is
  'Late betting checks of this history''s photos that read nothing new (statementPhotoRecheck.ts). Our AI being down uses up none.';
comment on column public.borrower_statements.photo_check_at is
  'When the late betting check last started on this history.';

-- The marks of a late check, by file path: {"<path>": {"ok": true, "names": […], "ai": […]}}. Written in one step,
-- with the row locked, so a mark is never lost to another write of the same history. A photo already checked
-- (gambling.ok = true) is never touched: a late read can add a check, never take one away. Nothing else on the row
-- changes: bet_names, bet_total_php and bet_hold decide holds and turn-downs, and a late read may not.
-- Returns how many files got a mark.
create or replace function public.statement_photo_marks(p_id uuid, p_marks jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_files jsonb;
  v_new jsonb;
  v_n integer := 0;
begin
  if p_id is null or jsonb_typeof(p_marks) is distinct from 'object' then
    return 0;
  end if;
  select s.files into v_files from public.borrower_statements s where s.id = p_id for update;
  if v_files is null or jsonb_typeof(v_files) <> 'array' then
    return 0;
  end if;
  select coalesce(jsonb_agg(case when e.hit then e.f || jsonb_build_object('gambling', p_marks -> (e.f ->> 'path')) else e.f end order by e.ord), '[]'::jsonb),
         count(*) filter (where e.hit)
    into v_new, v_n
    from (select x.f, x.ord,
                 coalesce(jsonb_typeof(x.f) = 'object'
                          and p_marks ? (x.f ->> 'path')
                          and jsonb_typeof(p_marks -> (x.f ->> 'path')) = 'object'
                          and jsonb_typeof(p_marks -> (x.f ->> 'path') -> 'ok') = 'boolean'
                          and x.f -> 'gambling' -> 'ok' is distinct from 'true'::jsonb, false) as hit
            from jsonb_array_elements(v_files) with ordinality x(f, ord)) e;
  if v_n > 0 then
    update public.borrower_statements s set files = v_new where s.id = p_id;
  end if;
  return v_n;
end;
$$;

revoke all on function public.statement_photo_marks(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.statement_photo_marks(uuid, jsonb) to service_role;
