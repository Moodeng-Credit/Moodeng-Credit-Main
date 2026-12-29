-- The last check after somebody asks for a loan (George, 2026-12-27: "something needs to run to figure the last bits out",
-- so nobody sits on "still checking" until one of us looks).
--
-- Before: a request waited as long as the newest proof link was sent back and no person had pressed "Looks good", also when
-- everything on it was read and nothing was open. In three weeks that was 1.5 to 137 hours.
--
-- Now, when a request waits on papers they sent back (awaiting_proof), app_private.last_check(loan) says which it is:
--   clean   everything is in, read and checked, and nothing is open → the link is closed ("Papers last check") and the hold
--           lifts. Everything that runs when a hold lifts still runs: turned down, a person looks, small betting (they are
--           asked, then sign), papers. A person still funds.
--   theirs  something is open that only they can settle, and it is on their screen
--   wait    a read or a check is still running
--   us      a person decides; `why` names exactly what is open
-- It stands on person_checklist, person_papers, open_issues and paper_not_checked: no second list of rules. The words of our
-- AI never clear anything here; _shared/lastCheck.ts looks at them after this says clean, and can only stop it.
--
-- "Papers …" as reviewer is never a person accepting betting (bet_ok_at, bet_gate_state). Three functions left only "Papers
-- pass" out; now every "Papers …" (part 2).
--
-- SETTING telegram_bot_settings.last_check: 'on' = it runs. Missing or anything else = off, everything as before.
-- RELEASE ORDER: this, the function kyc-cross-check, then the setting. ROLLBACK: the setting to 'off'.
set lock_timeout = '5s';

create or replace function app_private.last_check_on() returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select btrim(lower(t.value)) = 'on' from public.telegram_bot_settings t where t.key = 'last_check'), false);
$$;

-- What was found last, so the team is told once about the same thing.
create table if not exists app_private.last_checks (
  loan_id uuid primary key references public.loans(id) on delete cascade,
  link_id uuid,
  state text not null,
  key text,
  why text,
  -- The send it was about, and what was told about it.
  mark text,
  told_mark text,
  told_at timestamptz,
  tries integer not null default 0,
  checked_at timestamptz not null default now()
);
revoke all on app_private.last_checks from public, anon, authenticated;

-- ── 1 ── The checklist says which of its words a person must look at, apart from the papers of the line. Added to the version
-- that is there, so nothing another change put in it is lost.
do $do$
declare
  d text := pg_get_functiondef('app_private.person_checklist(uuid)'::regprocedure);
  c_old constant text := $x$v_lines := v_lines || jsonb_build_object('key', k, 'label', c_labels[n], 'state', v_state, 'text', array_to_string(v_parts, '; '));$x$;
  c_new constant text := $x$v_lines := v_lines || jsonb_build_array(jsonb_build_object('key', k, 'label', c_labels[n], 'state', v_state, 'text', array_to_string(v_parts, '; '))
      || case when v_warn ? k then jsonb_build_object('warn', v_warn -> k) else '{}'::jsonb end);$x$;
