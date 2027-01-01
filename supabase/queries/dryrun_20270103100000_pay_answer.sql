-- DRY RUN of 20270103100000_pay_answer. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is rolled back
-- and the answer comes back in the error text. Only counts.
--
-- 150 people who sent a pre-screening in the last 45 days: their whole list before the change, after it with the switch off, and after it with the switch on.
-- MUST be 0: "off_changed", "on_changed" (nobody waits for anything yet, so switching on asks nobody from before). Then one of them without the row is made
-- to wait, in here only. MUST be true: "row_named" (the row, with the account's name), "others_same", "off_again" (the switch off takes it away), "closed".
do $dry$
declare
  v_ids uuid[]; v_id uuid; v_before jsonb; v_rows jsonb; v_row jsonb; v_out jsonb := '{}'; n int := 0;
begin
  select array_agg(user_id) into v_ids from (select user_id from public.pre_screenings where sent_at > now() - interval '45 days' and user_id is not null group by 1 order by max(sent_at) desc limit 150) x;
  select jsonb_object_agg(i, app_private.papers_check(i, '')) into v_before from unnest(v_ids) i;
  execute $mig$-- The pay account, from the answer she already gives (2027-01-02, switch pay_answer_rule: off | on, off when missing or odd).
--
-- In 45 days a money history was the only proof of income for 9 people and showed under half the bottom of the band they picked. All 9 had been shown both
-- numbers in the interview, and their answer changed nothing: the low figure placed them. payAnswer.ts (server) now reads that answer when the end of the
-- income questions is worked out, and keeps what it waits for in pre_screenings.intake_result.pay_wait. This file is the database half:
--
--   name_pay_account(p_where, p_account)   she says which account, right after "It's in another account": public.pay_answer_accounts, her own, one row.
--                                          Nobody reads or writes the table but the server. Does nothing with the switch off.
--   pay_answer_card_on()                   does the page ask for the name? (signed in)
--   app_private.pay_answer_row(user, rows) the row "Where your pay arrives" for the ONE list, when pay_wait says so and the list has no such row yet:
--                                          the account by name when we know it, and its first day, 30 days before she sent the pre-screening.
--   app_private.papers_check               + that row (patched in place, one line before its end). With the switch off the function returns what it did.
--
-- "Cash" and a short history need nothing here: the payslips and the month of history are on the list already.
-- Back, in this order: delete from public.telegram_bot_settings where key = 'pay_answer_rule'; then
--   do $$ declare d text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure); begin execute replace(d,
--   E'  out := out || app_private.pay_answer_row(p_user, out, v_ok);\n', ''); end $$; drop function app_private.pay_answer_row(uuid, jsonb, text[]);
--   drop function public.name_pay_account(text, text); drop function public.pay_answer_card_on(); drop function app_private.pay_answer_on();
--   drop table public.pay_answer_accounts;
set lock_timeout = '3s';

create table if not exists public.pay_answer_accounts (
  user_id uuid primary key references public.users (id) on delete cascade,
  account text not null,
  at timestamptz not null default now()
);
alter table public.pay_answer_accounts enable row level security;
revoke all on public.pay_answer_accounts from public, anon, authenticated;
grant select on public.pay_answer_accounts to service_role;

create or replace function app_private.pay_answer_on()
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  return coalesce((select lower(btrim(s.value, ' "')) = 'on' from public.telegram_bot_settings s where s.key = 'pay_answer_rule'), false);
exception when others then
  return false;
end;
$$;
revoke all on function app_private.pay_answer_on() from public, anon, authenticated;

create or replace function public.pay_answer_card_on()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select auth.uid() is not null and app_private.pay_answer_on()
     and exists (select 1 from public.users u where u.id = auth.uid() and u.market is distinct from 'ID');
$$;
revoke all on function public.pay_answer_card_on() from public, anon;
grant execute on function public.pay_answer_card_on() to authenticated;

