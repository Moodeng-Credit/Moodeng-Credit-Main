-- "How do you get paid?" card (George 2026-12-16, "Yes, build it"): asked once over the loan request form. Where the
-- pay arrives, which day, how much, who sends it, then "show us": the history of THAT account with the last payday on
-- it. Code compares the history with what they said (supabase/functions/_shared/payRoute.ts) and the team sees both.
-- A mismatch is a line for the team only: nothing here approves, rejects, grades or changes a limit.
--
-- Pieces:
--   users.pay_route / pay_route_at          the answer as one jsonb and when it was given
--   keep_pay_route_server_only (trigger)    the app can't write the answer into users itself
--   pay_route_state() / save_pay_route()    show the card? / save my own answer (checked here: the phone is not trusted)
--   public.pay_route_checks                 what their own histories show against it (written by the service role only)
--   app_private.pay_route_from()            no history of that account yet: the payday to ask from
--   papers_check, paper_states, say_paid_in_cash   the "Where your pay arrives" paper is asked for that too
--   admin_user_dossier                      + pay_route, pay_route_at, pay_route_check
--
-- Switch (telegram_bot_settings key/value; missing or anything unexpected = off). Not inserted here.
--   pay_route_card   off | on    show the card, and ask for the history of that account

alter table public.users
  add column if not exists pay_route jsonb,
  add column if not exists pay_route_at timestamptz;

create table if not exists public.pay_route_checks (
  user_id uuid primary key references public.users(id) on delete cascade,
  status text not null check (status in ('matched', 'mismatch', 'not_found', 'no_history', 'cash')),
  payday date,
  ask_from date,
  seen_amount numeric,
  seen_currency text,
  seen_on date,
  seen_sender text,
  seen_in text,
  monthly numeric,
  day_ok boolean,
  amount_ok boolean,
  sender_ok boolean,
  detail text,
  route_at timestamptz,
  checked_at timestamptz not null default now()
);
comment on table public.pay_route_checks is 'What a borrower''s own histories show against their "How do you get paid?" answer. Team only. Written by payRoute.ts.';
alter table public.pay_route_checks enable row level security;
revoke all on public.pay_route_checks from public, anon, authenticated;
grant select, insert, update, delete on public.pay_route_checks to service_role;

create or replace function app_private.pay_route_card_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'pay_route_card'), 'off') = 'on';
$$;
revoke all on function app_private.pay_route_card_on() from public, anon, authenticated;

-- A name they typed that says nobody ("okay", "my company", "wala"). Twin of NOT_A_NAME in src/lib/payRoute.ts; both
-- are tested on supabase/functions/_shared/payRouteNames.json.
create or replace function app_private.pay_route_name_ok(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with n as (
    select btrim(regexp_replace(lower(coalesce(p_name, '')), '[^[:alnum:]]+', ' ', 'g')) as s
  )
  select length(s) <= 60 and length(replace(s, ' ', '')) >= 2
     and s ~ '[[:alpha:]]'
     and s !~ '^(.)\1+$'
     and not exists (
       -- Every word is one of these: there is no name in it.
       select 1 where not exists (
         select 1 from regexp_split_to_table(s, ' ') w
         where w <> all (array['ok','okay','okey','okie','k','yes','yep','yup','no','none','nope','na','n','a','ab','wala','oo','opo','po','sige','hindi','lang','naman','alam',
                               'me','my','mine','our','ours','self','myself','ako','ko','akin','amin','atin','namin','natin','sarili','the','ang','sa','ng','same','test','testing','asdf','abc','xxx','name',
                               'company','companies','kumpanya','employer','employers','employee','boss','amo','manager','owner','hr','work','job','trabaho','office','opisina','agency',
                               'salary','sahod','sweldo','payroll','pay','cash','bank','bangko','gcash','maya','paymaya','money','pera',
                               'family','pamilya','customer','customers','client','clients','other','others','iba','unknown','secret','private','idk','dont','don','t','know',
                               'mother','mom','mommy','mama','mum','nanay','inay','ina','father','dad','daddy','papa','tatay','itay','ama','parent','parents','magulang','brother','sister','bro','sis','kuya','ate','kapatid','husband','wife','asawa','hubby','misis','mister',
                               'partner','spouse','boyfriend','girlfriend','bf','gf','jowa','son','daughter','anak','child','children','aunt','auntie','tita','uncle','tito','cousin','pinsan','lola','lolo','grandmother','grandfather','grandma','grandpa','relative','relatives','kamag','friend','kaibigan','in','law'])))
  from n;
$$;
revoke all on function app_private.pay_route_name_ok(text) from public, anon, authenticated;

-- {show, net}: only with the switch on, in the Philippines, and no answer yet. net = what they said lands in a month
-- (the "Your pay" card), so someone paid once a month does not type it twice.
create or replace function public.pay_route_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'show', app_private.pay_route_card_on() and u.pay_route_at is null and u.market is distinct from 'ID',
      'net', case when jsonb_typeof(u.pay_answers -> 'net') = 'number' then (u.pay_answers ->> 'net')::numeric end,
      'days', to_jsonb(u.payday_days))
    from public.users u where u.id = auth.uid()), jsonb_build_object('show', false));
