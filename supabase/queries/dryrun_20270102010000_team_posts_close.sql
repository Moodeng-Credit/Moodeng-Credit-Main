-- DRY RUN of 20270102010000_team_posts_close. Changes nothing, posts nothing, edits nothing.
-- Run this ONE statement. The last line raises an error on purpose: everything is rolled back (the migration, the made-up rows and the calls to
-- the function too) and the answer comes back in the error text. It holds only counts and made-up names. Run it at a quiet moment: for a second or
-- two it holds the tables it puts a trigger on (it gives up after 3 seconds of waiting).
--
-- "triggers_added" MUST be 12 (0 when it ran already). "triggers_changed" MUST be 0: no trigger that was there reads differently or is gone.
-- "switch" MUST be false, "sweep_while_off" MUST say "switched off", "loud_rule_on" MUST be false, "in_dispatcher" MUST be true.
-- "functions" = lines of the four live functions that are new, and that are gone. Gone MUST be: telegram_outbox_try 1 (the end of the text, the
--    "about" comes after it), telegram_outbox_flush 1 (one "then" moved to its own line), emit_time_based_state_events 0, tell_requests_waiting 1 (telegram_outbox_add became telegram_outbox_ask).
-- "old_cards" = cards that were kept with their text before today and count now, and how many of them get "⌛ Open for 7 days" once it is switched on
--    (Facebook cards; the call cards and the "friend is missing" claims stay as they are), 15 every 10 minutes.
-- "closed" = one made-up decision of each kind, on rows made for a TEST account: the new first line of its post. null = still open: a mistake.
--    A text that starts with "error" = that step could not be tried here.
-- "jobs" = close_posts jobs these put in the outbox. "calls" = calls to the function that would have gone out for them.
-- "asks_again" = closed lines that match a NEEDS YOU rule. MUST be 0.
-- "open_now" = rows of team_posts_open() per kind, before the sweep.
do $do$
declare
  v_trg jsonb;
  v_fn jsonb;
  v_before int;
  v_user uuid;
  v_doc uuid;
  v_screen uuid;
  v_link uuid;
  v_loan uuid;
  v_mark bigint;
  v_closed jsonb := '{}';
  v_out jsonb;
  v_switch jsonb;
  v_off jsonb;
  c_fn constant text[] := array['private.telegram_outbox_try(bigint)', 'private.telegram_outbox_flush()', 'private.emit_time_based_state_events()', 'app_private.tell_requests_waiting(boolean)'];
  c_tables constant regclass[] := array['public.income_documents', 'public.pre_screenings', 'public.proof_requests', 'public.loans', 'public.loan_extensions',
    'public.users', 'public.messenger_contacts', 'public.used_payment_hashes', 'public.admin_message_refs']::regclass[];
begin
  set local lock_timeout = '3s';
  select coalesce(jsonb_object_agg(t.tgrelid::regclass || '.' || t.tgname, pg_get_triggerdef(t.oid) || t.tgenabled::text), '{}') into v_trg from pg_trigger t where t.tgrelid = any (c_tables) and not t.tgisinternal;
  select jsonb_object_agg(f, pg_get_functiondef(f::regprocedure)) into v_fn from unnest(c_fn) f;
  select count(*) into v_before from public.admin_message_refs;
  execute $mig$
-- The team's posts: a post that asked for someone stops asking once the thing is done, wherever it was done (2027-01-01, round 2).
--
-- HOW. Every post that asks is remembered in public.admin_message_refs when it goes out (_shared/postedCard.ts): its place, its text, what it is
-- about. Whoever decides, and wherever, a row in the database changes. A trigger on that row asks app_private.team_post_outcome what became of the
-- post and, when it is over, puts one job in private.telegram_outbox. The function security-heartbeat then edits the post (closePosts.ts).
--   app_private.team_post_outcome(ref)   the ONE place that says when a post is over and what its first line becomes
--   app_private.close_team_posts(ids)    writes the new first line on the row and queues the edit
--   app_private.tg_close_team_posts()    the triggers; an error in it is only a warning, never a failed decision
--   app_private.team_posts_sweep()       every 10 minutes: what no trigger saw, and posts that are open for 7 days
-- SWITCH: telegram_bot_settings.team_posts_close. It ships OFF, and a row that is missing or can not be read is OFF too. On: set "on" to true.
--
-- STATE of a post (admin_message_refs.state):
--   open      it asks for someone
--   old       it asked for 7 days: no mark any more, but its text and ALL its buttons stay, and a decision still closes it
--   again     the decision was taken back: text and buttons are back, and it asks again
--   over      the thing is done      newer     a newer post speaks for it      stamped   its own card wrote the outcome (adminCards.ts)
--   app_private.team_posts_open()        every post that still asks for someone. Read only
--
-- APPLY THIS BEFORE the functions are uploaded: they save to the new columns. Nothing is posted by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1. What we keep of a post ──────────────────────────────────────────────────
alter table public.admin_message_refs
  add column if not exists user_id uuid,                          -- who it is about
  add column if not exists asks boolean not null default false,   -- somebody has to do something
  add column if not exists state text not null default 'open' check (state in ('open', 'old', 'again', 'over', 'newer', 'stamped')),
  add column if not exists close_line text,                       -- its new first line; null = never changed
  add column if not exists close_detail text,
  add column if not exists close_at timestamptz,                  -- when that was known
  add column if not exists closed_at timestamptz,                 -- when the post was edited
  add column if not exists rewrite boolean not null default false; -- we changed it before: a tap's own text on top of ours does not stand
create index if not exists admin_message_refs_open on public.admin_message_refs (created_at) where asks and state in ('open', 'old', 'again');
create index if not exists admin_message_refs_open_user on public.admin_message_refs (user_id) where asks;
-- What a post the database sends itself is about, so its place is kept too.
alter table private.telegram_outbox add column if not exists about jsonb;

-- "names" = how a login name is said in a post: starts with the key → the name.
insert into public.telegram_bot_settings (key, value)
values ('team_posts_close', '{"on": false, "days": 7, "per_run": 15, "names": {"georgemlerner": "George", "Emma_Moodeng": "Emma"}}')
on conflict (key) do nothing;

create or replace function app_private.team_posts_close_set(p_key text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
begin
  return (select s.value::jsonb -> p_key from public.telegram_bot_settings s where s.key = 'team_posts_close');
exception when others then return null; -- not readable = the values in the code
end;
$function$;

-- ── 2. Words ───────────────────────────────────────────────────────────────────
-- " by George", " by our rule", or nothing when nobody is named.
create or replace function app_private.team_post_by(p_by text) returns text
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v text := btrim(coalesce(p_by, ''));
  r record;
begin
  if v ~* '^auto' then return ' by our rule'; end if;
  if v ~ '^AI( |$)' then return ' by our AI'; end if;
  if v ~ '^Papers ' then return ' by the app'; end if;
  v := btrim(regexp_replace(regexp_replace(v, '\s*\(.*$', ''), '^@', ''));
  if v = '' or lower(v) in ('team', 'telegram', 'discord', 'admin', 'system') then return ''; end if;
  for r in select n.key, n.value from jsonb_each_text(coalesce(app_private.team_posts_close_set('names'), '{}'::jsonb)) n loop
    if starts_with(lower(v), lower(r.key)) then return ' by ' || r.value; end if;
  end loop;
  return ' by ' || left(v, 40);
end;
$function$;

-- Was this a person of the team? A rule, an AI, the app, the borrower and "nobody knows" are not.
create or replace function app_private.team_post_person(p_by text) returns boolean
 language sql immutable set search_path to ''
as $function$
  select coalesce(btrim(p_by), '') <> '' and btrim(p_by) !~* '^(auto|AI( |$)|Papers |Signed by them|Betting rule|Email$|(team|telegram|discord|admin|system)$)'
$function$;

create or replace function app_private.team_post_name(p_user uuid) returns text
 language sql stable security definer set search_path to ''
as $function$
  select left(coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), nullif(btrim(u.username), '')), 60)
    from public.users u where u.id = p_user
