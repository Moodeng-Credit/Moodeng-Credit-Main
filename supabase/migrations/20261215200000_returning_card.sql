-- "Your money now" card (Emma's questions, 2026-12-15): what a returning borrower tells us before another loan. New
-- people answer most of it at sign-up (pre_screenings.intake); people who borrowed before those cards were never
-- asked. Job, hours, time in the job, side income, rent, water and electricity, money owed, lending apps and GScore,
-- how they will repay and what they do if we say no. Self-reported, pesos a month. For the team only (admin
-- scorecard); nothing here approves, rejects, grades or changes a limit.
--
-- Pieces:
--   loan_checkins                             one row per answer (history is kept: what changed between loans)
--   loan_checkin_state() / save_loan_checkin() show the card? / save my own answer (checked here too)
--   admin_user_dossier                        user + loan_checkin, screening_papers (patched in place, after about_kids)
--   private.screening_papers_for_team()       the papers Emma's list counts: a month of history, pay paper, bill, and
--                                             whether the pay lands (app_private.pay_landing_for_team, when it exists)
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

-- {mode: none | full | recheck, known}: known = their last answer, else what they said at sign-up (the keys the
-- phone pre-fills from: src/lib/loanCheckin.ts knownCheckin). How they will repay is never pre-filled from sign-up.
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
     WHERE e.key IN ('work', 'worktime', 'jobstart', 'side', 'rent', 'bills', 'debts', 'apphist', 'appdebt')));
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
    -- The repay and backup chips follow the work (checkinPaybackOptions / checkinBackupOptions): extra income only
    -- when they have some, no payday to pay from or wait for with no work, "family will help" not when family is the money.
    AND v_out ->> 'payback' IN ('payday', 'side', 'family', 'unsure')
    AND (v_out ->> 'payback' <> 'side' OR v_out #>> '{side,has}' = 'yes')
    AND NOT (v_out ->> 'payback' = 'payday' AND w = 'none')
    AND NOT (v_out ->> 'payback' = 'family' AND w = 'family')
    AND v_out ->> 'backup' IN ('wait', 'family', 'app', 'pawn', 'dunno')
    AND NOT (v_out ->> 'backup' = 'wait' AND w = 'none'), false) THEN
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

-- The team's copy (Emma's list on the scorecard, src/app/admin/scorecard/emmaChecklist.ts):
--   {from: loan | sign_up, at, same, answers, sign_up, sign_up_at}
-- answers = the newest answer here, else what they said at sign-up; sign_up = the sign-up answers as well (pay band,
-- payday and why they need the loan are asked there, never here), null when there are none.
CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(p_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH s AS (
    SELECT p.created_at AS at, (
        SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(p.intake) e
         WHERE e.key IN ('work', 'worktime', 'jobstart', 'side', 'rent', 'bills', 'billsby', 'debts', 'apphist', 'appdebt',
                         'payback', 'backup', 'band', 'payday', 'purpose')) AS answers
      FROM public.pre_screenings p
     WHERE p.user_id = p_user AND jsonb_typeof(p.intake) = 'object' ORDER BY p.created_at DESC LIMIT 1),
  c AS (
    SELECT c.created_at AS at, c.same, c.answers
      FROM public.loan_checkins c WHERE c.user_id = p_user ORDER BY c.created_at DESC LIMIT 1)
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM c) THEN (
      SELECT jsonb_build_object('from', 'loan', 'at', c.at, 'same', c.same, 'answers', c.answers,
                                'sign_up', (SELECT s.answers FROM s), 'sign_up_at', (SELECT s.at FROM s)) FROM c)
    WHEN EXISTS (SELECT 1 FROM s) THEN (
      SELECT jsonb_build_object('from', 'sign_up', 'at', s.at, 'same', false, 'answers', s.answers,
                                'sign_up', s.answers, 'sign_up_at', s.at) FROM s)
  END;
$$;
REVOKE ALL ON FUNCTION private.loan_checkin_for_team(uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.loan_checkin_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_loan_checkin(jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loan_checkin_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_loan_checkin(jsonb, boolean) TO authenticated;

-- The papers Emma's list counts (the scorecard's "4 papers"): a month of money history, a pay paper, the bill, from
-- app_private.raise_proof_parts (the same 90-day rules as the raise), and does the pay land in the history:
-- app_private.pay_landing_for_team (papers rule, 20261215 branch C). Both are looked up by name when this runs, so the
-- admin page keeps working when either is missing or fails: that part is null ("not known"), never "missing".
CREATE OR REPLACE FUNCTION private.screening_papers_for_team(p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parts jsonb;
  v_landing jsonb;
BEGIN
  IF to_regprocedure('app_private.raise_proof_parts(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.raise_proof_parts($1)' INTO v_parts USING p_user;
    EXCEPTION WHEN OTHERS THEN
      v_parts := NULL;
    END;
  END IF;
  IF to_regprocedure('app_private.pay_landing_for_team(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.pay_landing_for_team($1)' INTO v_landing USING p_user;
    EXCEPTION WHEN OTHERS THEN
      v_landing := NULL;
    END;
  END IF;
  RETURN jsonb_build_object(
    'history', CASE WHEN jsonb_typeof(v_parts -> 'history') = 'boolean' THEN v_parts -> 'history' END,
    'history_days', v_parts -> 'history_days',
    'pay_paper', CASE WHEN jsonb_typeof(v_parts -> 'income') = 'boolean' THEN v_parts -> 'income' END,
    'income_kind', v_parts -> 'income_kind',
    'bill', CASE WHEN jsonb_typeof(v_parts -> 'bill') = 'boolean' THEN v_parts -> 'bill' END,
    'landing', v_landing);
END;
$$;
REVOKE ALL ON FUNCTION private.screening_papers_for_team(uuid) FROM PUBLIC, anon, authenticated;

-- Admin user page and scorecard. Patches the live admin_user_dossier in place so nothing newer in it is overwritten
-- (the same way as 20261214190000: each key opens its own jsonb_build_object, so no call passes 100 arguments).
-- Each key once: skipped when already there, stopped when the spot is not found exactly once (a half-patched page
-- would look like missing data). admin_user_dossier is SECURITY DEFINER (its owner runs the private functions).
DO $do$
DECLARE
  v_def text;
  v_at constant text := '''about_kids'', u.about_kids';
  v_key text;
  v_fn text;
BEGIN
  IF to_regprocedure('public.admin_user_dossier(uuid)') IS NULL THEN
    RAISE NOTICE 'admin_user_dossier not found, check-in and papers not added';
    RETURN;
  END IF;
  FOREACH v_key IN ARRAY ARRAY['loan_checkin', 'screening_papers'] LOOP
    v_fn := CASE v_key WHEN 'loan_checkin' THEN 'private.loan_checkin_for_team' ELSE 'private.screening_papers_for_team' END;
    v_def := pg_get_functiondef('public.admin_user_dossier(uuid)'::regprocedure);
    CONTINUE WHEN position(v_fn in v_def) > 0;
    IF (length(v_def) - length(replace(v_def, v_at, ''))) / length(v_at) <> 1 THEN
      RAISE EXCEPTION 'admin_user_dossier: % not found exactly once, % not added', v_at, v_key;
    END IF;
    v_def := replace(v_def, v_at, v_at || ') || jsonb_build_object(''' || v_key || ''', ' || v_fn || '(u.id)');
    EXECUTE v_def;
  END LOOP;
END;
$do$;
