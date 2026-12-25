-- "Is this my other account?" (app_private.dup_others) worked out the full proof for every phone sign-in and every WhatsApp
-- code before it compared the numbers. Two words make it find the few candidates first, then prove those.
-- Same answers: 50 old and new answers compared on live on 2026-12-25, none different. 668 ms -> 16 ms on average.
-- It stops if the live function is not the one we know; running the file again changes nothing.
--
-- ROLLBACK: the same function without the two words "materialized".
set lock_timeout = '3s';

do $patch$
declare
  v_old text := pg_get_functiondef('app_private.dup_others(uuid, boolean)'::regprocedure);
  v_new text;
begin
  if position('cand as materialized (' in v_old) > 0 and position('linked as materialized (' in v_old) > 0 then return; end if;
  v_new := replace(replace(v_old, E'\n  cand as (\n', E'\n  cand as materialized (\n'),
                   E'\n  linked as (\n', E'\n  linked as materialized (\n');
  if length(v_new) - length(v_old) <> 2 * length('materialized ') then
    raise exception 'dup_others is not the one we know';
  end if;
  execute v_new;
end;
$patch$;

reset lock_timeout;