$function$;

-- ── 3. When is it over ─────────────────────────────────────────────────────────
-- Each answers {"line": …, "detail": …} or null = still open.

-- A yes or a no for the person, given after the post went out, and still standing (somebody who was let back in is not turned down).
-- p_which: 'any' = every decision; 'no' = only a no; 'person' = every no, but a yes only when a person gave it ("please look" posts: a rule's yes is
-- nobody looking).
create or replace function app_private.team_post_person_outcome(p_user uuid, p_since timestamptz, p_which text default 'any') returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_now text := (select u.loan_access_status::text from public.users u where u.id = p_user);
  v_yes_by text;
  r record;
begin
  -- Who said yes: state_events only knows "system" for most of them.
  select x.by_name into v_yes_by from (
    select d.by_name, d.at from public.loan_decisions d where d.user_id = p_user and d.what = 'loan_yes' and d.at > p_since
    union all
    select q.decided_by, q.decided_at from public.loan_access_requests q where q.user_id = p_user and q.status::text = 'approved' and q.decided_at > p_since
  ) x order by app_private.team_post_person(x.by_name) desc, x.at desc limit 1;
  for r in
    select e.created_at as at, e.to_state as said, case e.to_state when 'approved' then coalesce(v_yes_by, e.actor) else e.actor end as by_name
      from public.state_events e
     where e.user_id = p_user and e.kind = 'loan_access' and e.to_state in ('approved', 'rejected') and e.to_state = v_now and e.created_at > p_since
    union all
    select s.team_decided_at, s.team_decision, s.team_decided_by from public.pre_screenings s
     where s.user_id = p_user and s.team_decision is not null and s.team_decided_at > p_since
     order by at desc
  loop
    continue when r.said in ('approved', 'good') and (p_which = 'no' or (p_which = 'person' and not app_private.team_post_person(r.by_name)));
    -- Turned down on the pre-screening and let back in since.
    continue when r.said = 'not_fit' and v_now is distinct from 'rejected' and exists (select 1 from public.state_events e
      where e.user_id = p_user and e.kind = 'loan_access' and e.from_state = 'rejected' and e.created_at > r.at);
    return jsonb_build_object('line', case r.said when 'approved' then '✅ Approved for a loan' when 'rejected' then '❌ Turned down' when 'good' then '✅ Yes for a call'
      else '❌ Not a fit' end || app_private.team_post_by(r.by_name));
  end loop;
  return null;
end;
$function$;

-- The request a post held up: nobody has to clear the way for it any more. Only kept on a post while the request was off the board.
create or replace function app_private.team_post_loan_outcome(p_loan uuid) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
declare l record;
begin
  if p_loan is null then return null; end if;
  select x.loan_status::text as status, x.funded_at, x.on_hold_since into l from public.loans x where x.id = p_loan;
  if not found then return jsonb_build_object('line', '🗑 The request was removed'); end if;
  if l.funded_at is not null or l.status <> 'Requested' then return jsonb_build_object('line', '✅ The loan was funded'); end if;
  if l.on_hold_since is null then return jsonb_build_object('line', '✅ The request went on the board'); end if;
  return null;
end;
$function$;

-- A proof link. p_send = the send the post is about: after another one, the post below speaks for it.
create or replace function app_private.team_post_link_outcome(p_link uuid, p_send integer) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
declare q record;
begin
  if p_link is null then return null; end if;
  select x.status, x.review, x.review_note, x.reviewed_by, x.submit_count into q from public.proof_requests x where x.id = p_link;
  if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
  if q.status = 'reviewed' and q.review = 'ok' then
    return jsonb_build_object('line', case
      when q.reviewed_by ~ '^Papers ' then '✅ Closed by the app, the papers are fine'
      when q.reviewed_by = 'Signed by them' then '✅ Signed by them'
      else '✅ Marked OK' || app_private.team_post_by(q.reviewed_by) end);
  end if;
  if q.status = 'reviewed' and q.review is null then return jsonb_build_object('line', '✅ Looked at' || app_private.team_post_by(q.reviewed_by)); end if;
  if q.review = 'ask_again' and q.status in ('open', 'reviewed') then
    return jsonb_build_object('line', '↩️ Sent back to them' || app_private.team_post_by(q.reviewed_by), 'detail', nullif(left(btrim(q.review_note), 200), ''));
  end if;
  if q.status = 'open' then return jsonb_build_object('line', '↩️ Open for them again'); end if;
  if p_send is not null and q.submit_count > p_send then return jsonb_build_object('line', '⬇️ They sent more, see the newer post'); end if;
  return null;
end;
$function$;

create or replace function app_private.team_post_uuid(p text) returns uuid
 language sql immutable set search_path to ''
as $function$ select case when p ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p::uuid end $function$;

-- {"line", "detail"} = close it like this. {"silent": true} = its own stamp is on it already (adminCards.ts), only stop counting it. null = open.
create or replace function app_private.team_post_outcome(p public.admin_message_refs) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  x jsonb := coalesce(p.original_payload, '{}'::jsonb);
  v_id uuid := app_private.team_post_uuid(split_part(p.ref_id, ':', 1));
  v_send integer := case when x->>'send' ~ '^[0-9]{1,6}$' then (x->>'send')::integer end;
  v_tx text := lower(nullif(x->>'tx', ''));
  r record;
  o jsonb;
