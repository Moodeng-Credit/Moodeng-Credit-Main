-- A file on a proof link that nobody looked at, a sign of a changed bill, and why a paper was refused (2026-12-31).
--
-- 1) LINK FILES WITHOUT A COPY. Our own look at the files of a link (supabase/functions/_shared/paperChecksRun.ts) runs on the copy we make of
--    them. When that copy was never made (the read failed, more files than one read takes, a photo type nobody can open), nobody looked at the
--    file and nothing said so. Now it is written down which copy a file has (app_private.link_file_copies: also when the same file was sent
--    before, then the copy has another path), and link_files_left(link) names those without one. Such a link is for a person: it does not
--    close, and the app does not ask them for what they have sent. lateLinkFiles.ts makes the copy again, four times at most.
--    ONLY LINKS SENT FROM NOW ON (setting link_files_from): every link of before stays as it is.
-- 2) A SIGN ON A FILE. A bill or GScore that was edited, sent by another account, or shows something that can't be real did not stop its link
--    from closing: only pay papers and histories are held by their own rule. link_signs(link) says the first one with what was seen; the link is
--    for a person then, and last_check does not lift the hold. Follows the switch paper_checks. Nothing says no by itself.
-- 3) WHY. get_my_income_document (/documents) and get_send_link (/send, no sign-in) give "why" next to the reason: a word paper_saw already
--    uses about the paper itself, from the list in refused_why, and nothing else.
--
-- Nothing is sent. Safe to run again. Can go before or after the functions: before it they log one line for each copy and work as they did.
-- Dry run: supabase/queries/dryrun_20261231210000.sql. Tests: supabase/tests/links_nobody_looked.sh, send_links.sh.
-- ROLLBACK: papers_not_looked from 20261231200000, the pieces marked 20261231210000 out of link_mark, last_check and get_send_link,
-- get_my_income_document from 20261213200000, then drop the functions and the two tables made here.

insert into public.telegram_bot_settings (key, value, description) values
  ('link_files_from', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'Proof links sent from this moment on do not close while one of their files has no copy we looked at.')
on conflict (key) do nothing;

-- ── 1 ── ────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists app_private.link_file_copies (
  link_id uuid not null references public.proof_requests(id) on delete cascade,
  path text not null,
  scan_id uuid not null,
  at timestamptz not null default now(),
  primary key (link_id, path)
);
-- `send` = the submit_count the tries are about: files sent since are a new start.
create table if not exists app_private.link_copy_tries (
  link_id uuid primary key references public.proof_requests(id) on delete cascade,
  send integer not null,
  tries integer not null default 0,
  at timestamptz not null default now()
);
revoke all on app_private.link_file_copies, app_private.link_copy_tries from public, anon, authenticated;

create or replace function app_private.link_files_left(p_link uuid)
returns table (item text, path text, name text, mime text)
language sql
stable
security definer
set search_path = ''
as $$
  select f ->> 'item', f ->> 'path', coalesce(nullif(btrim(f ->> 'name'), ''), regexp_replace(f ->> 'path', '^.*/', '')), lower(coalesce(f ->> 'mime', ''))
    from public.proof_requests q
    cross join lateral jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) with ordinality t(f, o)
   where q.id = p_link and jsonb_typeof(f) = 'object' and coalesce(f ->> 'path', '') <> ''
     and app_private.document_scans_on()
     and q.submitted_at > coalesce((select app_private.stage_ts(s.value) from public.telegram_bot_settings s where s.key = 'link_files_from'), 'infinity'::timestamptz)
     -- a person decides these links anyway, and their files have their own checks
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i where i ->> 'id' ~ '^(bet|agent)_')
     and coalesce(f ->> 'mime', '') !~* '^(video|audio)/'
     and not exists (select 1 from app_private.link_file_copies c where c.link_id = q.id and c.path = f ->> 'path')
     and not exists (select 1 from public.document_scans s where s.user_id = q.user_id and f ->> 'path' = any (s.paths))
   order by o;
