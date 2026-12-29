/*
 * After the call (George, 2026-12-29: "where does it say who was approved, who is waiting for yes or no AFTER the call").
 * docs/AFTER_THE_CALL.md
 *
 * "Showed up" only says that they came. The yes for a loan is a press of its own, and it is kept who gave it and when.
 * One list: waiting for a yes or no, approved but something is missing, approved and waiting for money.
 */

-- ── 1 ── Who said it, and when. Written by the edge functions only, never shown to borrowers.
create table if not exists public.loan_decisions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  what text not null check (what in ('came', 'loan_yes')),
  by_name text,
  at timestamptz not null default now()
);
create index if not exists loan_decisions_user on public.loan_decisions (user_id, what, at desc);
alter table public.loan_decisions enable row level security;
revoke all on public.loan_decisions from public, anon, authenticated;
grant select, insert on public.loan_decisions to service_role;
comment on table public.loan_decisions is 'Who pressed "Showed up" (came) or "Approve for loan" (loan_yes), and when. Read through admin_after_call().';

/* "@Emma_Moodeng" and "Emma_Moodeng (admin panel)" are one person. */
create or replace function app_private.team_name(p_raw text) returns text
language sql immutable set search_path to '' as $$
  select case
    when v = '' then null
    when v ~* '^emma' then 'Emma'
    when v ~* '^(george|jimmymoodeng)' then 'George'
    when v ~* '^(auto|unconfirmed|open-flow)' then 'Our app'
    else v end
  from (select btrim(regexp_replace(regexp_replace(coalesce(p_raw, ''), '\s*\(.*\)\s*$', ''), '^@', '')) as v) x;
$$;

/* Who said it: the saved press, else the call request that was decided at that moment. null = we do not know. */
create or replace function app_private.decision_by(p_user uuid, p_what text, p_at timestamptz) returns text
language sql stable security definer set search_path to '' as $$
  select app_private.team_name(coalesce(
    (select d.by_name from public.loan_decisions d
      where d.user_id = p_user and d.what = p_what and d.at between p_at - interval '5 minutes' and p_at + interval '5 minutes'
      order by abs(extract(epoch from d.at - p_at)) limit 1),
    (select r.decided_by from public.loan_access_requests r
      where r.user_id = p_user and r.status = 'approved' and r.decided_at between p_at - interval '5 minutes' and p_at + interval '5 minutes'
      order by abs(extract(epoch from r.decided_at - p_at)) limit 1)));
$$;
revoke all on function app_private.team_name(text), app_private.decision_by(uuid, text, timestamptz) from public, anon, authenticated;

-- ── 2 ── A request that waits for the call goes on the board with the yes for a loan, not with "Showed up".
-- In between it waits for us: on_hold_reason 'awaiting_yes' (the borrower reads "Our team is checking this request").
create or replace function app_private.hold_requests_on_call_change() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  unannounced_ids uuid[] := '{}';
  loan_id uuid;
  v_came boolean := new.video_call_outcome = 'attended' and old.video_call_outcome is distinct from 'attended';
begin
  if new.video_call_outcome = 'no_show' and old.video_call_outcome is distinct from 'no_show' then
    if public.get_loan_flow() = 'open' then
      insert into public.video_call_no_shows (user_id, kind) values (new.id, 'no_show');
    end if;
    update public.loans
       set on_hold_since = now(), on_hold_reason = 'no_show'
     where borrower_user_id = new.id
       and loan_status = 'Requested'
       and (on_hold_since is null or on_hold_reason = 'rebooked');
    return new;
  end if;

  if v_came then
    insert into public.video_call_no_shows (user_id, kind) values (new.id, 'attended');
  end if;

  if new.video_call_outcome = 'attended' and new.loan_access_status::text = 'approved'
     and (v_came or old.loan_access_status::text is distinct from 'approved') then
    select coalesce(array_agg(l.id), '{}') into unannounced_ids
      from public.loans as l
     where l.borrower_user_id = new.id
       and l.loan_status = 'Requested'
       and l.on_hold_reason in ('no_show', 'awaiting_call', 'awaiting_yes', 'rebooked')
       and l.on_hold_since is not null
       and l.on_hold_since <= l.created_at + interval '10 seconds';
    update public.loans
       set on_hold_since = null, on_hold_reason = null
     where borrower_user_id = new.id
       and loan_status = 'Requested'
       and on_hold_reason in ('no_show', 'awaiting_call', 'awaiting_yes', 'rebooked');
  elsif v_came then
    update public.loans
       set on_hold_reason = 'awaiting_yes'
     where borrower_user_id = new.id
       and loan_status = 'Requested'
       and on_hold_since is not null
       and on_hold_reason in ('no_show', 'awaiting_call');
    return new;
  elsif new.video_call_starts_at is not null
     and new.video_call_starts_at is distinct from old.video_call_starts_at
     and new.video_call_starts_at > now() then
    select coalesce(array_agg(l.id), '{}') into unannounced_ids
      from public.loans as l
     where l.borrower_user_id = new.id
       and l.loan_status = 'Requested'
       and l.on_hold_reason = 'no_show'
       and l.on_hold_since <= l.created_at + interval '10 seconds';
    update public.loans
       set on_hold_since = null, on_hold_reason = 'rebooked'
     where borrower_user_id = new.id
       and loan_status = 'Requested'
       and on_hold_reason = 'no_show';
  elsif old.video_call_starts_at is not null
     and new.video_call_starts_at is null
     and old.video_call_starts_at > now() then
    update public.loans
       set on_hold_since = now(), on_hold_reason = 'no_show'
     where borrower_user_id = new.id
       and loan_status = 'Requested'
       and on_hold_reason = 'rebooked';
    return new;
  else
    return new;
  end if;

  foreach loan_id in array unannounced_ids loop
    perform private.announce_loan_request(loan_id, true);
  end loop;
  return new;
