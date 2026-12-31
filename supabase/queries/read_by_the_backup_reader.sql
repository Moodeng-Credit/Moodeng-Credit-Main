-- How many proofs of income with PICTURES in them were read by the backup reader (Gemini) since Claude is the paper reader (switched on 2026-12-28 about
-- 05:00 Bangkok), and how many of those approved themselves? Only reads. A send is signed by Claude as soon as it read one page of it, so a send that both
-- read counts as Claude's here; from the upload of "backup_reader_only" on, such a send is marked too ("marked").
with d as (
  select i.id, i.created_at, i.decision, i.decided_by, coalesce(i.extracted ->> 'read_by', i.model) as reader,
         i.flags @> '[{"code": "backup_reader_only"}]' as marked,
         coalesce((i.extracted ->> 'from_photos')::boolean, false)
           or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(i.files) = 'array' then i.files else '[]'::jsonb end) f where f ->> 'mime' like 'image/%') as pictures
    from public.income_documents i
   where i.status = 'done' and i.created_at >= timestamptz '2026-12-28 05:00+07'
)
select count(*) filter (where pictures) as sends_with_pictures,
       count(*) filter (where pictures and reader = 'claude-batch') as read_by_claude,
       count(*) filter (where pictures and reader is distinct from 'claude-batch') as read_by_backup,
       count(*) filter (where pictures and reader is distinct from 'claude-batch' and decision = 'approved' and decided_by like 'auto%') as backup_and_approved_by_itself,
       count(*) filter (where marked) as marked,
       count(*) filter (where marked and decision = 'approved' and decided_by like 'auto%') as marked_and_approved_by_itself,
       (select jsonb_object_agg(reader, n) from (select coalesce(reader, 'none') as reader, count(*) as n from d where pictures group by 1) x) as readers
  from d;
