-- 2027-01-02, with 20270103220000: while Gemini is off a money history can be sent but not read. The history step then stays
-- "open", so reopening the sign-up showed it again. "history_in" tells the page the history was sent and given up on, so it
-- goes on. With Gemini on it is always false and nothing else changes.
create or replace function public.my_statement_state()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_refresh integer := app_private.statement_setting_int('history_refresh_days', 30, 1, 365);
  v_last public.borrower_statements;
  v_open public.borrower_statements;
  v_stale boolean;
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
  return jsonb_build_object(
    'required', true,
    'stale', v_stale,
    'last_at', v_last.submitted_at,
    'reason', case when v_last.id is null then 'never' when v_stale then 'older_than' when v_last.status = 'partial' then 'partial' else null end,
    'source_hint', coalesce(v_open.source_app, v_last.source_app),
    'min_days', v_min,
    'refresh_days', v_refresh,
    'open_id', v_open.id,
    'test', app_private.statement_mode() = 'test',
    'proof_required', app_private.proof_required_for(v_uid),
    'history_in', coalesce('read_failed' = any (v_open.problems), false)
      and exists (select 1 from public.telegram_bot_settings t where t.key = 'gemini_via' and lower(btrim(t.value)) = 'off'));
end;
$function$;
