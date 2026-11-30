-- Everything that existed before 20261201171000_daily_pandesal_loop: every function body and its ACL, every
-- trigger, column, table / column grant, constraint and setting row. Run on the chain WITHOUT and WITH the
-- migration (once and twice): the printed lines must be the same. Left out by name: the new functions
-- (app_private.daily_*, app_private.today_at, public.today_state / daily_spin / daily_mission_use), the two new
-- tables, and the pandesal_rewards kind CHECK (rebuilt with three more kinds; checked in the behaviour test).
with fns as (
  select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, md5(pg_get_functiondef(p.oid)) as h,
         coalesce(p.proacl::text, '(default)') as acl
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname !~ '^(daily_.*|today_at|today_state)$'
),
trg as (
  select c.relname || ':' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal
),
cols as (
  select table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, '') || ':' || is_nullable as name
  from information_schema.columns
  where table_schema in ('public', 'app_private', 'private') and table_name not in ('daily_spins', 'daily_missions')
),
sett as (
  select key || '=' || value as name from public.telegram_bot_settings
),
tacl as (
  select n.nspname || '.' || c.relname || ':' || coalesce(c.relacl::text, '(default)') || ':' || c.relrowsecurity::text as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and c.relkind in ('r', 'v', 'm', 'p', 'S')
    and c.relname not in ('daily_spins', 'daily_missions')
),
cacl as (
  select n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text as name
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and a.attacl is not null and not a.attisdropped
    and c.relname not in ('daily_spins', 'daily_missions')
),
cons as (
  select c.conrelid::regclass::text || ':' || c.conname || ':' || md5(pg_get_constraintdef(c.oid)) as name
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace
  where n.nspname in ('public', 'app_private', 'private') and c.conname <> 'pandesal_rewards_kind_check'
    and c.conrelid::regclass::text not in ('daily_spins', 'daily_missions', 'public.daily_spins', 'public.daily_missions')
)
select 'functions ' || count(*) || ' ' || md5(string_agg(name || h, ',' order by name)) from fns
union all select 'function grants ' || count(*) || ' ' || md5(string_agg(name || acl, ',' order by name)) from fns
union all select 'table grants ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from tacl
union all select 'column grants ' || count(*) || ' ' || coalesce(md5(string_agg(name, ',' order by name)), '-') from cacl
union all select 'constraints ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cons
union all select 'triggers ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from trg
union all select 'columns ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cols
union all select 'settings ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from sett;
-- the kinds the CHECK allowed before are all still allowed
select array(select k from unnest(array['first_on_time', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex', 'spin_prize', 'feed_7', 'invite_friend', 'invite_card']) k
             where pg_get_constraintdef((select oid from pg_constraint where conname = 'pandesal_rewards_kind_check')) !~ ('\m' || k || '\M')) as kinds_lost;
