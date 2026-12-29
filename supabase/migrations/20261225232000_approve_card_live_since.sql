-- The Approve card's "nobody checked this for betting" lines (app_private.paper_not_checked, 20261225221000) are settled
-- when a person approves, lets papers pass or says "Looks good" AFTER the page shows those lines. That time was kept far
-- ahead (2099) until the page and the two edge functions were live. They are: from 2026-12-25 10:30 Bangkok it counts.
-- An approval from before that settles nothing: the page did not show the lines yet.
--
-- Only the date changes; the function's text stays the one of 20261225221000. Safe to run twice. Whoever replaces that
-- function later must take the date over.
do $$
declare
  v_old constant text := $q$timestamptz '2099-01-01 00:00+00' as live_since$q$;
  v_new constant text := $q$timestamptz '2026-12-25 10:30+07' as live_since$q$;
  v_def text := pg_catalog.pg_get_functiondef('app_private.paper_not_checked(uuid)'::pg_catalog.regprocedure);
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'paper_not_checked: live_since is not where it was, set it by hand';
  end if;
  execute replace(v_def, v_old, v_new);
end
$$;