begin
  -- A post that asks for nobody stays as it is. Only a paper card keeps its buttons after "sent back", so a later yes or no closes it.
  if not p.asks and p.kind <> 'paper' then return null; end if;

  if p.kind = 'paper' then
    select d.decision, d.decided_by, d.decision_reason, d.verdict, d.user_id, d.file_hashes into r from public.income_documents d where d.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.decision = 'approved' then return jsonb_build_object('line', '✅ Approved' || app_private.team_post_by(r.decided_by)); end if;
    if r.decision = 'declined' then
      return jsonb_build_object('line', '❌ Declined' || app_private.team_post_by(r.decided_by), 'detail', 'Reason: ' || nullif(left(btrim(r.decision_reason), 300), ''));
    end if;
    if not p.asks then return null; end if;
    if r.verdict = 'resend' then return jsonb_build_object('line', '↩️ Sent back to them'); end if;
    if exists (select 1 from public.income_documents n where n.user_id = r.user_id and n.id <> v_id and n.created_at > p.created_at and n.file_hashes && r.file_hashes) then
      return jsonb_build_object('line', '⬇️ They sent it again, see the newer post');
    end if;
    return app_private.team_post_person_outcome(r.user_id, p.created_at, 'no');

  elsif p.kind = 'prescreen_card' then
    select s.team_decision, s.team_decided_by, s.team_reason, s.loan_no_call_at, s.loan_no_call_by, s.user_id into r from public.pre_screenings s where s.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.team_decision = 'not_fit' then
      return jsonb_build_object('line', '❌ Not a fit' || app_private.team_post_by(r.team_decided_by), 'detail', 'Reason: ' || nullif(left(btrim(r.team_reason), 200), ''));
    end if;
    -- Two different yeses: never one plain "approved".
    if r.loan_no_call_at is not null then return jsonb_build_object('line', '✅ Yes for a loan, no call' || app_private.team_post_by(r.loan_no_call_by)); end if;
    if r.team_decision = 'good' then return jsonb_build_object('line', '✅ Yes for a call' || app_private.team_post_by(r.team_decided_by)); end if;
    return app_private.team_post_person_outcome(r.user_id, p.created_at);

  elsif p.kind in ('proof_link', 'proof_read') then
    -- "applicant": an answer that waits for the yes or no for the person. That yes or no closes the link too, but it is what the team wants to read.
    return coalesce(case when (x->>'applicant')::boolean then app_private.team_post_person_outcome(p.user_id, p.created_at) end,
                    app_private.team_post_link_outcome(v_id, v_send), app_private.team_post_loan_outcome(app_private.team_post_uuid(x->>'loan')),
                    app_private.team_post_person_outcome(p.user_id, p.created_at, 'no'));

  elsif p.kind = 'request_open' then
    return coalesce(app_private.team_post_loan_outcome(v_id), app_private.team_post_link_outcome(app_private.team_post_uuid(x->>'link'), null),
                    app_private.team_post_person_outcome(p.user_id, p.created_at, 'no'));

  elsif p.kind = 'requests_wait' then
    -- request_waits is what tell_requests_waiting told and still waits: it takes a decided one off every 10 minutes.
    if exists (select 1 from app_private.request_waits w where x->'loans' ? w.loan_id::text) then return null; end if;
    if jsonb_array_length(coalesce(x->'loans', '[]'::jsonb)) = 1 then
      return coalesce(app_private.team_post_loan_outcome(app_private.team_post_uuid(x->'loans'->>0)), jsonb_build_object('line', '✅ Decided'));
    end if;
    return jsonb_build_object('line', '✅ All of these are decided');

  elsif p.kind in ('call_soon', 'in_call') then
    select u.video_call_outcome::text as said, u.video_call_starts_at as at, u.video_call_timezone into r from public.users u where u.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.said in ('attended', 'no_show') and (r.at is null or r.at is not distinct from (x->>'starts')::timestamptz) then
      return jsonb_build_object('line', case r.said when 'attended' then '✅ They came to the call' else '🚫 They did not come' end);
    end if;
    if r.at is null then return jsonb_build_object('line', '🗑 The call was cancelled'); end if;
    if r.at is distinct from (x->>'starts')::timestamptz then
      return jsonb_build_object('line', '📅 The call moved to ' || to_char(r.at at time zone 'Asia/Bangkok', 'Dy FMDD Mon, HH24:MI') || ' Bangkok');
    end if;
    if r.at < now() - interval '2 hours' then return jsonb_build_object('line', '⌛ The call time is over'); end if;
    return null;

  elsif p.kind in ('help', 'cashout_help') then
    if exists (select 1 from public.messenger_contacts c where c.user_id = p.user_id and c.team_typed_at > p.created_at) then
      return jsonb_build_object('line', '✅ Answered in the Page inbox');
    end if;
    if exists (select 1 from public.messenger_contacts c join public.widget_conversations w on w.messenger_contact_id = c.contact_id
                where c.user_id = p.user_id and w.resolved_at > p.created_at) then
      return jsonb_build_object('line', '✅ The ticket is closed');
    end if;
    return null;

  elsif p.kind in ('person_decide', 'bets', 'file_find') then
    -- "Please look": over when a PERSON looked, or when the person is turned down. Never because a rule, an AI or the app was satisfied, and
    -- never because the link is open (the betting is often found while they still have to send something).
    return coalesce(app_private.team_post_person_outcome(p.user_id, p.created_at, 'person'), (
      select app_private.team_post_link_outcome(q.id, null) from public.proof_requests q
       where q.id = app_private.team_post_uuid(x->>'link') and q.review is not null and q.reviewed_at > p.created_at and app_private.team_post_person(q.reviewed_by)));

  elsif p.kind = 'id_declined' then
    if exists (select 1 from public.users u where u.id = v_id and (u.is_didit::text = 'ACTIVE' or lower(u.didit_id_status::text) = 'approved')) then
      return jsonb_build_object('line', '✅ ID check approved later');
    end if;
    return app_private.team_post_person_outcome(v_id, p.created_at, 'no');

  elsif p.kind = 'money' then
    if x->>'waits' = 'booked' then
      -- A payment spends more than its transaction hash, and one from a smart wallet not even that: its operation and a key of its own
      -- (paymentTransfers.ts). The note brings all of them ("spends"). Only what was booked after the note: some say "probably counted already".
      if exists (select 1 from public.used_payment_hashes h where h.created_at > p.created_at and (h.hash = v_tx or coalesce(x->'spends', '[]'::jsonb) ? h.hash)) then return jsonb_build_object('line', '✅ The payment is booked'); end if;
      if exists (select 1 from public.loans l where l.id = v_id and (l.refunded_at > p.created_at or l.offplatform_settled_at > p.created_at)) then
        return jsonb_build_object('line', '✅ The loan is settled');
      end if;
    elsif x->>'waits' = 'due' then
      if exists (select 1 from public.loan_extensions e where e.loan_id = v_id and e.created_at > p.created_at) then return jsonb_build_object('line', '✅ The due date was moved'); end if;
    elsif x->>'waits' = 'limit' then
      select u.cs into r from public.users u where u.id = p.user_id and u.cs > coalesce((x->>'cs')::integer, 2147483647);
      if found then return jsonb_build_object('line', '✅ The limit is $' || r.cs || ' now'); end if;
      return app_private.team_post_person_outcome(p.user_id, p.created_at, 'no');
    end if;
    -- No "waits" = money somebody has to send back, or a loan to make by hand. No row says that it was done, so only a person closes it:
    -- select app_private.close_team_posts(array['<id>'::uuid], '✅ Done');
    return null;

  -- The cards of adminCards.ts: a decision stamps them by itself. Some keep their row after the stamp ("rejected for now"), and then the 7 days
  -- must not write over it.
  elsif p.kind = 'messenger' then
    if exists (select 1 from public.users u where u.id = v_id and u.messenger_verified_at is not null) then return '{"silent": true}'::jsonb; end if;
  elsif p.kind = 'loan_access' then
    if exists (select 1 from public.state_events e where e.user_id = v_id and e.created_at > p.created_at
                  and ((e.kind = 'loan_access' and e.to_state in ('approved', 'rejected')) or (e.kind = 'video_call' and e.to_state = 'no_show')))
       or exists (select 1 from public.users u where u.id = v_id and u.loan_access_status::text in ('approved', 'rejected')) then
      return '{"silent": true}'::jsonb;
    end if;
  elsif p.kind in ('kyc_tries', 'kyc_review') then
    if exists (select 1 from public.users u where u.id = v_id and u.is_didit::text = 'ACTIVE') then return '{"silent": true}'::jsonb; end if;
  end if;
  return null;
end;
$function$;

-- The same, and one row whose saved facts can not be read never stops the others.
create or replace function app_private.team_post_outcome_safe(p public.admin_message_refs) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
begin
  return app_private.team_post_outcome(p);
exception when others then
  raise warning 'team_post_outcome(% %): %', p.kind, p.id, sqlerrm;
  return null;
end;
$function$;

-- ── 4. Closing ─────────────────────────────────────────────────────────────────
-- Writes the new first line on each of these posts that is over, and queues their edits. A post that was over and is not any more is opened again.
-- Returns how many change. p_line + p_state = a line of our own instead (open too long, a newer post, closed by hand).
create or replace function app_private.close_team_posts(p_ids uuid[], p_line text default null, p_state text default 'over') returns integer
 language plpgsql security definer set search_path to ''
as $function$
declare
  r public.admin_message_refs;
  o jsonb;
  v_state text;
  v_line text;
  v_name text;
  v_ids uuid[] := '{}';
  i integer;
