-- The papers list already takes last month's full statement (28 days or more, not older than 90 days), but asked for
-- "the last 30 days", so people with a monthly bank statement thought they had nothing to send (2026-12-23).
-- Words only, changed inside the live papers_check. The app must know the new hint first (papersStep.ts FIL_TEXT).
do $do$
declare
  v_def text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure);
  v_old constant text := '''Screenshots or a PDF of the last 30 days, with the dates showing''';
  v_new constant text := '''The last 30 days, or last month’s full statement, with the dates showing''';
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'papers_check: the history hint was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;
