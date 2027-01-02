-- "Let them send without papers" did not cover the loan form's own step for the GCash or bank history: a borrower the team had just let
-- through was asked for the history again, and with the AI reader off the form could only say "I can't check it right now" (2027-01-02).
-- Now a pass (app_private.papers_pass: the team's pass for one loan, or "keep my limit") also skips that step. Everybody else: as before.
-- The body is the live one of 2027-01-02 with those lines changed.
CREATE OR REPLACE FUNCTION public.my_statement_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_refresh integer := app_private.statement_setting_int('history_refresh_days', 30, 1, 365);
  v_last public.borrower_statements;
  v_open public.borrower_statements;
  v_stale boolean;
  v_history_in boolean;
begin
  if v_uid is null or not app_private.statement_required_for(v_uid) then
    return jsonb_build_object('required', false, 'stale', false, 'last_at', null, 'reason', null, 'source_hint', null,
                              'min_days', v_min, 'refresh_days', v_refresh, 'open_id', null, 'test', false, 'proof_required', false);
  end if;
  select * into v_last from public.borrower_statements s
   where s.user_id = v_uid and s.status <> 'open' and s.submitted_at is not null
   order by s.submitted_at desc limit 1;
  select * into v_open from public.borrower_statements s where s.user_id = v_uid and s.status = 'open' limit 1;
  -- A no_statement mark is fresh for the next request only: once a request was made after it, ask again.
  v_stale := v_last.id is null or v_last.submitted_at < now() - make_interval(days => v_refresh)
    or app_private.statement_used_by(v_last) is not null;
  -- Sent at sign-up, but nobody can read it while Gemini is off: do not ask for it again. Loan requests keep asking.
  v_history_in := coalesce(v_open.context = 'registration' and 'read_failed' = any (v_open.problems), false)
    and exists (select 1 from public.telegram_bot_settings t where t.key = 'gemini_via' and lower(btrim(t.value)) = 'off');
  -- The team let them send one request without papers, or they keep their limit: the history is one of those papers (2027-01-02).
  v_stale := v_stale and not app_private.papers_pass(v_uid);
  return jsonb_build_object(
    'required', true,
    'stale', v_stale and not v_history_in,
    'last_at', v_last.submitted_at,
    'reason', case when v_history_in then null when v_stale and v_last.id is null then 'never' when v_stale then 'older_than' when v_last.status = 'partial' then 'partial' else null end,
    'source_hint', coalesce(v_open.source_app, v_last.source_app),
    'min_days', v_min,
    'refresh_days', v_refresh,
    'open_id', v_open.id,
    'test', app_private.statement_mode() = 'test',
    'proof_required', app_private.proof_required_for(v_uid),
    'history_in', v_history_in);
end;
$function$;
