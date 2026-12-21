-- Borrower scorecard numbers, stored so the team can sort the borrower list by them (Admin → Users → "Sort by").
--
-- The numbers are worked out in the admin's browser by src/app/admin/scorecard/scorecardModel.ts (the ONE place
-- the rules live; nothing here or in an edge function repeats them). The browser saves a row here when the
-- scorecard is shown (call sheet, a person's page) and when someone clicks "Update numbers" on the Users tab.
-- Numbers only, no text facts. Each number is as of computed_at. rules_version says which rules made it: when a
-- rule changes a number, SCORECARD_RULES_VERSION goes up and older rows count as out of date.
--
-- Team only: never shown to a borrower, and nothing (no rule, limit or decision) reads it. Admins only (RLS),
-- nothing for anon.

CREATE TABLE IF NOT EXISTS public.borrower_scorecards (
   user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
   gambling smallint CHECK (gambling BETWEEN 0 AND 100),
   job smallint CHECK (job BETWEEN 0 AND 100),
   ambition smallint CHECK (ambition BETWEEN 0 AND 100),
   income_proof smallint CHECK (income_proof BETWEEN 0 AND 100),
   adds_up smallint CHECK (adds_up BETWEEN 0 AND 100),
   answers smallint CHECK (answers BETWEEN 0 AND 100),
   call smallint CHECK (call BETWEEN 0 AND 100),
   identity smallint CHECK (identity BETWEEN 0 AND 100),
   accounts smallint CHECK (accounts BETWEEN 0 AND 100),
   fraud smallint CHECK (fraud BETWEEN 0 AND 100),
   repays smallint CHECK (repays BETWEEN 0 AND 100),
   seen smallint NOT NULL,
   verdict text CHECK (verdict IN ('go', 'careful', 'stop')),
   weak_musts text[] NOT NULL DEFAULT '{}',
   rules_version smallint NOT NULL,
   computed_at timestamptz NOT NULL DEFAULT now(),
   computed_by uuid
);

COMMENT ON TABLE public.borrower_scorecards IS
   'Team only, never shown to a borrower. The borrower scorecard numbers (0-100, null = not seen yet), written by the admin browser from src/app/admin/scorecard/scorecardModel.ts. Numbers are as of computed_at; rules_version = SCORECARD_RULES_VERSION that made them.';

-- Who saved it and when: always now and the signed-in admin, whatever the browser sends.
CREATE OR REPLACE FUNCTION public.borrower_scorecards_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
   NEW.computed_at := pg_catalog.now();
   NEW.computed_by := auth.uid();
   RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS borrower_scorecards_stamp ON public.borrower_scorecards;
CREATE TRIGGER borrower_scorecards_stamp BEFORE INSERT OR UPDATE ON public.borrower_scorecards
   FOR EACH ROW EXECUTE FUNCTION public.borrower_scorecards_stamp();

ALTER TABLE public.borrower_scorecards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.borrower_scorecards FROM anon;
DROP POLICY IF EXISTS borrower_scorecards_admin_all ON public.borrower_scorecards;
CREATE POLICY borrower_scorecards_admin_all ON public.borrower_scorecards FOR ALL TO authenticated
   USING ((SELECT app_private.is_moodeng_admin())) WITH CHECK ((SELECT app_private.is_moodeng_admin()));
