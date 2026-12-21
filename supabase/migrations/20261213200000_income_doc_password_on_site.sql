-- A locked proof-of-income PDF: its password is typed on /documents, not in chat (George, 2026-12-13).
-- check-loan-input {kind: 'income_doc_password'} tries it on the stored file (_shared/incomeDocPassword.ts).
--   password_tries  wrong passwords typed for this document (5 at most, then "send screenshots")
--   password_at     when a typed password opened it and the read started again: /documents shows "checking"
--                   for the next 5 minutes, as it does for a new send
-- The password itself is never stored.
alter table public.income_documents
  add column if not exists password_tries smallint not null default 0,
  add column if not exists password_at timestamptz;

-- Same as 20261121120000, with "checking" also counted from password_at.
CREATE OR REPLACE FUNCTION public.get_my_income_document()
 RETURNS TABLE(id uuid, stage text, file_count integer, sent_at timestamp with time zone, decided_at timestamp with time zone, reason text, questions jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select d.id,
         case when d.decision is not null then d.decision
              when d.verdict = 'resend' then 'resend'
              when d.status in ('pending', 'processing') and greatest(d.created_at, coalesce(d.password_at, d.created_at)) > now() - interval '5 minutes' then 'checking'
              else 'in_review' end,
         jsonb_array_length(d.files),
         d.created_at,
         d.decided_at,
         case when d.decision = 'declined' then d.decision_reason
              when d.decision is null and d.verdict = 'resend' then d.resend_reason end,
         case when (d.decision is null or (d.decision = 'approved' and d.decided_by like 'auto%')) and d.verdict is distinct from 'resend' and jsonb_typeof(d.questions) = 'array' then (
           select coalesce(jsonb_agg(jsonb_build_object(
                    'id', q->>'id',
                    'q', public.income_doc_question_text(q, u.preferred_locale, u.market),
                    'kind', coalesce(q->>'kind', 'text')
                  ) order by ord), '[]'::jsonb)
           from jsonb_array_elements(d.questions) with ordinality as t(q, ord)
           where not exists (select 1 from jsonb_array_elements(d.answers) a where a->>'id' = q->>'id')
         ) else '[]'::jsonb end
  from public.income_documents d
  left join public.users u on u.id = d.user_id
  where d.user_id = auth.uid()
  order by d.created_at desc
  limit 1;
$function$;
