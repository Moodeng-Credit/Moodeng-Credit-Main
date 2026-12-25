-- People who sent us papers or answers at sign-up, stopped before the end, and think they are done (2026-12-26).
-- One of them wrote "just waiting for the approval" while the sign-up was still open: the money history step had got the wrong
-- file, and the last answers were never sent. Nothing told them. The other reminders do not cover this: "no papers" is only
-- for people who sent none, "finish your pre-screening" names nothing, paper_nudge is for links and loan forms.
--
-- unfinished_signup_due() says who is due and what is still missing. _shared/unfinishedSignup.ts writes the words and sends.
--   1st: 20 minutes after they went quiet. At night only when they were here in the last hour (it answers what they just did).
--   2nd: 6 hours or more after the 1st, still not finished, 08:00-21:00 in Manila. Then never again for this sign-up.
-- Only while the answers can still be picked up: pre_screening_start_base starts a new sign-up after 20 hours.
-- Never when: a proof link is open (they were asked by name already), a paper of theirs is being read, another sign-up
-- reminder went out in the last 6 hours, or the account is decided, blocked, closed or a test.
-- It only reminds. Nothing is approved, turned down or held here.
-- SWITCH: telegram_bot_settings 'unfinished_signup_nudge' = on. No row = off.
-- Dry look, sends and writes nothing, switch on or off: select public.unfinished_signup_due(true);
-- Safe to run twice.

create table if not exists public.unfinished_signup_nudges (
  pre_screening_id uuid not null references public.pre_screenings(id) on delete cascade,
  step smallint not null check (step in (1, 2)),
  user_id uuid not null references public.users(id) on delete cascade,
  missing jsonb not null default '{}'::jsonb,
  claimed_at timestamptz not null default now(),
  ways text[],
  primary key (pre_screening_id, step)
);
comment on table public.unfinished_signup_nudges is 'Reminders to people who stopped in the middle of sign-up after sending something (unfinished_signup_due). ways: who took it; empty = nobody reached; null = the send did not report back.';
create index if not exists unfinished_signup_nudges_user on public.unfinished_signup_nudges (user_id, claimed_at desc);
alter table public.unfinished_signup_nudges enable row level security;
revoke all on table public.unfinished_signup_nudges from public, anon, authenticated;
grant select, insert, update on table public.unfinished_signup_nudges to service_role;