begin
  -- Only a clear yes switches it on.
  if coalesce(cardinality(p_ids), 0) = 0 or app_private.team_posts_close_set('on') is distinct from 'true'::jsonb then return 0; end if;
  for r in select * from public.admin_message_refs a where a.id = any (p_ids) and a.channel = 'telegram' order by a.created_at for update skip locked loop
    begin
      v_state := p_state;
      o := case when p_line is null then app_private.team_post_outcome(r) else jsonb_build_object('line', p_line) end;
      if o is null then
        continue when r.state <> 'over';
        v_state := 'again';
        o := jsonb_build_object('line', case when r.asks then '↩️ Open again' else '↩️ As it was before' end);
      end if;
      if coalesce((o->>'silent')::boolean, false) then
        update public.admin_message_refs set state = 'stamped', close_line = 'stamped', close_at = now(), closed_at = now() where id = r.id;
        continue;
      end if;
      v_name := coalesce(nullif(btrim(r.original_payload->>'name'), ''), app_private.team_post_name(r.user_id));
      v_line := left((o->>'line') || coalesce(' · ' || v_name, ''), 250);
      continue when r.close_line is not distinct from v_line and r.state = v_state; -- it says so already, or is about to
      update public.admin_message_refs set state = v_state, close_line = v_line, close_detail = o->>'detail', close_at = now(), closed_at = null,
             rewrite = r.rewrite or r.state in ('old', 'again')
       where id = r.id;
      v_ids := v_ids || r.id;
    exception when others then
      raise warning 'close_team_posts(% %): %', r.kind, r.id, sqlerrm;
    end;
  end loop;
  -- One edit a second: 15 posts a call is a call that ends in time.
  for i in 0 .. (cardinality(v_ids) - 1) / 15 loop
    exit when cardinality(v_ids) = 0;
    perform private.telegram_outbox_add('close_posts', '-', jsonb_build_object('refs', to_jsonb(v_ids[i * 15 + 1 : i * 15 + 15]))::text);
  end loop;
  return cardinality(v_ids);
end;
$function$;

-- From the live definition; my lines are marked.
create or replace function private.telegram_outbox_try(p_id bigint)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
   v_row private.telegram_outbox;
   v_chat text;
   v_url text;
   v_key text;
   v_admin text;
   v_request bigint;
   v_result text;
begin
   select * into v_row from private.telegram_outbox where id = p_id and sent_at is null for update;
   if not found then return; end if;
   v_chat := private.telegram_chat(v_row.chat_key);
   if v_row.kind = 'close_posts' then v_chat := '-'; end if; -- 20270102010000: an edit of posts, each in its own chat
   select nullif(btrim(s.decrypted_secret), '') into v_url from vault.decrypted_secrets s where s.name = 'SUPABASE_PROJECT_URL' limit 1;
   select nullif(btrim(s.decrypted_secret), '') into v_key from vault.decrypted_secrets s where s.name = 'SUPABASE_SECRET_KEY' limit 1;
   select nullif(btrim(s.decrypted_secret), '') into v_admin from vault.decrypted_secrets s where s.name = 'ADMIN_API_TOKEN' limit 1;
   if v_chat is null then
      v_result := 'no chat set';
   elsif v_url is null or v_key is null or v_admin is null then
      v_result := 'no server address or key';
   elsif v_row.kind = 'close_posts' then -- 20270102010000
      v_request := net.http_post( -- 20270102010000
         url := v_url || '/functions/v1/security-heartbeat', -- 20270102010000
         headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'X-Admin-Token', v_admin), -- 20270102010000
         body := v_row.body::jsonb || jsonb_build_object('action', 'close_posts'), -- 20270102010000
         timeout_milliseconds := 110000); -- 20270102010000
   else
      v_request := net.http_post(
         url := v_url || '/functions/v1/security-heartbeat',
         headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'X-Admin-Token', v_admin),
         body := jsonb_build_object('action', 'team_post', 'chat_id', v_chat, 'text',
            left(v_row.body, 3900)
            || case when v_row.created_at < now() - interval '1 hour'
                    then E'\n(Sent late: this happened ' || to_char(v_row.created_at at time zone 'Asia/Bangkok', 'FMDD Mon HH24:MI') || ' Bangkok time.)'
                    else '' end)
            || case when v_row.about is null then '{}'::jsonb else jsonb_build_object('about', v_row.about) end, -- 20270102010000: its place is kept
         timeout_milliseconds := 15000);
   end if;
   update private.telegram_outbox
      set tries = tries + 1, last_try_at = now(), request_id = v_request, last_result = v_result
    where id = p_id;
end;
$function$;

-- From the live definition; my lines are marked. An edit that can not be made is given up after 5 tries, 5 minutes apart, so it is over before
-- telegram_outbox_waiting counts it (an hour). Every other kind is tried for ever, as before.
create or replace function private.telegram_outbox_flush()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
   r private.telegram_outbox;
   v_status int;
   v_content text;
   v_error text;
   v_sent int := 0;
   v_again int := 0;
begin
   for r in select * from private.telegram_outbox where sent_at is null order by id limit 50 for update skip locked loop
      if r.request_id is not null then
         select a.status_code, a.content, a.error_msg into v_status, v_content, v_error
           from net._http_response a where a.id = r.request_id;
         if found then
            if v_status = 200 and v_content ~ '"ok"\s*:\s*true' then
               update private.telegram_outbox set sent_at = now(), last_result = 'ok' where id = r.id;
               v_sent := v_sent + 1;
               continue;
            end if;
            update private.telegram_outbox
               set last_result = coalesce(v_status::text || ' ' || coalesce(substring(v_content from '"description"\s*:\s*"([^"]{0,150})'), ''),
                                          'no answer')
             where id = r.id;
         elsif r.last_try_at > now() - interval '2 minutes' then
            continue; -- still on its way
         else
            update private.telegram_outbox set last_result = 'answer not found' where id = r.id;
         end if;
      end if;
      if r.kind = 'close_posts' and r.tries >= 5 then -- 20270102010000
         update private.telegram_outbox set sent_at = now(), last_result = 'gave up: ' || coalesce(last_result, 'no answer') where id = r.id; -- 20270102010000
         continue; -- 20270102010000
      end if; -- 20270102010000
      -- 3 tries close together, then one an hour (55 minutes, so a 5-minute tick never skips the hour).
      if r.tries >= 3 and r.last_try_at > now() - interval '55 minutes'
         and r.kind <> 'close_posts' -- 20270102010000
      then
         continue;
      end if;
      perform private.telegram_outbox_try(r.id);
      v_again := v_again + 1;
   end loop;
   delete from private.telegram_outbox where sent_at < now() - interval '30 days';
   return jsonb_build_object('sent', v_sent, 'tried', v_again);
end;
$function$;

-- telegram_outbox_add for a post that asks for someone: p_about = {"kind", "ref", "user", "name", …}.
create or replace function private.telegram_outbox_ask(p_kind text, p_chats text, p_text text, p_about jsonb) returns bigint
 language plpgsql security definer set search_path to ''
as $function$
declare v_id bigint;
begin
  if nullif(btrim(p_text), '') is null then
    raise warning 'telegram_outbox_ask: empty text (%)', p_kind;
    return null;
  end if;
  insert into private.telegram_outbox (kind, chat_key, body, about) values (p_kind, p_chats, p_text, p_about) returning id into v_id;
  begin
    perform private.telegram_outbox_try(v_id);
  exception when others then
    raise warning 'telegram_outbox_ask: first try failed for %: %', v_id, sqlerrm;
  end;
  return v_id;
end;
$function$;

