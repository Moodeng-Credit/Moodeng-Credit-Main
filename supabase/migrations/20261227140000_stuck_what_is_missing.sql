-- WHAT IS MISSING, PERSON BY PERSON (George, 2026-12-27: "it needs to go through each messenger, figure out their problem,
-- report back to the admin panel, update it, and then tell us what the problem is, then notify us ... on Telegram, like
-- WHAT IS MISSING otherwise we will never know").
--
-- Two new sentences on every row of the Stuck people list that stopped in the last 8 days:
--   missing   "Missing from them: payslips for the whole month (they sent a different paper). Not asked for yet: the bill."
--   chat      "They say our link or app does not work (Dec 27, 2:46 PM), nobody answered yet."
-- Admin → Stuck people, Home, the person page and Telegram show both as they are.
--
-- Where they come from:
--   papers    app_private.person_papers, the loan form's own check, split in three: what we ASKED for and did not get, what
--             waits for our own look, and what nobody asked them for yet (the loan form will want it).
--   chat      kyc-cross-check {"stuck_people": "read"} reads each chat from both sides (_shared/stuckChats.ts). The AI
--             answers with CODES from the closed lists below and the number of a line in the chat, never with words: the
--             sentences are made here. No quote, no health, no warning can get into them.
-- Read only for the person: nobody is messaged, held, approved or turned down, and the step and whose move it is never
-- change because of a chat.
--
-- cron stuck-chats-10min      reads the chats where something new was written, once they are quiet for 10 minutes
-- Telegram notice             8 AM to 10 PM Bangkok, once each: somebody waits 30 minutes for an answer in the chat, or
--                             sent a file that does not work (locked, a different paper, too short)
-- Switches (telegram_bot_settings): stuck_chats (reading), stuck_chats_notice (the notice). Both start 'off'.
-- Undo: select cron.unschedule('stuck-chats-10min'), put stuck_people_rows back from 20261225222000, drop the functions
-- and the table below.

create table if not exists public.stuck_chats (
  user_id uuid primary key references public.users(id) on delete cascade,
  contact_id text,
  -- everything up to here was read, from either side
  read_to timestamptz not null default 'epoch',
  read_at timestamptz,
  problem text not null default 'none' check (problem in
    ('none', 'no_loan', 'broken', 'cannot_get', 'sent_already', 'not_clear', 'upset', 'question', 'later', 'other')),
  problem_at timestamptz,
  answered boolean not null default true,
  asked text[] not null default '{}' check (asked <@ array
    ['history', 'payslip', 'work', 'bill', 'id', 'interview', 'call', 'password', 'request', 'question']),
  asked_at timestamptz,
  -- the chat could not be opened after several tries
  unread boolean not null default false,
  tries integer not null default 0,
  retry_at timestamptz,
  -- named to the team on Telegram: for this message of theirs, and for the files they sent at this time
  told_problem_at timestamptz,
  told_files_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table public.stuck_chats is 'What the Messenger chat of a stuck person says, as codes (20261227140000). Service side only.';
alter table public.stuck_chats enable row level security;
revoke all on table public.stuck_chats from public, anon, authenticated;
grant select, insert, update, delete on table public.stuck_chats to service_role;

insert into public.telegram_bot_settings (key, value, description) values
  ('stuck_chats', 'off', 'Read the Messenger chats of stuck people and say what is missing (kyc-cross-check {"stuck_people": "read"}). on / off.'),
  ('stuck_chats_notice', 'off', 'Telegram notice when a stuck person waits 30 minutes for an answer, or sent a file that does not work. on / off.')
on conflict (key) do nothing;

-- ── the words ───────────────────────────────────────────────────────────────────────────────────────
-- "a, b and c"
create or replace function app_private.words_list(a text[]) returns text
language sql immutable set search_path to '' as $$
  select case when n = 0 then null when n = 1 then a[1] else array_to_string(a[1:n - 1], ', ') || ' and ' || a[n] end
    from (select coalesce(cardinality(a), 0) as n) s;
$$;

-- One paper: whose it is now and its words. p = a row of person_papers.
--   f = what we know about the files: { locked: a PDF still waits for their password, wrong: what came for it is of another
--       kind ('other') or cannot be read ('unreadable'), slips: all their payslips together cover a month }
--   who = them (asked, not here) | us (here, we have to look) | later (nobody asked them yet) | reading | null (done)
create or replace function app_private.paper_gap(p jsonb, f jsonb, p_asked boolean) returns jsonb
language sql stable set search_path to '' as $$
  select case
    when p ->> 'state' = 'done' then null
    when p ->> 'tone' = 'reading' then jsonb_build_object('who', 'reading', 'words', w.name)
    when p ->> 'none' = 'said' or p ->> 'cash' = 'said' then
      jsonb_build_object('who', 'us', 'words', w.name || ' (' || case when p ->> 'cash' = 'said' then 'they say they are paid in cash' else 'they say they have none' end || ')')
    when (f ->> 'locked')::boolean and p ->> 'id' = 'papers_history' then jsonb_build_object('who', 'them', 'words', w.name || ' (their file is locked)', 'fault', true)
    when p ->> 'code' = 'half_month' and (f ->> 'slips')::boolean then jsonb_build_object('who', 'us', 'words', w.name)
    when p ->> 'state' = 'not_enough' then jsonb_build_object('who', 'them', 'fault', true, 'words', w.name || case
      when p ->> 'code' = 'half_month' then ' (only half a month came)'
      when p ->> 'code' = 'short_history' and coalesce((p ->> 'days')::int, 0) > 0
        then ' (only ' || (p ->> 'days') || ' day' || case when p ->> 'days' = '1' then '' else 's' end || ' came)'
      when p ->> 'code' in ('old_history', 'old_document') then ' (what came is too old)'
      when p ->> 'code' = 'locked_pdf' then ' (their file is locked)'
      when p ->> 'code' = 'wrong_paper' then ' (they sent a different paper)'
      when p ->> 'code' in ('unreadable', 'cut_off', 'garbled_print') then ' (we cannot read what came)'
      else ' (what came is not enough)' end)
    when p ->> 'state' = 'missing' then jsonb_build_object('who', case when p_asked then 'them' else 'later' end, 'words', w.name)
    when p ->> 'tone' = 'theirs' then jsonb_build_object('who', 'them', 'words', w.name || ' (our question about it is open)')
    when f -> 'wrong' ->> (p ->> 'id') = 'other' then jsonb_build_object('who', 'them', 'words', w.name || ' (they sent a different paper)', 'fault', true)
    when f -> 'wrong' ->> (p ->> 'id') = 'unreadable'
      then jsonb_build_object('who', 'them', 'words', w.name || ' (what came is a different paper or cannot be read)', 'fault', true)
    else jsonb_build_object('who', 'us', 'words', w.name) end
  -- stage_list takes the health out of a paper's name
  from (select coalesce(app_private.stage_list(jsonb_build_array(p ->> 'label')), 'a paper') as name) w;
$$;

-- All of it for one person, as data. Pure: p_stage = person_stage, p_rows = person_papers' rows, p_asked = ids we asked
-- for, p_extra = other things an open link asks, f = see paper_gap.
create or replace function app_private.stuck_gaps(p_stage jsonb, p_rows jsonb, p_asked text[], p_extra text[], f jsonb) returns jsonb
language sql stable set search_path to '' as $$
  with g as (
    select t.o, app_private.paper_gap(t.p, f, p_stage ->> 'stage' in ('papers', 'team_check') or t.p ->> 'id' = any (p_asked)) as g
      from jsonb_array_elements(case when jsonb_typeof(p_rows) = 'array' then p_rows else '[]'::jsonb end) with ordinality t(p, o)
  )
  select jsonb_build_object(
    'rows', (select count(*) from g),
    'fault', coalesce((select bool_or((g ->> 'fault')::boolean) from g), false),
    'them', (select to_jsonb(
        case when p_stage ->> 'blocker' in ('call_not_booked', 'call_slot_released', 'call_missed')
                  or (p_stage ->> 'blocker' = 'answer_not_read' and p_stage -> 'detail' ->> 'after' = 'good' and not (p_stage -> 'detail') ? 'call_at')
             then array['a time for the video call'] else '{}'::text[] end
        || coalesce(array_agg(g ->> 'words' order by o) filter (where g ->> 'who' = 'them'), '{}') || coalesce(p_extra, '{}')) from g),
    'us', (select to_jsonb(coalesce(array_agg(g ->> 'words' order by o) filter (where g ->> 'who' = 'us'), '{}')) from g),
    'later', (select to_jsonb(coalesce(array_agg(g ->> 'words' order by o) filter (where g ->> 'who' = 'later'), '{}')) from g),
    'reading', (select to_jsonb(coalesce(array_agg(g ->> 'words' order by o) filter (where g ->> 'who' = 'reading'), '{}')) from g));
$$;

-- "Missing from them: ... For us to look at: ... Not asked for yet: ..." Pure. Null = the step says it all.
create or replace function app_private.stuck_missing_words(g jsonb) returns text
language sql immutable set search_path to '' as $$
  select nullif(concat_ws(' ',
    'Missing from them: ' || app_private.words_list(v.them) || '.',
    'For us to look at: ' || app_private.words_list(v.us) || '.',
    'Our AI is reading: ' || app_private.words_list(v.reading) || '.',
    'Not asked for yet: ' || app_private.words_list(v.later) || '.',
    case when v.them || v.us || v.reading || v.later = '{}' and (g ->> 'rows')::int > 0 then 'No paper is missing.' end), '')
  from (select array(select jsonb_array_elements_text(g -> 'them')) as them, array(select jsonb_array_elements_text(g -> 'us')) as us,
               array(select jsonb_array_elements_text(g -> 'reading')) as reading, array(select jsonb_array_elements_text(g -> 'later')) as later) v;
$$;

-- What came on their newest answered link for a paper is of another kind, or cannot be read. Null = fine or not known.
create or replace function app_private.paper_came_wrong(p_user uuid, p_paper text) returns text
language sql stable security definer set search_path to '' as $$
  with v as (
    select case p_paper when 'papers_history' then array['gcash_history', 'maya_history', 'bank_statement']
                        when 'papers_payslips' then array['payslip', 'coe', 'salary_notice', 'contract', 'freelance_earnings', 'gig_earnings', 'seller_payout'] end as types
  ),
  link as (
    select k.id, k.files from public.proof_requests k, v
     where v.types is not null and k.user_id = p_user and k.status = 'submitted'
       and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k.files) = 'array' then k.files else '[]'::jsonb end) x
                    where x ->> 'item' = any (app_private.paper_link_items(p_paper)))
     order by k.submitted_at desc limit 1
  ),
  scan as (
    select coalesce(d.doc_type, d.extracted ->> 'doc_type') as t, coalesce(d.readable, true) and coalesce(d.extracted ->> 'readable', 'true') <> 'false' as ok, d.paths
      from public.document_scans d, link where d.user_id = p_user and d.origin = 'proof_request' and d.slot = link.id::text
  )
  select case
    -- the right kind came somewhere on the same link, under another row too
    when exists (select 1 from scan, v where scan.t = any (v.types)) then null
    when bool_or(r.t is null) then null
    when bool_or(r.ok) then 'other'
    else 'unreadable' end
    from (select s.t, s.ok from link, jsonb_array_elements(link.files) x
            left join lateral (select scan.t, scan.ok from scan where x ->> 'path' = any (scan.paths) limit 1) s on true
           where x ->> 'item' = any (app_private.paper_link_items(p_paper)) and coalesce(x ->> 'path', '') <> '') r
  having count(*) > 0;
