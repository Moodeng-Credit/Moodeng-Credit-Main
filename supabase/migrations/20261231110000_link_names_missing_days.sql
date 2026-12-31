-- A proof link that came back after "ask again" is judged by what came back (2026-12-31).
--
-- THE GAP. paper_link_state goes through the files of a link one by one and answers at the first. After an "ask again" only reads made
-- since count, so an older file that was not read again had none, and its answer was "waits for the team". The new file was never
-- looked at: link_mark said "a person must look", and the app could not ask for the days still missing.
-- It needs an older file the new read left out. The usual read of a re-send takes all files of the link together, and then the older one
-- has a new read too. It is left out when a link holds more than one read takes (20 files, 14 MB: the oldest go), is locked or did not load.
--
-- 1) link_files_now: the one place that says, for a link that came back, which file was read since, which waits for its first read, and
--    which is only the old one next to a newer answer. A link nobody asked again for has no rows: nothing changes for it.
--    An older file we NEVER read is not "old": what looks missing may be in it, so it stays with a person (as askMissing.ts paperCounted).
-- 2) paper_link_state passes over the old ones. A new one without a read: "reading" for 3 minutes, then "waiting_team".
-- 3) unread_state: those 3 minutes, in one place. paper_states had them written out five times; it now asks this too. Nothing changes there.
--    A link's file never waits for Claude's batch (its copy is not read through claude_line), so it never gets "wait": "claude".
-- 4) link_paper_is_another and the "a file we could not read" of link_mark pass over the old ones too: the same fault. A blurred photo
--    that was answered with a good one was asked for again. While a new file is being read, the mark is "wait".
-- 5) paper_saw: after an "ask again" a link had two reads (the old and the new) and so no "saw". For a history it is now the read since.
--
-- NOBODY IS WRITTEN TO BECAUSE OF THIS FILE. links_ask_missing asks by the mark, so a link that is "missing" only from now on would be
-- asked about at its next run, for a send that may be days old. Those links get app_ask_skip here: they stay with a person, as they are now.
-- The next send on them, and every new link, goes the new way.
--
-- Safe to run again. ROLLBACK: take the pieces marked 20261231110000 out of paper_link_state, link_mark, link_paper_is_another and
-- paper_saw, put the 3 minutes back into paper_states, drop link_files_now and unread_state.

create or replace function app_private.unread_state(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$ select case when p_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end $$;

create or replace function app_private.link_files_now(p_link uuid, p_paper text)
returns table (path text, own boolean, turn text)
language sql
stable
security definer
set search_path = ''
as $$
  with f as materialized (
    select x ->> 'path' as path, x ->> 'item' as item, coalesce(x ->> 'item' = any(app_private.paper_link_items(p_paper)), false) as own, r.since, r.before
      from public.proof_requests q
      cross join lateral jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) x
      cross join lateral (
        select coalesce(bool_or(s.created_at > coalesce(q.reviewed_at, '-infinity'::timestamptz)), false) as since,
               coalesce(bool_or(s.created_at <= coalesce(q.reviewed_at, '-infinity'::timestamptz)), false) as before
          from public.document_scans s
         where s.user_id = q.user_id and s.origin = 'proof_request' and s.slot = q.id::text and x ->> 'path' = any(s.paths)) r
     where q.id = p_link and q.status = 'submitted' and q.review = 'ask_again' and jsonb_typeof(x) = 'object' and coalesce(x ->> 'path', '') <> ''
  )
  select f.path, f.own,
         case when f.since then 'read'
              when not f.before then 'unread'
              -- a newer answer for the same paper is there
              when exists (select 1 from f o where (o.own and f.own or o.item = f.item) and (o.since or not o.before)) then 'old' end
    from f;
$$;
revoke all on function app_private.unread_state(timestamptz), app_private.link_files_now(uuid, text) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
  v_asked jsonb := app_private.links_ask_missing(true) -> 'would';
begin
  for r in
    select * from (values
      ('app_private.paper_link_state(uuid,text,boolean)', $o$    -- This file's reads (after a send-back, only those of the new send).$o$,
       $n$    -- 20261231110000: it came back after "ask again". A new file that waits for its read comes first; an old one next to a newer answer never.
    if f.status = 'submitted' and f.review = 'ask_again' then
      if f.item = any(v_own) and exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.own and n.turn = 'unread') then
        return jsonb_build_object('state', app_private.unread_state(f.sent), 'sent', f.sent);
      end if;
      continue when exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.path = f.path and n.turn = 'old');
    end if;
    -- This file's reads (after a send-back, only those of the new send).$n$, 1),
      ('app_private.link_paper_is_another(uuid,text)', $o$     where jsonb_typeof(x) = 'object' and coalesce(x ->> 'path', '') <> ''$o$,
       $n$     where jsonb_typeof(x) = 'object' and coalesce(x ->> 'path', '') <> ''
       -- 20261231110000: not the old file next to a newer answer
       and not exists (select 1 from app_private.link_files_now(k.id, p_paper) n where n.path = x ->> 'path' and n.turn = 'old')$n$, 1),
      ('app_private.link_mark(uuid)', $o$in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''$o$,
       $n$in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                -- 20261231110000: not the old file next to a newer answer
                and not exists (select 1 from app_private.link_files_now(p.id, app_private.paper_of_item(i)) n where n.path = f ->> 'path' and n.turn = 'old')$n$, 1),
      ('app_private.link_mark(uuid)', $o$    return case when v_state ->> 'state' = 'not_enough'$o$,
       $n$    if v_state ->> 'state' = 'reading' then return jsonb_build_object('mark', 'wait', 'why', 'not read yet'); end if;
    return case when v_state ->> 'state' = 'not_enough'$n$, 2),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$and f ->> 'path' = any(c.paths)) s$o$,
       $n$and f ->> 'path' = any(c.paths)
               -- 20261231110000: a history that came back after "ask again": the read since. Payslips not: this one's days alone would
               -- ask again for the half we have.
               and (p_paper <> 'papers_history' or p.review is distinct from 'ask_again' or c.created_at > coalesce(p.reviewed_at, '-infinity'::timestamptz))) s$n$, 1),
      ('app_private.paper_states(uuid,text)', $o$case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end$o$, 'app_private.unread_state(d.started)', 2),
      ('app_private.paper_states(uuid,text)', $o$case when v_in.at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end$o$, 'app_private.unread_state(v_in.at)', 1),
      ('app_private.paper_states(uuid,text)', $o$case when not a.failed and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end$o$,
       $n$case when not a.failed then app_private.unread_state(a.created_at) else 'waiting_team' end$n$, 1),
      ('app_private.paper_states(uuid,text)', $o$case when not a.failed and a.readable is null and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end$o$,
       $n$case when not a.failed and a.readable is null then app_private.unread_state(a.created_at) else 'waiting_team' end$n$, 1)
    ) t(fn, old, new, n)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> r.n * length(r.old) then raise exception '% does not have the expected text % time(s)', r.fn, r.n; end if;
    execute replace(v_def, r.old, r.new);
  end loop;

  -- "missing" only since this file: left to a person for the send they are on, as before.
  update public.proof_requests q set app_ask_skip = q.submit_count
   where q.status = 'submitted'
     and q.id in (select (w ->> 'id')::uuid from jsonb_array_elements(app_private.links_ask_missing(true) -> 'would') w)
     and q.id not in (select (w ->> 'id')::uuid from jsonb_array_elements(v_asked) w);
end $piece$;
