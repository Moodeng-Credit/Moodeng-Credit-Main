-- What an AI reader found in the free text we already hold on a borrower (call notes, pre-screening answers, the
-- reason they gave): a one-line "who they are", their job, how ambitious they sound and how long they have held
-- the job. Shown on the admin Users list and the borrower scorecard, always labelled "AI read" with the words it
-- was read from. A host's own tap on the call sheet always wins over a row here.
--
-- Team only: never shown to a borrower, and no rule, limit or decision reads it. Written by the team's fill-in job
-- (service role); admins can read it (RLS), nothing for anon.

CREATE TABLE IF NOT EXISTS public.borrower_ai_reads (
   user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
   who text CHECK (char_length(who) <= 140),
   job text CHECK (char_length(job) <= 60),
   ambition smallint CHECK (ambition BETWEEN 1 AND 5),
   ambition_quote text,
   ambition_from text,
   job_time text CHECK (job_time IN ('lt4', '4to12', 'gt12')),
   job_time_quote text,
   job_time_from text,
   model text NOT NULL,
   read_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.borrower_ai_reads IS
   'Team only, never shown to a borrower. Facts an AI reader took from the free text we hold on a person (who, job, ambition 1-5, time in job), each with the words it was read from. A host tap on the call sheet wins over it. Nothing decides from it.';

ALTER TABLE public.borrower_ai_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.borrower_ai_reads FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.borrower_ai_reads FROM authenticated;
DROP POLICY IF EXISTS borrower_ai_reads_admin_read ON public.borrower_ai_reads;
CREATE POLICY borrower_ai_reads_admin_read ON public.borrower_ai_reads FOR SELECT TO authenticated
   USING ((SELECT app_private.is_moodeng_admin()));
