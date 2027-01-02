-- After each Claude batch: the one to three things that are missing become a message with a link, instead of a note a person has to act on.
-- TEST MODE: this writes down what WOULD be sent (app_private.claude_asks) and sends nothing. There is no send step here.
-- Switch: telegram_bot_settings.claude_asks = 'test' | 'off'.
-- The batch puts them in claude_reads.read -> 'asks': [{kind: 'proof' | 'question', label, hint, paper}].
-- New applicants only: borrowers are asked by the loan form, and an unfinished sign-up by the sign-up itself.

create table if not exists app_private.claude_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  read_id uuid not null unique,
  made_at timestamptz not null default now(),
  items jsonb not null,
  dropped jsonb not null default '[]'::jsonb,
  message text,
  send_from timestamptz,
  hold text
);
comment on table app_private.claude_asks is 'What the app would ask after a Claude read. hold = why a person would NOT be asked; null = it would go out from send_from on.';
create index if not exists claude_asks_user on app_private.claude_asks (user_id, made_at desc);
alter table app_private.claude_asks enable row level security;
revoke all on app_private.claude_asks from public, anon, authenticated;

-- Which of them may go to a person. Pure: {items, dropped}. Three at most.
create or replace function app_private.claude_ask_items(p_asks jsonb, p_names jsonb default '[]'::jsonb) returns jsonb
language plpgsql immutable set search_path to '' as $function$
declare
  a jsonb;
  v_words text;
  v_why text;
  v_items jsonb := '[]'::jsonb;
  v_dropped jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_asks) is distinct from 'array' then return jsonb_build_object('items', v_items, 'dropped', v_dropped); end if;
  for a in select x from jsonb_array_elements(p_asks) x loop
    v_words := lower(coalesce(a ->> 'label', '') || ' ' || coalesce(a ->> 'hint', ''));
    v_why := case
      when jsonb_typeof(a) is distinct from 'object' or coalesce(a ->> 'kind', '') not in ('proof', 'question')
        or length(btrim(coalesce(a ->> 'label', ''))) not between 5 and 140 then 'not clear'
      -- Nobody hears that we look for betting, and Web Pay has its own question (web_pay_ask).
      when v_words ~ '\y(bet|bets|betting|bettor|casinos?|gambl\w*|bingo|sugal|e-?sabong|slots?|lotto|web ?pay)\y'
        or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(p_names) = 'array' then p_names else '[]'::jsonb end) n
                    where length(btrim(n)) > 2 and position(lower(btrim(n)) in v_words) > 0) then 'speaks of betting'
      when v_words ~ '\y(password|passcode|m?pin|otp|cvv)\y' then 'asks for a secret'
      when v_words ~ '\y(fake|edited|photoshop\w*|ai|lie|lying|lied|suspicious|score)\y' then 'speaks of our checks'
      when a ->> 'kind' = 'proof' and v_words ~ '\ylast (\w+ )?(day|days|month|months|week|weeks)\y' then 'no exact dates'
      when jsonb_array_length(v_items) >= 3 then 'more than three'
    end;
    if v_why is not null then
      v_dropped := v_dropped || jsonb_build_array(jsonb_build_object('label', left(a ->> 'label', 200), 'why', v_why));
    else
      v_items := v_items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id', case when a ->> 'paper' in ('papers_payslips', 'papers_bill', 'papers_history', 'papers_pay_lands') then a ->> 'paper'
                   else 'ca_' || (jsonb_array_length(v_items) + 1) end,
        'kind', a ->> 'kind', 'label', btrim(a ->> 'label'), 'hint', nullif(left(btrim(coalesce(a ->> 'hint', '')), 200), ''))));
    end if;
  end loop;
  return jsonb_build_object('items', v_items, 'dropped', v_dropped);
end;
$function$;

-- The message. It can show on a locked phone, so a question is only counted, never quoted. Pure.
create or replace function app_private.claude_ask_message(p_first text, p_items jsonb, p_link text) returns text
language sql immutable set search_path to '' as $function$
  with i as (
    select coalesce(string_agg(x ->> 'label', '; ' order by n) filter (where x ->> 'kind' = 'proof'), '') as papers,
           count(*) filter (where x ->> 'kind' = 'proof') as p, count(*) filter (where x ->> 'kind' = 'question') as q
      from jsonb_array_elements(p_items) with ordinality t(x, n))
  select case when p + q = 0 then null else
    'Hi' || coalesce(' ' || nullif(btrim(p_first), ''), '') || '! Our team read your papers. '
    || case when p > 0 then case when p = 1 then 'One thing is still missing: ' else p || ' things are still missing: ' end || papers || '. ' else '' end
    || case when q > 0 then case when p > 0 then 'We also have ' else 'We have ' end || case when q = 1 then 'one short question' else q || ' short questions' end || '. ' else '' end
    || 'It is all on this page: ' || p_link || ' Everything else you sent is saved. If the page does not work, send a screenshot here.' end
  from i;
$function$;

create or replace function app_private.claude_asks_sweep() returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  r record;
  v jsonb;
  v_need jsonb;
  v_items jsonb;
  v_dropped jsonb;
  v_hold text;
  v_new timestamptz;
  v_ph timestamp := now() at time zone 'Asia/Manila';
  v_from timestamptz;
  n_ask int := 0;
  n_hold int := 0;
