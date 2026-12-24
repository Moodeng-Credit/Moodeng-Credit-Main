-- A statement's photos are read once (2026-12-24).
--
-- The read of six screenshots takes over a minute. When the phone lost the connection the app sent the same photos
-- again and the server read them all from zero, next to the first read: twice the wait, twice the cost, and the second
-- one was stopped by the server (both ran on one worker, which may use 2 s of processor time in all).
-- Now every read of a statement's files has a row here: a repeat gets the answer that is on its way, and the app asks
-- the DATABASE "is it ready?" (statement_read_state), never the worker that is busy reading.
--
--   statement_read_claim  service role: may this call do the read, or is it running / done already?
--   statement_read_state  the borrower, their own open statement: running, done (with the answer), lost, or none.
--
-- The answer kept here is exactly what the app gets (no betting marks, never a password); rows go after a day.
-- Safe to run twice. Nothing existing changes.

create table if not exists public.statement_reads (
  statement_id uuid not null references public.borrower_statements (id) on delete cascade,
  -- The files (and, for a typed password, that one try): app_private.statement_read_key.
  key text not null,
  -- The app's id of the try that started this read. A failed read is answered to that try only: the next tap reads again.
  try_id text,
  run_id uuid not null default gen_random_uuid() unique,
  runs smallint not null default 1,
  status text not null default 'running' check (status in ('running', 'done')),
  -- May another try get this answer? Not when the read failed or a file did not arrive.
  reuse boolean not null default false,
  reply jsonb,
  started_at timestamptz not null default now(),
  -- The worker says it is alive every 10 s; quiet for 35 s = it was stopped.
  beat_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (statement_id, key)
);
alter table public.statement_reads enable row level security;
revoke all on public.statement_reads from public, anon, authenticated;
grant select, insert, update, delete on public.statement_reads to service_role;
comment on table public.statement_reads is
  'One row per read of a statement''s files (check-loan-input kind statement_read), so the same photos are never read twice at once and the app can pick up an answer it missed. Service role only; the borrower asks through statement_read_state. Kept for a day.';

create or replace function app_private.statement_read_key(p_paths text[], p_try text, p_typed boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(case when p_typed then 'typed:' || coalesce(p_try, '') else '' end || '|' || array_to_string(p_paths, '|'))
$$;

-- What a try is told about a read: running | lost (its worker stopped) | done (with the answer) | none (read it).
create or replace function app_private.statement_read_view(p_row public.statement_reads, p_try text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_row.statement_id is null then
    return jsonb_build_object('status', 'none');
  end if;
  if p_row.status = 'running' then
    return jsonb_build_object('status', case when p_row.beat_at < now() - interval '35 seconds' then 'lost' else 'running' end);
  end if;
  if p_row.try_id = p_try
     -- Another try: a good answer, fresh, and still the last word on this statement (the days add up over its files).
     or (p_row.reuse and p_row.finished_at > now() - interval '1 hour'
         and not exists (select 1 from public.statement_reads o
                          where o.statement_id = p_row.statement_id and o.key <> p_row.key
                            and o.finished_at > p_row.finished_at and o.reply->>'ok' = 'true')) then
    return jsonb_build_object('status', 'done', 'reply', p_row.reply);
  end if;
  return jsonb_build_object('status', 'none');
end;
$$;

-- {go: true, run} = this call does the read. Else {go: false, status: 'running'} or {go: false, status: 'done', reply}.
create or replace function public.statement_read_claim(p_id uuid, p_paths text[], p_try text default null, p_typed boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := app_private.statement_read_key(p_paths, p_try, p_typed);
  v_row public.statement_reads;
  v_view jsonb;
  v_again boolean;
begin
  delete from public.statement_reads r where r.started_at < now() - interval '1 day';
  insert into public.statement_reads (statement_id, key, try_id) values (p_id, v_key, p_try)
  on conflict (statement_id, key) do nothing
  returning * into v_row;
  if v_row.run_id is not null then
    return jsonb_build_object('go', true, 'run', v_row.run_id);
  end if;
  select * into v_row from public.statement_reads r where r.statement_id = p_id and r.key = v_key for update;
  v_view := app_private.statement_read_view(v_row, p_try);
  if v_view->>'status' in ('running', 'done') then
    return v_view || jsonb_build_object('go', false);
  end if;
  -- Stopped by the server: the same try starts it again once by itself, then it is a failed read.
  v_again := v_view->>'status' = 'lost' and v_row.try_id = p_try;
  if v_again and v_row.runs >= 2 then
    update public.statement_reads r
       set status = 'done', reuse = false, reply = '{"ok": false, "error": "read_failed"}'::jsonb, finished_at = now()
     where r.statement_id = p_id and r.key = v_key
    returning * into v_row;
    return jsonb_build_object('go', false, 'status', 'done', 'reply', v_row.reply);
  end if;
  update public.statement_reads r
     set try_id = p_try, run_id = gen_random_uuid(), runs = case when v_again then r.runs + 1 else 1 end,
         status = 'running', reuse = false, reply = null, started_at = now(), beat_at = now(), finished_at = null
   where r.statement_id = p_id and r.key = v_key
  returning * into v_row;
  return jsonb_build_object('go', true, 'run', v_row.run_id);
end;
$$;

-- The app's "is it ready?": the caller's own open statement only (anything else is 'none').
create or replace function public.statement_read_state(p_id uuid, p_paths text[], p_try text default null, p_typed boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.statement_reads;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select r.* into v_row
    from public.statement_reads r
    join public.borrower_statements s on s.id = r.statement_id
   where r.statement_id = p_id and r.key = app_private.statement_read_key(p_paths, p_try, p_typed)
     and s.user_id = v_uid and s.status = 'open';
  return app_private.statement_read_view(v_row, p_try);
end;
$$;

revoke all on function app_private.statement_read_key(text[], text, boolean) from public, anon, authenticated;
revoke all on function app_private.statement_read_view(public.statement_reads, text) from public, anon, authenticated;
revoke all on function public.statement_read_claim(uuid, text[], text, boolean) from public, anon, authenticated;
revoke all on function public.statement_read_state(uuid, text[], text, boolean) from public, anon;
grant execute on function public.statement_read_claim(uuid, text[], text, boolean) to service_role;
grant execute on function public.statement_read_state(uuid, text[], text, boolean) to authenticated;