-- ── 5. A post is remembered ────────────────────────────────────────────────────
-- Adds what the sender does not know: who it is about (old kinds are kept under the person's id), and for a link the request it holds up.
create or replace function app_private.tg_team_post_kept() returns trigger
 language plpgsql security definer set search_path to ''
as $function$
begin
  if new.channel <> 'telegram' then return new; end if;
  if new.kind in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review', 'referral_claim', 'reminder_answer') then new.asks := true; end if;
  if new.user_id is null and new.kind in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review') then new.user_id := app_private.team_post_uuid(new.ref_id); end if;
  if new.asks and new.user_id is not null and new.kind in ('proof_link', 'proof_read') then
    new.original_payload := coalesce(new.original_payload, '{}'::jsonb) || coalesce((
      select jsonb_build_object('loan', l.id) from public.loans l
       where l.borrower_user_id = new.user_id and l.loan_status::text = 'Requested' and l.funded_at is null and l.on_hold_since is not null
       order by l.created_at desc limit 1), '{}'::jsonb);
  end if;
  -- The send a post about a link is about: after another send the newer post speaks, and this one is not opened again.
  if new.kind = 'proof_link' and not coalesce(new.original_payload, '{}'::jsonb) ? 'send' then
    new.original_payload := coalesce(new.original_payload, '{}'::jsonb) || coalesce((
      select jsonb_build_object('send', q.submit_count) from public.proof_requests q where q.id = app_private.team_post_uuid(new.ref_id)), '{}'::jsonb);
  end if;
  if new.kind = 'money' and new.original_payload->>'waits' = 'limit' and new.user_id is not null then
    new.original_payload := new.original_payload || jsonb_build_object('cs', (select u.cs from public.users u where u.id = new.user_id));
  end if;
  return new;
exception when others then
  raise warning 'tg_team_post_kept(%): %', new.kind, sqlerrm;
  return new;
end;
$function$;
drop trigger if exists team_post_kept on public.admin_message_refs;
create trigger team_post_kept before insert on public.admin_message_refs for each row execute function app_private.tg_team_post_kept();

-- The same thing asked again in the same group: the older post points to the newer one.
create or replace function app_private.tg_team_post_newer() returns trigger
 language plpgsql security definer set search_path to '' set lock_timeout to '1s'
as $function$
begin
  perform app_private.close_team_posts(array(
    select a.id from public.admin_message_refs a
     where a.kind = new.kind and a.ref_id = new.ref_id and a.channel = 'telegram' and a.chat_id = new.chat_id
       and a.id <> new.id and a.message_id <> new.message_id and a.created_at <= new.created_at and a.asks and a.state in ('open', 'old', 'again')), '⬇️ See the newer post below', 'newer');
  return null;
exception when others then
  raise warning 'tg_team_post_newer(%): %', new.kind, sqlerrm;
  return null;
end;
$function$;
drop trigger if exists team_post_newer on public.admin_message_refs;
create trigger team_post_newer after insert on public.admin_message_refs for each row
  when (new.asks and new.channel = 'telegram' and new.kind in ('paper', 'proof_link', 'request_open', 'requests_wait', 'call_soon', 'in_call', 'help',
        'cashout_help', 'id_declined', 'money', 'person_decide'))
  execute function app_private.tg_team_post_newer();

-- ── 6. Something was decided ───────────────────────────────────────────────────
-- One function for all tables. It finds the posts by index, and asks team_post_outcome about those only.
create or replace function app_private.tg_close_team_posts() returns trigger
 language plpgsql security definer set search_path to '' set lock_timeout to '1s'
as $function$
declare
  v_ids uuid[];
  v_screen public.pre_screenings;
  v_user uuid;
  v_key text;
  v_back boolean := false;
  -- The kinds a yes or a no for the person can end, so taking it back can open them again.
  c_back constant text[] := array['paper', 'prescreen_card', 'proof_link', 'proof_read', 'request_open', 'person_decide', 'bets', 'file_find', 'id_declined'];
begin
  if tg_table_name = 'income_documents' then
    select array_agg(a.id) into v_ids from public.admin_message_refs a where a.kind = 'paper' and a.ref_id = new.id::text;

  elsif tg_table_name = 'pre_screenings' then
    v_screen := new;
    -- A card from before its text was kept: its place is known, so it is remembered now. No text = only its buttons go (closePosts.ts).
    v_back := v_screen.team_decision is null;
    if not v_back and v_screen.team_card->>'chat' is not null and v_screen.team_card->>'msg' ~ '^[0-9]+$'
       and not exists (select 1 from public.admin_message_refs a where a.kind = 'prescreen_card' and a.ref_id = v_screen.id::text) then
      insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, user_id, asks, original_payload, created_at)
      values ('prescreen_card', v_screen.id::text, 'telegram', v_screen.team_card->>'chat', v_screen.team_card->>'msg', v_screen.user_id, true,
              jsonb_build_object('name', left(v_screen.name, 60), 'links', jsonb_build_array(jsonb_build_array(jsonb_build_object(
                'text', '▶️ Watch the answers', 'url', 'https://moodeng.app/admin/pre-screening?screen=' || v_screen.id))
                || case when v_screen.user_id is null then '[]'::jsonb
                        else jsonb_build_array(jsonb_build_object('text', '👤 Open profile', 'url', 'https://moodeng.app/admin/user/' || v_screen.user_id)) end)),
              coalesce(v_screen.graded_at, v_screen.created_at));
    end if;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where (a.kind = 'prescreen_card' and a.ref_id = v_screen.id::text)
        or (a.user_id = v_screen.user_id and a.asks and (a.state in ('open', 'old', 'again')
            or (v_back and a.state = 'over' and a.kind = any (c_back) and a.created_at > now() - interval '30 days')));

  elsif tg_table_name = 'proof_requests' then
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where (a.kind = 'proof_link' and a.ref_id = new.id::text)
        or (a.kind = 'proof_read' and a.ref_id in (select new.id::text || ':' || g from generate_series(1, least(greatest(new.submit_count, 1), 100)) g))
        or (a.user_id = new.user_id and a.asks and a.kind in ('request_open', 'person_decide', 'bets', 'file_find')
            and (a.state in ('open', 'old', 'again') or (a.state = 'over' and a.original_payload->>'link' = new.id::text)));

  elsif tg_table_name = 'loans' then
    v_user := case when tg_op = 'DELETE' then old.borrower_user_id else new.borrower_user_id end;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = v_user and a.asks and a.state in ('open', 'old', 'again') and a.kind in ('proof_link', 'proof_read', 'request_open', 'money');

  elsif tg_table_name = 'users' then
    -- Let back in (or a yes taken back): what that decision had closed in the last 30 days is looked at again.
    v_back := old.loan_access_status is distinct from new.loan_access_status and old.loan_access_status::text in ('approved', 'rejected');
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = new.id and a.asks and (a.state in ('open', 'old', 'again')
            or (v_back and a.state = 'over' and a.kind = any (c_back) and a.created_at > now() - interval '30 days')) and a.kind not in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review');

  elsif tg_table_name in ('messenger_contacts', 'loan_extensions') then
    if tg_table_name = 'messenger_contacts' then v_user := new.user_id;
    else select l.borrower_user_id into v_user from public.loans l where l.id = new.loan_id; end if;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = v_user and a.asks and a.state in ('open', 'old', 'again') and a.kind in ('help', 'cashout_help', 'money');

  elsif tg_table_name = 'used_payment_hashes' then
    v_key := new.hash;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.asks and a.state in ('open', 'old', 'again') and a.kind = 'money' and (lower(a.original_payload->>'tx') = v_key or a.original_payload->'spends' ? v_key);
  end if;
  perform app_private.close_team_posts(v_ids);
  return null;
exception when others then
  -- The decision counts, never the post. The sweep closes it a few minutes later.
  raise warning 'tg_close_team_posts(%): %', tg_table_name, sqlerrm;
  return null;
end;
$function$;

