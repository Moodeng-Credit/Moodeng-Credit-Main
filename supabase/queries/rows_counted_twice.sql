-- READ ONLY, one SELECT: which papers of the last 30 days counted a payment twice (rowsOnce.ts, 2026-12-31), and what was built on it.
-- The rows of a send are saved after the old join, so what is still in there twice is what the income was counted from.
-- A row is a double here by the same rule as rowsOnce.ts: the same account, day and amount on another page, one of them without a balance, and
-- the same number, the same time or the same words; or both without a balance, worded differently, with the same number or time.
--
-- "papers"         papers with a list of payments · "with_doubles" of them · "pdf_and_photos" of those were a PDF sent with screenshots
-- "rows_twice" / "in_twice"   rows, and pesos of money IN, that were counted twice over all of them (only papers in pesos in "in_twice")
-- "approved"       papers with doubles that somebody or the app said yes to · "limit_from_it" = the limit of that person comes from that paper now
-- "tier_may_fall"  of those, how many would be in a lower group (an ESTIMATE: the monthly figure less the same share as the money in)
-- "false_stop"     papers with doubles that carry the red "GCash reference number repeats", which the double itself causes
-- "list"           each paper: person = 6 letters of a hash. Amounts are for us only: never paste them in the repo or a pull request.
with docs as (
  select d.id, d.user_id, d.created_at, d.doc_type, d.decision, d.decided_by, d.metrics, d.flags, d.extracted as x, 'paper' as door,
         exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end) f where f ->> 'mime' = 'application/pdf')
           and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end) f where f ->> 'mime' like 'image/%') as mixed
    from public.income_documents d
   where d.created_at > now() - interval '30 days' and d.status = 'done' and jsonb_typeof(d.extracted -> 'transactions') = 'array' and jsonb_array_length(d.extracted -> 'transactions') > 1
  union all
  select s.id, s.user_id, s.created_at, coalesce(s.doc_type, s.extracted ->> 'doc_type'), null, null, null, null, s.extracted, 'link', cardinality(s.paths) > 1 and array_to_string(s.paths, ' ') ~* '\.pdf' and array_to_string(s.paths, ' ') ~* '\.(jpe?g|png|webp)'
    from public.document_scans s
   where s.created_at > now() - interval '30 days' and s.origin = 'proof_request' and jsonb_typeof(s.extracted -> 'transactions') = 'array' and jsonb_array_length(s.extracted -> 'transactions') > 1
), accounts as (
  select d.id, 0 as account, d.x -> 'transactions' as t from docs d
  union all
  select d.id, a.o::int, a.v -> 'transactions' from docs d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.x -> 'accounts') = 'array' then d.x -> 'accounts' else '[]'::jsonb end) with ordinality a(v, o)
   where jsonb_typeof(a.v -> 'transactions') = 'array'
), raw as (
  select a.id, a.account, r.o as n, left(r.v ->> 'date', 10) as day, round((r.v ->> 'amount')::numeric, 2) as amount, r.v ->> 'balance' as balance, r.v ->> 'page' as page,
         coalesce(r.v ->> 'description', '') as words, coalesce(r.v ->> 'source_text', '') || E'\n' || coalesce(r.v ->> 'description', '') as txt
    from accounts a cross join lateral jsonb_array_elements(a.t) with ordinality r(v, o)
   where jsonb_typeof(r.v) = 'object' and jsonb_typeof(r.v -> 'amount') = 'number' and r.v ->> 'date' <> ''
), shared as materialized (
  -- only days and amounts that are there more than once
  select * from (select raw.*, count(*) over (partition by id, account, day, amount) as n_same from raw) q where n_same > 1
), rows_ as materialized (
  select s.*, c.h * 60 + c.m as minute, c.half,
         coalesce(left(regexp_replace(substring(s.txt from '(?i)\mref(?:erence)?\.?\s*(?:no\.?|#|number)?\s*:?\s*(\d{9,}|\d[\d ]{5,})'), ' ', '', 'g'), 13), substring(s.txt from '(?:^|[^\d.,])(\d{13})(?!\d)')) as ref,
         (select coalesce(array_agg(w), '{}') from regexp_split_to_table(regexp_replace(regexp_replace(lower(s.words), '\mref(erence)?\.?\s*(no\.?|#|number)?\s*:?\s*\d[\d ]*', ' ', 'g'), '\d{1,2}:\d\d(:\d\d)?\s*([ap]\.?m)?', ' ', 'g'), '[^[:alnum:]]+') w
           where w <> '' and w !~ '^\d{13}$') as w
    from shared s
    left join lateral (select case when k.p is null then k.h when k.p = 'p' then k.h % 12 + 12 else k.h % 12 end as h, k.m, k.p is null and k.h <= 12 as half
                         from (select (g.t)[1]::int as h, (g.t)[2]::int as m, lower((g.t)[3]) as p from regexp_match(s.txt, '(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*([aApP])?') g(t)) k where k.h is not null) c on true
), pairs as (
  select a.id, a.account, a.day, a.amount, a.n as bare, b.n as other, b.balance is not null as cross_
    from rows_ a join rows_ b on b.id = a.id and b.account = a.account and b.day = a.day and b.amount = a.amount and b.page is distinct from a.page
   where a.balance is null and (b.balance is not null or a.n < b.n)
     and case when a.ref is not null and b.ref is not null then a.ref = b.ref
              when a.minute is not null and b.minute is not null then case when a.half or b.half then a.minute % 720 = b.minute % 720 else a.minute = b.minute end
              else b.balance is not null and (a.w = b.w or (least(cardinality(a.w), cardinality(b.w)) >= 2 and (a.w <@ b.w or b.w <@ a.w))) end
), doubles as (
  -- one row against one row: ten equal payments stay ten when five of them are there again
  select id, account, day, amount, greatest(least(count(distinct bare) filter (where cross_), count(distinct other) filter (where cross_)), case when not bool_or(cross_) then count(distinct other) else 0 end) as n
    from pairs group by id, account, day, amount
), per as (
  select d.id, d.user_id, d.created_at, d.door, d.doc_type, d.mixed, d.decision, d.decided_by, sum(b.n) as rows_twice, coalesce(sum(b.n * b.amount) filter (where b.amount > 0), 0) as in_twice,
         coalesce(upper(d.x ->> 'currency'), 'PHP') as currency, app_private.safe_num(d.metrics ->> 'total_in') as total_in, d.metrics ->> 'months_covered' as months,
         case when d.door = 'paper' then app_private.income_doc_monthly_php(d.metrics, d.x ->> 'currency', d.doc_type) end as monthly_php,
         coalesce(d.flags @> '[{"code": "gcash_ref_repeated"}]', false) as false_stop
    from docs d join doubles b on b.id = d.id
   group by d.id, d.user_id, d.created_at, d.door, d.doc_type, d.mixed, d.decision, d.decided_by, d.x ->> 'currency', d.metrics, d.flags
), out_ as (
  select p.*, round(p.monthly_php * (1 - least(1, p.in_twice / nullif(p.total_in, 0)))) as monthly_about,
         p.decision = 'approved' and c.ceiling ->> 'source' = 'income_proof' and app_private.safe_num(c.ceiling ->> 'monthly_php') = p.monthly_php as limit_from_it,
         (select count(*) from public.loans l where l.borrower_user_id = p.user_id and l.created_at > p.created_at and l.funded_at is not null) as funded_since
    from per p left join lateral (select app_private.limit_ceiling(p.user_id) as ceiling where p.decision = 'approved') c on true
)
select jsonb_build_object(
  'papers', (select count(*) from docs), 'with_doubles', (select count(*) from out_), 'pdf_and_photos', (select count(*) from out_ where mixed),
  'rows_twice', (select sum(rows_twice) from out_), 'in_twice', (select sum(in_twice) from out_ where currency = 'PHP'),
  'approved', (select count(*) from out_ where decision = 'approved'), 'limit_from_it', (select count(*) from out_ where limit_from_it),
  'tier_may_fall', (select count(*) from out_ where limit_from_it and app_private.ladder_group_for_php(monthly_about) < app_private.ladder_group_for_php(monthly_php)),
  'false_stop', (select count(*) from out_ where false_stop),
  'list', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('person', left(md5(user_id::text), 6), 'door', door, 'type', doc_type, 'mixed', mixed, 'rows_twice', rows_twice, 'in_twice', in_twice, 'currency', currency, 'total_in', total_in, 'months', months,
             'monthly_php', monthly_php, 'monthly_about', monthly_about, 'group', app_private.ladder_group_for_php(monthly_php), 'group_about', app_private.ladder_group_for_php(monthly_about),
             'decision', decision, 'by_itself', case when decision is not null then coalesce(decided_by, 'auto') like 'auto%' end, 'limit_from_it', limit_from_it, 'funded_since', funded_since, 'false_stop', false_stop))
             order by limit_from_it desc nulls last, in_twice desc) from out_)) as result;
