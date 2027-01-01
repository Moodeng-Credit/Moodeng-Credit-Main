-- The card "we have part of your month" names the app the days came from: "Same GCash." (George, 2026-12-31: "name the account").
-- Days add up only within one account (history_month_seen), and somebody who sends the rest from another one is asked again.
--
-- my_papers_for, one month only: "window" gets "app", with the fixed ids "saw" uses for its provider (GCash, Maya, bank_id). No key for a bank we
-- have no name for, for a paper in another name, and for a bank that no page of theirs prints: "institution_guess" is only the bank a
-- page looks like, it is never said to anyone (incomeDocs.ts). Two months, still_needed and what counts stay as they are.
--
-- Nothing is sent. The live function keeps its text, with only the piece below; it stops when that is not there. Safe to run again.
-- ROLLBACK: the line marked 20261231030000 in my_papers_for back to "v_seen := app_private.history_month_seen(v_uid) - '{kind,account}'::text[];",
-- then drop history_app.

-- p_account = as history_account writes it: 'gcash PHP', 'bdo PHP', 'bank samplebank PHP', each maybe with ' other name' behind it.
create or replace function app_private.history_app(p_user uuid, p_account text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when a.word in ('gcash', 'maya') then a.word
              when exists (select 1 from (select d.extracted as x from public.income_documents d where d.user_id = p_user and d.created_at > now() - interval '120 days'
                                          union all select s.extracted from public.document_scans s where s.user_id = p_user and s.created_at > now() - interval '120 days') r
                            cross join lateral (select r.x ->> 'institution' as bank
                                                union all select e ->> 'institution' from jsonb_array_elements(case when jsonb_typeof(r.x -> 'accounts') = 'array' then r.x -> 'accounts' else '[]'::jsonb end) e) i
                            where app_private.bank_id(i.bank) = a.bank)
                -- the bank they picked themselves at the statement step
                or exists (select 1 from public.borrower_statements b where b.user_id = p_user and app_private.bank_id(b.source_app) = a.bank) then a.bank end
    from (select w.word, app_private.bank_id(w.word) as bank from (select split_part(p_account, ' ', 1) as word) w) a
   where p_account not like '% other name';
$$;
revoke all on function app_private.history_app(uuid, text) from public, anon, authenticated;

do $piece$
declare
  v_def text := pg_get_functiondef('public.my_papers_for(text,numeric)'::regprocedure);
  v_old text := $o$        v_seen := app_private.history_month_seen(v_uid) - '{kind,account}'::text[];$o$;
  v_new text := $n$        -- 20261231030000: and the app those days are from
        select (m.s - '{kind,account}'::text[]) || jsonb_strip_nulls(jsonb_build_object('app', app_private.history_app(v_uid, m.s ->> 'account'))) into v_seen
          from (select app_private.history_month_seen(v_uid) as s) m;$n$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'my_papers_for does not have the expected text once'; end if;
  execute replace(v_def, v_old, v_new);
end $piece$;
