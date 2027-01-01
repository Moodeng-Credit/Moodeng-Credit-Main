-- DRY RUN of 20270103050000_which_pay_is_right. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is
-- rolled back and the answer comes back in the error text. Only counts, never a name or an amount.
--
-- It runs the whole migration and then, as real people who answered both pay cards, asks the new function for each pick. "people" = how many answered
-- both, "apart" = how many of them the form would have asked. MUST hold: "each_ok" + "above_gross" = "apart" (the higher number corrected, or kept apart
-- because it is over the pay before deductions), "month_changed" = 0, "others_changed" = 0 (no other answer of theirs moved), "state_has_pick" = "apart",
-- "dossier_has_pick" = true, "anon" and "stale" = refused.
do $dry$
declare
  r record; v_each int; v_month int; v jsonb; v_before jsonb; v_after jsonb; n int := 0; a int := 0; ok int := 0; over_gross int := 0; mc int := 0; oc int := 0; st int := 0;
  v_anon text := 'NOT refused'; v_stale text; v_dos boolean;
begin
  execute $mig$-- Which pay is right? (2027-01-02). On the loan form she says what she receives in a month ("Your pay") and then how much each time and how often
-- ("How do you get paid?"). For 12 of 35 people the second came out more than 10 % away from the first. The form now asks her which one is right, and
-- her pick corrects the other one.
--
-- pay_picks               both numbers as she gave them, which one she picked and whether the other was corrected. For the team. Nobody reads the table
--                         directly: only the two functions below write it, and admin_user_dossier shows the newest.
-- save_pay_pick(p_pick)   {when, each, said, picked: 'each' | 'month', currency?} -> {ok, corrected}. `each` and `said` in the currency on her screen.
--                         picked 'each'  = what she receives in a month (users.pay_answers.net) becomes each x how often. NOT when that is more than the
--                                          pay before deductions she typed: then her pick is kept for the team and no number changes.
--                         picked 'month' = nothing changes here: the form sends the corrected amount with save_pay_route.
-- pay_route_state()       + 'pick': her newest pick, so the same two numbers are never asked about twice.
-- admin_user_dossier      + 'pay_pick'.
--
-- Nothing here approves, rejects or changes a limit. Safe to run twice. An app from before this sends and reads nothing new.
-- Rollback: take the 'pick' and 'pay_pick' keys out of the two functions (the same replace() the other way round), then
--   drop function public.save_pay_pick(jsonb); drop table public.pay_picks;
set lock_timeout = '5s';

create table if not exists public.pay_picks (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  at timestamptz not null default now(),
  pay_when text not null check (pay_when in ('once', 'twice', 'weekly', 'changes')),
  each_php integer not null check (each_php > 0),
  month_php integer not null check (month_php > 0),
  said_php integer not null check (said_php > 0),
  gross_php integer not null check (gross_php > 0),
  picked text not null check (picked in ('each', 'month')),
  corrected boolean not null,
  currency text,
  each_typed integer,
  said_typed integer
);
create index if not exists pay_picks_user_at on public.pay_picks (user_id, at desc);
alter table public.pay_picks enable row level security;
revoke all on table public.pay_picks from public, anon, authenticated;
comment on table public.pay_picks is
  'Her two numbers for a month of pay when they were more than 10 percent apart, and which one she says is right. Team only.';