create or replace function public.name_pay_account(p_where text, p_account text default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_account text := nullif(btrim(regexp_replace(coalesce(p_account, ''), '\s+', ' ', 'g')), '');
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  -- The same shape as change_pay_account (20261217200000).
  if p_where is null or p_where not in ('gcash', 'maya', 'bank') then raise exception 'bad answer' using errcode = '22023'; end if;
  if p_where = 'bank' and (v_account is null or length(v_account) not between 2 and 40 or v_account !~ '[[:alpha:]]{2}') then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if not public.pay_answer_card_on() then return false; end if;
  insert into public.pay_answer_accounts as p (user_id, account, at)
  values (auth.uid(), case p_where when 'gcash' then 'GCash' when 'maya' then 'Maya' else v_account end, now())
  on conflict (user_id) do update set account = excluded.account, at = excluded.at;
  return true;
end;
$$;
revoke all on function public.name_pay_account(text, text) from public, anon;
grant execute on function public.name_pay_account(text, text) to authenticated;

create or replace function app_private.pay_answer_row(p_user uuid, p_rows jsonb, p_ok text[])
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_wait jsonb;
  v_sent date;
  v_from date;
  v_account text;
  v_key text;
begin
  if not app_private.pay_answer_on() then return '[]'::jsonb; end if;
  -- Never a second row for it: what the payslip and "How do you get paid?" already ask stays as it is.
  if exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'id' = 'papers_pay_lands') then return '[]'::jsonb; end if;
  -- The newest pre-screening only. Turned down, or older than the papers we count: nothing.
  select x.w, x.sent into v_wait, v_sent
    from (select p.intake_result -> 'pay_wait' as w, (coalesce(p.sent_at, p.created_at) at time zone 'Asia/Manila')::date as sent, p.team_decision::text as decided
            from public.pre_screenings p where p.user_id = p_user order by p.created_at desc limit 1) x
   where x.sent > v_today - 90 and coalesce(x.decided, '') <> 'not_fit';
  if v_wait ->> 'wait' is distinct from 'papers_pay_lands' then return '[]'::jsonb; end if;
  -- The pay was found since, or the account they named later on the form has been looked at: settled there.
  if exists (select 1 from public.pay_landings l where l.user_id = p_user and l.status = 'landed')
     or exists (select 1 from public.pay_route_checks c where c.user_id = p_user and c.status in ('matched', 'mismatch', 'not_found')) then
    return '[]'::jsonb;
  end if;
  v_from := case when v_sent - 29 < v_today - 60 then v_today - 29 else v_sent - 29 end;
  v_account := coalesce(nullif(btrim(app_private.pay_route_account(p_user)), ''), (select a.account from public.pay_answer_accounts a where a.user_id = p_user));
  v_key := nullif(lower(regexp_replace(coalesce(v_account, ''), '[^a-zA-Z0-9]', '', 'g')), '');
  return jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
    'hint', case when v_account is not null then 'The history of your ' || v_account || ', from ' || to_char(v_from, 'FMDD Mon') || ' to today'
                 else 'The history of the account your pay goes into, from ' || to_char(v_from, 'FMDD Mon') || ' to today. Paid in cash? Tap “I don’t have this” and tell us' end,
    'from', v_from, 'account', v_account,
    -- In: reviewed fine on a link, or a history from that day on came after the first one and is the account they named, or plainly another one.
    'done', 'papers_pay_lands' = any(coalesce(p_ok, '{}'))
      or exists (select 1 from app_private.history_files(p_user) f
                  where f.sent >= v_sent and app_private.pay_history_covers(f.day_from, f.day_to, v_from, f.sent)
                    and (position(v_key in lower(regexp_replace(coalesce(f.account, f.kind), '[^a-zA-Z0-9]', '', 'g'))) > 0
                         -- the reader could not make out the bank's name, or they named none: another kind of account than the first
                         or (f.kind <> v_wait ->> 'kind' and (v_key is null or (v_key not in ('gcash', 'maya')) = (f.kind = 'bank_statement'))))))));
exception when others then
  raise warning 'pay_answer_row(%): %', p_user, sqlstate;
  return '[]'::jsonb;
end;
$$;
revoke all on function app_private.pay_answer_row(uuid, jsonb, text[]) from public, anon, authenticated;

-- The one place the list is made. In place, so nothing newer in the function is lost.
do $do$
declare
  v_def text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure);
  v_at constant text := E'  return out;\nend;';
begin
  if position('pay_answer_row' in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_at, ''))) / length(v_at) <> 1 then
    raise exception 'papers_check: its end is not there exactly once';
  end if;
  execute replace(v_def, v_at, E'  out := out || app_private.pay_answer_row(p_user, out, v_ok);\n' || v_at);
end;
$do$;
$mig$;
  delete from public.telegram_bot_settings where key = 'pay_answer_rule';
  v_out := jsonb_build_object('people', cardinality(v_ids), 'off_changed', (select count(*) from unnest(v_ids) i where app_private.papers_check(i, '') is distinct from v_before -> i::text));
  insert into public.telegram_bot_settings (key, value) values ('pay_answer_rule', 'on');
  v_out := v_out || jsonb_build_object('on_changed', (select count(*) from unnest(v_ids) i where app_private.papers_check(i, '') is distinct from v_before -> i::text));
  select i into v_id from unnest(v_ids) i join public.users u on u.id = i and u.market is distinct from 'ID' and u.pay_route is null
   where not exists (select 1 from jsonb_array_elements(v_before -> i::text) r where r ->> 'id' = 'papers_pay_lands')
     and not exists (select 1 from public.pay_landings l where l.user_id = i and l.status = 'landed') limit 1;
  update public.pre_screenings p set intake_result = coalesce(p.intake_result, '{}'::jsonb) || '{"pay_wait": {"wait": "papers_pay_lands", "kind": "gcash_history", "line": "x"}}', team_decision = null
   where p.id = (select q.id from public.pre_screenings q where q.user_id = v_id order by q.created_at desc limit 1);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', 'authenticated')::text, true);
  perform public.name_pay_account('bank', 'Made Up Bank');
  v_rows := app_private.papers_check(v_id, '');
  select r into v_row from jsonb_array_elements(v_rows) r where r ->> 'id' = 'papers_pay_lands';
  v_out := v_out || jsonb_build_object('row_named', coalesce(v_row ->> 'hint' like 'The history of your Made Up Bank, from % to today', false),
    'others_same', (select jsonb_agg(r order by o) from jsonb_array_elements(v_rows) with ordinality t(r, o) where r ->> 'id' <> 'papers_pay_lands') = v_before -> v_id::text,
    'on_the_one_list', exists (select 1 from jsonb_array_elements(app_private.still_needed(v_id) -> 'papers') r where r ->> 'id' = 'papers_pay_lands'));
  update public.telegram_bot_settings set value = 'off' where key = 'pay_answer_rule';
  v_out := v_out || jsonb_build_object('off_again', app_private.papers_check(v_id, '') = v_before -> v_id::text,
    'closed', not has_table_privilege('authenticated', 'public.pay_answer_accounts', 'select') and not has_function_privilege('anon', 'public.name_pay_account(text, text)', 'execute'));
  raise exception 'DRYRUN %', v_out;
end
$dry$;
