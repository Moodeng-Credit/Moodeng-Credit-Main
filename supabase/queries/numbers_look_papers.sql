-- Real papers to try the look for changed numbers on (supabase/functions/_shared/changedNumbers.ts), for kyc-cross-check {"numbers_look_dry": {"id": …,
-- "reads": 3}}. Only reads. The newest 40 with a picture that approved themselves and were not read by Claude's batch: the ones the look is for. All of
-- them should come back with "find": false; look at each picture of one that does not. The ids are for the call only: never paste them anywhere.
select i.id, i.doc_type, i.model, i.created_at::date as day, jsonb_array_length(i.files) as files
  from public.income_documents i
 where i.decision = 'approved' and i.decided_by like 'auto%' and coalesce(i.model, '') not ilike 'claude%' and jsonb_typeof(i.files) = 'array'
   and exists (select 1 from jsonb_array_elements(i.files) f where f ->> 'mime' like 'image/%')
 order by i.created_at desc limit 40;