drop trigger if exists zz_close_team_posts on public.income_documents;
create trigger zz_close_team_posts after update of decision, verdict on public.income_documents for each row
  when (new.decision is distinct from old.decision or (new.verdict is distinct from old.verdict and new.verdict = 'resend'))
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.pre_screenings;
create trigger zz_close_team_posts after update of team_decision, loan_no_call_at on public.pre_screenings for each row
  when (new.team_decision is distinct from old.team_decision or (new.loan_no_call_at is not null and old.loan_no_call_at is null))
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.proof_requests;
create trigger zz_close_team_posts after update of status, review, reviewed_at, submit_count on public.proof_requests for each row
  when (new.status is distinct from old.status or new.review is distinct from old.review or new.reviewed_at is distinct from old.reviewed_at
        or new.submit_count is distinct from old.submit_count)
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.loans;
create trigger zz_close_team_posts after update of on_hold_since, loan_status, refunded_at, offplatform_settled_at on public.loans for each row
  when ((new.on_hold_since is null and old.on_hold_since is not null) or new.loan_status is distinct from old.loan_status
        or new.refunded_at is distinct from old.refunded_at or new.offplatform_settled_at is distinct from old.offplatform_settled_at)
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts_delete on public.loans;
create trigger zz_close_team_posts_delete after delete on public.loans for each row execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.loan_extensions;
create trigger zz_close_team_posts after insert on public.loan_extensions for each row execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.users;
create trigger zz_close_team_posts after update of video_call_starts_at, video_call_outcome, loan_access_status, is_didit, didit_id_status, cs on public.users for each row
  when (new.video_call_starts_at is distinct from old.video_call_starts_at or new.video_call_outcome is distinct from old.video_call_outcome
        or new.loan_access_status is distinct from old.loan_access_status or new.is_didit is distinct from old.is_didit
        or new.didit_id_status is distinct from old.didit_id_status or new.cs > old.cs)
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.messenger_contacts;
create trigger zz_close_team_posts after update of team_typed_at on public.messenger_contacts for each row
  when (new.team_typed_at is distinct from old.team_typed_at and new.user_id is not null)
  execute function app_private.tg_close_team_posts();
drop trigger if exists zz_close_team_posts on public.used_payment_hashes;
create trigger zz_close_team_posts after insert on public.used_payment_hashes for each row execute function app_private.tg_close_team_posts();

-- ── 7. More days: the loan card stops saying OVERDUE ───────────────────────────
-- The loan cards are stamped through state_events (state-events-dispatch), so more days are one more state of the loan there.
create or replace function app_private.tg_loan_extended_event() returns trigger
 language plpgsql security definer set search_path to ''
as $function$
declare v_last text;
begin
  select e.to_state into v_last from public.state_events e where e.kind = 'loan' and e.ref_id = new.id::text order by e.id desc limit 1;
  if v_last = 'overdue' then
    perform private.log_state_event('loan', new.id::text, new.borrower_user_id, 'overdue', 'extended', null, jsonb_build_object(
      'due_date', new.due_date, 'tracking_id', new.tracking_id, 'lender', (select '@' || u.username from public.users u where u.id = new.lender_user_id)));
  end if;
  return null;
exception when others then
  raise warning 'tg_loan_extended_event(%): %', new.id, sqlerrm;
  return null;
end;
$function$;
drop trigger if exists zz_loan_extended_event on public.loans;
create trigger zz_loan_extended_event after update of due_date on public.loans for each row
  when (new.due_date > old.due_date and new.loan_status = 'Lent'::public.loan_status and new.repayment_status is distinct from 'Paid'::public.repayment_status)
  execute function app_private.tg_loan_extended_event();

-- From the live definition; my lines are marked. A loan that got more days can be overdue a second time.
create or replace function private.emit_time_based_state_events()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n integer := 0;
  m integer := 0;
begin
  insert into public.state_events (kind, ref_id, user_id, from_state, to_state, actor, meta)
  select 'loan', l.id::text, l.borrower_user_id,
         lower(coalesce(l.repayment_status::text, 'unpaid')), 'overdue', 'system',
         jsonb_build_object('due_date', l.due_date, 'tracking_id', l.tracking_id)
    from public.loans l
   where l.loan_status::text = 'Lent'
     and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
     and l.refunded_at is null
     and app_private.loan_past_due_at(l) <= now()
     and l.due_date > now() - interval '2 days'
     and not exists (
       select 1 from public.state_events e
        where e.kind = 'loan' and e.ref_id = l.id::text and e.to_state = 'overdue'
          and e.id > coalesce((select max(x.id) from public.state_events x where x.kind = 'loan' and x.ref_id = l.id::text and x.to_state = 'extended'), 0) -- 20270102010000
     );
  get diagnostics n = row_count;
  insert into public.state_events (kind, ref_id, user_id, from_state, to_state, actor, meta)
  select 'loan', l.id::text, l.borrower_user_id, 'requested', 'expired', 'system',
         jsonb_build_object('tracking_id', l.tracking_id)
    from public.loans l
   where l.loan_status::text = 'Requested'
     and l.created_at < now() - interval '7 days'
     and l.created_at > now() - interval '9 days'
     and not exists (
       select 1 from public.state_events e
        where e.kind = 'loan' and e.ref_id = l.id::text and e.to_state = 'expired'
     );
  get diagnostics m = row_count;
  return n + m;
end;
$function$;

