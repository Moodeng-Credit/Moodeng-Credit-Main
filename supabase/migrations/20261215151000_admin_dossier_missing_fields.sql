-- /admin/user/:id showed blanks and old values for things we already save. The page reads one function,
-- admin_user_dossier, which never returned them. Patched in place (from the live text), like 20261214190000:
--   loans        schedule (the parts), reward_from_at (first half of the term ends), so a missed PART reads as overdue
--   user         payday_days + payday_days_at (their exact days), phone (the number they signed in with, confirmed),
--                viber_verified_at
--   kyc          address (the raw one, when there is no tidy one)
--   prescreens   team_decided_by (a person, the AI or a rule), payday and job they gave there, payslip_month
--   income_docs  decided_by
--   loan_cap     soft (a soft cap only warns, it never holds a request)
--   rewards      spins from daily_spins (the old spins table is empty)
--   referrals    redeemed: the invite code they used and who owns it
--   linked_alert hold_at, hold_released_at, hold_detail
-- Read-only, admins only (the function's own check). No rule, limit or decision reads it.
DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.admin_user_dossier(uuid)'::regprocedure);
  v_pair text[];
BEGIN
  IF position('''reward_from_at''' in v_def) > 0 THEN
    RETURN;
  END IF;
  FOREACH v_pair SLICE 1 IN ARRAY ARRAY[
    ARRAY[
      '''two_part'', l.repayment_schedule is not null,',
      '''two_part'', l.repayment_schedule is not null, ''schedule'', l.repayment_schedule, ''reward_from_at'', app_private.loan_reward_from_at(l),'
    ],
    ARRAY[
      '''pay_answers_at'', u.pay_answers_at)',
      '''pay_answers_at'', u.pay_answers_at) || jsonb_build_object(''payday_days'', u.payday_days, ''payday_days_at'', u.payday_days_at, ''viber_verified_at'', u.viber_verified_at, ''phone'', (select a.phone from auth.users a where a.id = u.id and a.phone_confirmed_at is not null))'
    ],
    ARRAY[
      '''formatted_address'', k.formatted_address,',
      '''formatted_address'', k.formatted_address, ''address'', k.address,'
    ],
    ARRAY[
      '''team_decided_at'', p.team_decided_at',
      '''team_decided_at'', p.team_decided_at, ''team_decided_by'', p.team_decided_by, ''payday'', p.intake->>''payday'', ''payslip_month'', p.payslip_month, ''job'', (select left(j->>''text'', 200) from jsonb_array_elements(case when jsonb_typeof(p.answers) = ''array'' then p.answers else ''[]''::jsonb end) j where j->>''q'' = ''job'' limit 1)'
    ],
    ARRAY[
      '''decided_at'', d.decided_at, ''metrics''',
      '''decided_at'', d.decided_at, ''decided_by'', d.decided_by, ''metrics'''
    ],
    ARRAY[
      '''team_cleared_at'', l.team_cleared_at)',
      '''team_cleared_at'', l.team_cleared_at, ''hold_at'', l.hold_at, ''hold_released_at'', l.hold_released_at, ''hold_detail'', l.hold_detail)'
    ],
    ARRAY[
      '''note'', c.note, ''set_at'', c.set_at)',
      '''note'', c.note, ''set_at'', c.set_at, ''soft'', c.soft)'
    ],
    ARRAY[
      '(select count(*) from public.spins s where s.user_id = p_user_id and not s.is_test)',
      '(select count(*) from public.daily_spins s where s.user_id = p_user_id)'
    ],
    ARRAY[
      '''invited_by'', (',
      '''redeemed'', (select jsonb_build_object(''code'', rc.code, ''owner_id'', rc.owner_user_id, ''username'', ow.username) from public.users me join public.referral_codes rc on rc.id = me.redeemed_referral_code_id left join public.users ow on ow.id = rc.owner_user_id where me.id = p_user_id), ''invited_by'', ('
    ]
  ] LOOP
    -- exactly once, or stop: a half-patched page would look like missing data again
    IF (length(v_def) - length(replace(v_def, v_pair[1], ''))) / length(v_pair[1]) <> 1 THEN
      RAISE EXCEPTION 'admin_user_dossier: expected once, not found once: %', v_pair[1];
    END IF;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  END LOOP;
  EXECUTE v_def;
END;
$do$;