$$;

-- Their payslips, wherever they sent them, cover a month together (the loan form's row counts one link at a time).
create or replace function app_private.payslips_cover_month(p_user uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(count(distinct day) >= 27 and max(day) >= current_date - 75, false)
    from (select app_private.evidence_try_date(s ->> 'period_start') as a, app_private.evidence_try_date(s ->> 'period_end') as b
            from public.document_scans d,
                 jsonb_array_elements(case when jsonb_typeof(d.extracted -> 'slips') = 'array' and jsonb_array_length(d.extracted -> 'slips') > 0
                                           then d.extracted -> 'slips' else jsonb_build_array(d.extracted) end) s
           where d.user_id = p_user and d.created_at > now() - interval '90 days' and coalesce(d.doc_type, d.extracted ->> 'doc_type') = 'payslip'
             and coalesce(d.readable, true) and coalesce(d.extracted ->> 'readable', 'true') <> 'false') p,
         lateral (select g::date as day from generate_series(p.a, least(p.b, p.a + 40), interval '1 day') g) x
   where p.a is not null and p.b is not null;
$$;

-- What is missing from one person, as data (stuck_gaps with what the database knows).
create or replace function app_private.person_gaps(p_user uuid, p_stage jsonb) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_rows jsonb;
  v_asked text[];
  v_extra text[];
begin
  if coalesce(p_stage ->> 'stage', '') not in ('decision', 'asked', 'papers', 'book_call', 'call', 'team_check') then return null; end if;
  v_rows := app_private.person_papers(p_user) -> 'rows';
  -- Asked: on any link of the last 30 days (a send-back asks again), or in the chat.
  select coalesce(array_agg(distinct q.id), '{}') into v_asked from (
    select r ->> 'id' as id
      from jsonb_array_elements(case when jsonb_typeof(v_rows) = 'array' then v_rows else '[]'::jsonb end) r,
           public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.created_at > now() - interval '30 days' and i ->> 'id' = any (app_private.paper_link_items(r ->> 'id'))
    union all
    select x.id from public.stuck_chats c, unnest(c.asked) a, lateral (select unnest(case a when 'history' then array['papers_history', 'papers_pay_lands']
        when 'payslip' then array['papers_payslips'] when 'work' then array['papers_payslips'] when 'bill' then array['papers_bill', 'papers_electric'] end) as id) x
     where c.user_id = p_user and c.asked_at > now() - interval '30 days') q;
  -- What else an open link asks for: never its own words (a question can hold anything).
  select coalesce(array_agg(distinct z.w), '{}') into v_extra from (
    select case when i ->> 'id' = 'address' then 'proof of address'
                when i ->> 'kind' = 'question' or i ->> 'id' like 'q\_%' or i ->> 'id' = 'applicant_ask' then 'an answer to our question'
                else 'something else we asked for (see their page)' end as w
      from public.proof_requests k, jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
     where k.user_id = p_user and k.status = 'open' and k.declined_at is null and k.expires_at > now() and jsonb_typeof(i) = 'object'
       and app_private.paper_of_item(i) is null and coalesce(i ->> 'id', '') <> 'work') z;
  return app_private.stuck_gaps(p_stage, v_rows, v_asked, v_extra, jsonb_build_object(
    'locked', exists (select 1 from public.proof_requests k where k.user_id = p_user and k.status in ('open', 'submitted') and app_private.link_pdf_waits(k.id) is not null),
    'slips', app_private.payslips_cover_month(p_user),
    'wrong', jsonb_strip_nulls(jsonb_build_object('papers_history', app_private.paper_came_wrong(p_user, 'papers_history'),
                                                  'papers_payslips', app_private.paper_came_wrong(p_user, 'papers_payslips')))));
exception when others then
  raise warning 'person_gaps(%): %', p_user, sqlerrm;
  return null;
end;
$$;

-- What the chat says, from the codes. c = a row of stuck_chats, plus "waits". Null = nothing to say.
create or replace function app_private.stuck_chat_words(c jsonb) returns text
language sql stable set search_path to '' as $$
  select nullif(concat_ws(' ',
    case when (c ->> 'unread')::boolean then 'Their Messenger chat could not be read: open it.' end,
    case when v.problem <> 'none' and (v.waits or v.problem not in ('question', 'other')) then
      case v.problem
        when 'no_loan' then 'They said they do not want the loan any more'
        when 'broken' then 'They say our link or app does not work'
        when 'cannot_get' then 'They say they cannot get what we asked for'
        when 'sent_already' then 'They say they sent it already'
        when 'not_clear' then 'They do not understand what we need from them'
        when 'upset' then 'They are upset with us'
        when 'question' then 'They asked us something'
        when 'later' then 'They said they will send it later'
        else 'They wrote something that needs an answer' end
      || coalesce(' (' || to_char(app_private.stage_ts(c ->> 'problem_at') at time zone 'Asia/Bangkok', 'Mon FMDD, FMHH12:MI AM') || ')', '')
      || case when v.waits then ', nobody answered yet.' else '.' end end,
    case when jsonb_array_length(v.asked) > 0 then
      'Last asked in the chat' || coalesce(' (' || app_private.stage_day(app_private.stage_ts(c ->> 'asked_at')) || ')', '') || ': '
      || app_private.words_list(array(select case x.a
            when 'history' then 'GCash, Maya or bank history'
            when 'payslip' then 'payslips'
            when 'work' then 'proof of work'
            when 'bill' then 'a bill'
            when 'id' then 'their ID'
            when 'interview' then 'to finish the interview'
            when 'call' then 'a time for the video call'
            when 'password' then 'to open a locked file'
            when 'request' then 'to send the loan request'
            else 'a question' end from jsonb_array_elements_text(v.asked) with ordinality x(a, o) order by x.o)) || '.' end), '')
  from (select coalesce(c ->> 'problem', 'none') as problem, coalesce((c ->> 'waits')::boolean, false) as waits,
               case when jsonb_typeof(c -> 'asked') = 'array' then c -> 'asked' else '[]'::jsonb end as asked) v;
$$;

-- They wait for an answer: not answered in the chat, and nobody on the team wrote since.
create or replace function app_private.stuck_chat_waits(c public.stuck_chats) returns boolean
language sql stable security definer set search_path to '' as $$
  select c.problem not in ('none', 'later') and not c.answered and c.problem_at is not null
     and not exists (select 1 from public.messenger_contacts m where (m.user_id = c.user_id or m.contact_id::text = c.contact_id) and m.team_typed_at >= c.problem_at);
$$;

create or replace function app_private.stuck_chat_line(p_user uuid) returns text
language sql stable security definer set search_path to '' as $$
  select app_private.stuck_chat_words(to_jsonb(c) || jsonb_build_object('waits', app_private.stuck_chat_waits(c)))
    from public.stuck_chats c where c.user_id = p_user and c.read_at is not null;
$$;

-- For a held or unsent request with a paper missing, the step's own sentence already names the papers.
create or replace function app_private.stuck_missing_line(p_user uuid, p_stage jsonb) returns text
language sql stable security definer set search_path to '' as $$
  select case when p_stage ->> 'blocker' is distinct from 'paper_missing' then app_private.stuck_missing_words(app_private.person_gaps(p_user, p_stage)) end;
$$;

-- ── the reading ─────────────────────────────────────────────────────────────────────────────────────
-- Whose chat to read now: on the list (stopped in the last 7 days), something new since the last read, quiet for 10 minutes.
create or replace function public.stuck_chats_due(p_limit integer default 6)
returns table (user_id uuid, contact_id text, read_to timestamptz)
language sql stable security definer set search_path to '' as $$
  select m.user_id, m.contact_id, m.at
    from (select distinct on (c.user_id) c.user_id, c.contact_id::text as contact_id, greatest(c.last_seen_at, c.team_typed_at, c.last_out_at) as at
            from public.messenger_contacts c where c.user_id is not null and c.last_seen_at > now() - interval '14 days'
           order by c.user_id, c.last_seen_at desc) m
    join public.users u on u.id = m.user_id and not coalesce(u.is_test, false)
    left join public.stuck_chats r on r.user_id = m.user_id
    cross join lateral (select app_private.person_stage(m.user_id) as st) s
   where coalesce((select t.value from public.telegram_bot_settings t where t.key = 'stuck_chats'), 'off') = 'on'
     and m.at < now() - interval '10 minutes'
     and (r.user_id is null or m.at > r.read_to)
     and (r.retry_at is null or r.retry_at <= now())
     and s.st ->> 'stage' not in ('active', 'closed')
     and app_private.stage_ts(s.st ->> 'since') >= now() - interval '7 days'
   order by m.at desc
   limit greatest(1, least(coalesce(p_limit, 6), 20));
$$;

create or replace function public.stuck_chats_save(p_user uuid, p_contact text, p_read_to timestamptz, p_said jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into public.stuck_chats as c (user_id, contact_id, read_to, read_at, problem, problem_at, answered, asked, asked_at)
  values (p_user, p_contact, p_read_to, now(), coalesce(p_said ->> 'problem', 'none'), app_private.stage_ts(p_said ->> 'problem_at'),
          coalesce((p_said ->> 'answered')::boolean, true),
          array(select jsonb_array_elements_text(coalesce(p_said -> 'asked', '[]'::jsonb))), app_private.stage_ts(p_said ->> 'asked_at'))
  on conflict (user_id) do update set contact_id = excluded.contact_id, read_to = greatest(c.read_to, excluded.read_to), read_at = now(),
    problem = excluded.problem, problem_at = excluded.problem_at, answered = excluded.answered, asked = excluded.asked,
    asked_at = excluded.asked_at, unread = false, tries = 0, retry_at = null, updated_at = now();
$$;

-- Not read: again later, and after 4 tries the page says so, until something new comes in.
create or replace function public.stuck_chats_failed(p_user uuid, p_contact text, p_read_to timestamptz) returns integer
language plpgsql security definer set search_path to '' as $$
declare v integer;
begin
  insert into public.stuck_chats as c (user_id, contact_id, tries, retry_at) values (p_user, p_contact, 1, now() + interval '15 minutes')
  on conflict (user_id) do update set tries = c.tries + 1, retry_at = now() + (c.tries + 1) * interval '15 minutes', updated_at = now()
  returning c.tries into v;
  if v >= 4 then
    update public.stuck_chats c set unread = true, read_at = now(), read_to = greatest(c.read_to, p_read_to), tries = 0, retry_at = null,
           problem = 'none', problem_at = null, answered = true, asked = '{}', asked_at = null where c.user_id = p_user;
  end if;
  return v;
end;
$$;

-- ── the notice ──────────────────────────────────────────────────────────────────────────────────────
-- Who to name to the team now, once for each message and once for each time they sent files:
--   chat    waits 30 minutes or more for an answer
--   files   answered our link 20 minutes ago or more, and something they sent does not work
create or replace function public.stuck_chats_to_tell() returns jsonb
language sql stable security definer set search_path to '' as $$
  with who as (
    select c.user_id, c.problem_at, null::timestamptz as files_at from public.stuck_chats c
     where app_private.stuck_chat_waits(c) and c.problem_at between now() - interval '2 days' and now() - interval '30 minutes'
       and c.told_problem_at is distinct from c.problem_at
    union all
    select k.user_id, null, max(k.submitted_at) from public.proof_requests k
      left join public.stuck_chats c on c.user_id = k.user_id
     where k.status = 'submitted' and k.submitted_at between now() - interval '2 days' and now() - interval '20 minutes'
       and (c.told_files_at is null or c.told_files_at < k.submitted_at)
     group by k.user_id
  ),
  one as (select w.user_id, max(w.problem_at) as problem_at, max(w.files_at) as files_at from who w group by w.user_id)
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'problem_at', o.problem_at, 'files_at', o.files_at,
           'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username),
           'team_line', app_private.stage_team_line(s.st), 'missing', app_private.stuck_missing_words(g.g),
           'chat', app_private.stuck_chat_line(u.id)) order by coalesce(o.problem_at, o.files_at)), '[]'::jsonb)
    from one o
    join public.users u on u.id = o.user_id and not coalesce(u.is_test, false)
    cross join lateral (select app_private.person_stage(u.id) as st) s
    cross join lateral (select app_private.person_gaps(u.id, s.st) as g) g
   where coalesce((select t.value from public.telegram_bot_settings t where t.key = 'stuck_chats_notice'), 'off') = 'on'
     and extract(hour from now() at time zone 'Asia/Bangkok') between 8 and 21
     and s.st ->> 'stage' not in ('active', 'closed')
     and (o.problem_at is not null or (g.g ->> 'fault')::boolean);