-- ── 8. "A loan request waits for you": one open reminder ───────────────────────
-- From the live definition; my lines are marked.
create or replace function app_private.tell_requests_waiting(p_dry boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_first constant interval := interval '15 minutes';
  -- a little under 3 hours: the job comes every 10 minutes
  v_again constant interval := interval '2 hours 55 minutes';
  v_hour integer := extract(hour from now() at time zone 'Asia/Bangkok');
  v_ids uuid[];
  v_new integer;
  v_due integer;
  v_text text;
begin
  if not p_dry and coalesce((select lower(btrim(value)) from public.telegram_bot_settings where key = 'requests_waiting'), 'off') <> 'on' then
    return jsonb_build_object('skipped', 'switched off');
  end if;

  with w as materialized (select * from app_private.requests_waiting()),
  t as (select w.*, a.told_at, row_number() over (order by w.since, w.loan_id) as n
          from w left join app_private.request_waits a on a.loan_id = w.loan_id
         where a.loan_id is not null or w.since <= now() - v_first)
  select coalesce(array_agg(t.loan_id), '{}'),
         count(*) filter (where t.told_at is null),
         count(*) filter (where t.told_at <= now() - v_again and v_hour between 8 and 21),
         string_agg(t.n || '. ' || left(replace(t.name, '@', ''), 40) || E'\n' || replace(t.line, '@', '')
                    || E'\nhttps://moodeng.app/admin/requests?person=' || t.user_id, E'\n\n' order by t.n) filter (where t.n <= 8)
    into v_ids, v_new, v_due, v_text from t;

  if not p_dry then
    -- Decided, sent on, or their move now: the next time it is ours again it counts as new.
    delete from app_private.request_waits a where not a.loan_id = any (v_ids);
    begin -- 20270102010000: nothing of the last reminder waits any more → it says so
      perform app_private.close_team_posts(array(select a.id from public.admin_message_refs a where a.kind = 'requests_wait' and a.asks and a.state in ('open', 'old', 'again'))); -- 20270102010000
    exception when others then raise warning 'tell_requests_waiting: %', sqlerrm; end; -- 20270102010000
  end if;
  if cardinality(v_ids) = 0 then return jsonb_build_object('waiting', 0); end if;

  v_text := '🔔 ' || case when cardinality(v_ids) = 1 then 'A loan request waits for you' else cardinality(v_ids) || ' loan requests wait for you' end
    || E'\n\n' || v_text
    || case when cardinality(v_ids) > 8 then E'\n\n+' || (cardinality(v_ids) - 8) || ' more: https://moodeng.app/admin/requests' else '' end
    || E'\n\nI ask again every 3 hours (8 AM to 10 PM) until it is decided.';
  if p_dry then return jsonb_build_object('waiting', cardinality(v_ids), 'new', v_new, 'again', v_due, 'text', v_text); end if;
  if v_new + v_due = 0 then return jsonb_build_object('waiting', cardinality(v_ids)); end if;

  insert into app_private.request_waits (loan_id) select unnest(v_ids)
  on conflict (loan_id) do update set told_at = now(), times = app_private.request_waits.times + 1;
  perform private.telegram_outbox_ask('requests_waiting', 'requests_waiting_chat_id, team_group_chat_id', v_text, jsonb_build_object( -- 20270102010000
    'kind', 'requests_wait', 'ref', 'all', 'loans', to_jsonb(v_ids), -- 20270102010000
    'user', case when cardinality(v_ids) = 1 then (select l.borrower_user_id from public.loans l where l.id = v_ids[1]) end)); -- 20270102010000
  return jsonb_build_object('waiting', cardinality(v_ids), 'told', true);
end;
$function$;

-- ── 9. Nothing asks for ever ───────────────────────────────────────────────────
-- The kinds that lose their mark after some days. NOT here, on purpose: money somebody is owed or a claim somebody made never runs out
-- (money, referral_payout, interest_refund, affiliate_invoice, voucher, referral_claim), and loan cards are no question (loan). Call and
-- ID cards (loan_access, kyc_tries, kyc_review) change their own buttons as they go ("Showed up" turns into the yes or no for a loan): the
-- ageing edit is made from the card as it was first posted and would put the first buttons back, so they never age either.
create or replace function app_private.team_post_ages(p_kind text) returns boolean
 language sql immutable set search_path to ''
as $function$
  select p_kind in ('paper', 'prescreen_card', 'proof_link', 'proof_read', 'request_open', 'requests_wait', 'call_soon', 'in_call', 'help', 'cashout_help',
    'person_decide', 'bets', 'file_find', 'id_declined', 'security', 'messenger', 'reminder_answer')
$function$;

-- Every 10 minutes: first what is over and no trigger saw (a row that was deleted, a call 2 hours ago), then what is open too long. A few at a
-- time: Telegram takes about 20 changes a minute in one group. "Too long" is no decision: the post keeps its text and its buttons.
create or replace function app_private.team_posts_sweep() returns jsonb
 language plpgsql security definer set search_path to ''
as $function$
declare
  v_days integer := 7;
  v_max integer := 15;
  v_ids uuid[];
  v_done integer;
  v_old integer := 0;
begin
  if app_private.team_posts_close_set('on') is distinct from 'true'::jsonb then return jsonb_build_object('skipped', 'switched off'); end if;
  begin
    v_days := greatest(1, coalesce((app_private.team_posts_close_set('days'))::integer, 7));
    v_max := greatest(1, least(coalesce((app_private.team_posts_close_set('per_run'))::integer, 15), 50));
  exception when others then raise warning 'team_posts_sweep: days or per_run is not a number'; end;
  select array_agg(x.id) into v_ids from (
    select a.id from public.admin_message_refs a
     where a.asks and a.state in ('open', 'old', 'again') and a.channel = 'telegram' and app_private.team_post_outcome_safe(a) is not null
     order by a.created_at desc limit v_max) x;
  v_done := app_private.close_team_posts(v_ids);
  if v_done < v_max then
    select array_agg(x.id) into v_ids from (
      select a.id from public.admin_message_refs a
       where a.asks and a.state in ('open', 'again') and a.channel = 'telegram' and app_private.team_post_ages(a.kind)
         and case a.state when 'again' then a.close_at else a.created_at end < now() - make_interval(days => v_days)
         -- A card whose buttons we did not keep would lose them. Facebook's are known (closePosts.ts).
         and (a.kind not in ('loan_access', 'kyc_tries', 'kyc_review', 'reminder_answer') or a.original_payload ? 'keyboard')
         and app_private.team_post_outcome_safe(a) is null
       order by a.created_at desc limit v_max - v_done) x;
    v_old := app_private.close_team_posts(v_ids, '⌛ Open for ' || v_days || ' days, see Admin → Stuck people', 'old');
  end if;
  return jsonb_build_object('closed', v_done, 'too_old', v_old);
end;
$function$;

-- Cards that were remembered with their text before today (Facebook not confirmed, calls, ID tries) count from now on too.
update public.admin_message_refs a
   set asks = true,
       user_id = coalesce(a.user_id, case when a.kind in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review') then app_private.team_post_uuid(a.ref_id) end)
 where a.channel = 'telegram' and not a.asks and a.original_text is not null
   and a.kind in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review', 'referral_claim', 'reminder_answer');

-- The reads of a link that round 1 kept: the ones that say "your decision" ask for someone, and get the link button they went out with.
update public.admin_message_refs a
   set asks = true,
       user_id = coalesce(a.user_id, (select q.user_id from public.proof_requests q where q.id = app_private.team_post_uuid(split_part(a.ref_id, ':', 1)))),
       original_payload = coalesce(a.original_payload, '{}'::jsonb) || jsonb_build_object('send', split_part(a.ref_id, ':', 2),
         'links', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '👀 Review', 'url', 'https://moodeng.app/admin/proof-requests'))))
 where a.kind = 'proof_read' and a.channel = 'telegram' and not a.asks and a.state = 'open' and not coalesce(a.original_payload, '{}'::jsonb) ? 'links'
   and split_part(a.original_text, E'\n', 1) like '%· your decision%';

-- It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('team-posts-close-10min', '5-59/10 * * * *', 'select app_private.team_posts_sweep()');
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('team-posts-close-10min', 10, 5, null, '5-59/10 * * * *', 80)
    on conflict (jobname) do nothing;
    perform private.cron_fold('team-posts-close-10min');
  end if;
end;
$cron$;

-- ── 10. What is still open ─────────────────────────────────────────────────────
-- state: open, again (a decision was taken back), old (open too long, its mark is gone), "not edited" (over, but Telegram did not take the edit).
create or replace function app_private.team_posts_open()
 returns table (kind text, about text, user_id uuid, person text, chat_id text, team_group text, hours numeric, first_line text, state text)
 language sql stable security definer set search_path to ''
as $function$
  select a.kind, a.ref_id, a.user_id, coalesce(nullif(btrim(a.original_payload->>'name'), ''), app_private.team_post_name(a.user_id)), a.chat_id,
         (select string_agg(s.key, ', ' order by s.key) from public.telegram_bot_settings s where s.key like '%\_chat\_id' and btrim(s.value, E'" \n\r\t') = a.chat_id),
         round(extract(epoch from now() - a.created_at)::numeric / 3600, 1), left(split_part(a.original_text, E'\n', 1), 200),
         case when a.state in ('over', 'newer') then 'not edited' else a.state end
    from public.admin_message_refs a
   where a.asks and a.channel = 'telegram' and (a.state in ('open', 'again', 'old') or (a.state in ('over', 'newer') and a.closed_at is null and a.close_at < now() - interval '1 hour'))
   order by a.created_at
$function$;

-- ── 11. How loud ──────────────────────────────────────────────────────────────
-- The paper that waits closes now, so it may ask out loud. Switched off: a person switches it on when the senders are uploaded.
-- A post that is open again gets its mark back: an edit takes the level of its first line like a new post.
insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active, note)
select r.position, r.pattern, 'act', r.label, null, false, r.active, r.note
  from (values (29, '^👉 YOUR DECISION · ', 'papers that wait for a yes or no', false, 'proofPost.ts. Closed by app_private.team_post_outcome'),
               (29, '^↩️ Open again', 'decisions taken back', true, 'closePosts.ts, edits only')) as r(position, pattern, label, active, note)
 where not exists (select 1 from public.team_post_rules t where t.pattern = r.pattern);

