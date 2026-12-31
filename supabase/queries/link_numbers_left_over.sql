-- Numbers signs written on copies off proof links before 2026-12-31's second version (kyc-cross-check v422 only): the form's words about rows our AI
-- copied. The new ones begin with "The balance printed in the PDF itself does not follow" (supabase/functions/_shared/printedBreaks.ts).
-- 1) Which copies, and is their link waiting? Only reads.
select left(s.id::text, 8) as copy, left(s.slot, 8) as link, q.status, s.created_at, s.doc_checks -> 'numbers' as numbers
  from public.document_scans s left join public.proof_requests q on q.id::text = s.slot
 where s.origin = 'proof_request' and jsonb_typeof(s.doc_checks -> 'numbers') = 'array'
   and exists (select 1 from jsonb_array_elements_text(s.doc_checks -> 'numbers') n where n not like 'The balance printed in the PDF itself does not follow%' and n not like 'GCash’s list leaves some movements out%')
 order by s.created_at desc;
-- 2) AFTER the upload of the new version: take them away. It must touch as many rows as 1) listed. A link that waited only for this closes by itself at the
--    next look (links_mark_themselves). One whose PDF does print the breaks is named by {"link_numbers_dry": 30}: tell the team by hand.
-- update public.document_scans s set doc_checks = s.doc_checks - 'numbers'
--  where s.origin = 'proof_request' and jsonb_typeof(s.doc_checks -> 'numbers') = 'array'
--    and exists (select 1 from jsonb_array_elements_text(s.doc_checks -> 'numbers') n where n not like 'The balance printed in the PDF itself does not follow%' and n not like 'GCash’s list leaves some movements out%');