end;
$$;
drop trigger if exists trg_hold_requests_on_call_change on public.users;
create trigger trg_hold_requests_on_call_change
  after update of video_call_outcome, video_call_starts_at, loan_access_status on public.users
  for each row execute function app_private.hold_requests_on_call_change();

/* Came to the call and nobody said yes yet: a request they send now waits too, it never says yes by itself. */
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.hold_request_until_first_call()'::regprocedure);
  v_new text;
begin
  if position('nobody said yes to a loan yet' in v_def) > 0 then return; end if;
  v_new := replace(v_def,
    $a$  if not coalesce(v_referred, false) and coalesce(v_outcome, '') <> 'attended' and v_last_funded is null then$a$,
    $b$  -- 20261229210000_after_the_call.sql: they came to the call, nobody said yes to a loan yet
  if exists (select 1 from public.users w where w.id = new.borrower_user_id
               and w.video_call_outcome = 'attended' and w.loan_access_status::text = 'pending') then
    new.on_hold_since := now();
    new.on_hold_reason := 'awaiting_yes';
    return new;
  end if;
  if not coalesce(v_referred, false) and coalesce(v_outcome, '') <> 'attended' and v_last_funded is null then$b$);
  if v_new = v_def then raise exception 'hold_request_until_first_call changed: the new check is not there'; end if;
  execute v_new;
end;
$patch$;

/* The new hold is read like the other two that wait for a call, and its line says whose turn it is. */
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.person_stage(uuid)'::regprocedure);
  v_line text := pg_get_functiondef('app_private.stage_team_line(jsonb)'::regprocedure);
begin
  if position('awaiting_yes' in v_def) = 0 then
    if position($a$v_hold in ('awaiting_call', 'no_show')$a$ in v_def) = 0 then raise exception 'person_stage changed: the new hold is not there'; end if;
    execute replace(v_def, $a$v_hold in ('awaiting_call', 'no_show')$a$, $b$v_hold in ('awaiting_call', 'awaiting_yes', 'no_show')$b$);
  end if;
  if position('waiting for our yes or no' in v_line) = 0 then
    if position(') but the request is still held: a person must look.' in v_line) = 0 then raise exception 'stage_team_line changed: the new words are not there'; end if;
    execute replace(v_line, ') but the request is still held: a person must look.', '), waiting for our yes or no.');
  end if;
end;
$patch$;

-- ── 3 ── The checklist can name who said yes for a loan.
do $patch$
declare
  v_def text := pg_get_functiondef('public.admin_person_checklist(uuid)'::regprocedure);
  v_new text;
begin
  if position('decision_by' in v_def) > 0 then return; end if;
  v_new := replace(v_def,
    $a$jsonb_build_object('what', 'loan', 'at', u.loan_access_approved_at)$a$,
    $b$jsonb_build_object('what', 'loan', 'by', app_private.decision_by(u.id, 'loan_yes', u.loan_access_approved_at), 'at', u.loan_access_approved_at)$b$);
  v_new := replace(v_new, ' Nobody is named for it: that is not kept on the account.', ' No name = from before we kept it.');
  if v_new = v_def then raise exception 'admin_person_checklist changed: the name is not there'; end if;
  execute v_new;
end;
$patch$;