$$;

create or replace function public.link_files_copied(p_link uuid, p_paths text[], p_scan uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.link_file_copies (link_id, path, scan_id) select p_link, x, p_scan from unnest(p_paths) x where p_scan is not null
  on conflict (link_id, path) do update set scan_id = excluded.scan_id, at = now();
$$;

-- The links that wait for us with a file nobody looked at. Without a link: only those whose turn it is (0.4, 1.9, 5.9 and 11.9 hours after the
-- send or the try before, for three days, as every later look: lateCopies.ts).
create or replace function public.link_files_due(p_link uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'user_id', x.user_id, 'tries', x.tries, 'due', x.due, 'files', x.files) order by x.tries, x.submitted_at), '[]'::jsonb)
    from (select q.id, q.user_id, q.submitted_at, t.tries,
                 t.tries < 4 and q.submitted_at > now() - interval '3 days'
                   and now() - t.at >= (array[0.4, 1.9, 5.9, 11.9])[t.tries + 1] * interval '1 hour' as due,
                 (select jsonb_agg(jsonb_build_object('item', l.item, 'path', l.path, 'name', l.name, 'mime', l.mime)) from app_private.link_files_left(q.id) l) as files
            from public.proof_requests q
            left join app_private.link_copy_tries k on k.link_id = q.id and k.send = coalesce(q.submit_count, 1)
            cross join lateral (select coalesce(k.tries, 0) as tries, coalesce(k.at, q.submitted_at) as at) t
           where q.status = 'submitted' and (q.review is null or (q.review = 'ask_again' and q.submitted_at > coalesce(q.reviewed_at, '-infinity'::timestamptz)))
             and case when p_link is null then q.submitted_at > now() - interval '3 days' else q.id = p_link end) x
   where x.files is not null and (p_link is not null or x.due);
$$;