$$;

-- Save your own answer (signed in). The same shape as validPayRoute in src/lib/payRoute.ts:
--   where    gcash | maya | bank | cash
--   account  the bank or app by name when where = bank, else null
--   when     once | twice | weekly | changes
--   days     once = 1 day, twice = 2 days (1..31, 31 = the last day of the month), else []
--   amount   whole pesos 1..2,000,000: each time they are paid; for "changes", a normal month
--   who      employer | customers | family
--   from     the sender's name when who is employer or family, else null
-- It also keeps the payday the loan's due date follows (users.payday_days), and "paid in cash" as if they had tapped it
-- on the papers screen.
create or replace function public.save_pay_route(p_route jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_where text := p_route ->> 'where';
  v_when text := p_route ->> 'when';
  v_who text := p_route ->> 'who';
  v_account text := nullif(btrim(regexp_replace(coalesce(p_route ->> 'account', ''), '\s+', ' ', 'g')), '');
  v_from text := nullif(btrim(regexp_replace(coalesce(p_route ->> 'from', ''), '\s+', ' ', 'g')), '');
  v_days smallint[];
  v_amount numeric;
  v_want int;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  -- Switched off (or Indonesia): nothing is saved, the form goes on without the card.
  if not app_private.pay_route_card_on() or exists (select 1 from public.users u where u.id = v_uid and u.market = 'ID') then return false; end if;
  if p_route is null or jsonb_typeof(p_route) <> 'object' or length(p_route::text) > 2000
     or v_where is null or v_where not in ('gcash', 'maya', 'bank', 'cash')
     or v_when is null or v_when not in ('once', 'twice', 'weekly', 'changes')
     or v_who is null or v_who not in ('employer', 'customers', 'family')
     or jsonb_typeof(p_route -> 'amount') is distinct from 'number'
     or jsonb_typeof(p_route -> 'days') is distinct from 'array' then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  v_amount := (p_route ->> 'amount')::numeric;
  if v_amount <> trunc(v_amount) or v_amount < 1 or v_amount > 2000000 then raise exception 'bad answer' using errcode = '22023'; end if;
  if v_where = 'bank' then
    if v_account is null or length(v_account) not between 2 and 40 or v_account !~ '[[:alpha:]]{2}' then raise exception 'bad answer' using errcode = '22023'; end if;
  else
    v_account := null;
  end if;
  if v_who = 'customers' then
    v_from := null;
  elsif not app_private.pay_route_name_ok(v_from) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_route -> 'days') d where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^\d{1,2}$' or (d #>> '{}')::int not between 1 and 31) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct (d #>> '{}')::smallint order by (d #>> '{}')::smallint), '{}') into v_days from jsonb_array_elements(p_route -> 'days') d;
  v_want := case v_when when 'once' then 1 when 'twice' then 2 else 0 end;
  if cardinality(v_days) <> v_want or jsonb_array_length(p_route -> 'days') <> v_want then raise exception 'bad answer' using errcode = '22023'; end if;

  update public.users
     set pay_route = jsonb_build_object('where', v_where, 'account', v_account, 'when', v_when, 'days', to_jsonb(v_days),
                                        'amount', v_amount::int, 'who', v_who, 'from', v_from),
         pay_route_at = now(),
         payday_days = v_days,
         payday_days_at = now()
   where id = v_uid;
  if not found then return false; end if;
  if v_where = 'cash' then
    insert into public.paid_in_cash_says (user_id, said_at) values (v_uid, now())
    on conflict (user_id) do update set said_at = excluded.said_at;
  else
    -- "I'm paid in cash", said on the papers screen before, is no longer what they say.
    delete from public.paid_in_cash_says where user_id = v_uid;
  end if;
  return true;
end;
$$;

revoke all on function public.pay_route_state() from public, anon;
revoke all on function public.save_pay_route(jsonb) from public, anon;
grant execute on function public.pay_route_state() to authenticated;
grant execute on function public.save_pay_route(jsonb) to authenticated;

-- The answer goes in through save_pay_route only: it is checked there, and it ends up in the team's messages.
create or replace function app_private.keep_pay_route_server_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.pay_route := null;
      new.pay_route_at := null;
    else
      new.pay_route := old.pay_route;
      new.pay_route_at := old.pay_route_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_pay_route_server_only() from public, anon, authenticated;