$$;

create or replace function public.stuck_chats_told(p_list jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into public.stuck_chats as c (user_id, told_problem_at, told_files_at)
  select (x ->> 'user_id')::uuid, app_private.stage_ts(x ->> 'problem_at'), app_private.stage_ts(x ->> 'files_at') from jsonb_array_elements(p_list) x
  on conflict (user_id) do update set told_problem_at = coalesce(excluded.told_problem_at, c.told_problem_at),
    told_files_at = coalesce(excluded.told_files_at, c.told_files_at), updated_at = now();
$$;

do $$
declare f text;
begin
  foreach f in array array['public.stuck_chats_due(integer)', 'public.stuck_chats_save(uuid, text, timestamptz, jsonb)',
                           'public.stuck_chats_failed(uuid, text, timestamptz)', 'public.stuck_chats_to_tell()', 'public.stuck_chats_told(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['app_private.words_list(text[])', 'app_private.paper_gap(jsonb, jsonb, boolean)', 'app_private.stuck_gaps(jsonb, jsonb, text[], text[], jsonb)',
                           'app_private.stuck_missing_words(jsonb)', 'app_private.paper_came_wrong(uuid, text)', 'app_private.payslips_cover_month(uuid)',
                           'app_private.person_gaps(uuid, jsonb)', 'app_private.stuck_chat_words(jsonb)', 'app_private.stuck_chat_waits(public.stuck_chats)',
                           'app_private.stuck_chat_line(uuid)', 'app_private.stuck_missing_line(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ── the list: the same function as 20261225222000, with the two sentences ───────────────────────────
create or replace function app_private.stuck_people_rows(p_days integer default 45)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with span as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_days, 45), 120))) as since
  ),
  who as (
    select u.id
      from public.users u, span
     where u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (select 1 from public.admin_users a where a.user_id = u.id and a.active)
       and (u.created_at >= span.since
            -- something open keeps a person on the list whatever their join date:
            -- a request waiting (any hold), or one that ran out in the window
            or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested'
                         and l.funded_at is null and not coalesce(l.is_test, false)
                         and (l.created_at > span.since - interval '7 days' or l.on_hold_reason = 'id_payout_in_progress'))
            -- a loan form they started and never sent
            or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null
                         and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= d.updated_at))
            -- an approval they never used
            or (u.loan_access_status::text = 'approved'
                and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null))
            -- a call booked, or a call nobody decided on
            or u.video_call_starts_at > now() - interval '1 hour'
            or (u.video_call_starts_at is not null and u.video_call_outcome is distinct from 'no_show'
                and u.loan_access_status::text is distinct from 'approved')
            -- and anything that moved in the window: a missed call, an interview, a question of ours
            or u.video_call_starts_at >= span.since
            or exists (select 1 from public.pre_screenings s where s.user_id = u.id
                         and coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since)
            -- a booking, a slot given up or a call cancelled: the call fields on the account are empty after that
            or exists (select 1 from public.loan_access_requests r where r.user_id = u.id and r.kind = 'call'
                         and (r.created_at >= span.since or (r.decided_at >= span.since and r.decided_by is distinct from 'cron')))
            or exists (select 1 from public.call_events e where e.user_id = u.id and e.recorded_at >= span.since)
            or exists (select 1 from public.proof_requests k where k.user_id = u.id
                         and ((k.status in ('open', 'submitted') and k.created_at >= span.since)
                              -- whatever its age: nobody has looked at what they sent back
                              or (k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)))))
     limit 2000
  ),
  staged as materialized (
    select w.id, app_private.person_stage(w.id) as st from who w
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', u.id,
      'username', u.username,
      'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''),
                (select nullif(btrim(s.name), '') from public.pre_screenings s where s.user_id = u.id order by s.created_at desc limit 1)),
      'joined_at', u.created_at,
      'market', coalesce(u.market, 'PH'),
      'stage', g.st -> 'stage',
      'since', g.st -> 'since',
      'whose', g.st -> 'whose',
      'blocker', g.st -> 'blocker',
      'detail', g.st -> 'detail',
      'reach', g.st -> 'reach',
      'last_seen_at', g.st -> 'last_seen_at',
      'last_told_at', g.st -> 'last_told_at',
      'last_told_via', g.st -> 'last_told_via',
      'team_line', app_private.stage_team_line(g.st) || case when h.by_hand then ' Our reminders cannot reach them: write to them by hand.' else '' end,
      'request', case when g.st -> 'detail' ? 'request_id'
                      then jsonb_build_object('amount', g.st -> 'detail' -> 'amount', 'hold', g.st -> 'detail' -> 'hold') end,
      -- RISK HOOK (docs/RISK_GROUPS.md): for reading only. Never use it for the order, the stage or who is listed.
      'risk', app_private.stage_risk(u.id))
      -- for the daily post; only on the people it is about
      || jsonb_strip_nulls(jsonb_build_object('missing', w.missing, 'chat', w.chat))
      || case when h.by_hand then '{"write_by_hand": true}'::jsonb else '{}'::jsonb end
    order by case g.st ->> 'whose' when 'us' then 0 when 'system' then 1 when 'them' then 2 else 3 end,
             (g.st ->> 'since')::timestamptz nulls last), '[]'::jsonb)
    from span, staged g
    join public.users u on u.id = g.id
    -- their newest link is open and not answered a day after our last word, and none of the ways our reminders use is there
    cross join lateral (
      select g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('asked', 'papers')
         and not coalesce((g.st -> 'reach' ->> 'push')::boolean, false)
         and not coalesce((g.st -> 'reach' ->> 'messenger_open')::boolean, false)
         and not (coalesce((g.st -> 'reach' ->> 'telegram')::boolean, false) and u.notif_account_activity is distinct from false)
         and not coalesce((g.st -> 'reach' ->> 'email')::boolean, false)
         and coalesce((select k.status = 'open' and k.sent_at is not null and k.declined_at is null and k.expires_at > now()
                              and greatest(k.sent_at, k.reminded_at, k.last_call_at) <= now() - interval '24 hours'
                         from public.proof_requests k where k.user_id = u.id order by k.created_at desc limit 1), false) as by_hand) h
    -- 20261227140000: what is missing and what the chat says, for who stopped lately (the page shows the last 7 days)
    cross join lateral (
      select case when n.lately then app_private.stuck_missing_line(u.id, g.st) end as missing,
             case when n.lately then app_private.stuck_chat_line(u.id) end as chat
        from (select coalesce(app_private.stage_ts(g.st ->> 'since') >= now() - interval '8 days', true)
                 and g.st ->> 'stage' not in ('active', 'closed') as lately) n) w
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$$;
revoke all on function app_private.stuck_people_rows(integer) from public, anon, authenticated;

-- ── every 10 minutes ────────────────────────────────────────────────────────────────────────────────
do $$
begin
  perform cron.unschedule('stuck-chats-10min');
exception
  when others then null;
end $$;

select cron.schedule(
  'stuck-chats-10min',
  '3-59/10 * * * *',
  $cron$select app_private.pre_screening_call('{"stuck_people": "read", "start": true}'::jsonb)
         where exists (select 1 from public.stuck_chats_due(1)) or public.stuck_chats_to_tell() <> '[]'::jsonb$cron$
);