-- One try is taken, by one run only: its number, or null when it is not this link's turn. p_stop = no more tries (nobody can open the file).
create or replace function public.link_files_try(p_link uuid, p_stop boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_send integer;
  v_n integer;
begin
  select coalesce(q.submit_count, 1) into v_send from public.proof_requests q where q.id = p_link for update;
  if not found then return null; end if;
  if not p_stop and public.link_files_due(p_link) -> 0 ->> 'due' is distinct from 'true' then return null; end if;
  insert into app_private.link_copy_tries as k (link_id, send, tries, at) values (p_link, v_send, case when p_stop then 4 else 1 end, now())
  on conflict (link_id) do update set tries = case when p_stop then 4 when k.send = v_send then k.tries + 1 else 1 end, send = v_send, at = now()
  returning tries into v_n;
  return v_n;
end;
$$;
revoke all on function app_private.link_files_left(uuid), public.link_files_copied(uuid, text[], uuid), public.link_files_due(uuid), public.link_files_try(uuid, boolean) from public, anon, authenticated;
grant execute on function public.link_files_copied(uuid, text[], uuid), public.link_files_due(uuid), public.link_files_try(uuid, boolean) to service_role;

-- ── 2 ── ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The first sign on a file of this link, with what was seen. The words are for the team only (paperChecks.ts holdWords).
create or replace function app_private.link_signs(p_link uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left('Look at ' || coalesce((select string_agg(coalesce(nullif(btrim(f ->> 'name'), ''), 'a file'), ', ' order by o)
                                   from jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) with ordinality t(f, o)
                                  where f ->> 'path' = any (s.paths) or exists (select 1 from app_private.link_file_copies c where c.link_id = q.id and c.scan_id = s.id and c.path = f ->> 'path')), 'a file')
         || ': ' || w.words, 400)
    from public.proof_requests q
    join public.document_scans s on s.user_id = q.user_id and s.origin = 'proof_request'
         and (s.slot = q.id::text or exists (select 1 from app_private.link_file_copies c where c.link_id = q.id and c.scan_id = s.id))
    cross join lateral (values
      (1, 'sample', 'it says itself it is not real: “' || coalesce(s.doc_checks -> 'sample' ->> 0, 'a sample') || '”'),
      (2, 'edited', 'the file itself says: ' || coalesce(s.doc_checks ->> 'made_with', 'changed or made with a tool')),
      (3, 'made_up', coalesce((select string_agg(m, ' ') from jsonb_array_elements_text(case when jsonb_typeof(s.doc_checks -> 'made_up') = 'array' then s.doc_checks -> 'made_up' else '[]'::jsonb end) m), 'a date, name or address that can’t be real')),
      (4, 'reused', 'another account sent the same file')) w(o, code, words)
   where q.id = p_link and app_private.paper_checks_on() and jsonb_typeof(s.doc_checks -> 'hold') = 'array' and s.doc_checks -> 'hold' ? w.code
   order by w.o, s.created_at limit 1;
$$;
revoke all on function app_private.link_signs(uuid) from public, anon, authenticated;

-- ── 3 ── ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Why this paper was refused, in one word the cards know (src/lib/papersStep.ts SAW_WHYS), or null. paper_saw decides it, so the form, /documents
-- and /send can't disagree. /send has no sign-in: only words of this list, only about the paper, never a name, a date or an amount.
create or replace function app_private.refused_why(p_doc uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select x.why from (
    select app_private.paper_saw(d.user_id, case when d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') then 'papers_history' else 'papers_payslips' end,
             case when d.resend_reason = 'no_income' then 'no_money' else 'unreadable' end, d.id) ->> 'why' as why
      from public.income_documents d
     where d.id = p_doc and d.decision is null and d.verdict = 'resend' and d.status not in ('pending', 'processing')
       and d.resend_reason in ('no_income', 'unreadable', 'scanned_pdf', 'unsupported_file')) x
   where x.why in ('no_rows', 'blur', 'dark', 'glare', 'small', 'file', 'covered', 'low_res');
$$;
revoke all on function app_private.refused_why(uuid) from public, anon, authenticated;

-- What a look gave no answer about, as 20261231200000, with the files that have no copy, and the copies of files that were sent before.
create or replace function app_private.papers_not_looked(p_user uuid, p_link uuid default null)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- What a person said yes to since is settled.
  with since as (
    select greatest(now() - interval '90 days', case when u.loan_access_status::text = 'approved' then u.loan_access_approved_at end) as at
      from public.users u where u.id = p_user
  )
  select left(x.line, 600) from (
    select 1 as o, s.created_at,
           case when s.doc_checks ->> 'late_find' = 'true' then 'Our later look at a paper found something: look at it'
                else coalesce(nullif(btrim(regexp_replace(s.doc_checks -> 'not_looked' ->> 'line', '^[^A-Za-z]+', '')), ''), 'A paper was not looked at by our checks: please open it') end as line
      from public.document_scans s
     where s.user_id = p_user and s.created_at > (select at from since)
       and (p_link is null or (s.origin = 'proof_request' and (s.slot = p_link::text or exists (select 1 from app_private.link_file_copies c where c.link_id = p_link and c.scan_id = s.id))))
       and (jsonb_typeof(s.doc_checks -> 'not_looked') = 'object' or s.doc_checks ->> 'late_find' = 'true'
            or (s.origin = 'proof_request' and s.readable and s.doc_checks is null))
       and not exists (select 1 from public.proof_requests q
                        where s.origin = 'proof_request' and q.id::text = s.slot and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %'
                          and q.reviewed_at > s.created_at)
    union all
    select 2, d.created_at, f ->> 'detail'
      from public.income_documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
     where p_link is null and d.user_id = p_user and d.created_at > (select at from since) and d.status = 'done' and d.decision is null
       and d.verdict is distinct from 'resend' and f ->> 'code' in ('sample_not_checked', 'garbled_not_checked', 'other_accounts_not_checked')
    union all
    select 3, g.graded_at, regexp_replace(g.grade -> 'not_looked' ->> 'line', '^[^A-Za-z]+', '')
      from (select p.graded_at, p.grade from public.pre_screenings p where p.user_id = p_user and p.graded_at is not null
             order by p.sent_at desc nulls last, p.created_at desc limit 1) g
     where p_link is null and g.graded_at > (select at from since) and jsonb_typeof(g.grade -> 'not_looked') = 'object'
    union all
    -- 20261231210000: a file of a link that waits for us, with no copy we looked at
    select 4, q.submitted_at, 'Nobody looked at ' || l.names || ' yet: we could not make our copy of it'
      from public.proof_requests q
      cross join lateral (select string_agg(n.name, ', ') as names from app_private.link_files_left(q.id) n) l
     where q.user_id = p_user and (p_link is null or q.id = p_link) and q.status = 'submitted' and l.names is not null
       and q.submitted_at > now() - interval '90 days'
  ) x
  order by x.o, x.created_at desc limit 1;
$$;

do $piece$
declare
  v record;
  d text;
begin
  for v in select * from (values
      ('app_private.link_mark(uuid)', $o$  -- A file of a pay or history paper that every read of ours found unreadable.
$o$,
       $n$  -- 20261231210000: a file we have no copy of. Before our own count of days and payslips: that would ask them for what they have sent.
  if exists (select 1 from app_private.link_files_left(p.id)) then
    return jsonb_build_object('mark', 'person', 'why', 'nobody looked at ' || left((select string_agg(l.name, ', ') from app_private.link_files_left(p.id) l), 300) || ' yet: we could not make our copy of it');
  end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
$n$),
      ('app_private.link_mark(uuid)', $o$  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;

  return jsonb_build_object('mark', 'clean');$o$,
       $n$  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;
  -- 20261231210000: a sign on one of its files.
  v_label := app_private.link_signs(p.id);
  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;

  return jsonb_build_object('mark', 'clean');$n$),
      ('app_private.last_check(uuid)', $o$                     else jsonb_build_object('state', 'us', 'key', 'not_looked', 'why', v_text) end;
  end if;
$o$,
       $n$                     else jsonb_build_object('state', 'us', 'key', 'not_looked', 'why', v_text) end;
  end if;
  -- 20261231210000: a sign on a file of this link.
  v_text := app_private.link_signs(q.id);
  if v_text is not null then return o || jsonb_build_object('state', 'us', 'key', 'sign', 'why', v_text); end if;
$n$),
      ('public.get_send_link(text)', $o$        then d.resend_reason end,
$o$,
       $n$        then d.resend_reason end,
      -- 20261231210000: one word about the paper itself, from a fixed list, or nothing
      'why', app_private.refused_why(d.id),
$n$)
    ) t(sig, old, new)
  loop
    d := pg_get_functiondef(v.sig::regprocedure);
    if position(v.new in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, v.old, ''))) <> length(v.old) then raise exception '% does not have the expected text once: %', v.sig, left(v.old, 80); end if;
    execute replace(d, v.old, v.new);
  end loop;
end $piece$;

-- /documents: the same word as one more column. A function that returns a table gets a new column only when it is made again.
do $doc$
declare
  d text := pg_get_functiondef('public.get_my_income_document()'::regprocedure);
  v record;
begin
  if position('refused_why' in d) > 0 then return; end if;
  for v in select * from (values
      ('reason text, questions jsonb)', 'reason text, questions jsonb, why text)'),
      ($o$         ) else '[]'::jsonb end
  from public.income_documents d$o$, $n$         ) else '[]'::jsonb end,
         app_private.refused_why(d.id)
  from public.income_documents d$n$)) t(old, new)
  loop
    if (length(d) - length(replace(d, v.old, ''))) <> length(v.old) then raise exception 'get_my_income_document does not have the expected text once: %', left(v.old, 60); end if;
    d := replace(d, v.old, v.new);
  end loop;
  drop function public.get_my_income_document();
  execute d;
end $doc$;
revoke all on function public.get_my_income_document() from public;
grant execute on function public.get_my_income_document() to authenticated;
