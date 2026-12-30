-- Why somebody pays no rent (George, 2026-12-30: "for rent also make sure they can click they own their house").
-- The rent answer may carry one more key beside mode 'none': home = 'own' | 'family' | 'job'. Every sum reads `mode` only.
-- Both functions are changed as they are live, one place each, so nothing else in them can go back. Safe to run twice.

-- 1. Sign-up questions (pre_screening_intake_save): `rent` was {mode, amount} and any other key was refused.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.intake_value_ok_two(text, jsonb, text)'::regprocedure);
  v_new text;
begin
  if position('''home''' in v_def) > 0 then return; end if;
  v_new := replace(v_def,
    'return app_private.intake_keys_ok(v, array[''mode'', ''amount''])',
    'return app_private.intake_keys_ok(v, array[''mode'', ''amount'', ''home''])
        and (not (v ? ''home'') or coalesce(v->>''mode'' = ''none'' and v->>''home'' in (''own'', ''family'', ''job''), false))');
  if v_new = v_def then raise exception 'intake_value_ok_two changed: the rent keys are not there'; end if;
  execute v_new;
end
$patch$;

-- 2. "Your money now" (save_loan_checkin): the answer is rebuilt from the known keys, so `home` was left out. Kept now with
-- mode 'none' and one of the three words; anything else is still left out, and the answer saves as plain "no rent".
do $patch$
declare
  v_def text := pg_get_functiondef('public.save_loan_checkin(jsonb, boolean)'::regprocedure);
  v_new text;
begin
  if position('{rent,home}' in v_def) > 0 then return; end if;
  v_new := replace(v_def,
    '''rent'', jsonb_build_object(''mode'', a #> ''{rent,mode}'', ''amount'', a #> ''{rent,amount}''),',
    '''rent'', jsonb_build_object(''mode'', a #> ''{rent,mode}'', ''amount'', a #> ''{rent,amount}'')
      || CASE WHEN a #>> ''{rent,mode}'' = ''none'' AND a #>> ''{rent,home}'' IN (''own'', ''family'', ''job'')
           THEN jsonb_build_object(''home'', a #> ''{rent,home}'') ELSE ''{}''::jsonb END,');
  if v_new = v_def then raise exception 'save_loan_checkin changed: the rent part is not there'; end if;
  execute v_new;
end
$patch$;
