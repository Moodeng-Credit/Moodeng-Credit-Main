-- "Your money now" card (Emma's questions, 2026-12-15): what a returning borrower tells us before another loan. New
-- people answer most of it at sign-up (pre_screenings.intake); people who borrowed before those cards were never
-- asked. Job, hours, time in the job, side income, rent, water and electricity, money owed, lending apps and GScore,
-- how they will repay and what they do if we say no. Self-reported, pesos a month. For the team only (admin
-- scorecard); nothing here approves, rejects, grades or changes a limit.
--
-- Pieces:
--   loan_checkins                             one row per answer (history is kept: what changed between loans)
--   loan_checkin_state() / save_loan_checkin() show the card? / save my own answer (checked here too)
--   admin_user_dossier                        + loan_checkin (patched in place, after about_kids)
--
-- Who sees it: Philippines borrowers who were funded before, or never answered the sign-up cards. In full once;
-- after each newly funded loan only "Still the same?" with how they will repay.
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   returning_card   off | on

CREATE TABLE IF NOT EXISTS public.loan_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  -- They tapped "Still the same": the money answers are the ones from the row before.
  same boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loan_checkins_user_idx ON public.loan_checkins (user_id, created_at DESC);
ALTER TABLE public.loan_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loan_checkins FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.loan_checkins TO service_role;

-- {mode: none | full | recheck, known}: known = their last answer, else what they said at sign-up.
CREATE OR REPLACE FUNCTION public.loan_checkin_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_none jsonb := jsonb_build_object('mode', 'none', 'known', null);
  v_last public.loan_checkins;
  v_funded timestamptz;
  v_intake jsonb;
BEGIN
  IF v_uid IS NULL
     OR coalesce((SELECT lower(btrim(s.value)) FROM public.telegram_bot_settings s WHERE s.key = 'returning_card'), 'off') <> 'on'
     OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_uid AND coalesce(u.market, 'PH') <> 'ID') THEN
    RETURN v_none;
  END IF;
  SELECT * INTO v_last FROM public.loan_checkins c WHERE c.user_id = v_uid ORDER BY c.created_at DESC LIMIT 1;
  SELECT max(l.funded_at) INTO v_funded FROM public.loans l WHERE l.borrower_user_id = v_uid;
  IF v_last.id IS NOT NULL THEN
    RETURN CASE WHEN v_funded > v_last.created_at
      THEN jsonb_build_object('mode', 'recheck', 'known', v_last.answers) ELSE v_none END;
  END IF;
  SELECT p.intake INTO v_intake FROM public.pre_screenings p
   WHERE p.user_id = v_uid AND jsonb_typeof(p.intake) = 'object' ORDER BY p.created_at DESC LIMIT 1;
  IF v_funded IS NULL AND v_intake IS NOT NULL THEN
    RETURN v_none;
  END IF;
  RETURN jsonb_build_object('mode', 'full', 'known', (
    SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(coalesce(v_intake, '{}'::jsonb)) e
     WHERE e.key IN ('work', 'worktime', 'side', 'rent', 'bills', 'debts')));
END;
$$;