create or replace function public.save_pay_pick(p_pick jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_when text := p_pick ->> 'when';
  v_picked text := p_pick ->> 'picked';
  v_currency text := nullif(upper(btrim(p_pick ->> 'currency')), 'PHP');
  v_answers jsonb;
  v_each int;
  v_said int;
  v_month int;
  v_each_php int;
  v_month_php int;
  v_said_php int;
  v_gross int;
  v_corrected boolean;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_pick is null or jsonb_typeof(p_pick) <> 'object' or length(p_pick::text) > 400
     or v_when is null or v_when not in ('once', 'twice', 'weekly', 'changes')
     or v_picked is null or v_picked not in ('each', 'month')
     or coalesce(p_pick ->> 'each', '') !~ '^[1-9][0-9]{0,6}$' or coalesce(p_pick ->> 'said', '') !~ '^[1-9][0-9]{0,6}$' then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  v_each := (p_pick ->> 'each')::int;
  v_said := (p_pick ->> 'said')::int;
  -- The same sum as payRouteMonth in the app.
  v_month := round(case v_when when 'twice' then v_each * 2 when 'weekly' then v_each * 52 / 12.0 else v_each end);

  select u.pay_answers into v_answers from public.users u where u.id = v_uid for update;
  if v_answers is null or jsonb_typeof(v_answers -> 'net') is distinct from 'number' or jsonb_typeof(v_answers -> 'gross') is distinct from 'number' then
    return jsonb_build_object('ok', false);
  end if;
  v_said_php := (v_answers ->> 'net')::int;
  v_gross := (v_answers ->> 'gross')::int;
  if v_currency is null then
    v_each_php := v_each;
    v_month_php := v_month;
    -- The number she was shown is not the one on file any more (another phone): nothing to correct. Abroad she can choose pesos here
    -- after typing another currency there; `net` is in pesos in both cases.
    if v_said <> v_said_php then return jsonb_build_object('ok', false); end if;
  else
    if nullif(v_answers ->> 'currency', 'PHP') is distinct from v_currency
       or (v_answers #>> '{typed,net}') is distinct from v_said::text then
      return jsonb_build_object('ok', false);
    end if;
    v_each_php := app_private.typed_php(v_each, v_currency);
    v_month_php := app_private.typed_php(v_month, v_currency);
  end if;
  if v_each_php is null or v_month_php is null or v_each_php < 1 or v_month_php < 1 or v_month_php > 2000000 then
    raise exception 'bad answer' using errcode = '22023';
  end if;

  v_corrected := v_picked = 'each' and v_month_php <= v_gross;
  if v_corrected then
    update public.users u
       set pay_answers = case
             when nullif(u.pay_answers ->> 'currency', 'PHP') is null then u.pay_answers || jsonb_build_object('net', v_month_php)
             -- Typed in another currency there and in pesos here: what she typed there stays as it was.
             when v_currency is null then u.pay_answers || jsonb_build_object('net', v_month_php)
             else jsonb_set(u.pay_answers || jsonb_build_object('net', v_month_php), '{typed,net}', to_jsonb(v_month))
           end
     where u.id = v_uid;
  end if;
  insert into public.pay_picks (user_id, pay_when, each_php, month_php, said_php, gross_php, picked, corrected, currency, each_typed, said_typed)
  values (v_uid, v_when, v_each_php, v_month_php, v_said_php, v_gross, v_picked, v_corrected, v_currency,
          case when v_currency is not null then v_each end, case when v_currency is not null then v_said end);
  return jsonb_build_object('ok', true, 'corrected', v_corrected);
end;
$$;
revoke all on function public.save_pay_pick(jsonb) from public, anon;
grant execute on function public.save_pay_pick(jsonb) to authenticated;

-- The two functions that read it, patched in place on what is live, so nothing newer in them is lost.
do $do$
declare
  v_def text;
begin
  select pg_get_functiondef('public.pay_route_state()'::regprocedure) into v_def;
  if position('pay_picks' in v_def) = 0 then
    if position('''days'', to_jsonb(u.payday_days),' in v_def) = 0 then raise exception 'pay_route_state: the days key is not where it was'; end if;
    execute replace(v_def, '''days'', to_jsonb(u.payday_days),',
      '''days'', to_jsonb(u.payday_days),
      -- Her newest answer to "Which is right?", in the currency she saw.
      ''pick'', (select jsonb_build_object(''when'', p.pay_when, ''each'', coalesce(p.each_typed, p.each_php), ''said'', coalesce(p.said_typed, p.said_php), ''picked'', p.picked, ''currency'', p.currency)
                 from public.pay_picks p where p.user_id = u.id order by p.at desc, p.id desc limit 1),');
  end if;

  if to_regproc('public.admin_user_dossier') is null then
    raise notice 'admin_user_dossier not found, the pick is not shown to the team';
    return;
  end if;
  select pg_get_functiondef('public.admin_user_dossier'::regproc) into v_def;
  if position('pay_picks' in v_def) > 0 then return; end if;
  if position('''pay_route_at'', u.pay_route_at,' in v_def) = 0 then raise exception 'admin_user_dossier: the pay_route_at key is not where it was'; end if;
  execute replace(v_def, '''pay_route_at'', u.pay_route_at,',
    '''pay_route_at'', u.pay_route_at, ''pay_pick'', (select to_jsonb(p) - ''id'' - ''user_id'' from public.pay_picks p where p.user_id = u.id order by p.at desc, p.id desc limit 1),');
end;
$do$;
$mig$;
  for r in
    select u.id, u.pay_answers pa, u.pay_route pr from public.users u
     where u.pay_answers is not null and u.pay_route is not null
       and nullif(u.pay_answers ->> 'currency', 'PHP') is null and nullif(u.pay_route ->> 'currency', 'PHP') is null
  loop
    n := n + 1;
    v_each := (r.pr ->> 'amount')::int;
    v_month := round(case r.pr ->> 'when' when 'twice' then v_each * 2 when 'weekly' then v_each * 52 / 12.0 else v_each end);
    continue when abs(v_month - (r.pa ->> 'net')::numeric) <= 0.1 * (r.pa ->> 'net')::numeric;
    a := a + 1;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    v_before := r.pa;
    v := public.save_pay_pick(jsonb_build_object('when', r.pr ->> 'when', 'each', v_each, 'said', r.pa -> 'net', 'picked', 'month'));
    select u.pay_answers into v_after from public.users u where u.id = r.id;
    if v_after is distinct from v_before or v ->> 'ok' <> 'true' then mc := mc + 1; end if;
    v := public.save_pay_pick(jsonb_build_object('when', r.pr ->> 'when', 'each', v_each, 'said', r.pa -> 'net', 'picked', 'each'));
    select u.pay_answers into v_after from public.users u where u.id = r.id;
    if (v ->> 'corrected')::boolean and (v_after ->> 'net')::int = v_month then ok := ok + 1;
    elsif not (v ->> 'corrected')::boolean and v_after = v_before and v_month > (r.pa ->> 'gross')::int then over_gross := over_gross + 1; end if;
    if v_after - 'net' is distinct from v_before - 'net' then oc := oc + 1; end if;
    if public.pay_route_state() -> 'pick' ->> 'picked' = 'each' then st := st + 1; end if;
  end loop;
  -- The number on her screen is an old one.
  if n > 0 then v_stale := public.save_pay_pick('{"when": "once", "each": 5, "said": 7, "picked": "each"}') ->> 'ok'; end if;
  perform set_config('request.jwt.claims', '', true);
  begin
    perform public.save_pay_pick('{"when": "once", "each": 5, "said": 7, "picked": "each"}');
  exception when insufficient_privilege then v_anon := 'refused';
  end;
  v_dos := position('pay_picks' in pg_get_functiondef('public.admin_user_dossier'::regproc)) > 0;
  raise exception 'DRY RUN, nothing kept: %', jsonb_build_object('people', n, 'apart', a, 'each_ok', ok, 'above_gross', over_gross, 'month_changed', mc,
    'others_changed', oc, 'state_has_pick', st, 'dossier_has_pick', v_dos, 'anon', v_anon, 'stale', case when v_stale = 'false' then 'refused' else 'NOT refused' end);
end;
$dry$;