begin
  if position($x$jsonb_build_object('warn', v_warn -> k)$x$ in d) > 0 then return; end if;
  if (length(d) - length(replace(d, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'person_checklist is not the version this was written for';
  end if;
  execute replace(d, c_old, c_new);
end;
$do$;

-- ── 2 ── "Papers …" is never a person's look at betting on a proof link: what was found still counts (betting_finds), also by
-- a later look at the photos (late_bets), and the checklist does not say a person let them go on (betting_left_out).
do $do$
declare
  fn text;
  d text;
  c_old constant text := $x$.reviewed_by, '') <> 'Papers pass'$x$;
  c_new constant text := $x$.reviewed_by, '') not like 'Papers %'$x$;
begin
  foreach fn in array array['betting_finds(uuid, timestamptz)', 'late_bets(uuid)', 'betting_left_out(uuid)'] loop
    d := pg_get_functiondef(('app_private.' || fn)::regprocedure);
    if position(c_old in d) > 0 then execute replace(d, c_old, c_new);
    elsif position(c_new in d) = 0 then
      raise exception '% is not the version this was written for', fn;
    end if;
  end loop;
end;
$do$;

-- ── 3 ── The rule. `mark` = the send this is about: a look at an older one never closes a newer one.
create or replace function app_private.last_check(p_loan uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  l public.loans;
  u public.users;
  q public.proof_requests;
  s public.pre_screenings;
  c jsonb;
  p jsonb;
  f jsonb;
  st jsonb;
  x jsonb;
  v_sent timestamptz;
  v_read timestamptz;
  v_yes timestamptz;
  v_newest timestamptz;
  v_checked timestamptz;
  v_mark text;
  v_text text;
  v_betting boolean := false;
  o jsonb;
begin
  select * into l from public.loans a where a.id = p_loan;
  if not found or l.loan_status::text <> 'Requested' or l.funded_at is not null or l.lender_user_id is not null
     or l.on_hold_reason is distinct from 'awaiting_proof' or coalesce(l.is_test, false) or l.market is not distinct from 'ID' then
    return jsonb_build_object('state', 'none', 'why', 'the request does not wait for papers');
  end if;
  select * into u from public.users a where a.id = l.borrower_user_id;
  if not found or coalesce(u.is_test, false) or u.market is not distinct from 'ID' or u.loan_access_status::text is distinct from 'approved' then
    return jsonb_build_object('state', 'none', 'why', 'not somebody we said yes to');
  end if;
  -- The link that holds the request (proof_hold_needed).
  select * into q from public.proof_requests a where a.user_id = u.id
   order by coalesce(a.sent_at, a.created_at) desc, a.created_at desc limit 1;
  if not found or q.status = 'reviewed' then return jsonb_build_object('state', 'none', 'why', 'no papers wait for a look'); end if;
  if q.status <> 'submitted' then return jsonb_build_object('state', 'theirs', 'link', q.id, 'why', 'they have not sent it back yet'); end if;

  v_sent := greatest(q.submitted_at, q.created_at, app_private.stage_ts(q.ai_ask ->> 'done_at'));
  v_read := app_private.stage_ts(q.ai_read ->> 'at');
  v_mark := q.id::text || ':' || coalesce(q.submit_count, 0)::text || ':' || coalesce(q.ai_ask ->> 'done_at', '');
  o := jsonb_build_object('link', q.id, 'mark', v_mark, 'user', u.id);

  if exists (select 1 from public.linked_account_alerts a where a.user_id = u.id and a.hold_at is not null and a.hold_released_at is null) then
    return o || jsonb_build_object('state', 'us', 'key', 'linked', 'why', 'on hold, one borrower per home');
  end if;
  -- What they say about betting, an agreement, an agent's receipts: those have their own steps.
  if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i
              where i ->> 'id' ~ '^(bet_|agent)' or i ->> 'kind' = 'promise') then
    return o || jsonb_build_object('state', 'us', 'key', 'betting_answer', 'why', 'their answer about payments in their history');
  end if;

  -- Our questions about what they sent.
  if jsonb_typeof(q.ai_ask -> 'list') = 'array' and jsonb_array_length(q.ai_ask -> 'list') > 0 and coalesce(q.ai_ask ->> 'done_at', '') = '' then
    return o || jsonb_build_object('state', 'theirs', 'why', 'our questions about what they sent');
  end if;
  -- Read, and since the last thing they sent or answered.
  if jsonb_typeof(q.files) = 'array' and jsonb_array_length(q.files) > 0 then
    if v_read is null or v_read < v_sent then
      return o || case when v_sent > now() - interval '15 minutes' then jsonb_build_object('state', 'wait', 'why', 'our AI is reading what they sent')
                       else jsonb_build_object('state', 'us', 'key', 'not_read', 'why', 'our AI could not read what they sent') end;
    end if;
    if q.ai_read ->> 'unchecked' = 'true' then
      return o || jsonb_build_object('state', 'us', 'key', 'not_read', 'why', 'the numbers on their papers could not be checked');
    end if;
    if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(q.ai_read -> 'lines') = 'array' then q.ai_read -> 'lines' else '[]'::jsonb end) t(w)
                where w ~* 'locked with a password') then
      return o || jsonb_build_object('state', 'theirs', 'why', 'a locked PDF, we asked for the password');
    end if;
    -- The questions are written just after the read.
    if coalesce((q.ai_ask ->> 'for')::int, 0) < coalesce(q.submit_count, 1) and v_read > now() - interval '3 minutes' then
      return o || jsonb_build_object('state', 'wait', 'why', 'our AI is reading what they sent');
    end if;
  end if;
  -- What our code found wrong on this link, or on another one nobody has looked at.
  select k ->> 'text' into v_text
    from public.proof_requests a
    cross join lateral jsonb_array_elements(case when jsonb_typeof(a.ai_read -> 'checks') = 'array' then a.ai_read -> 'checks' else '[]'::jsonb end) k
   where a.user_id = u.id and a.status = 'submitted' and coalesce(a.submitted_at, a.created_at) > now() - interval '90 days' and k ->> 'tone' = 'warn'
   order by (a.id = q.id) desc, a.submitted_at desc limit 1;
  if v_text is not null then return o || jsonb_build_object('state', 'us', 'key', 'check', 'why', v_text); end if;

  -- Their papers, by the loan form's own rule. One that waits only for a look at a file on this link was read just above.
  p := app_private.person_papers(u.id);
  if p is null or jsonb_typeof(p -> 'rows') is distinct from 'array' then
    return o || jsonb_build_object('state', 'us', 'key', 'unknown', 'why', 'their papers could not be checked just now');
  end if;
  if jsonb_array_length(p -> 'rows') = 0 then
    return o || jsonb_build_object('state', 'us', 'key', 'no_list', 'why', case when p ->> 'pass' = 'true' then 'let go on without papers, and what they sent since waits for a look'
      else 'their papers could not be checked just now' end);
  end if;
  for x in select r from jsonb_array_elements(p -> 'rows') with ordinality t(r, n)
            order by array_position(array['theirs', 'reading', 'ours', 'done'], r ->> 'tone'), n loop
    v_text := app_private.stage_list(jsonb_build_array(coalesce(nullif(x ->> 'label', ''), 'a paper'))) || ': ' || app_private.paper_words(x);
    if x ->> 'tone' = 'theirs' then return o || jsonb_build_object('state', 'theirs', 'key', x ->> 'id', 'why', v_text); end if;
    if x ->> 'tone' = 'reading' then return o || jsonb_build_object('state', 'wait', 'why', v_text); end if;
    if x ->> 'tone' = 'ours' and not exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i
          where app_private.paper_of_item(i) = case when x ->> 'id' = 'papers_bill' and x ->> 'kind' = 'medical' then 'papers_bill_medical' else x ->> 'id' end
            and q.answers -> (i ->> 'id') ->> 'missing' is distinct from 'true'
            and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) g
                         where g ->> 'item' = i ->> 'id' and coalesce(g ->> 'path', '') <> '')) then
      -- With their own words when they said why.
      return o || jsonb_build_object('state', 'us', 'key', x ->> 'id', 'why', v_text || coalesce((
        select '. They wrote: “' || left(btrim(q.answers -> (i ->> 'id') ->> 'text'), 200) || '”'
          from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i
         where app_private.paper_of_item(i) in (x ->> 'id', (x ->> 'id') || '_medical') and coalesce(btrim(q.answers -> (i ->> 'id') ->> 'text'), '') <> '' limit 1), ''));
    end if;
  end loop;
  -- Something a person asked for by hand that they say they can't send.
  select coalesce(i ->> 'label', 'something we asked for') || ': they can’t send it. They wrote: “' || left(btrim(q.answers -> (i ->> 'id') ->> 'text'), 200) || '”' into v_text
    from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) with ordinality t(i, n)
   where q.answers -> (i ->> 'id') ->> 'missing' = 'true'
     and not exists (select 1 from jsonb_array_elements(p -> 'rows') r where r ->> 'tone' = 'done'
                       and (case when r ->> 'kind' = 'medical' then 'papers_bill_medical' else r ->> 'id' end) = app_private.paper_of_item(i))
   order by n limit 1;
  if v_text is not null then return o || jsonb_build_object('state', 'us', 'key', 'cant_send', 'why', v_text); end if;

  -- Every paper checked for betting.
  if app_private.paper_not_checked(u.id) is distinct from '[]'::jsonb then
    return o || case when v_sent > now() - interval '20 minutes' then jsonb_build_object('state', 'wait', 'why', 'a paper is being checked for betting')
                     else jsonb_build_object('state', 'us', 'key', 'not_checked', 'why', 'a paper nobody has checked for betting yet') end;
  end if;

  -- What the checklist says a person must look at. Betting under the line is asked about by itself when the hold lifts.
  c := app_private.person_checklist(u.id);
  if c is null or jsonb_typeof(c -> 'lines') is distinct from 'array' or jsonb_array_length(c -> 'lines') < 7 then
    return o || jsonb_build_object('state', 'us', 'key', 'unknown', 'why', 'their papers could not be checked just now');
  end if;
  if exists (select 1 from jsonb_array_elements(c -> 'lines') r where r ->> 'key' = 'id' and r ->> 'state' <> 'done') then
    return o || jsonb_build_object('state', 'us', 'key', 'id', 'why', 'their ID is not checked yet');
  end if;
  select (r ->> 'label') || ': ' || (select string_agg(w, '; ') from jsonb_array_elements_text(r -> 'warn') w) into v_text
    from jsonb_array_elements(c -> 'lines') with ordinality t(r, n)
   where jsonb_typeof(r -> 'warn') = 'array' and r ->> 'key' <> 'betting' order by n limit 1;
  if v_text is not null then return o || jsonb_build_object('state', 'us', 'key', 'warning', 'why', v_text); end if;
  st := app_private.bet_gate_state(u.id);
  if st ->> 'stage' in ('over', 'hidden', 'small') then
    return o || jsonb_build_object('state', 'us', 'key', 'betting', 'why', 'betting in their papers');
  end if;
  v_betting := coalesce(st ->> 'stage' in ('explain', 'contract', 'proof', 'promise'), false);
  if exists (select 1 from jsonb_array_elements(c -> 'lines') r where r ->> 'key' = 'betting' and r ? 'warn')
     and not (v_betting and coalesce((st ->> 'open')::int, 0) = 0 and coalesce((st ->> 'php')::numeric, 0) < app_private.small_bets_under()) then
    return o || jsonb_build_object('state', 'us', 'key', 'betting', 'why', 'betting in their papers');
  end if;

  -- A read that broke is never "nothing found".
  f := app_private.person_risk_facts(u.id);
  if f is null or f -> 'errors' is distinct from '[]'::jsonb then
    return o || jsonb_build_object('state', 'us', 'key', 'unknown', 'why', 'their papers could not be checked just now');
  end if;
  -- Betting is above. An old question about a paper is for the look at our AI's words (lastCheck.ts).
  select r ->> 'text' into v_text from jsonb_array_elements(app_private.open_issues(u.id, false)) with ordinality t(r, n)
   where r ->> 'key' not in ('betting', 'unanswered') order by n limit 1;
  if v_text is not null then return o || jsonb_build_object('state', 'us', 'key', 'issue', 'why', v_text); end if;

  -- Our check for warnings (another name, a bad account in the same home, an edited paper), run since their newest paper.
  -- Somebody from before the interviews has none.
  select * into s from public.pre_screenings a where a.user_id = u.id and a.graded_at is not null
   order by a.sent_at desc nulls last, a.created_at desc limit 1;
  if found then
    v_yes := greatest(u.loan_access_approved_at, s.team_decided_at);
    v_checked := app_private.stage_ts(s.auto_check ->> 'at');
    v_newest := greatest(s.sent_at,
      (select max(d.created_at) from public.income_documents d where d.user_id = u.id),
      (select max(a.submitted_at) from public.proof_requests a where a.user_id = u.id),
      (select max(coalesce(b.submitted_at, b.created_at)) from public.borrower_statements b where b.user_id = u.id));
    f := case when jsonb_typeof(s.auto_check -> 'flags') = 'array' then s.auto_check -> 'flags' else '[]'::jsonb end;
    if v_checked is null or v_checked < v_newest or exists (select 1 from jsonb_array_elements_text(f) w where w ~ '^income questions:') then
      return o || jsonb_build_object('state', 'wait', 'needs_check', s.id, 'why', 'our check for warnings has not run since their newest paper');
    end if;
    if f <> '[]'::jsonb and v_checked > coalesce(v_yes, '-infinity'::timestamptz) then
      return o || jsonb_build_object('state', 'us', 'key', 'warning', 'why', 'a warning since our yes: '
        || coalesce((select string_agg(coalesce(app_private.stage_flag_words(w), w), '; ') from jsonb_array_elements_text(f) w), 'look at their page'));
    end if;
  end if;
  -- Our AI looked at the words of this same send and something is open: that stays. Asked often enough, any look says yes once.
  select k.why into v_text from app_private.last_checks k where k.loan_id = l.id and k.mark = v_mark and k.key = 'words';
  if found then return o || jsonb_build_object('state', 'us', 'key', 'words', 'why', v_text); end if;
  return o || jsonb_build_object('state', 'clean', 'betting', v_betting, 'bet_php', st -> 'php', 'asked',
    (select r -> 'text' from jsonb_array_elements(app_private.open_issues(u.id, false)) r where r ->> 'key' = 'unanswered' limit 1));