create or replace function public.unfinished_signup_due(p_dry boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_on boolean := lower(btrim(coalesce((select t.value from public.telegram_bot_settings t where t.key = 'unfinished_signup_nudge'), ''))) = 'on';
  v_day boolean := extract(hour from now() at time zone 'Asia/Manila') between 8 and 20;
  v_items jsonb := '[]'::jsonb;
  r record;
  st jsonb;
  b record;
  v_touched timestamptz;
  v_step integer;
  v_doc_app text;
  v_docs integer;
  v_reading boolean;
  v_has_statement boolean;
begin
  if not v_on and not p_dry then return jsonb_build_object('on', false, 'items', v_items); end if;

  for r in
    select distinct on (p.user_id) p.id, p.user_id, p.created_at, p.draft_at, u.username, u.display_name, u.messenger_psid,
           u.preferred_locale, u.email, u.email_unsubscribed_at,
           (select max(n.claimed_at) from public.unfinished_signup_nudges n where n.pre_screening_id = p.id and n.step = 1) as first_at,
           exists (select 1 from public.unfinished_signup_nudges n where n.pre_screening_id = p.id and n.step = 2) as second_done
      from public.pre_screenings p
      join public.users u on u.id = p.user_id
     where p.status = 'open' and p.team_decision is null
       and p.created_at > now() - interval '19 hours'
       and p.created_at < now() - interval '20 minutes'
       and not coalesce(u.is_test, false)
       and u.loan_access_status::text = 'none'
       and u.account_status::text = 'active'
       and u.blocked_for_good_at is null and u.ghosted_at is null
       and u.user_role::text is distinct from 'lender'
       and u.market is distinct from 'ID'
       and not exists (select 1 from public.proof_requests q where q.user_id = u.id and q.status = 'open' and q.sent_at is not null and q.expires_at > now())
       and (u.prescreen_start_nudged_at is null or u.prescreen_start_nudged_at < now() - interval '6 hours')
       and not exists (select 1 from public.signup_no_papers_steps s where s.user_id = u.id and s.claimed_at > now() - interval '6 hours')
     order by p.user_id, p.created_at desc
  loop
    continue when r.second_done;
    -- One person that cannot be worked out never stops the others.
    begin
      st := app_private.person_stage(r.user_id);
      continue when st->>'stage' is distinct from 'interview_open';

      select count(*), max(d.created_at), coalesce(bool_or(d.status in ('pending', 'processing') and d.created_at > now() - interval '1 hour'), false),
             (array_agg(replace(d.doc_type, '_history', '') order by d.created_at desc) filter (where d.doc_type in ('gcash_history', 'maya_history')))[1]
        into v_docs, v_touched, v_reading, v_doc_app
        from public.income_documents d where d.user_id = r.user_id and d.created_at > r.created_at - interval '1 hour';
      continue when v_reading;
      -- Nothing answered and nothing sent: "finish your pre-screening" is for them.
      continue when v_docs = 0 and st->>'blocker' = 'nothing_answered';

      v_touched := greatest(r.created_at, r.draft_at, v_touched, (st->>'last_seen_at')::timestamptz, (st->'detail'->>'last_answer_at')::timestamptz);
      continue when v_touched > now() - interval '20 minutes';
      v_step := case when r.first_at is null then 1 else 2 end;
      if v_step = 1 then
        continue when not v_day and v_touched < now() - interval '1 hour';
      else
        continue when not v_day or r.first_at > now() - interval '6 hours';
      end if;

      select s.source_app, s.files_count, s.problems, s.gaps, s.submitted_at into b
        from public.borrower_statements s where s.pre_screening_id = r.id order by (s.submitted_at is not null) desc, s.created_at desc limit 1;
      v_has_statement := found;

      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'pre_screening_id', r.id, 'user_id', r.user_id, 'username', r.username, 'name', r.display_name, 'step', v_step,
        'psid', r.messenger_psid, 'locale', r.preferred_locale,
        'email', case when r.email_unsubscribed_at is null then r.email end,
        'quiet_minutes', round(extract(epoch from now() - v_touched) / 60),
        'missing', jsonb_strip_nulls(jsonb_build_object(
          'blocker', st->>'blocker',
          'answered', st->'detail'->'answered', 'total', st->'detail'->'total',
          -- The money history step was opened and not finished.
          'history', case when st->'detail'->>'part' = 'money' and v_has_statement and b.submitted_at is null then true end,
          -- The app THEY picked comes first: our read took one bank's screens for another app's (2026-12-26).
          'app', case when v_has_statement then coalesce(b.source_app, v_doc_app) end,
          'from', case when v_has_statement then b.gaps->'need'->0->>'from' end,
          'wrong_file', case when v_has_statement and coalesce(b.files_count, 0) = 0 and 'wrong_doc' = any(array(select jsonb_array_elements_text(to_jsonb(b.problems)))) then true end))));
    exception when others then
      raise warning 'unfinished_signup_due(%): %', r.user_id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('on', v_on, 'items', v_items);
end;
$$;
revoke all on function public.unfinished_signup_due(boolean) from public, anon, authenticated;
grant execute on function public.unfinished_signup_due(boolean) to service_role;

-- Every 10 minutes: most runs find nobody and end at once.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('unfinished-signup-10min', '6-59/10 * * * *', $job$
  select net.http_post(timeout_milliseconds := 30000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-access',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"unfinished_signup":true}'::jsonb
  )
  where exists (select 1 from public.telegram_bot_settings t where t.key = 'unfinished_signup_nudge' and lower(btrim(t.value)) = 'on')
$job$);
  end if;
end
$$;
