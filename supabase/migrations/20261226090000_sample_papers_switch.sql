-- A paper that says itself it is a sample or not official (supabase/functions/_shared/samplePaper.ts): the rules map
-- (public.admin_rules_map) also reads the switch sample_papers, so the page says whether the rule is on.
-- The rule itself is OFF until telegram_bot_settings.sample_papers = 'reject'. Safe to run twice.
-- ROLLBACK: set sample_papers to 'off'. The extra key does nothing without it.
do $do$
declare
  d text := pg_get_functiondef('public.admin_rules_map(uuid[])'::regprocedure);
begin
  if position('''sample_papers''' in d) = 0 then
    if position('''email_papers'')' in d) = 0 then raise exception 'admin_rules_map changed: add sample_papers by hand'; end if;
    execute replace(d, '''email_papers'')', '''email_papers'', ''sample_papers'')');
  end if;
end;
$do$;
