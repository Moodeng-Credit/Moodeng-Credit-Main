-- DRY RUN for 20270101120000_reader_says_no_paper.sql. Only reads.
-- 1) Is live's read_kind the text it was written for? Both must be 1, and "there already" false.
select (length(d) - length(replace(d, a1, ''))) / length(a1) as first_piece, (length(d) - length(replace(d, a2, ''))) / length(a2) as second_piece,
       position('20270101120000' in d) > 0 as there_already
  from (select pg_get_functiondef('app_private.read_kind(text)'::regprocedure) as d,
               $a$(select btrim(lower(coalesce(p_reason, ''))) as whole)$a$::text as a1,
               $a$              when s.head ~ '\m(not|no|or|and|several|multiple|two|three)\M' then null$a$::text as a2) x;
-- 2) The reasons of the last 60 days it is about, with the kind they have now. Run it again after the migration and compare.
select left(i.id::text, 8) as paper, i.created_at::date as day, i.resend_reason, app_private.read_kind(i.extracted ->> 'unreadable_reason') as kind,
       left(i.extracted ->> 'unreadable_reason', 160) as reader_said
  from public.income_documents i
 where i.created_at > now() - interval '60 days' and i.doc_type = 'other'
   and i.extracted ->> 'unreadable_reason' ~* 'not (a )?(valid )?proof of income|not an? (financial |money |pay )?(document|paper)'
 order by i.created_at desc;
