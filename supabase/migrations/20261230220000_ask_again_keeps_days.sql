-- After the app's own "ask again" on a link, the days its files showed keep counting (2026-12-30).
--
-- paper_link_scans leaves out what was read on a link that was asked again. That is right for "is this link done", but
-- history_files counts the days of a history with it too: a 12-day history on a link was gone the moment the app asked for the
-- other 18 days, and the next ask named the 12 days again.
--
-- 1) paper_link_scans_days: the same reads, for the count of days only, and what was read before the APP asked again stays in.
--    When a PERSON asked again it stays out, as today: they looked, and it may be the wrong account or a paper they did not trust.
-- 2) person_asked_again_at: "reviewed_by" only keeps the last one who asked. Without this column an ask of the app AFTER a
--    person's would bring back what the person sent back. Filled from now on; for a link the app asked on last, we can't tell
--    any more whether a person asked before that.
-- 3) history_files counts with it. paper_link_scans and everybody else who uses it stay as they are.
--
-- Nothing is sent. Safe to run again. ROLLBACK: history_files with paper_link_scans(p_user) again, drop paper_link_scans_days, the
-- trigger person_asked_again, app_private.tg_person_asked_again and the column.

alter table public.proof_requests add column if not exists person_asked_again_at timestamptz;
comment on column public.proof_requests.person_asked_again_at is 'When a person of the team last tapped "Ask again" on it. What was read before that never counts toward the days of a history while the link is asked again (paper_link_scans_days).';

create or replace function app_private.tg_person_asked_again()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- "Papers …" = the app (link_ask_again_by_app and the papers rule)
  if new.review = 'ask_again' and coalesce(new.reviewed_by, '') not like 'Papers %' then new.person_asked_again_at := new.reviewed_at; end if;
  return new;
end;
$$;
drop trigger if exists person_asked_again on public.proof_requests;
create trigger person_asked_again before update of review, reviewed_at on public.proof_requests
  for each row when (new.review = 'ask_again' and new.reviewed_at is distinct from old.reviewed_at) execute function app_private.tg_person_asked_again();

-- The ones a person asked again last: that we know. Changes nothing else on the row, so no other trigger has anything to do.
update public.proof_requests set person_asked_again_at = reviewed_at
 where review = 'ask_again' and coalesce(reviewed_by, '') not like 'Papers %' and person_asked_again_at is null and reviewed_at is not null;

-- As paper_link_scans (20261215250000, 20261218120000), but for who asked again. A change to what counts as a read belongs in both.
create or replace function app_private.paper_link_scans_days(p_user uuid)
returns table (s_slot text, s_paths text[], s_type text, s_extracted jsonb, s_created timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.slot, d.paths, coalesce(d.doc_type, d.extracted->>'doc_type'), d.extracted, d.created_at
  from public.document_scans d
  where d.user_id = p_user and d.origin = 'proof_request' and d.created_at >= now() - interval '90 days'
    and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
    and not app_private.paper_held(d.doc_checks)
    and not exists (select 1 from public.proof_requests r
                    where r.user_id = p_user and r.id::text = d.slot and r.review = 'ask_again'
                      and case when r.reviewed_by = 'Papers ask again' then d.created_at <= coalesce(r.person_asked_again_at, '-infinity'::timestamptz)
                               else r.status = 'open' or d.created_at <= coalesce(r.reviewed_at, '-infinity'::timestamptz) end);
$$;
revoke all on function app_private.paper_link_scans_days(uuid), app_private.tg_person_asked_again() from public, anon, authenticated;

do $piece$
declare
  v_def text := pg_get_functiondef('app_private.history_files(uuid)'::regprocedure);
  v_old text := 'app_private.paper_link_scans(p_user) c';
  v_new text := 'app_private.paper_link_scans_days(p_user) c';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'history_files does not have the expected text once'; end if;
  execute replace(v_def, v_old, v_new);
end $piece$;