begin
  if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'claude_asks'), 'off') <> 'test' then
    return jsonb_build_object('off', true);
  end if;
  -- 8 in the morning to 8 in the evening in the Philippines.
  v_from := case when extract(hour from v_ph) < 8 then (v_ph::date + time '08:00') at time zone 'Asia/Manila'
                 when extract(hour from v_ph) >= 20 then (v_ph::date + 1 + time '08:00') at time zone 'Asia/Manila' else now() end;
  for r in
    select * from (
      select distinct on (c.user_id) c.id, c.user_id, c.read, c.outcome, c.created_at, u.loan_access_status::text as access,
             p.status as signup, p.sent_at, p.team_decision, p.name
        from public.claude_reads c
        join public.users u on u.id = c.user_id
        left join lateral (select s.status, s.sent_at, s.team_decision, s.name from public.pre_screenings s
                            where s.user_id = c.user_id order by (s.status <> 'open') desc, s.created_at desc limit 1) p on true
       where c.created_at > now() - interval '24 hours' and u.blocked_for_good_at is null
       order by c.user_id, c.created_at desc) x
     where x.outcome = 'ask' and jsonb_typeof(x.read -> 'asks') = 'array' and jsonb_array_length(x.read -> 'asks') > 0
       and x.access is distinct from 'rejected' and x.team_decision is distinct from 'not_fit'
       and not exists (select 1 from app_private.claude_asks a where a.read_id = x.id)
     limit 20
  loop
    begin
      v := app_private.claude_ask_items(r.read -> 'asks', r.read -> 'betting' -> 'names');
      v_dropped := v -> 'dropped';
      v_need := app_private.still_needed(r.user_id);
      -- Not what we hold, not what was asked three times in a day, not what a link of the last two weeks asked already.
      select coalesce(jsonb_agg(t.i order by t.n) filter (where t.why is null), '[]'::jsonb),
             v_dropped || coalesce(jsonb_agg(jsonb_build_object('label', t.i ->> 'label', 'why', t.why) order by t.n) filter (where t.why is not null), '[]'::jsonb)
        into v_items, v_dropped
        from (select i, n, case
                when exists (select 1 from jsonb_array_elements(coalesce(v_need -> 'papers', '[]'::jsonb)) k
                              where k ->> 'id' = i ->> 'id' and (k ->> 'done')::boolean) then 'we have it'
                when exists (select 1 from jsonb_array_elements(coalesce(v_need -> 'papers', '[]'::jsonb)) k
                              where k ->> 'id' = i ->> 'id' and coalesce((k ->> 'asked')::int, 0) >= 3) then 'asked three times in a day'
                when exists (select 1 from public.proof_requests q cross join lateral jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) o
                              where q.user_id = r.user_id and q.created_at > now() - interval '14 days' and app_private.ask_key(o) = app_private.ask_key(i)) then 'asked on a link already'
              end as why
                from jsonb_array_elements(v -> 'items') with ordinality e(i, n)) t;
      -- The newest thing they sent us.
      v_new := greatest(
        (select max(q.submitted_at) from public.proof_requests q where q.user_id = r.user_id),
        (select max(d.created_at) from public.income_documents d where d.user_id = r.user_id),
        (select max(b.submitted_at) from public.borrower_statements b where b.user_id = r.user_id), r.sent_at);
      v_hold := case
        when r.access = 'approved' then 'has a loan account: the loan form asks'
        when r.signup is null or r.signup = 'open' then 'sign-up not sent: the sign-up asks'
        when r.read -> 'call' -> 'ready' = 'true'::jsonb then 'ready for a call'
        when coalesce((r.read -> 'betting' ->> 'total_out')::numeric, 0) >= 1000 or r.read -> 'betting' ->> 'looks' = 'agent' then 'a person decides first'
        when v_new > r.created_at then 'sent something new: the next read asks'
        when exists (select 1 from public.proof_requests q where q.user_id = r.user_id and q.status = 'open' and q.declined_at is null and q.expires_at > now()) then 'has an open link'
        when coalesce((v_need ->> 'asked_24h')::int, 0) >= 3 then 'asked three times in a day: a person'
        when app_private.ask_hold(r.user_id) = 'person' then 'wrote that something is wrong: a person'
        when app_private.ask_hold(r.user_id) is not null then 'asked less than 3 hours ago'
        when jsonb_array_length(v_items) = 0 then 'nothing left to ask'
      end;
      -- Only a matter of time: looked at again in the next round, for a day.
      continue when v_hold = 'asked less than 3 hours ago';
      insert into app_private.claude_asks (user_id, read_id, items, dropped, message, send_from, hold)
      values (r.user_id, r.id, v_items, v_dropped,
              app_private.claude_ask_message(initcap(split_part(btrim(coalesce(r.name, '')), ' ', 1)), v_items, 'https://moodeng.app/proof/…'),
              case when v_hold is null then v_from end, v_hold)
      on conflict (read_id) do nothing;
      if v_hold is null then n_ask := n_ask + 1; else n_hold := n_hold + 1; end if;
    exception when others then
      raise warning 'claude_asks %: %', r.id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('test', true, 'would_ask', n_ask, 'held', n_hold);
end;
$function$;
revoke all on function app_private.claude_asks_sweep() from public, anon, authenticated;

insert into public.telegram_bot_settings (key, value) values ('claude_asks', 'test') on conflict (key) do nothing;
select cron.schedule('claude-asks-10min', '6-56/10 * * * *', 'select app_private.claude_asks_sweep()');
