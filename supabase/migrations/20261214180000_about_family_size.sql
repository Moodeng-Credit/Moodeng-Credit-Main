-- Family size (Jimmy 2026-12-14): besides kids, how many other people live on this person's money (partner,
-- parents, siblings). Money left at the end of the month only reads right next to it: nothing left with a family
-- to feed is ordinary; nothing left with nobody to feed is a question for a person on the team. Self-reported.
-- Team only on the way out (admin user page, scorecard); nothing here approves, rejects, grades or changes a limit.
--
-- Pieces:
--   users.about_others / about_others_at    the answer (0-20; the card's "5+" saves 5) and when it was given
--   save_about_you                          now 4 arguments (the 3-argument one is dropped: two overloads would
--                                           make named calls ambiguous). p_others defaults to null, so an older
--                                           app still saves its three answers exactly as before.
--   family_card_state() / save_family()     the one-time "Your family" card for people who signed up before the
--                                           card asked this ("returning users"), shown over the loan request form.
--   admin_user_dossier                      + about_others, about_others_at (patched in place, after about_kids)
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   family_card   off | on    show the one-time card to signed-in people who have not answered yet

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS about_others smallint CHECK (about_others BETWEEN 0 AND 20),
  ADD COLUMN IF NOT EXISTS about_others_at timestamptz;

-- ── 1. "About you" saves the new answer too ────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.save_about_you(text, integer, integer);

CREATE OR REPLACE FUNCTION public.save_about_you(p_gender text, p_age integer, p_kids integer, p_others integer DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_gender IS NULL OR p_age IS NULL OR p_kids IS NULL
     OR p_gender NOT IN ('female', 'male') OR p_age NOT BETWEEN 18 AND 99 OR p_kids NOT BETWEEN 0 AND 20
     OR (p_others IS NOT NULL AND p_others NOT BETWEEN 0 AND 20) THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  -- No p_others (an older app): what they said before, if anything, is kept.
  UPDATE public.users
     SET about_gender = p_gender, about_age = p_age, about_kids = p_kids, about_you_at = now(),
         about_others = coalesce(p_others, about_others),
         about_others_at = CASE WHEN p_others IS NOT NULL THEN now() ELSE about_others_at END
   WHERE id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.save_about_you(text, integer, integer, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_about_you(text, integer, integer, integer) TO authenticated;

-- ── 2. The one-time "Your family" card ─────────────────────────────────────────────────────────────────────────
-- {show, kids}: show only with the switch on and no answer yet. kids = what they said on "About you", so the card
-- opens with it picked (null when they never answered).
CREATE OR REPLACE FUNCTION public.family_card_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'show', coalesce(
      auth.uid() IS NOT NULL
      AND coalesce((SELECT lower(btrim(s.value)) FROM public.telegram_bot_settings s WHERE s.key = 'family_card'), 'off') = 'on'
      AND (SELECT u.about_others IS NULL FROM public.users u WHERE u.id = auth.uid()),
      false),
    'kids', (SELECT u.about_kids FROM public.users u WHERE u.id = auth.uid())
  );
$$;

-- Save your own answer (signed in). Works with the switch off too: an answer is never refused.
CREATE OR REPLACE FUNCTION public.save_family(p_kids integer, p_others integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_kids IS NULL OR p_others IS NULL OR p_kids NOT BETWEEN 0 AND 20 OR p_others NOT BETWEEN 0 AND 20 THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users
     SET about_kids = p_kids, about_others = p_others, about_others_at = now()
   WHERE id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.family_card_state() FROM public, anon;
REVOKE ALL ON FUNCTION public.save_family(integer, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.family_card_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_family(integer, integer) TO authenticated;

-- ── 3. Admin user page and scorecard: the answer next to "Age / kids" ─────────────────────────────────────────
-- Patches the live admin_user_dossier in place (two keys after about_kids) so nothing newer in it is overwritten.
-- The keys open a new jsonb_build_object joined with ||, so the call they sit in never passes 100 arguments.
DO $do$
DECLARE
  v_def text;
BEGIN
  IF to_regproc('public.admin_user_dossier') IS NULL THEN
    RAISE NOTICE 'admin_user_dossier not found, family fields not added';
    RETURN;
  END IF;
  SELECT pg_get_functiondef('public.admin_user_dossier'::regproc) INTO v_def;
  IF position('about_others' in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('''about_kids'', u.about_kids,' in v_def) = 0 THEN
    RAISE NOTICE 'admin_user_dossier: about_kids key not found, family fields not added';
    RETURN;
  END IF;
  v_def := replace(
    v_def,
    '''about_kids'', u.about_kids,',
    '''about_kids'', u.about_kids) || jsonb_build_object(''about_others'', u.about_others, ''about_others_at'', u.about_others_at,'
  );
  EXECUTE v_def;
END;
$do$;
