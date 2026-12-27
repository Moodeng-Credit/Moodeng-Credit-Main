-- Admin -> Home and Stuck people: "Couldn't load this list" (2026-12-27).
-- The list of stuck people takes 3 to 4 seconds on its own. Home asks for about 30 things at the same moment, so it went
-- over the 8 seconds every signed-in call gets, each time, and the box stayed empty. These two calls get 25 seconds.
-- The API reads this setting from the function itself; everything else keeps its 8 seconds.
-- A later "create or replace" of one of these two functions must keep the setting, or it is gone.
-- ROLLBACK: alter function ... reset statement_timeout.
alter function public.admin_stuck_people(integer) set statement_timeout = '25s';
alter function public.admin_people_paths(uuid[]) set statement_timeout = '25s';
notify pgrst, 'reload schema';
