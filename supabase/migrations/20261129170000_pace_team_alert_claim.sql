-- Pace engine: claim the "first time at level 2" team alerts before posting them (2026-11-29).
--
-- APPLY ORDER: after 20261129160000_pace_quiz_questions.sql (it adds pace_state.told_at). Safe to run more
-- than once. One new nullable column, one function; no existing row changes.
--
-- The team alert (_shared/paceTeamAlert.ts) reads the borrowers with first_level2_at set and told_at empty,
-- posts one Telegram line each and then stamps told_at. Two runs that overlap would both read the same
-- rows and post twice. public.pace_claim_level2_alerts() hands each row to ONE caller: it marks the rows it
-- returns (told_claimed_at = now) in the same statement, and a row already claimed is not handed out again
-- for 10 minutes. The caller posts, then stamps told_at as it does today. A caller that crashed after
-- claiming simply lets the claim run out: the row is handed out again 10 minutes later.
--
--   select public.pace_claim_level2_alerts();        -- service role only
--   -> [{"user_id": "…", "first_level2_at": "2026-12-20T04:00:00+00:00"}, …]   ([] when there is nothing)
--   p_limit (default 50): at most that many rows per call, oldest first.
--
-- ROLLBACK: drop function public.pace_claim_level2_alerts(integer); the column can stay.

alter table public.pace_state add column if not exists told_claimed_at timestamptz;
comment on column public.pace_state.told_claimed_at is
  'When a run of the level-2 team alert last claimed this row (public.pace_claim_level2_alerts). A claim lasts 10 minutes; told_at is what says the alert was really sent.';

create or replace function public.pace_claim_level2_alerts(p_limit integer default 50)
returns jsonb
language sql
volatile
security definer
set search_path to ''
as $function$
  with picked as (
    select s.user_id
    from public.pace_state s
    where s.first_level2_at is not null and s.told_at is null
      and (s.told_claimed_at is null or s.told_claimed_at < now() - interval '10 minutes')
    order by s.first_level2_at, s.user_id
    limit greatest(coalesce(p_limit, 50), 1)
    for update skip locked
  ),
  claimed as (
    update public.pace_state s
    set told_claimed_at = now()
    from picked
    where s.user_id = picked.user_id
    returning s.user_id, s.first_level2_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'first_level2_at', c.first_level2_at)
                            order by c.first_level2_at, c.user_id), '[]'::jsonb)
  from claimed c;
$function$;

revoke all on function public.pace_claim_level2_alerts(integer) from public, anon, authenticated;
grant execute on function public.pace_claim_level2_alerts(integer) to service_role;

notify pgrst, 'reload schema';

-- ── no flood when the switch goes on (review 5, S-B) ────────────────────────────────────────────────────
-- The first alert run after the engine is switched on (off -> test / all) posts ONE summary line for
-- everyone already at level 2 ("N borrowers are on small steps") and stamps them all; later runs post one
-- line each. pace_settings.level2_summary_done_at says the summary of the current switch-on was sent; a
-- trigger empties it whenever the mode leaves 'off'.
--   select public.pace_alert_summary_due();                    -> true | false     (service role)
--   select public.pace_alert_summary_done(array[...]::uuid[]); -> how many were stamped told (service role)
alter table public.pace_settings add column if not exists level2_summary_done_at timestamptz;

create or replace function app_private.pace_settings_switch_on()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  -- (compared as the engine reads the switch: anything but 'test' / 'all' is off; never raises on a null)
  if coalesce(old.mode in ('test', 'all'), false) is false and coalesce(new.mode in ('test', 'all'), false) then
    new.level2_summary_done_at := null;
  end if;
  return new;
end;
$function$;

revoke all on function app_private.pace_settings_switch_on() from public, anon, authenticated;
drop trigger if exists trg_pace_settings_switch_on on public.pace_settings;
create trigger trg_pace_settings_switch_on before update of mode on public.pace_settings
  for each row execute function app_private.pace_settings_switch_on();

create or replace function public.pace_alert_summary_due()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  -- (the switch as the engine reads it, app_private.pace_mode: a word that is not 'test' or 'all' is off)
  select app_private.pace_mode() <> 'off'
    and coalesce((select s.level2_summary_done_at is null from public.pace_settings s limit 1), false);
$function$;

-- After the summary line went out: the claimed borrowers are told, and the summary of this switch-on is done.
-- Call it with an empty array when there was nobody to summarise (so later ones are posted one by one).
create or replace function public.pace_alert_summary_done(p_users uuid[])
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n integer;
begin
  update public.pace_state set told_at = now()
  where user_id = any(coalesce(p_users, '{}'::uuid[])) and told_at is null and first_level2_at is not null;
  get diagnostics v_n = row_count;
  update public.pace_settings set level2_summary_done_at = now() where level2_summary_done_at is null;
  return v_n;
end;
$function$;

revoke all on function public.pace_alert_summary_due() from public, anon, authenticated;
revoke all on function public.pace_alert_summary_done(uuid[]) from public, anon, authenticated;
grant execute on function public.pace_alert_summary_due() to service_role;
grant execute on function public.pace_alert_summary_done(uuid[]) to service_role;

notify pgrst, 'reload schema';
