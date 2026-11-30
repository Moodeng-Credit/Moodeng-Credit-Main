-- Everything that existed before 20261201120000_invite_reward_pandesal_share_wins, except what it changes on
-- purpose: every function body and its ACL, every trigger, every column, every table / column grant, every
-- setting row. Run on the chain WITHOUT and WITH the migration (once and twice): the printed lines must be the
-- same. Left out by name: the two patched functions (queue_interest_refunds, affiliate_dashboard_for), the
-- wrapped one (get_my_interest_refunds, whose old body is compared separately below as interest_refunds_base),
-- the new helpers, the four new setting rows, and the pandesal_rewards kind CHECK (a constraint, not a column).
with fns as (
  select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, md5(pg_get_functiondef(p.oid)) as h,
         coalesce(p.proacl::text, '(default)') as acl
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname !~ '^(queue_interest_refunds|affiliate_dashboard_for|get_my_interest_refunds|interest_refunds_base|invite_reward_mode_for|invite_pandesal_amount|invite_stamps|invite_cards_given|queue_invite_pandesal|share_wins_on|my_share_wins)$'
),
trg as (
  select c.relname || ':' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal
),
cols as (
  select table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, '') || ':' || is_nullable as name
  from information_schema.columns
  where table_schema in ('public', 'app_private', 'private')
),
sett as (
  select key || '=' || value as name from public.telegram_bot_settings
  where key not in ('invite_reward', 'invite_reward_test_user_ids', 'share_wins', 'share_wins_test_user_ids')
),
tacl as (
  select n.nspname || '.' || c.relname || ':' || coalesce(c.relacl::text, '(default)') || ':' || c.relrowsecurity::text as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and c.relkind in ('r', 'v', 'm', 'p', 'S')
),
cacl as (
  select n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text as name
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and a.attacl is not null and not a.attisdropped
),
cons as (
  select c.conrelid::regclass::text || ':' || c.conname || ':' || md5(pg_get_constraintdef(c.oid)) as name
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace
  where n.nspname in ('public', 'app_private', 'private') and c.conname <> 'pandesal_rewards_kind_check'
)
select 'functions ' || count(*) || ' ' || md5(string_agg(name || h, ',' order by name)) from fns
union all select 'function grants ' || count(*) || ' ' || md5(string_agg(name || acl, ',' order by name)) from fns
union all select 'table grants ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from tacl
union all select 'column grants ' || count(*) || ' ' || coalesce(md5(string_agg(name, ',' order by name)), '-') from cacl
union all select 'constraints ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cons
union all select 'triggers ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from trg
union all select 'columns ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cols
union all select 'settings ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from sett
-- the old get_my_interest_refunds body, wherever it lives now (moved, never copied)
union all select 'interest refunds body ' || md5(p.prosrc) || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || coalesce(p.proconfig::text, '')
  from pg_proc p
  where (p.pronamespace = 'app_private'::regnamespace and p.proname = 'interest_refunds_base')
     or (p.pronamespace = 'public'::regnamespace and p.proname = 'get_my_interest_refunds' and to_regprocedure('app_private.interest_refunds_base()') is null);