-- ── 4 ── The list.
/* One person whose data is odd never takes the list down. */
create or replace function app_private.stage_or_null(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  return app_private.person_stage(p_user);
exception when others then
  raise warning 'stage_or_null(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.stage_or_null(uuid) from public, anon, authenticated;

/*
 * decide  = they came, nobody said yes or no.
 * missing = our yes for a loan is given, but there is no request, or the request is on hold.
 * money   = the request is on the board, somebody has to fund it. Also people who borrowed before.
 */
create or replace function public.admin_after_call() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_people jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  with who as (
    select u.id, u.facebook_name, u.display_name, u.username, u.market,
           coalesce(u.loan_access_status::text, 'none') as access, u.loan_access_approved_at as yes_at,
           u.video_call_outcome as outcome, u.video_call_outcome_at as outcome_at,
           case when u.video_call_starts_at < now() then u.video_call_starts_at end as call_at, u.video_call_host as host,
           l.id as loan_id, l.loan_amount, l.created_at as sent_at,
           case when l.on_hold_since is not null then coalesce(nullif(btrim(l.on_hold_reason), ''), 'unknown') end as hold,
           exists (select 1 from public.loans f where f.borrower_user_id = u.id and f.funded_at is not null) as borrowed
      from public.users u
      left join lateral (
        select x.id, x.loan_amount, x.created_at, x.on_hold_since, x.on_hold_reason from public.loans x
         where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null and not coalesce(x.is_test, false)
           -- after 7 days a request has run out, as person_stage reads it
           and (x.created_at > now() - interval '7 days' or x.on_hold_reason = 'id_payout_in_progress')
         order by x.created_at desc limit 1) l on true
     where not coalesce(u.is_test, false) and u.account_status::text = 'active' and u.ghosted_at is null and u.blocked_for_good_at is null
  ), grouped as (
    select w.*, 'decide' as grp from who w
     where w.access in ('none', 'pending') and w.outcome = 'attended' and w.outcome_at > now() - interval '60 days'
       -- approved on that call and opened again later: that yes was given
       and not exists (select 1 from public.state_events e where e.user_id = w.id and e.kind = 'loan_access' and e.to_state = 'approved'
                          and e.created_at >= w.outcome_at - interval '5 minutes')
    union all
    select w.*, 'money' from who w where w.access = 'approved' and w.loan_id is not null and w.hold is null
    union all
    select w.*, 'missing' from who w
     where w.access = 'approved'
       and (w.hold is not null
            or (w.loan_id is null and not w.borrowed and w.market is distinct from 'ID' and w.yes_at > now() - interval '30 days'))
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', g.id, 'group', g.grp, 'facebookName', g.facebook_name, 'name', g.display_name, 'username', g.username,
           'callAt', g.call_at, 'host', g.host,
           'cameAt', case when g.outcome = 'attended' then g.outcome_at end,
           'cameBy', case when g.outcome = 'attended' then app_private.decision_by(g.id, 'came', g.outcome_at) end,
           'yesAt', case when g.access = 'approved' then g.yes_at end,
           'yesBy', case when g.access = 'approved' then app_private.decision_by(g.id, 'loan_yes', g.yes_at) end,
           'score', c.score, 'borrowed', g.borrowed,
           'loan', case when g.loan_id is not null then jsonb_strip_nulls(jsonb_build_object('id', g.loan_id, 'amount', g.loan_amount, 'hold', g.hold, 'sentAt', g.sent_at)) end,
           'whose', s.stage ->> 'whose', 'blocker', s.stage ->> 'blocker',
           'missing', s.stage -> 'detail' -> 'missing', 'ours', s.stage -> 'detail' -> 'waiting_on_us', 'reading', s.stage -> 'detail' -> 'reading',
           'answeredAt', s.stage -> 'detail' -> 'answered_at',
           'line', case when s.stage is not null then app_private.stage_team_line(s.stage) end))
         order by case g.grp when 'decide' then 1 when 'missing' then 2 else 3 end,
                  case when g.grp = 'missing' then g.yes_at end desc nulls last, coalesce(g.sent_at, g.outcome_at))
    into v_people
    from grouped g
    left join lateral (select x.score from public.call_screenings x where x.user_id = g.id and x.score is not null order by x.updated_at desc limit 1) c on true
    left join lateral (select app_private.stage_or_null(g.id) as stage) s on true;

  return jsonb_build_object('at', now(), 'people', coalesce(v_people, '[]'::jsonb));
end;
$$;
revoke all on function public.admin_after_call() from public, anon;
grant execute on function public.admin_after_call() to authenticated, service_role;
