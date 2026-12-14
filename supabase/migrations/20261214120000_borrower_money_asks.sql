-- "Who is this?": one question per big recipient on a borrower's money history (Admin scorecard → "Where the money
-- goes"). A statement can say money went to a person or an account; only the borrower can say who that is.
--
-- public.borrower_money_asks   one row per person and recipient. The TEAM's scorecard writes the rows (the only
--                              place the recipients are worked out: src/app/admin/scorecard/moneyGoes.ts), when a
--                              card is opened or "Update numbers" runs. `topic` is 'recipient' today; it is a column
--                              so an unexplained payslip deduction can be asked the same way later.
-- public.money_goes_asks()     the signed-in borrower's open questions (three at most), only when the switch is on
--                              for them. Never a score, flag or verdict.
-- public.money_goes_answer()   sets an answer from a fixed list on a row that already exists, or puts it off for
--                              7 days ('not_now'). A borrower can never add a row or a key.
--
-- The answer is what they SAID. Team only; nothing (no number, limit, rule or decision) reads it.
--
-- Switch: telegram_bot_settings `money_goes_ask` = off | test | on (+ `money_goes_ask_test_user_ids`), OFF by
-- default. Off = both functions answer "off" and the dashboard shows nothing. Philippines only.
-- Safe to run twice. Tests: supabase/tests/borrower_money_asks.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('money_goes_ask', 'off'), ('money_goes_ask_test_user_ids', '')
on conflict (key) do nothing;

create table if not exists public.borrower_money_asks (
  user_id uuid not null references public.users(id) on delete cascade,
  key text not null check (length(key) between 1 and 120),
  topic text not null default 'recipient' check (topic in ('recipient', 'deduction')),
  kind text not null check (kind in ('person', 'account', 'deduction')),
  label text not null check (length(label) between 1 and 80),
  php numeric not null check (php >= 0),
  times integer not null default 1 check (times >= 1),
  paper text,
  answer text check (answer in ('own', 'family', 'partner', 'rent', 'loan', 'business', 'other')),
  answered_at timestamptz,
  not_now_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.borrower_money_asks enable row level security;
revoke all on public.borrower_money_asks from anon, authenticated;
grant select, insert, update, delete on public.borrower_money_asks to authenticated;

drop policy if exists borrower_money_asks_admin_all on public.borrower_money_asks;
create policy borrower_money_asks_admin_all on public.borrower_money_asks
  for all to authenticated
  using ((select app_private.is_moodeng_admin()))
  with check ((select app_private.is_moodeng_admin()));

comment on table public.borrower_money_asks is
  'Team only. One "who is this?" question per big recipient on a borrower''s money history, written by the admin scorecard; the answer is what the borrower said and nothing reads it for a decision.';

-- Is the question card on for this person?
create or replace function app_private.money_goes_ask_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null then
    return false;
  end if;
  if exists (select 1 from public.users u where u.id = p_user and upper(coalesce(u.market, '')) = 'ID') then
    return false;
  end if;
  v := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'money_goes_ask'), '')));
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s
                                             where s.key = 'money_goes_ask_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.money_goes_ask_on(uuid) from public, anon, authenticated;

create or replace function public.money_goes_asks()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not app_private.money_goes_ask_on(v_me) then
    return jsonb_build_object('on', false);
  end if;
  return jsonb_build_object(
    'on', true,
    'asks', coalesce((
      select jsonb_agg(jsonb_build_object('key', a.key, 'kind', a.kind, 'label', a.label, 'php', a.php, 'times', a.times)
                       order by a.php desc, a.key)
        from (select m.key, m.kind, m.label, m.php, m.times
                from public.borrower_money_asks m
               where m.user_id = v_me and m.topic = 'recipient' and m.answer is null
                 and (m.not_now_until is null or m.not_now_until <= now())
               order by m.php desc, m.key
               limit 3) a), '[]'::jsonb));
exception when others then
  return jsonb_build_object('on', false);
end;
$function$;

revoke all on function public.money_goes_asks() from public, anon;
grant execute on function public.money_goes_asks() to authenticated;

create or replace function public.money_goes_answer(p_key text, p_answer text)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
  v_n integer;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not app_private.money_goes_ask_on(v_me) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_key is null or p_answer is null
     or p_answer not in ('own', 'family', 'partner', 'rent', 'loan', 'business', 'other', 'not_now') then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  if p_answer = 'not_now' then
    update public.borrower_money_asks m
       set not_now_until = now() + interval '7 days', updated_at = now()
     where m.user_id = v_me and m.key = p_key and m.answer is null;
  else
    update public.borrower_money_asks m
       set answer = p_answer, answered_at = now(), not_now_until = null, updated_at = now()
     where m.user_id = v_me and m.key = p_key;
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_such_ask');
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.money_goes_answer(text, text) from public, anon;
grant execute on function public.money_goes_answer(text, text) to authenticated;
