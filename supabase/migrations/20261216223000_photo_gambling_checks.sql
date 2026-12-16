-- Photos of a money history get a line-by-line gambling read everywhere (2026-12-16). The read itself is in the edge
-- functions (_shared/statementGambling.ts checkPhotosForGambling); its result is kept on each file of a statement
-- (borrower_statements.files[].gambling = {ok, names?, ai?}) and, for proof of income, as two flag codes on the
-- document: 'gambling_not_checked' (the photos could not be read) and 'gambling_maybe' (only the AI calls it betting).
-- Here: what SQL does with them.
--
-- DEPLOY ORDER: this file first, then the functions (check-loan-input, kyc-cross-check, the rest). Alone it changes no
-- decision: there are no such flags yet, and the live functions do not read the new facts. The other way round a proof
-- flagged 'gambling_not_checked' would still pass journey_income_check on its score until this file is applied.
-- Both bodies are the LIVE ones (pg_get_functiondef, 2026-12-16) with only these additions. Nothing is re-read,
-- decided or sent by this file.

-- 1) The statement facts for the risk check and the AI review: the betting names, and how many photos nobody could
--    check. Same counting as _shared/photoGambling.ts bettingView.
create or replace function app_private.statement_facts(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'at', coalesce(s.submitted_at, s.created_at)::date,
           'context', s.context,
           'status', s.status,
           'source_app', s.source_app,
           'income_in_php', s.income_in_php,
           'days_covered', s.days_covered,
           'bet_total_php', s.bet_total_php,
           'bet_days', s.bet_days,
           'bet_names', case when coalesce(cardinality(s.bet_names), 0) > 0 then to_jsonb(s.bet_names) end,
           'gambling_photos', nullif(g.photos, 0),
           'gambling_unchecked', nullif(g.unchecked, 0),
           'gambling_ai', g.maybe,
           'lender_out_php', s.lender_out_php,
           'holder_match', s.holder_match,
           'holder_said_mine', s.holder_said_mine,
           'unlock', s.unlock,
           'route', s.route,
           'problems', case when coalesce(cardinality(s.problems), 0) > 0 then to_jsonb(s.problems) end))
         order by coalesce(s.submitted_at, s.created_at) desc)
    from (select * from public.borrower_statements s
           where s.user_id = p_user
             and (s.status in ('complete', 'partial') or jsonb_array_length(coalesce(s.files, '[]'::jsonb)) > 0)
           order by coalesce(s.submitted_at, s.created_at) desc
           limit 3) s
    cross join lateral (
      select count(*) filter (where x.photo) as photos,
             count(*) filter (where x.photo and x.f->'gambling'->'ok' is distinct from 'true'::jsonb) as unchecked,
             (select jsonb_agg(distinct n.name)
                from jsonb_array_elements(coalesce(s.files, '[]'::jsonb)) m(f)
                cross join lateral (
                  select a.name from jsonb_array_elements_text(case when jsonb_typeof(m.f->'gambling'->'ai') = 'array' then m.f->'gambling'->'ai' else '[]'::jsonb end) a(name)
                  union
                  select b.name from jsonb_array_elements_text(case when jsonb_typeof(m.f->'gambling'->'names') = 'array' then m.f->'gambling'->'names' else '[]'::jsonb end) b(name)
                ) n
               where not (n.name = any (coalesce(s.bet_names, '{}'::text[])))) as maybe
        from (select e.f,
                     (jsonb_typeof(e.f->'gambling') = 'object' or coalesce(e.f->>'mime', '') ilike 'image/%')
                       and coalesce(e.f->>'problem', '') not in ('locked', 'upload_failed', 'wrong_doc', 'unreadable') as photo
                from jsonb_array_elements(coalesce(s.files, '[]'::jsonb)) e(f)) x
    ) g
$function$;
revoke all on function app_private.statement_facts(uuid) from public, anon, authenticated;

-- 2) Onboarding: an undecided proof with a score of 60+ passes by itself. Not when its photos could not be checked for
--    gambling, or may show some: it waits for the team, as a fraud sign does. Only documents read from now on can
--    carry these two flags, so nobody who passed already changes.
create or replace function app_private.journey_income_check(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    -- George 2026-11-17: the AI's score 60+ passes by itself; anything lower waits for the team.
    -- Fraud signs (risk red) always wait for the team, whatever the score.
    -- So do photos nobody could check for gambling, or that may show some (2026-12-16).
    select case
             when d.decision = 'approved' then 'pass'
             when d.decision = 'declined' then 'declined'
             -- An earlier send already passed: stay passed.
             when exists (
               select 1
               from public.income_documents e
               where e.user_id = p_user_id
                 and e.id <> d.id
                 and (e.decision = 'approved'
                      or (e.decision is null and e.status = 'done' and e.verdict is distinct from 'resend'
                          and e.risk is distinct from 'red' and e.score >= 60
                          and not (coalesce(e.flags, '[]'::jsonb) @> '[{"code":"gambling_not_checked"}]'::jsonb
                                   or coalesce(e.flags, '[]'::jsonb) @> '[{"code":"gambling_maybe"}]'::jsonb)))
             ) then 'pass'
             when d.verdict = 'resend' then 'resend'
             when d.status in ('pending', 'processing') then 'checking'
             when d.risk = 'red' then 'hold'
             when coalesce(d.flags, '[]'::jsonb) @> '[{"code":"gambling_not_checked"}]'::jsonb
               or coalesce(d.flags, '[]'::jsonb) @> '[{"code":"gambling_maybe"}]'::jsonb then 'hold'
             when d.score >= 60 then 'pass'
             else 'hold'
           end
    from public.income_documents d
    where d.user_id = p_user_id
    order by d.created_at desc
    limit 1
  ), 'none');
$function$;
revoke all on function app_private.journey_income_check(uuid) from public, anon, authenticated;
