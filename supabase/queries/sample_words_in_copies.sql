-- READ ONLY, one SELECT, before samplePaper.ts sampleInCopy goes live: which papers of the last 30 days would get the orange line "The paper may
-- be a sample" because of the words our MAIN reader copied off them (its fields and rows), against the strict list.
-- The list is samplePaper.ts's own, written for this database (\y for \b). Do not edit it here: samplePaper.test.ts holds the two together.
--
-- "papers"      papers of a proof of income that were read, with at least one copied word
-- "known"       with a sign, and the paper carries sample_paper or sample_paper_look already: nothing changes for those
-- "new"         with a sign and no such flag: these would get the orange line. EXPECTED: close to 0. Look at each one.
-- "new_good"    of those, papers a PERSON said yes to. MUST BE 0: else the list lights up honest papers. Then stop, and say which words.
-- "new_by_itself" of those, papers that were approved by themselves: a yes that would have waited for a person.
-- "links"       the same signs in copies of papers sent on a link or at sign-up. This change does not look at those; for information.
-- "list"        ids only, with the printed line that matched. The lines are for us: never paste them in the repo or a pull request.
with words(level, name, pattern) as (
  values
    ('clear', 'mockup', '\y(?:unofficial|sample|payslip|document|this is an?) (?:\w+ ){0,2}mock ?up\y|\ymock ?up (?:payslip|pay slip|document|created|made|generated|only|for)\y'),
    ('clear', 'layout', '\yfor (?:\w+ (?:or |and )?){0,2}(?:layout|mock ?up|demonstration|demo)(?: (?:or |and )?\w+)? purposes?\y'),
    ('clear', 'fictional', '\yfictional (?:payslip|pay slip|document|company|employer|employee)\y'),
    ('clear', 'ai_made', '\y(?:ai|chatgpt|gemini) generated (?:sample |mock |unofficial )?(?:document|mock ?up|(?:payslip|pay slip|pay stub|paystub|payroll|salary slip|certificate of employment|employment certificate|employment record|proof of income))\y'),
    ('soft', 'sample', '\y(?:sample|specimen|dummy|contoh) (?:(?:unofficial|only) )?(?:(?:payslip|pay slip|pay stub|paystub|payroll|salary slip|certificate of employment|employment certificate|employment record|proof of income)|slip gaji|document|bank statement|only)\y|\ysample unofficial\y'),
    ('soft', 'not_official', '\y(?:(?:not an?|isn t an?) (?:official|real|genuine|actual|authentic)|unofficial) (?:\w+ ){0,2}(?:(?:payslip|pay slip|pay stub|paystub|payroll|salary slip|certificate of employment|employment certificate|employment record|proof of income)|(?:payroll|employment) (?:document|record))\y(?! (?:without|unless|until|if)\y)'),
    ('soft', 'no_proof', '\y(?:do not use|not to be used|not for use|must not be used)(?: \w+){0,3} (?:as|for) (?:an? )?(?:official )?(?:proof|evidence) of (?:income|employment|salary)\y'),
    ('soft', 'changed', '\y(?:company|employer|name|names|date|dates|amount|amounts|details)\y.{0,60}\y(?:changed|edited|replaced|modified) as (?:you )?requested\y')
), papers as (
  select 'paper' as door, d.id, d.user_id, d.created_at, d.doc_type, d.decision, d.decided_by, d.extracted as x,
         coalesce(d.flags @> '[{"code": "sample_paper"}]' or d.flags @> '[{"code": "sample_paper_look"}]', false) as flagged
    from public.income_documents d where d.created_at > now() - interval '30 days' and jsonb_typeof(d.extracted) = 'object'
  union all
  select 'copy', s.id, s.user_id, s.created_at, s.doc_type, null, null, s.extracted, coalesce(s.doc_checks -> 'hold' ? 'sample', false)
    from public.document_scans s where s.created_at > now() - interval '30 days' and s.origin <> 'income_doc' and jsonb_typeof(s.extracted) = 'object'
), accounts as (
  select p.id, p.door, p.x as a from papers p
  union all
  select p.id, p.door, a from papers p cross join lateral jsonb_array_elements(case when jsonb_typeof(p.x -> 'accounts') = 'array' then p.x -> 'accounts' else '[]'::jsonb end) a
), copied as (
  select distinct c.id, c.door, w.line
    from accounts c
    cross join lateral (
      select unnest(array[f ->> 'value', f ->> 'source_text']) from jsonb_array_elements(case when jsonb_typeof(c.a -> 'fields') = 'array' then c.a -> 'fields' else '[]'::jsonb end) f where jsonb_typeof(f) = 'object'
      union all
      select unnest(array[t ->> 'description', t ->> 'source_text']) from jsonb_array_elements(case when jsonb_typeof(c.a -> 'transactions') = 'array' then c.a -> 'transactions' else '[]'::jsonb end) t where jsonb_typeof(t) = 'object'
    ) w(line)
   where btrim(coalesce(w.line, '')) <> ''
), plain as materialized (
  select c.*, btrim(regexp_replace(lower(normalize(c.line, NFKD)), '[^a-z0-9]+', ' ', 'g')) as p from copied c
), hits as (
  select p.id, p.door, count(distinct w.name) filter (where w.level = 'clear') as clear, count(distinct w.name) filter (where w.level = 'soft') as soft, array_agg(distinct w.name) as names, array_agg(distinct left(p.line, 160)) as lines
    from plain p join words w on p.p ~ w.pattern group by p.id, p.door
), out_ as (
  select p.*, h.names, h.lines, case when h.clear > 0 or (h.soft >= 2 and 'sample' = any (h.names)) then 'strong' else 'soft' end as sign,
         p.decision = 'approved' and coalesce(p.decided_by, 'auto') not like 'auto%' as by_person, p.decision = 'approved' and coalesce(p.decided_by, 'auto') like 'auto%' as by_itself
    from hits h join papers p on p.id = h.id and p.door = h.door
)
select jsonb_build_object(
  'papers', (select count(distinct id) from copied where door = 'paper'),
  'known', (select count(*) from out_ where door = 'paper' and flagged),
  'new', (select count(*) from out_ where door = 'paper' and not flagged),
  'new_good', (select count(*) from out_ where door = 'paper' and not flagged and by_person),
  'new_by_itself', (select count(*) from out_ where door = 'paper' and not flagged and by_itself),
  'links', (select count(*) from out_ where door = 'copy'),
  'list', (select coalesce(jsonb_agg(jsonb_build_object('door', door, 'id', id, 'type', doc_type, 'sent', created_at::date, 'sign', sign, 'words', names, 'lines', lines, 'flagged', flagged, 'decision', decision, 'by_person', by_person) order by flagged, created_at desc), '[]') from out_)) as result;