-- ── 12. Who may call these ─────────────────────────────────────────────────────
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'app_private' and p.proname in ('team_posts_close_set', 'team_post_by', 'team_post_person', 'team_post_name', 'team_post_outcome_safe', 'team_post_ages', 'team_post_person_outcome', 'team_post_loan_outcome',
             'team_post_link_outcome', 'team_post_uuid', 'team_post_outcome', 'close_team_posts', 'tg_team_post_kept', 'tg_team_post_newer', 'tg_close_team_posts',
             'tg_loan_extended_event', 'team_posts_sweep', 'team_posts_open', 'tell_requests_waiting'))
       or (n.nspname = 'private' and p.proname in ('telegram_outbox_ask', 'telegram_outbox_try', 'telegram_outbox_flush', 'emit_time_based_state_events')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function app_private.team_posts_open() to service_role;

  $mig$;
  v_switch := (select value::jsonb from public.telegram_bot_settings where key = 'team_posts_close');
  v_off := app_private.team_posts_sweep();
  -- On for the made-up decisions below only: this is undone too.
  update public.telegram_bot_settings set value = '{"on": true}' where key = 'team_posts_close';
  select coalesce(max(id), 0) into v_mark from private.telegram_outbox;
  create temp table dry_open on commit drop as select o.kind, count(*) as n from app_private.team_posts_open() o group by 1;

  -- A test account nobody decided on, never a real person.
  select u.id into v_user from public.users u where u.is_test and u.loan_access_status::text not in ('approved', 'rejected') and u.video_call_starts_at is null
    and not exists (select 1 from public.admin_message_refs a where a.user_id = u.id) order by u.created_at desc limit 1;
  if v_user is null then raise exception 'DRYRUN no test account to try it on'; end if;

  begin
    insert into public.income_documents (user_id, files, status) values (v_user, '[]', 'done') returning id into v_doc;
    insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, user_id, asks) values ('paper', v_doc::text, 'telegram', '-1', '1', 'x', v_user, true);
    update public.income_documents set decision = 'approved', decided_by = 'auto (dry run)', decided_at = now() where id = v_doc;
    v_closed := v_closed || jsonb_build_object('paper', (select close_line from public.admin_message_refs where kind = 'paper' and ref_id = v_doc::text));
    update public.income_documents set decision = null, decided_by = null where id = v_doc;
    v_closed := v_closed || jsonb_build_object('paper_taken_back', (select close_line from public.admin_message_refs where kind = 'paper' and ref_id = v_doc::text));
  exception when others then v_closed := v_closed || jsonb_build_object('paper', 'error: ' || sqlerrm); end;
  begin
    insert into public.pre_screenings (name, team_card) values ('Dry Run', '{"chat": "-1", "msg": 2}') returning id into v_screen;
    update public.pre_screenings set team_decision = 'not_fit', team_decided_by = 'Dry', team_decided_at = now() where id = v_screen;
    v_closed := v_closed || jsonb_build_object('prescreen_card_without_text', (select close_line from public.admin_message_refs where kind = 'prescreen_card' and ref_id = v_screen::text));
  exception when others then v_closed := v_closed || jsonb_build_object('prescreen_card_without_text', 'error: ' || sqlerrm); end;
  begin
    insert into public.proof_requests (user_id, items, status, submitted_at, submit_count) values (v_user, '[]', 'submitted', now(), 1) returning id into v_link;
    insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, user_id, asks) values
      ('proof_link', v_link::text, 'telegram', '-1', '3', 'x', v_user, true), ('proof_read', v_link || ':1', 'telegram', '-1', '4', 'x', v_user, true);
    update public.proof_requests set status = 'open', review = 'ask_again', reviewed_by = 'Papers ask again', reviewed_at = now() where id = v_link;
    v_closed := v_closed || jsonb_build_object('proof_link', (select close_line from public.admin_message_refs where kind = 'proof_link' and ref_id = v_link::text),
                                               'proof_read', (select close_line from public.admin_message_refs where kind = 'proof_read' and ref_id = v_link || ':1'));
  exception when others then v_closed := v_closed || jsonb_build_object('proof_link', 'error: ' || sqlerrm); end;
  begin
    select l.id into v_loan from public.loans l where l.is_test and l.loan_status::text = 'Requested' and l.funded_at is null order by l.created_at desc limit 1;
    insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, user_id, asks)
      select 'request_open', l.id::text, 'telegram', '-1', '5', 'x', l.borrower_user_id, true from public.loans l where l.id = v_loan;
    delete from public.loans where id = v_loan;
    v_closed := v_closed || jsonb_build_object('request_open', (select close_line from public.admin_message_refs where kind = 'request_open' and ref_id = v_loan::text and message_id = '5'));
  exception when others then v_closed := v_closed || jsonb_build_object('request_open', 'error: ' || sqlerrm); end;
  begin
    insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, user_id, asks, original_payload) values
      ('help', v_user::text, 'telegram', '-1', '6', 'x', v_user, true, '{}'), ('call_soon', v_user::text, 'telegram', '-1', '7', 'x', v_user, true, jsonb_build_object('starts', now()));
    insert into public.messenger_contacts (contact_id, user_id) values ('dry-run', v_user);
    update public.messenger_contacts set team_typed_at = now() + interval '1 second' where contact_id = 'dry-run';
    -- No booking on this account = the call in the post was cancelled.
    perform app_private.close_team_posts(array(select a.id from public.admin_message_refs a where a.kind = 'call_soon' and a.ref_id = v_user::text));
    v_closed := v_closed || jsonb_build_object('help', (select close_line from public.admin_message_refs where kind = 'help' and ref_id = v_user::text),
                                               'call_soon', (select close_line from public.admin_message_refs where kind = 'call_soon' and ref_id = v_user::text));
  exception when others then v_closed := v_closed || jsonb_build_object('help', 'error: ' || sqlerrm); end;

  select jsonb_build_object(
    'triggers_added', (select count(*) from pg_trigger t where t.tgrelid = any (c_tables) and not t.tgisinternal and not v_trg ? (t.tgrelid::regclass || '.' || t.tgname)),
    'triggers_changed', (select count(*) from jsonb_each_text(v_trg) b where b.key not like '%.zz_close_team_posts%' and b.key not like '%.team_post_%' and not exists (
        select 1 from pg_trigger t where t.tgrelid = any (c_tables) and t.tgrelid::regclass || '.' || t.tgname = b.key and pg_get_triggerdef(t.oid) || t.tgenabled::text = b.value)),
    'functions', (select jsonb_object_agg(f, jsonb_build_object(
        'new', (select count(*) from (select unnest(string_to_array(pg_get_functiondef(f::regprocedure), E'\n')) except select unnest(string_to_array(v_fn->>f, E'\n'))) a),
        'gone', (select count(*) from (select unnest(string_to_array(v_fn->>f, E'\n')) except select unnest(string_to_array(pg_get_functiondef(f::regprocedure), E'\n'))) b))) from unnest(c_fn) f),
    'switch', v_switch->'on', 'sweep_while_off', v_off,
    'loud_rule_on', (select bool_or(active) from public.team_post_rules where pattern = '^👉 YOUR DECISION · '),
    'in_dispatcher', (select t.folded_at is not null and not j.active from private.cron_tasks t join cron.job j on j.jobname = t.jobname where t.jobname = 'team-posts-close-10min'),
    'old_cards', (select jsonb_build_object('count_now', count(*), 'to_age', count(*) filter (where created_at < now() - interval '7 days' and app_private.team_post_ages(kind) and (kind = 'messenger' or original_payload ? 'keyboard')))
                    from public.admin_message_refs where asks and channel = 'telegram' and chat_id <> '-1' and state = 'open'),
    'closed', v_closed,
    'jobs', (select count(*) from private.telegram_outbox where id > v_mark and kind = 'close_posts'),
    'calls', (select count(*) from private.telegram_outbox where id > v_mark and kind = 'close_posts' and request_id is not null),
    'asks_again', (select count(*) from public.admin_message_refs a join public.team_post_rules t on t.active and t.level = 'act' and coalesce(t.chat_key, '') not like 'discord%' and a.state <> 'again' and a.close_line ~* t.pattern),
    'open_now', (select coalesce(jsonb_object_agg(kind, n), '{}') from dry_open),
    'rows_before', v_before
  ) into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
