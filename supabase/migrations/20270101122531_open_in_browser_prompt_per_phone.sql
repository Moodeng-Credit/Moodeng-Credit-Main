-- "Open in Chrome / Safari" first screen inside Facebook's browsers: the switch can now be set per kind of phone.
-- George, 2027-01-01: people sent from Facebook's app to Chrome are mostly not signed in to Facebook there, so they
-- sign up with a text code; inside Facebook's own browser "Continue with Facebook" is one tap.
--
-- telegram_bot_settings.iab_open_prompt_enabled:
--   'true'    = every phone sees the screen (as before)
--   'ios'     = iPhone and iPad only
--   'android' = Android only
--   anything else = nobody
-- The phone is read from the browser's own name in the request, so changing the setting needs no release of the site.
CREATE OR REPLACE FUNCTION public.get_iab_open_prompt_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH s AS (SELECT (SELECT value FROM public.telegram_bot_settings WHERE key = 'iab_open_prompt_enabled') AS v),
       u AS (SELECT COALESCE(NULLIF(current_setting('request.headers', true), '')::json ->> 'user-agent', '') AS ua)
  SELECT COALESCE(
    CASE s.v
      WHEN 'true' THEN true
      WHEN 'ios' THEN u.ua ~* '(iphone|ipad|ipod)'
      WHEN 'android' THEN u.ua ~* 'android'
      ELSE false
    END, false)
  FROM s, u;
$function$;
