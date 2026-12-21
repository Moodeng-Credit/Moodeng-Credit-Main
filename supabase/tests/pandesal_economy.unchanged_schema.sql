-- Everything that existed before the Pandesal economy: every function body and who may run it (its ACL), every
-- trigger, every column, every grant on a table or view (its ACL, and every column ACL), every setting row.
-- (The Pandesal economy's own objects are left out by name.)
with fns as (
  select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, md5(pg_get_functiondef(p.oid)) as h,
         coalesce(p.proacl::text, '(default)') as acl
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname !~ '^(pe_|pandesal_(?!total|for_luck|luck_bonus)|bakery_|game_(start|finish|board|cfg|my_median|rivals_at|rival_paces|net_today|plays_left|faster_than|abandon|return|sweep)|games_(cfg|view_at)|tansan_event|screen_event|voucher_(rewards_view|mode_for|cutover|spins_before|claims_pandesal_gate|reward_is_pandesal|eligible|milestone_reached)|vouchers_left|my_pandesal|claim_pandesal|admin_voucher_rewards_cutover|my_caps|peel_cap|caps_|hub_|feed_|jar_|repay_jar_|lesson_|play_days_week|engagement_signals|admin_pandesal)'
),
trg as (
  select c.relname || ':' || t.tgname || ':' || md5(pg_get_triggerdef(t.oid)) as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and t.tgname not in ('zz_pandesal_voucher_gate', 'zz_pandesal_spin_gate')
),
cols as (
  select table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || coalesce(column_default, '') || ':' || is_nullable as name
  from information_schema.columns
  where table_schema in ('public', 'app_private', 'private')
    and table_name not in ('pandesal_wallets', 'pandesal_ledger', 'pandesal_rewards', 'voucher_cutovers', 'voucher_grandfathered', 'bakery_trades', 'game_plays',
      'moodeng_feeds', 'repay_jars', 'repay_jar_ticks', 'lesson_attempts', 'bottle_caps', 'feed_reminders', 'tansan_events', 'user_engagement', 'loan_engagement', 'pandesal_spin_tickets')
),
sett as (
  select key || '=' || value as name from public.telegram_bot_settings
  where key not in ('pandesal_spend', 'pandesal_spend_test_user_ids', 'voucher_rewards', 'voucher_rewards_test_user_ids', 'bakery', 'bakery_test_user_ids', 'caps',
    'caps_test_user_ids', 'games', 'games_test_user_ids', 'hub', 'hub_test_user_ids', 'feed_reminder', 'feed_reminder_test_user_ids', 'pandesal_economy',
    'voucher_rewards_cutover_at', 'caps_since')
),
tacl as (
  select n.nspname || '.' || c.relname || ':' || coalesce(c.relacl::text, '(default)') || ':' || c.relrowsecurity::text as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and c.relkind in ('r', 'v', 'm', 'p', 'S')
    and c.relname not in ('pandesal_wallets', 'pandesal_ledger', 'pandesal_rewards', 'voucher_cutovers', 'voucher_grandfathered', 'bakery_trades', 'game_plays',
      'moodeng_feeds', 'repay_jars', 'repay_jar_ticks', 'lesson_attempts', 'bottle_caps', 'feed_reminders', 'tansan_events', 'user_engagement', 'loan_engagement',
      'pandesal_spin_tickets', 'pandesal_ledger_id_seq', 'tansan_events_id_seq')
),
cacl as (
  select n.nspname || '.' || c.relname || '.' || a.attname || ':' || a.attacl::text as name
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private', 'private') and a.attacl is not null and not a.attisdropped
)
select 'functions ' || count(*) || ' ' || md5(string_agg(name || h, ',' order by name)) from fns
union all select 'function grants ' || count(*) || ' ' || md5(string_agg(name || acl, ',' order by name)) from fns
union all select 'table grants ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from tacl
union all select 'column grants ' || count(*) || ' ' || coalesce(md5(string_agg(name, ',' order by name)), '-') from cacl
union all select 'the voucher rule''s body ' || md5(p.prosrc) || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || p.proconfig::text from pg_proc p
  where p.pronamespace = 'app_private'::regnamespace and p.proname = case when to_regprocedure('app_private.voucher_milestone_reached(uuid, text)') is null then 'voucher_eligible' else 'voucher_milestone_reached' end
union all select 'triggers ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from trg
union all select 'columns ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from cols
union all select 'settings ' || count(*) || ' ' || md5(string_agg(name, ',' order by name)) from sett;
