-- "Your pay" card (Jimmy 2026-12-14): asked once over the loan request form. Gross pay and what lands, loans taken
-- from pay (SSS, Pag-IBIG, company, co-op: how much a month and how long is left), a cash advance this month,
-- paluwagan, and money sent to family. Self-reported, pesos a month. Team only on the way out (admin scorecard);
-- nothing here approves, rejects, grades or changes a limit.
--
-- Pieces:
--   users.pay_answers / pay_answers_at    the answer as one jsonb and when it was given
--   pay_card_state() / save_pay_answers() show the card? / save my own answer (checked here: the phone is not trusted)
--   admin_user_dossier                    + pay_answers, pay_answers_at (patched in place, after about_kids)
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   pay_card   off | on    show the one-time card to signed-in people who have not answered yet

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS pay_answers jsonb,
  ADD COLUMN IF NOT EXISTS pay_answers_at timestamptz;

-- {show}: only with the switch on and no answer yet.
CREATE OR REPLACE FUNCTION public.pay_card_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'show', coalesce(
      auth.uid() IS NOT NULL
      AND coalesce((SELECT lower(btrim(s.value)) FROM public.telegram_bot_settings s WHERE s.key = 'pay_card'), 'off') = 'on'
      AND (SELECT u.pay_answers_at IS NULL FROM public.users u WHERE u.id = auth.uid()),
      false)
  );
$$;

-- Save your own answer (signed in). Works with the switch off too: an answer is never refused for that.
-- The shape (the same as validPayAnswers in src/lib/payAnswers.ts): gross, net, loan_month, advance, paluwagan,
-- remit = whole pesos 0 to 2,000,000; 0 < net <= gross; loans = distinct names from sss, pagibig, company, coop;
-- no loans => loan_month 0 and months_left null; loans => 0 < loan_month <= gross and months_left one of
-- lt4, 4to12, gt12, unsure. Only these eight keys are kept.
CREATE OR REPLACE FUNCTION public.save_pay_answers(p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k text;
  v_num jsonb := '{}'::jsonb;
  v_loans jsonb;
  v_left text;
  n numeric;
  v_gross int;
  v_loan int;
  v_count int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  FOREACH k IN ARRAY ARRAY['gross', 'net', 'loan_month', 'advance', 'paluwagan', 'remit'] LOOP
    IF jsonb_typeof(p_answers -> k) IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
    n := (p_answers ->> k)::numeric;
    IF n <> trunc(n) OR n < 0 OR n > 2000000 THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
    v_num := v_num || jsonb_build_object(k, n::int);
  END LOOP;
  v_gross := (v_num ->> 'gross')::int;
  v_loan := (v_num ->> 'loan_month')::int;
  IF v_gross <= 0 OR (v_num ->> 'net')::int <= 0 OR (v_num ->> 'net')::int > v_gross THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;

  v_loans := p_answers -> 'loans';
  IF jsonb_typeof(v_loans) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_count FROM jsonb_array_elements(v_loans) e
   WHERE jsonb_typeof(e) = 'string' AND (e #>> '{}') IN ('sss', 'pagibig', 'company', 'coop');
  IF v_count <> jsonb_array_length(v_loans)
     OR v_count <> (SELECT count(DISTINCT e) FROM jsonb_array_elements(v_loans) e) THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;
  v_left := CASE WHEN jsonb_typeof(p_answers -> 'months_left') = 'string' THEN p_answers ->> 'months_left' END;
  IF v_count = 0 THEN
    IF v_loan <> 0 OR coalesce(jsonb_typeof(p_answers -> 'months_left'), 'null') <> 'null' THEN
      RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
    END IF;
  ELSIF v_loan <= 0 OR v_loan > v_gross OR v_left IS NULL OR v_left NOT IN ('lt4', '4to12', 'gt12', 'unsure') THEN
    RAISE EXCEPTION 'bad answer' USING ERRCODE = '22023';
  END IF;

  UPDATE public.users
     SET pay_answers = v_num || jsonb_build_object('loans', v_loans, 'months_left', v_left),
         pay_answers_at = now()
   WHERE id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.pay_card_state() FROM public, anon;
REVOKE ALL ON FUNCTION public.save_pay_answers(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pay_card_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_pay_answers(jsonb) TO authenticated;

-- Admin user page and scorecard. Patches the live admin_user_dossier in place so nothing newer in it is overwritten.
-- The keys open a new jsonb_build_object joined with ||, so the call they sit in never passes 100 arguments; this
-- works whether or not 20261214180000 (family size) has already added its own keys after about_kids.
DO $do$
DECLARE
  v_def text;
BEGIN
  IF to_regproc('public.admin_user_dossier') IS NULL THEN
    RAISE NOTICE 'admin_user_dossier not found, pay answers not added';
    RETURN;
  END IF;
  SELECT pg_get_functiondef('public.admin_user_dossier'::regproc) INTO v_def;
  IF position('pay_answers' in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position('''about_kids'', u.about_kids' in v_def) = 0 THEN
    RAISE NOTICE 'admin_user_dossier: about_kids key not found, pay answers not added';
    RETURN;
  END IF;
  v_def := replace(
    v_def,
    '''about_kids'', u.about_kids',
    '''about_kids'', u.about_kids) || jsonb_build_object(''pay_answers'', u.pay_answers, ''pay_answers_at'', u.pay_answers_at'
  );
  EXECUTE v_def;
END;
$do$;
