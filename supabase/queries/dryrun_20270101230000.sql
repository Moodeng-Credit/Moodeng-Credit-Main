-- DRY RUN for 20270101230000_not_a_document_first.sql. Only reads.
-- 1) Is live's read_kind the text it was written for? Must be 1, and "there already" false.
select (length(d) - length(replace(d, a, ''))) / length(a) as piece, position('20270101230000' in d) > 0 as there_already
  from (select pg_get_functiondef('app_private.read_kind(text)'::regprocedure) as d,
               $a$(select regexp_replace(btrim(lower(coalesce(p_reason, ''))), '^not (a )?(valid )?proof of income\s*[:,.–—-]+\s*', '') as whole)$a$::text as a) x;
-- 2) What the reader said in the last 60 days, in this word order, with the kind it has now. Run it again after the migration and compare.
--    On 2027-01-01: none in this word order, 104 different reasons, 37 of them with a kind before and after, none changed.
select r.why, count(*) as papers, app_private.read_kind(r.why) as kind
  from (select i.extracted ->> 'unreadable_reason' as why from public.income_documents i where i.created_at > now() - interval '60 days'
        union all select s.extracted ->> 'unreadable_reason' from public.document_scans s where s.created_at > now() - interval '60 days') r
 where r.why ~* '^\s*not an? (financial |money |pay )?(document|paper)'
 group by r.why order by 2 desc;