drop trigger if exists trg_keep_pay_route_server_only on public.users;
create trigger trg_keep_pay_route_server_only
  before insert or update of pay_route, pay_route_at on public.users
  for each row execute function app_private.keep_pay_route_server_only();

-- The account as they named it, for the words on the papers screen: "GCash", "Maya", "BPI". Null for cash.
create or replace function app_private.pay_route_account(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case u.pay_route ->> 'where' when 'gcash' then 'GCash' when 'maya' then 'Maya' when 'bank' then u.pay_route ->> 'account' end
  from public.users u where u.id = p_user;
$$;
revoke all on function app_private.pay_route_account(uuid) from public, anon, authenticated;

-- They said where their pay arrives and no history of that account shows a payday: the payday to ask from, else null.
-- Only for the answer that was checked (a newer answer waits for its own check). Read-only; never throws.
create or replace function app_private.pay_route_from(p_user uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not app_private.pay_route_card_on() then return null; end if;
  select c.ask_from into v_day
  from public.pay_route_checks c join public.users u on u.id = c.user_id
  where c.user_id = p_user and c.status = 'no_history' and c.route_at is not distinct from u.pay_route_at
    and u.market is distinct from 'ID' and coalesce(u.pay_route ->> 'where', 'cash') <> 'cash';
  if v_day is null or v_day > v_today - 3 or v_day < v_today - 60 then return null; end if;
  return v_day;
exception when others then
  raise warning 'pay_route_from(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.pay_route_from(uuid) from public, anon, authenticated;

-- The papers rule, patched in place so nothing newer in those functions is overwritten. A piece that is not found stops
-- the whole migration: half of it would ask for a paper the screen cannot explain.
do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- the row is asked for when the payslip rule asks (as before), or when no history shows the account they named
      (1, 'app_private.papers_check(uuid, text)',
       E'  elsif v_landing = ''unclear'' then\n',
       E'  elsif v_landing is distinct from ''landed'' then\n'),
      (2, 'app_private.papers_check(uuid, text)',
       E'    v_from := app_private.pay_lands_from(p_user);\n    if v_from is not null then\n',
       E'    v_from := app_private.pay_lands_from(p_user);\n'
       || E'    if v_from is null and app_private.pay_route_from(p_user) is not null then\n'
       || E'      v_from := app_private.pay_route_from(p_user);\n'
       || E'      out := out || jsonb_build_array(jsonb_build_object(''id'', ''papers_pay_lands'', ''label'', ''Where your pay arrives'',\n'
       || E'        ''hint'', ''The history of your '' || app_private.pay_route_account(p_user) || '', from '' || to_char(v_from, ''FMDD Mon'') || '' to today'',\n'
       || E'        ''from'', v_from, ''account'', app_private.pay_route_account(p_user), ''done'', ''papers_pay_lands'' = any(v_ok)));\n'
       || E'    elsif v_from is not null then\n'),
      (3, 'app_private.paper_states(uuid, text)',
       E'      ''hint'', case when x->>''id'' = ''papers_pay_lands'' and x->>''from'' is not null\n',
       E'      ''hint'', case when x->>''id'' = ''papers_pay_lands'' and x->>''account'' is not null then x->>''hint''\n'
       || E'                   when x->>''id'' = ''papers_pay_lands'' and x->>''from'' is not null\n'),
      (4, 'public.say_paid_in_cash()',
       E'     and app_private.pay_lands_from(v_uid) is null then\n',
       E'     and app_private.pay_lands_from(v_uid) is null and app_private.pay_route_from(v_uid) is null then\n')
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, r.old, '')) <> length(r.old) then
      raise exception 'pay_route_card: piece % of % not found once', r.n, r.fn;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;

-- Admin user page and scorecard (as the pay answers were added in 20261214190000).
do $do$
declare
  v_def text;
begin
  if to_regproc('public.admin_user_dossier') is null then
    raise notice 'admin_user_dossier not found, pay route not added';
    return;
  end if;
  select pg_get_functiondef('public.admin_user_dossier'::regproc) into v_def;
  if position('''pay_route''' in v_def) > 0 then return; end if;
  if position('''pay_answers_at'', u.pay_answers_at' in v_def) = 0 then
    raise exception 'pay_route_card: admin_user_dossier has no pay_answers_at key';
  end if;
  execute replace(v_def, '''pay_answers_at'', u.pay_answers_at',
    '''pay_answers_at'', u.pay_answers_at, ''pay_route'', u.pay_route, ''pay_route_at'', u.pay_route_at, ''pay_route_check'', (select to_jsonb(c) - ''user_id'' from public.pay_route_checks c where c.user_id = u.id)');
end;
$do$;
