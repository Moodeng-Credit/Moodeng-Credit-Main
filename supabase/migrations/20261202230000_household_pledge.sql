-- "Just you" card (sign-up + pre-screening, after "About you"; George 2026-12-02): the person agrees the
-- account is only theirs (no mule accounts) and that anyone they live with tells Moodeng before applying,
-- and says whether someone they live with is already on Moodeng (and who). Self-reported; the team reads it
-- next to the linked-accounts check.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS household_pledge_at timestamptz,
  ADD COLUMN IF NOT EXISTS household_declared boolean,
  ADD COLUMN IF NOT EXISTS household_declared_who text CHECK (char_length(household_declared_who) <= 120);

-- Save your own answer (signed in). Answering again overwrites.
CREATE OR REPLACE FUNCTION public.save_household_pledge(p_declared boolean, p_who text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_who text := nullif(left(btrim(regexp_replace(coalesce(p_who, ''), '\s+', ' ', 'g')), 120), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_declared IS NULL OR (p_declared AND (v_who IS NULL OR char_length(v_who) < 2)) THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users
     SET household_pledge_at = now(),
         household_declared = p_declared,
         household_declared_who = CASE WHEN p_declared THEN v_who END
   WHERE id = auth.uid();
  RETURN FOUND;
END;
$$;

-- Have I answered it? (so the card isn't shown twice)
CREATE OR REPLACE FUNCTION public.household_pledge_done()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT household_pledge_at IS NOT NULL FROM public.users WHERE id = auth.uid()), false);
$$;

REVOKE ALL ON FUNCTION public.save_household_pledge(boolean, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.household_pledge_done() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_household_pledge(boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.household_pledge_done() TO authenticated;

-- Admin user page (/admin/user/:id): show the answer next to "Age / kids". Patches the live
-- admin_user_dossier in place (adds three keys after about_kids) so nothing newer in it is overwritten.
DO $do$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef('public.admin_user_dossier'::regproc) INTO v_def;
  IF position('household_declared' in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('''about_kids'', u.about_kids,' in v_def) = 0 THEN
    RAISE NOTICE 'admin_user_dossier: about_kids key not found, household fields not added';
    RETURN;
  END IF;
  v_def := replace(
    v_def,
    '''about_kids'', u.about_kids,',
    '''about_kids'', u.about_kids, ''household_pledge_at'', u.household_pledge_at, ''household_declared'', u.household_declared, ''household_declared_who'', u.household_declared_who,'
  );
  EXECUTE v_def;
END;
$do$;
