-- Repair of 20261227010000: with request_decline.cash_not_landed off, app_private.request_decline_reasons failed for everyone
-- ("record v_landing is not assigned yet": its facts read v_landing also when the cash part was skipped). It then answered
-- {"skip": "error"}, so no request was turned down or held for betting. The pay landing is now read always; the switch
-- only decides whether it counts.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.request_decline_reasons(uuid)'::regprocedure);
  v_read text := E'    select l.status, l.checked_at, l.payday into v_landing from public.pay_landings l where l.user_id = p_user;\n';
  v_if text := E'  if cfg.cash_not_landed then\n';
  v_found text := E'    if found and v_landing.status = ''not_landed''';
begin
  if position(substr(v_read, 3) || v_if in v_def) > 0 then return; end if;
  if position(v_if || v_read || v_found in v_def) = 0 then raise exception 'request_decline_reasons changed'; end if;
  v_def := replace(v_def, v_if || v_read || v_found,
                   substr(v_read, 3) || v_if || E'    if v_landing.status = ''not_landed''');
  execute v_def;
end
$patch$;