exception when others then
  raise warning 'last_check(%): %', p_loan, sqlerrm;
  return jsonb_build_object('state', 'us', 'key', 'unknown', 'why', 'their papers could not be checked just now');
end;
$$;

-- ── 4 ── For _shared/lastCheck.ts.
create or replace function public.last_check(p_loan uuid) returns jsonb
language sql stable security definer set search_path to '' as $$ select app_private.last_check(p_loan) $$;

-- Close the link of a request that is all clean. Looked at again here, on the same send, with the link locked.
create or replace function public.last_check_clear(p_loan uuid, p_mark text, p_note text default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v jsonb;
  l public.loans;
begin
  if not app_private.last_check_on() then return jsonb_build_object('cleared', false, 'why', 'switched off'); end if;
  perform 1 from public.proof_requests q where q.id = (app_private.last_check(p_loan) ->> 'link')::uuid for update;
  v := app_private.last_check(p_loan);
  if v ->> 'state' <> 'clean' or v ->> 'mark' is distinct from p_mark then
    return v || jsonb_build_object('cleared', false);
  end if;
  update public.proof_requests q
     set status = 'reviewed', review = 'ok', reviewed_at = clock_timestamp(), reviewed_by = 'Papers last check',
         review_note = nullif(left(btrim(coalesce(p_note, '')), 500), '')
   where q.id = (v ->> 'link')::uuid and q.status = 'submitted';
  if not found then return v || jsonb_build_object('cleared', false, 'why', 'somebody else was faster'); end if;
  select * into l from public.loans a where a.id = p_loan;
  return v || jsonb_build_object('cleared', true, 'hold', l.on_hold_reason);
end;
$$;

-- What was found. True = the team was not told this yet (and now it is).
create or replace function public.last_check_seen(p_loan uuid, p_link uuid, p_state text, p_key text, p_why text, p_mark text, p_tell boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare
  v_new boolean := false;
  v_told text := md5(coalesce(p_mark, '') || '|' || coalesce(p_why, ''));
begin
  insert into app_private.last_checks as k (loan_id, link_id, state, key, why, mark, tries) values (p_loan, p_link, p_state, p_key, left(p_why, 600), p_mark, 1)
  on conflict (loan_id) do update set link_id = excluded.link_id, state = excluded.state, key = excluded.key, why = excluded.why, checked_at = now(),
    tries = case when k.mark is not distinct from excluded.mark then k.tries + 1 else 1 end, mark = excluded.mark;
  if p_tell then
    update app_private.last_checks k set told_mark = v_told, told_at = now() where k.loan_id = p_loan and k.told_mark is distinct from v_told;
    v_new := found;
  end if;
  return v_new;
end;
$$;

-- The sweep: requests that wait on something sent back. The same send is looked at again after 10 minutes, then every 3
-- hours once it was tried 4 times (our AI may have been down, or a paper of theirs came in another way).
create or replace function public.last_check_due() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select case when app_private.last_check_on() then coalesce(array_agg(x.id order by x.created_at), '{}') else '{}' end
    from (select l.id, l.created_at
            from public.loans l
            cross join lateral (select q.* from public.proof_requests q where q.user_id = l.borrower_user_id
                                 order by coalesce(q.sent_at, q.created_at) desc, q.created_at desc limit 1) q
            left join app_private.last_checks k on k.loan_id = l.id
           where l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null and not coalesce(l.is_test, false)
             and l.market is distinct from 'ID' and q.status = 'submitted'
             and (k.loan_id is null or k.link_id is distinct from q.id or k.checked_at < now() - case when k.tries < 4 then interval '10 minutes' else interval '3 hours' end)
           order by l.created_at limit 5) x;
$$;

-- The request just came in, or just went on hold, with their papers already sent back: looked at now, not at the next sweep.
create or replace function app_private.last_check_on_hold() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if app_private.last_check_on() and exists (
       select 1 from (select q.status from public.proof_requests q where q.user_id = new.borrower_user_id
                       order by coalesce(q.sent_at, q.created_at) desc, q.created_at desc limit 1) n where n.status = 'submitted') then
    perform app_private.proof_request_call('last_check', new.id);
  end if;
  return null;
exception when others then
  -- Never stop somebody from asking for a loan because of this.
  raise warning 'last_check_on_hold(%): %', new.id, sqlerrm;
  return null;
end;
$$;
drop trigger if exists zz_last_check_new on public.loans;
create trigger zz_last_check_new after insert on public.loans
  for each row when (new.on_hold_reason = 'awaiting_proof') execute function app_private.last_check_on_hold();
drop trigger if exists zz_last_check_held on public.loans;
create trigger zz_last_check_held after update of on_hold_since on public.loans
  for each row when (new.on_hold_reason = 'awaiting_proof' and old.on_hold_reason is distinct from 'awaiting_proof') execute function app_private.last_check_on_hold();

-- ── 5 ── The team's rules map reads the switch too.
do $do$
declare
  d text := coalesce((select pg_get_functiondef(p.oid) from pg_proc p where p.oid = to_regprocedure('public.admin_rules_map(uuid[])')), '');
begin
  if d <> '' and position('''last_check''' in d) = 0 then
    if position('''sample_papers'')' in d) = 0 then raise exception 'admin_rules_map changed: add last_check by hand'; end if;
    execute replace(d, '''sample_papers'')', '''sample_papers'', ''last_check'')');
  end if;
end;
$do$;

-- ── 6 ── The extra question of the last check is a message of ours too (the 30-minute look at quiet applications counts from it).
do $do$
declare
  d text := coalesce((select pg_get_functiondef(p.oid) from pg_proc p where p.oid = to_regprocedure('app_private.our_reminders(uuid)')), '');
  c_old constant text := 'union all select g.asked_at from public.betting_goals g';
begin
  if d <> '' and position('''last'' = ''true''' in d) = 0 then
    if position(c_old in d) = 0 then raise exception 'our_reminders changed: add the last check by hand'; end if;
    execute replace(d, c_old, 'union all select app_private.stage_ts(k.ai_ask ->> ''at'') from public.proof_requests k where k.user_id = p_user and k.ai_ask ->> ''last'' = ''true''
    ' || c_old);
  end if;
end;
$do$;

revoke all on function app_private.last_check_on() from public, anon, authenticated;
revoke all on function app_private.last_check(uuid) from public, anon, authenticated;
revoke all on function app_private.last_check_on_hold() from public, anon, authenticated;
revoke all on function public.last_check(uuid) from public, anon, authenticated;
revoke all on function public.last_check_clear(uuid, text, text) from public, anon, authenticated;
revoke all on function public.last_check_seen(uuid, uuid, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.last_check_due() from public, anon, authenticated;
grant execute on function public.last_check(uuid) to service_role;
grant execute on function public.last_check_clear(uuid, text, text) to service_role;
grant execute on function public.last_check_seen(uuid, uuid, text, text, text, text, boolean) to service_role;
grant execute on function public.last_check_due() to service_role;
