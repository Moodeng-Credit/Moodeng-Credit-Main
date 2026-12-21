-- Everything that existed before 20261201150000_chomp_fifth_game, except what it changes on purpose: every
-- function body and its ACL, every trigger, every column, every table / column grant, every constraint, every
-- setting row. Run on the chain WITHOUT and WITH the migration (once and twice): the printed lines must be the
-- same. Left out by name: the two wrapped functions (public.chomp_level_reward, app_private.game_net_today(uuid,
-- date)), whose old bodies are compared separately below wherever they live now (moved, never copied), the new
-- helpers, and the new table public.chomp_pandesal.
with fns as (
  select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, md5(pg_get_functiondef(p.oid)) as h,
         coalesce(p.proacl::text, '(default)') as acl
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname !~ '^(chomp_level_reward|chomp_level_reward_base|game_net_races|chomp_pandesal_cfg|chomp_pandesal_day|chomp_room|chomp_pandesal_at)$'
    and not (p.proname = 'game_net_today' and pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_day date')
),
trg as (
  select c.relname || ':' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal
),
cols as (
  select table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, '') || ':' || is_nullable as name
  from information_schema.columns
  where table_schema in ('public', 'app_private', 'private') and table_name <> 'chomp_pandesal'
),
sett as (
  select key || '=' || value as name from public.telegram_bot_settings
),
tacl as (
  select n.nspname || '.' || c.relname || ':' || coalesce(c.relacl::text, '(default)') || ':' || c.relrowsecurity::text as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and c.relkind in ('r', 'v', 'm', 'p', 'S') and c.relname <> 'chomp_pandesal'
),
cacl as (
  select n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text as name
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and a.attacl is not null and not a.attisdropped
),
cons as (
  select c.conrelid::regclass::text || ':' || c.conname || ':' || md5(pg_get_constraintdef(c.oid)) as name
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace
  where n.nspname in ('public', 'app_private', 'private') and c.conrelid <> coalesce(to_regclass('public.chomp_pandesal'), 0::oid)
)
select 'functions ' || count(*) || ' ' || md5(string_agg(name || h, ',' order by name)) from fns
union all select 'function grants ' || count(*) || ' ' || md5(string_agg(name || acl, ',' order by name)) from fns
union all select 'table grants ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from tacl
union all select 'column grants ' || count(*) || ' ' || coalesce(md5(string_agg(name, ',' order by name)), '-') from cacl
union all select 'constraints ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cons
union all select 'triggers ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from trg
union all select 'columns ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cols
union all select 'settings ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from sett
-- the old chomp_level_reward body, wherever it lives now (its grant moves on purpose: borrowers call the wrapper)
union all select 'chomp level reward body ' || md5(p.prosrc) || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || coalesce(p.proconfig::text, '')
    || ' ' || pg_get_function_arguments(p.oid) || ' ' || pg_get_function_result(p.oid)
  from pg_proc p
  where (p.pronamespace = 'app_private'::regnamespace and p.proname = 'chomp_level_reward_base')
     or (p.pronamespace = 'public'::regnamespace and p.proname = 'chomp_level_reward' and to_regprocedure('app_private.chomp_level_reward_base(integer, uuid)') is null)
-- the old races-only net (body and grant), wherever it lives now
union all select 'game net body ' || md5(p.prosrc) || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || coalesce(p.proconfig::text, '')
    || ' ' || coalesce(p.proacl::text, '(default)')
  from pg_proc p
  where (p.pronamespace = 'app_private'::regnamespace and p.proname = 'game_net_races')
     or (p.pronamespace = 'app_private'::regnamespace and p.proname = 'game_net_today' and pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_day date'
         and to_regprocedure('app_private.game_net_races(uuid, date)') is null);
