-- A changed number on a proof link (2026-12-31). The form holds a paper when the reader saw digits in another font or out of line
-- (visual_anomaly), or when a balance does not follow from the row before. On a link the same words stood on our copy and nothing read them: the
-- link could close by itself.
--
-- link_signs (20261231210000) reads both now: extracted "visual_anomalies" of the copy, and doc_checks "numbers", which the functions write with the
-- form's own check. Such a link is for a person: link_mark and last_check ask link_signs already. Nothing says no by itself. Follows the switch
-- paper_checks. The numbers are written for copies made from now on.
--
-- Nothing is sent. Safe to run again. Can go before or after the functions.
-- Dry run: supabase/queries/dryrun_20261231220000.sql; for the numbers of copies we have: kyc-cross-check {"link_numbers_dry": 30}.
-- Tests: supabase/tests/links_nobody_looked.sh. ROLLBACK: link_signs from 20261231210000.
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
      -- hold = one of the marks that keep a paper off the loan form too; else it is only for the team
      (1, 'sample', 'it says itself it is not real: “' || coalesce(s.doc_checks -> 'sample' ->> 0, 'a sample') || '”'),
      (2, 'edited', 'the file itself says: ' || coalesce(s.doc_checks ->> 'made_with', 'changed or made with a tool')),
      (3, 'made_up', coalesce((select string_agg(m, ' ') from jsonb_array_elements_text(case when jsonb_typeof(s.doc_checks -> 'made_up') = 'array' then s.doc_checks -> 'made_up' else '[]'::jsonb end) m), 'a date, name or address that can’t be real')),
      (4, 'reused', 'another account sent the same file'),
      -- 20261231220000: what our reader wrote on the copy, and numbers that do not follow (paperChecksRun.ts numbersOff: the form's own check)
      (5, null, 'it looks changed: ' || (select string_agg(v, ' ') from jsonb_array_elements_text(case when jsonb_typeof(s.extracted -> 'visual_anomalies') = 'array' then s.extracted -> 'visual_anomalies' else '[]'::jsonb end) v where btrim(v) <> '')),
      (6, null, (select string_agg(v, ' ') from jsonb_array_elements_text(case when jsonb_typeof(s.doc_checks -> 'numbers') = 'array' then s.doc_checks -> 'numbers' else '[]'::jsonb end) v))) w(o, code, words)
   where q.id = p_link and app_private.paper_checks_on() and w.words is not null
     and (w.code is null or (jsonb_typeof(s.doc_checks -> 'hold') = 'array' and s.doc_checks -> 'hold' ? w.code))
   order by w.o, s.created_at limit 1;
$$;
revoke all on function app_private.link_signs(uuid) from public, anon, authenticated;
