-- "Ready for a call" and "close" (George, 2026-12-29: "can we have a definition of what is close, so we can do it more
-- automatically"; then "Yes, build it" to: each batch approves people who are ready for a call by itself).
--
-- READY FOR A CALL = all five:
--   1. the interview is sent and graded, and there is no yes or no from us yet;
--   2. their pay is proven: a paper in their name, and the money seen arriving;
--   3. a month of the account they spend from was seen (app_private.spending_state);
--   4. betting under 1,000 pesos in all, in every look at their papers so far;
--   5. Claude read ALL their papers after the newest one came in, and found no changed paper and no big open question. Not on hold.
-- CLOSE = only number 2 or only number 3 is missing: one paper of theirs.
--
-- It is a yes for a CALL only, never for a loan: the same thing "Approve for call" on Admin does.
--
-- 1. app_private.call_ready(user)            what this rule says about one person
-- 2. app_private.call_ready_list()           the same for everybody who waits for our yes or no
-- 3. app_private.approve_ready_calls(dry)    the yes for who is ready, a note with what to ask on the call, one Telegram post
-- Who starts it: the Claude batch on George's Mac, after it saved its answers. Nothing here runs by itself.
--
-- Switch: telegram_bot_settings.ready_call = 'on'. No row = off, and this file does not turn it on. A dry look always works.
-- ROLLBACK: drop function app_private.approve_ready_calls(boolean); drop function app_private.call_ready_list();
--   drop function app_private.call_ready(uuid); drop table app_private.call_close_told;
--   delete from public.telegram_bot_settings where key = 'ready_call';

-- Who the team was already told about as close, and what was missing then: told once, and again only when that changes.
create table if not exists app_private.call_close_told (
  user_id uuid primary key references public.users (id) on delete cascade,
  missing text not null check (missing in ('pay', 'spending')),
  told_at timestamptz not null default now()
);
alter table app_private.call_close_told enable row level security;
revoke all on table app_private.call_close_told from public, anon, authenticated;

-- state: ready | close | read (nothing speaks against it, Claude still has to read all papers) | no
create or replace function app_private.call_ready(p_user uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  u public.users;
  s public.pre_screenings;
  r public.claude_reads;
  c jsonb;
  v_skip text;
  v_bet jsonb;
  v_spend jsonb;
  v_newest timestamptz;
  v_fresh boolean;
  v_pay boolean;
  v_why text;
begin
  select * into u from public.users x where x.id = p_user;
  if not found or u.loan_access_status::text is distinct from 'none' or coalesce(u.market, 'PH') <> 'PH' or not coalesce(u.prescreen_path, false)
     or u.blocked_for_good_at is not null or u.ghosted_at is not null or coalesce(u.is_test, false) then
    return jsonb_build_object('state', 'no', 'why', 'there is no yes or no to give');
  end if;

  -- 1. Their newest interview that was sent, as the booking page reads it.
  select * into s from public.pre_screenings p where p.user_id = p_user order by (p.status <> 'open') desc, p.created_at desc limit 1;
  if not found or s.status = 'open' or s.graded_at is null then return jsonb_build_object('state', 'no', 'why', 'the interview is not finished'); end if;
  if s.team_decision is not null or s.team_rejected_at is not null then return jsonb_build_object('state', 'no', 'why', 'there is no yes or no to give'); end if;

  if exists (select 1 from public.linked_account_alerts a where a.user_id = p_user and a.hold_at is not null and a.hold_released_at is null) then
    return jsonb_build_object('state', 'no', 'why', 'on hold, one borrower per home');
  end if;
  if app_private.person_stage(p_user) ->> 'blocker' = 'team_question_open' then
    return jsonb_build_object('state', 'no', 'why', 'the team asked them something and has no answer yet');
  end if;
  if exists (select 1 from public.stuck_chats c where c.user_id = p_user and c.problem = 'no_loan') then
    return jsonb_build_object('state', 'no', 'why', 'they said they do not want the loan');
  end if;
  -- What the check on quiet applications knows about the chat. The team typing there, or somebody quiet for long, is fine here.
  select q.skip into v_skip from public.quiet_rows(array[p_user]) q limit 1;
  v_why := case v_skip
    when 'said_no_loan' then 'they said they do not want the loan'
    when 'stopped' then 'they turned our messages off'
    when 'other_account' then 'they went on with another account'
    when 'waits_for_us' then 'they wrote to us and nobody answered yet'
    when 'not_now' then 'they said "not now"'
    when 'betting_question' then 'a question about their payments is still open'
    when 'other_step' then 'they are at another step'
    when 'settled' then 'there is no yes or no to give'
    when 'not_a_borrower' then 'there is no yes or no to give'
    when 'not_known' then 'they are at another step'
    when 'test' then 'there is no yes or no to give' end;
  if v_why is not null then return jsonb_build_object('state', 'no', 'why', v_why); end if;

  -- 4. Every look counts, not only the newest: rows can be gone from a later screenshot.
  v_bet := public.betting_size(p_user);
  if greatest((v_bet ->> 'php')::numeric, (select max((x.read -> 'betting' ->> 'total_out')::numeric) from public.claude_reads x where x.user_id = p_user)) >= 1000 then
    return jsonb_build_object('state', 'no', 'why', '₱1,000 or more of betting');
  end if;
  if coalesce((v_bet ->> 'open')::integer, 0) > 0 or exists (
    select 1 from public.claude_reads x where x.user_id = p_user and x.read -> 'betting' ->> 'found' = 'true' and coalesce((x.read -> 'betting' ->> 'total_out')::numeric, 0) = 0) then
    return jsonb_build_object('state', 'no', 'why', 'betting, and we do not know how much');
  end if;
  -- Our own check: a made-up paper, money that is not theirs, another account of the same person.
  select f into v_why from jsonb_array_elements_text(case when jsonb_typeof(s.auto_check -> 'flags') = 'array' then s.auto_check -> 'flags' else '[]'::jsonb end) f
   where f ~* '(name on the document|looks fake or edited|possible mule|self-issued|^linked to)' limit 1;
  if v_why is not null then return jsonb_build_object('state', 'no', 'why', 'a warning a person must look at: ' || left(v_why, 160)); end if;

  -- 3. The account they spend from.
  v_spend := app_private.spending_state(p_user);
  if v_spend ->> 'state' is distinct from 'seen' and v_spend ->> 'state' is distinct from 'missing' then
    return jsonb_build_object('state', 'no', 'why', 'their money history is still being read');
  end if;

  select * into r from public.claude_reads x where x.user_id = p_user order by x.batch_at desc limit 1;
  if r.outcome = 'reject' then return jsonb_build_object('state', 'no', 'why', 'Claude says no: ' || left(coalesce(r.read ->> 'why', ''), 300)); end if;
  c := case when jsonb_typeof(r.read -> 'call') = 'object' then r.read -> 'call' end;
  -- Reads from before this rule have no "call": a monthly pay in them is the nearest thing.
  v_pay := case when c is null then r.read ->> 'monthly_income' is not null
                else (c -> 'pay_in_their_name') = 'true'::jsonb and (c -> 'pay_arrives') = 'true'::jsonb and r.read ->> 'monthly_income' is not null end;

  if v_spend ->> 'state' = 'missing' then
    if coalesce(v_pay, false) and (c -> 'big_open') is distinct from 'true'::jsonb then
      return jsonb_build_object('state', 'close', 'missing', 'spending', 'why', v_spend ->> 'words');
    end if;
    return jsonb_build_object('state', 'no', 'why', case when coalesce(v_pay, false) then 'the account they spend from is missing, and Claude found something else that is open'
      else 'their pay and the account they spend from are both not shown yet' end);
  end if;

  -- 5. Read by Claude, all of it, after the newest thing they sent.
  v_newest := greatest(s.sent_at,
    (select max(d.created_at) from public.income_documents d where d.user_id = p_user),
    (select max(q.submitted_at) from public.proof_requests q where q.user_id = p_user),
    (select max(coalesce(b.submitted_at, b.created_at)) from public.borrower_statements b where b.user_id = p_user),
    (select max(coalesce(m.sent_at, m.created_at)) from public.messenger_attachments m where m.user_id = p_user
        and (m.mime like 'image/%' or m.mime = 'application/pdf') and m.mime <> 'image/gif' and coalesce(m.category, '') <> 'meme_or_sticker'));
  v_fresh := jsonb_typeof(c -> 'big_open') = 'boolean' and r.batch_at > v_newest;
  if not coalesce(v_fresh, false) then return jsonb_build_object('state', 'read', 'why', 'Claude has not read all their papers yet'); end if;
  -- Something big is open, or a paper is locked: then it is not "only their pay".
  if (c -> 'big_open') = 'true'::jsonb then
    return jsonb_build_object('state', 'no', 'why', left(coalesce(nullif(btrim(c ->> 'not_ready_because'), ''), 'Claude found something that is still open'), 300));
  end if;
  if not coalesce(v_pay, false) then
    return jsonb_build_object('state', 'close', 'missing', 'pay', 'why', left(coalesce(nullif(btrim(c ->> 'not_ready_because'), ''), 'no paper shows their pay'), 300));
  end if;
  if coalesce((r.read ->> 'not_opened')::integer, 0) + coalesce((r.read ->> 'left_out')::integer, 0) > 0 then
    return jsonb_build_object('state', 'no', 'why', 'a paper could not be opened');
  end if;
  if (c -> 'ready') is distinct from 'true'::jsonb then
    return jsonb_build_object('state', 'no', 'why', left(coalesce(nullif(btrim(c ->> 'not_ready_because'), ''), 'Claude found something that is still open'), 300));
  end if;
  return jsonb_build_object('state', 'ready', 'pre_screening_id', s.id, 'read_id', r.id, 'income', (r.read ->> 'monthly_income')::numeric,
    'ask', coalesce((select jsonb_agg(left(btrim(a), 300)) from (select a from jsonb_array_elements_text(case when jsonb_typeof(c -> 'ask_on_call') = 'array' then c -> 'ask_on_call' else '[]'::jsonb end) a where btrim(a) <> '' limit 4) x), '[]'::jsonb));
exception when others then
  -- Something we could not look up is never "ready".
  raise warning 'call_ready(%): %', p_user, sqlerrm;
  return jsonb_build_object('state', 'no', 'why', 'their papers could not be checked just now');
end;
$function$;

-- Everybody graded in the last 60 days who has no yes or no.
create or replace function app_private.call_ready_list()
returns table (user_id uuid, name text, state text, missing text, why text, detail jsonb)
language sql
stable security definer
set search_path to ''
as $function$
  select w.id, w.name, j ->> 'state', j ->> 'missing', j ->> 'why', j
  from (
    select distinct on (u.id) u.id, coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username, 'Someone') as name, p.sent_at
      from public.pre_screenings p join public.users u on u.id = p.user_id
     where p.graded_at is not null and p.team_decision is null and p.team_rejected_at is null and p.created_at > now() - interval '60 days'
       and u.loan_access_status::text = 'none' and not coalesce(u.is_test, false)
     order by u.id, p.created_at desc) w
  cross join lateral app_private.call_ready(w.id) j
  order by array_position(array['ready', 'close', 'read', 'no'], j ->> 'state'), w.sent_at desc;
$function$;

-- p_dry = only what it would do. 5 people at most in one go. Their message goes out by day only: 8:00 to 21:00 in the Philippines.
create or replace function app_private.approve_ready_calls(p_dry boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_max constant integer := 5;
  v_hour integer := extract(hour from now() at time zone 'Asia/Manila');
  w record;
  j jsonb;
  v_id uuid;
  v_n integer := 0;
  v_ready text[] := '{}';
  v_close text[] := '{}';
  v_yes jsonb := '[]'::jsonb;
  v_wait jsonb := '[]'::jsonb;
  v_text text;
  v_line text;
begin
  if not p_dry then
    if not exists (select 1 from public.telegram_bot_settings t where t.key = 'ready_call' and lower(btrim(t.value)) = 'on') then
      return jsonb_build_object('skipped', 'switched off');
    end if;
    if v_hour not between 8 and 20 then return jsonb_build_object('skipped', 'night in the Philippines: the next batch does it'); end if;
    -- Two runs at once: the second one finds nothing to do.
    perform pg_advisory_xact_lock(hashtext('approve_ready_calls'));
  end if;

  for w in select * from app_private.call_ready_list() l where l.state in ('ready', 'close') loop
    -- Words from papers and chats: no @ and no link of a stranger in a team post.
    v_line := regexp_replace(replace(left(w.name, 60), '@', ''), 'https?://\S+', '', 'gi');
    if w.state = 'close' then
      v_wait := v_wait || jsonb_build_object('user_id', w.user_id, 'missing', w.missing);
      if not exists (select 1 from app_private.call_close_told t where t.user_id = w.user_id and t.missing = w.missing) then
        if not p_dry then
          insert into app_private.call_close_told (user_id, missing) values (w.user_id, w.missing)
          on conflict (user_id) do update set missing = excluded.missing, told_at = now();
        end if;
        v_close := v_close || (v_line || ': ' || case w.missing when 'pay' then 'proof of pay' else 'a month of the account they spend from' end
          || E'\nhttps://moodeng.app/admin/user/' || w.user_id);
      end if;
      continue;
    end if;

    continue when v_n >= v_max;
    if not p_dry then
      -- Asked again right before the yes: a paper, a message or a decision may have come in since the list was made.
      j := app_private.call_ready(w.user_id);
      continue when j ->> 'state' <> 'ready';
      update public.pre_screenings p
         set team_decision = 'good', team_decided_by = 'AI (Claude read all papers: ready for a call)', team_decided_at = now(), team_reason = null
       where p.id = (j ->> 'pre_screening_id')::uuid and p.team_decision is null and p.team_rejected_at is null
      returning p.id into v_id;
      continue when v_id is null;
      -- What to ask, on their page, for whoever does the call.
      insert into public.team_notes (user_id, source, lines)
      select w.user_id, 'person', jsonb_build_array(jsonb_build_object('key', 'typed', 'text', 'Approved for a call by the Claude batch: every point of "ready for a call" was there. Not approved for a loan.'))
        || coalesce((select jsonb_agg(jsonb_build_object('key', 'typed', 'text', 'Ask on the call: ' || a)) from jsonb_array_elements_text(j -> 'ask') a), '[]'::jsonb);
      -- The same step as the button on Admin: the Telegram card says so, and they are told to book.
      perform app_private.pre_screening_call(jsonb_build_object('prescreen_decided', v_id));
      delete from app_private.call_close_told t where t.user_id = w.user_id;
    else
      j := w.detail;
    end if;
    v_n := v_n + 1;
    v_yes := v_yes || jsonb_build_object('user_id', w.user_id, 'ask', jsonb_array_length(j -> 'ask'));
    v_ready := v_ready || (v_line
      || coalesce((select string_agg(E'\n• Ask: ' || regexp_replace(replace(a, '@', ''), 'https?://\S+', '', 'gi'), '') from jsonb_array_elements_text(j -> 'ask') a), '')
      || E'\nhttps://moodeng.app/admin/user/' || w.user_id);
  end loop;

  v_text := concat_ws(E'\n\n',
    case when cardinality(v_ready) > 0 then E'📞 Approved for a call by the Claude batch (not for a loan):\n\n' || array_to_string(v_ready, E'\n\n') end,
    case when cardinality(v_close) > 0 then E'🟡 Close, one thing missing:\n\n' || array_to_string(v_close, E'\n\n') end);
  if v_text <> '' and not p_dry then
    perform private.telegram_outbox_add('ready_call', 'prescreen_chat_id, team_group_chat_id', v_text);
  end if;
  return jsonb_build_object('approved', v_yes, 'close', v_wait, 'dry', p_dry) || case when p_dry then jsonb_build_object('text', v_text) else '{}'::jsonb end;
end;
$function$;

revoke all on function app_private.call_ready(uuid), app_private.call_ready_list(), app_private.approve_ready_calls(boolean) from public, anon, authenticated;
comment on function app_private.call_ready(uuid) is 'Ready for a call, close (one thing missing), still to be read by Claude, or no, with the reason. George 2026-12-29. Never about a loan.';
comment on function app_private.approve_ready_calls(boolean) is 'The yes for a CALL for everybody who is ready (switch ready_call), a note with what to ask, one Telegram post. Started by the Claude batch. true = only shows it.';