-- A whole number between two bounds. Not callable from outside.
CREATE OR REPLACE FUNCTION private.checkin_int(v jsonb, lo numeric, hi numeric)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'number'
    THEN (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric) AND (v #>> '{}')::numeric BETWEEN lo AND hi
    ELSE false END;
$$;

-- A non-empty list of different words, all from the allowed ones.
CREATE OR REPLACE FUNCTION private.checkin_list(v jsonb, allowed text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'array' THEN (
    SELECT count(*) > 0 AND count(*) = count(DISTINCT e) AND coalesce(bool_and(jsonb_typeof(e) = 'string' AND (e #>> '{}') = ANY (allowed)), false)
    FROM jsonb_array_elements(v) e) ELSE false END;
$$;
REVOKE ALL ON FUNCTION private.checkin_int(jsonb, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.checkin_list(jsonb, text[]) FROM PUBLIC, anon, authenticated;

-- Save your own answer (signed in). Works with the switch off too. The same rules as CHECKIN_VALID in
-- src/lib/loanCheckin.ts; only the named keys are kept.
CREATE OR REPLACE FUNCTION public.save_loan_checkin(p_answers jsonb, p_same boolean DEFAULT false)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  a jsonb := p_answers;
  v_out jsonb;
  w text;
  m constant numeric := 2000000;
  v_owes_app boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF a IS NULL OR jsonb_typeof(a) <> 'object' THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  -- Rebuilt from the known keys (a missing one becomes null), then checked.
  v_out := jsonb_build_object(
    'work', a -> 'work',
    'jobstart', a -> 'jobstart',
    'worktime', CASE WHEN jsonb_typeof(a -> 'worktime') = 'object' THEN jsonb_build_object(
      'type', a #> '{worktime,type}', 'days', a #> '{worktime,days}', 'hours', a #> '{worktime,hours}') END,
    'side', jsonb_build_object('has', a #> '{side,has}', 'from', a #> '{side,from}', 'amount', a #> '{side,amount}'),
    'rent', jsonb_build_object('mode', a #> '{rent,mode}', 'amount', a #> '{rent,amount}'),
    'bills', jsonb_build_object('none', a #> '{bills,none}', 'amount', a #> '{bills,amount}'),
    'debts', jsonb_build_object('has', a #> '{debts,has}', 'who', a #> '{debts,who}', 'monthly', a #> '{debts,monthly}', 'late', a #> '{debts,late}'),
    'app', jsonb_build_object('used', a #> '{app,used}', 'total', a #> '{app,total}', 'why', a #> '{app,why}', 'gscore', a #> '{app,gscore}'),
    'payback', a -> 'payback',
    'backup', a -> 'backup');
  w := v_out ->> 'work';
  v_owes_app := coalesce(v_out #>> '{debts,has}' = 'yes' AND (v_out #> '{debts,who}') ? 'app', false);

  IF NOT coalesce(
    w IN ('job', 'sell', 'family', 'none')
    AND CASE WHEN w IN ('job', 'sell') THEN v_out ->> 'jobstart' IN ('lt4', '4to12', 'gt12') ELSE v_out ->> 'jobstart' IS NULL END
    AND CASE WHEN w = 'job'
      THEN v_out #>> '{worktime,type}' IN ('full', 'part', 'call')
        AND private.checkin_int(v_out #> '{worktime,days}', 1, 7) AND private.checkin_int(v_out #> '{worktime,hours}', 1, 24)
      ELSE v_out ->> 'worktime' IS NULL END
    AND CASE v_out #>> '{side,has}'
      WHEN 'no' THEN v_out #> '{side,from}' = '[]'::jsonb AND v_out #>> '{side,amount}' IS NULL
      WHEN 'yes' THEN private.checkin_list(v_out #> '{side,from}', ARRAY['sell', 'ride', 'family', 'other'])
        AND private.checkin_int(v_out #> '{side,amount}', 1, m)
      ELSE false END
    AND CASE v_out #>> '{rent,mode}'
      WHEN 'none' THEN v_out #>> '{rent,amount}' IS NULL
      WHEN 'pay' THEN private.checkin_int(v_out #> '{rent,amount}', 1, m)
      WHEN 'share' THEN private.checkin_int(v_out #> '{rent,amount}', 1, m)
      ELSE false END
    AND CASE v_out #> '{bills,none}'
      WHEN 'true'::jsonb THEN v_out #>> '{bills,amount}' IS NULL
      WHEN 'false'::jsonb THEN private.checkin_int(v_out #> '{bills,amount}', 1, m)
      ELSE false END
    AND CASE v_out #>> '{debts,has}'
      WHEN 'no' THEN v_out #> '{debts,who}' = '[]'::jsonb AND v_out #>> '{debts,monthly}' IS NULL AND v_out #>> '{debts,late}' IS NULL
      WHEN 'yes' THEN private.checkin_list(v_out #> '{debts,who}', ARRAY['app', 'bank', 'p56', 'family', 'store'])
        AND private.checkin_int(v_out #> '{debts,monthly}', 1, m) AND v_out #>> '{debts,late}' IN ('yes', 'no')
      ELSE false END
    AND CASE v_out #>> '{app,used}'
      WHEN 'no' THEN NOT v_owes_app AND v_out #>> '{app,total}' IS NULL AND v_out #>> '{app,why}' IS NULL AND v_out #>> '{app,gscore}' IS NULL
      WHEN 'yes' THEN private.checkin_int(v_out #> '{app,total}', CASE WHEN v_owes_app THEN 1 ELSE 0 END, m)
        AND v_out #>> '{app,why}' IN ('limit', 'interest', 'no', 'late', 'options', 'rather')
        AND (v_out #>> '{app,gscore}' IS NULL OR private.checkin_int(v_out #> '{app,gscore}', 0, 1000))
      ELSE false END
    AND v_out ->> 'payback' IN ('payday', 'side', 'family', 'unsure')
    AND (v_out ->> 'payback' <> 'side' OR v_out #>> '{side,has}' = 'yes')
    AND v_out ->> 'backup' IN ('wait', 'family', 'app', 'pawn', 'dunno'), false) THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_uid) THEN
    RETURN false;
  END IF;
  IF (SELECT count(*) FROM public.loan_checkins c WHERE c.user_id = v_uid AND c.created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'too many' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.loan_checkins (user_id, answers, same) VALUES (v_uid, v_out, coalesce(p_same, false));
  RETURN true;
END;
$$;

-- The team's copy: the newest answer, else what they said at sign-up (so a new borrower's rent and bills count too).
CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(p_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(
    (SELECT jsonb_build_object('from', 'loan', 'at', c.created_at, 'same', c.same, 'answers', c.answers)
       FROM public.loan_checkins c WHERE c.user_id = p_user ORDER BY c.created_at DESC LIMIT 1),
    (SELECT jsonb_build_object('from', 'sign_up', 'at', p.created_at, 'same', false, 'answers', (
        SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(p.intake) e
         WHERE e.key IN ('work', 'worktime', 'side', 'rent', 'bills', 'debts', 'payback', 'backup')))
       FROM public.pre_screenings p
      WHERE p.user_id = p_user AND jsonb_typeof(p.intake) = 'object' ORDER BY p.created_at DESC LIMIT 1));
$$;
REVOKE ALL ON FUNCTION private.loan_checkin_for_team(uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.loan_checkin_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_loan_checkin(jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loan_checkin_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_loan_checkin(jsonb, boolean) TO authenticated;

-- Admin user page and scorecard. Patches the live admin_user_dossier in place so nothing newer in it is overwritten
-- (the same way as 20261214190000: the key opens its own jsonb_build_object, so no call passes 100 arguments).
DO $do$
DECLARE
  v_def text;
BEGIN
  IF to_regproc('public.admin_user_dossier') IS NULL THEN
    RAISE NOTICE 'admin_user_dossier not found, check-in not added';
    RETURN;
  END IF;
  SELECT pg_get_functiondef('public.admin_user_dossier'::regproc) INTO v_def;
  IF position('loan_checkin_for_team' in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('''about_kids'', u.about_kids' in v_def) = 0 THEN
    RAISE NOTICE 'admin_user_dossier: about_kids key not found, check-in not added';
    RETURN;
  END IF;
  v_def := replace(
    v_def,
    '''about_kids'', u.about_kids',
    '''about_kids'', u.about_kids) || jsonb_build_object(''loan_checkin'', private.loan_checkin_for_team(u.id)'
  );
  EXECUTE v_def;
END;
$do$;
