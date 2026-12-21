-- Proof guard (George, 2026-12-15): a loan was funded while the borrower still hadn't sent the info the team
-- asked for, and the request had sat on the board for a day. Now, while a proof link is open and nothing came in:
--   0. the request is parked off the board (on_hold_reason 'awaiting_proof') until the team taps "Looks good"
--      (George, 2026-12-15: "place him there instead of letting it post to the board")
--   1. the Fund popup stops and says what is missing (proof_ask_for_loan); funding anyway needs a written reason
--      (fund_without_proof), which is saved, posted to the team, and switches the removal off for that loan
--   2. the borrower and the team are both reminded (4 h, then a last one at 20 h)
--   3. the request is removed at 24 h and both are told; their link keeps working, so they can send it and ask again
-- Info often comes another way (the documents page, the Messenger chat). Then nothing is removed and the borrower is
-- not nagged: the team is told once to look at it.
-- Only 08:00–21:00 Philippine time, never less than 3 h after the last reminder, and only if that reminder went
-- out on at least one channel. Sent but not reviewed yet = never removed (that wait is ours).
--
-- Clock: from when the link was last sent ("Ask again" restarts it) or the request was made, whichever is later.
-- Settings: telegram_bot_settings.proof_guard {"on", "remind_h", "last_h", "remove_h"}. Starts OFF. Off stops the
-- reminders and the removal and puts parked requests back on the board; the Fund popup's stop always works.
-- Runs from pg_cron every 15 min → kyc-cross-check {"proof_guard": true} (_shared/proofGuard.ts).

alter table public.proof_requests
  add column if not exists reminded_at timestamptz,
  add column if not exists last_call_at timestamptz,
  add column if not exists last_call_ok boolean not null default false,  -- it went out on at least one channel
  add column if not exists team_told_at timestamptz,  -- the team was last told a parked request needs a look
  add column if not exists loan_removed_at timestamptz,
  add column if not exists removed_loan jsonb,
  add column if not exists funded_anyway_loan uuid,
  add column if not exists funded_anyway_at timestamptz,
  add column if not exists funded_anyway_by text,
  add column if not exists funded_anyway_reason text;

insert into public.telegram_bot_settings (key, value)
values ('proof_guard', '{"on": false, "remind_h": 4, "last_h": 20, "remove_h": 24}')
on conflict (key) do nothing;

-- A bad or missing setting reads as OFF with the normal hours.
create or replace function app_private.proof_guard_settings()
returns table (is_on boolean, remind_h numeric, last_h numeric, remove_h numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb;
begin
  begin
    select t.value::jsonb into s from public.telegram_bot_settings t where t.key = 'proof_guard';
    is_on := coalesce((s->>'on')::boolean, false);
    remind_h := coalesce((s->>'remind_h')::numeric, 4);
    last_h := coalesce((s->>'last_h')::numeric, 20);
    remove_h := coalesce((s->>'remove_h')::numeric, 24);
  exception when others then
    is_on := false; remind_h := 4; last_h := 20; remove_h := 24;
  end;
  return next;
end;
$$;

-- The same moment, or 08:00 Philippine time if it falls in the night (21:00–08:00).
create or replace function app_private.proof_guard_daytime(p timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when extract(hour from p at time zone 'Asia/Manila') < 8
      then (date_trunc('day', p at time zone 'Asia/Manila') + interval '8 hours') at time zone 'Asia/Manila'
    when extract(hour from p at time zone 'Asia/Manila') >= 21
      then (date_trunc('day', p at time zone 'Asia/Manila') + interval '32 hours') at time zone 'Asia/Manila'
    else p
  end;
$$;

-- Did anything arrive outside the link since the ask? Their documents page, a photo or file in Messenger, or a history
-- sent on its own (not the one every loan request asks for).
create or replace function app_private.proof_sent_elsewhere(p_user uuid, p_since timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.income_documents d where d.user_id = p_user and d.created_at > p_since)
      or exists (select 1 from public.messenger_attachments m
                 where m.user_id = p_user and coalesce(m.sent_at, m.created_at) > p_since and m.kind in ('image', 'file')
                   and m.skipped is distinct from 'not_relevant')
      or exists (select 1 from public.borrower_statements b
                 where b.user_id = p_user and b.submitted_at > p_since and b.context is distinct from 'loan_request');
$$;

-- Should this request stay off the board? Their newest ask is unanswered, or answered and not reviewed yet.
create or replace function app_private.proof_hold_needed(p_loan public.loans)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pr public.proof_requests;
begin
  if p_loan.loan_status is distinct from 'Requested' or p_loan.lender_user_id is not null or p_loan.funded_at is not null
     or p_loan.borrower_user_id is null or coalesce(p_loan.is_test, false) or p_loan.market is not distinct from 'ID'
     or not (select s.is_on from app_private.proof_guard_settings() s) then
    return false;
  end if;
  if exists (select 1 from public.users u where u.id = p_loan.borrower_user_id and (coalesce(u.is_test, false) or u.market is not distinct from 'ID')) then
    return false;
  end if;
  select * into pr from public.proof_requests p
  where p.user_id = p_loan.borrower_user_id
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if not found or pr.status = 'reviewed' or (pr.status = 'open' and pr.expires_at <= now())
     or pr.funded_anyway_loan is not distinct from p_loan.id then
    return false;
  end if;
  return not exists (select 1 from public.loans f
                     where f.borrower_user_id = p_loan.borrower_user_id and f.funded_at > coalesce(pr.sent_at, pr.created_at));
end;
$$;

-- A new request, or one whose other hold (call, cap) was just lifted. Named to run after every other hold trigger:
-- a request already held for another reason keeps that reason.
create or replace function app_private.hold_request_awaiting_proof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.on_hold_since is null and app_private.proof_hold_needed(new) then
      new.on_hold_since := now();
      new.on_hold_reason := 'awaiting_proof';
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because of this; the Fund popup still stops.
    raise warning 'proof hold failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists zz_hold_request_proof on public.loans;
create trigger zz_hold_request_proof before insert or update of on_hold_since on public.loans
  for each row execute function app_private.hold_request_awaiting_proof();

-- Park or put back one person's waiting requests (null = everyone's). Returns the ones put back on the board.
create or replace function app_private.sync_proof_holds(p_user uuid default null)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
  needed boolean;
  rejected boolean;
  starts timestamptz;
  missed boolean;
  back uuid[] := '{}';
begin
  for l in
    select * from public.loans x
    where x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
      and (p_user is null or x.borrower_user_id = p_user)
      and (x.on_hold_since is null or x.on_hold_reason = 'awaiting_proof')
  loop
    needed := app_private.proof_hold_needed(l);
    if needed and l.on_hold_since is null then
      update public.loans set on_hold_since = now(), on_hold_reason = 'awaiting_proof' where id = l.id and on_hold_since is null;
    elsif not needed and l.on_hold_reason = 'awaiting_proof' then
      select coalesce(u.loan_access_status::text, '') = 'rejected', u.video_call_starts_at into rejected, starts
      from public.users u where u.id = l.borrower_user_id;
      if rejected then continue; end if;                           -- turned down: never back on the board
      -- A missed call is its own hold (same rule as hold_requests_on_call_change): parking for info may have covered it.
      select v.kind = 'no_show' and v.recorded_at > coalesce(
               (select max(f.funded_at) from public.loans f where f.borrower_user_id = l.borrower_user_id), '-infinity'::timestamptz)
        into missed
      from public.video_call_no_shows v
      where v.user_id = l.borrower_user_id and v.active order by v.recorded_at desc limit 1;
      if not coalesce(missed, false) then
        update public.loans set on_hold_since = null, on_hold_reason = null where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      elsif starts > now() then                                    -- they booked again: shown, and held if they cancel
        update public.loans set on_hold_since = null, on_hold_reason = 'rebooked' where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      else
        update public.loans set on_hold_since = now(), on_hold_reason = 'no_show' where id = l.id and on_hold_reason = 'awaiting_proof';
      end if;
    end if;
  end loop;
  return back;
end;
$$;

-- The moment the team asks, reviews, or chooses to fund anyway.
create or replace function app_private.proof_request_syncs_holds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  back uuid[];
begin
  begin
    back := app_private.sync_proof_holds(new.user_id);
    -- Reviewed OK: whoever funds is told it is back on the board.
    if new.status = 'reviewed' and cardinality(back) > 0 then perform app_private.proof_request_call('proof_back_on_board', new.id); end if;
  exception when others then
    raise warning 'proof hold sync failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists proof_request_syncs_holds on public.proof_requests;
create trigger proof_request_syncs_holds after insert or update of status, sent_at, expires_at, funded_anyway_loan on public.proof_requests
  for each row execute function app_private.proof_request_syncs_holds();

-- Every open ask that matters right now and what to do about it. Nothing here writes.
--   kind 'request'  their loan request is waiting        → remind, last_call, remove
--   kind 'funded'   the team funded them anyway          → remind_funded, once, a day after the ask
-- Something arrived another way → 'elsewhere' (only the team is told, once a day), and none of the above.
--   kind 'review'   they sent it, nobody reviewed it     → review_due, once a day: a parked request may not be forgotten
create or replace function app_private.proof_guard_rows(p_now timestamptz)
returns table (proof_id uuid, user_id uuid, loan_id uuid, kind text, remove_at timestamptz, action text)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from app_private.proof_guard_settings()),
  -- Only someone's newest ask counts: an older open link they ignored after answering a newer one doesn't.
  newest as (
    select distinct on (p.user_id) p.*, coalesce(p.sent_at, p.created_at) as asked_at
    from public.proof_requests p
    order by p.user_id, coalesce(p.sent_at, p.created_at) desc, p.created_at desc
  ),
  asks as (
    select n.* from newest n
    join public.users u on u.id = n.user_id
    where n.status = 'open' and n.expires_at > p_now and not coalesce(u.is_test, false)
      and coalesce(u.loan_access_status::text, '') <> 'rejected'
  ),
  waiting as (
    select a.id, a.user_id, l.id as loan_id, a.asked_at, a.team_told_at, a.reminded_at, a.last_call_at, a.last_call_ok,
           greatest(a.asked_at, l.created_at) as anchor
    from asks a
    join public.loans l on l.borrower_user_id = a.user_id
    where l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
      and not coalesce(l.is_test, false)
      and l.market is distinct from 'ID'                          -- Indonesia pays out by hand, its own flow
      and l.on_hold_reason is distinct from 'team_hidden'         -- pulled quietly: they are not messaged
      and l.created_at > p_now - interval '7 days'                -- older requests are already expired
      and a.funded_anyway_loan is distinct from l.id
      -- The team already funded them once without this info: that ask no longer removes anything.
      and not exists (select 1 from public.loans f where f.borrower_user_id = a.user_id and f.funded_at > a.asked_at)
  ),
  timed as (
    select w.*,
           app_private.proof_sent_elsewhere(w.user_id, w.asked_at) as elsewhere,
           coalesce(w.team_told_at >= w.asked_at and w.team_told_at > p_now - interval '24 hours', false) as elsewhere_told,
           coalesce(w.reminded_at >= w.anchor, false) as reminded,
           coalesce(w.last_call_at >= w.anchor, false) as last_called,
           app_private.proof_guard_daytime(w.anchor + s.remind_h * interval '1 hour') as remind_due,
           app_private.proof_guard_daytime(w.anchor + s.last_h * interval '1 hour') as last_due,
           w.anchor + s.remove_h * interval '1 hour' as full_time
    from waiting w cross join s
  ),
  dated as (
    select t.*, app_private.proof_guard_daytime(greatest(
             t.full_time,
             case when t.last_called then t.last_call_at else greatest(t.last_due, p_now) end + interval '3 hours'
           )) as remove_due
    from timed t
  )
  select d.id, d.user_id, d.loan_id, 'request', case when not d.elsewhere then d.remove_due end,
         case
           when d.elsewhere then case when not d.elsewhere_told then 'elsewhere' end
           when app_private.proof_guard_daytime(p_now) <> p_now then null
           when d.last_called then case when d.last_call_ok and p_now >= d.remove_due then 'remove' end
           when p_now >= d.last_due then 'last_call'
           when not d.reminded and p_now >= d.remind_due then 'remind'
         end
  from dated d
  union all
  (select distinct on (a.id) a.id, a.user_id, l.id, 'funded', null::timestamptz,
         case when app_private.proof_guard_daytime(p_now) = p_now
               and p_now >= app_private.proof_guard_daytime(a.asked_at + s.remove_h * interval '1 hour')
              then 'remind_funded' end
  from asks a
  cross join s
  join public.loans l on l.borrower_user_id = a.user_id and l.funded_at > a.asked_at and l.repayment_status::text <> 'Paid'
  where a.asked_at > p_now - interval '3 days'
    and not coalesce(l.is_test, false) and l.market is distinct from 'ID'
    and (a.reminded_at is null or a.reminded_at < l.funded_at)
    and not app_private.proof_sent_elsewhere(a.user_id, a.asked_at)
    and not exists (select 1 from waiting w where w.id = a.id))
  union all
  select n.id, n.user_id, l.id, 'review', null::timestamptz,
         case when app_private.proof_guard_daytime(p_now) = p_now
               and p_now >= app_private.proof_guard_daytime(n.submitted_at + s.remind_h * interval '1 hour')
               and (n.team_told_at is null or n.team_told_at < n.submitted_at or n.team_told_at <= p_now - interval '24 hours')
              then 'review_due' end
  from newest n
  cross join s
  join public.loans l on l.borrower_user_id = n.user_id and l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof'
  where n.status = 'submitted'
  order by 1;
$$;

-- The sweep: takes everything due, stamps it (so each message goes out once) and removes the requests whose time
-- is up, all in one transaction. Returns what happened, for proofGuard.ts to tell people. p_dry changes nothing.
-- A borrower pressing Send at the same moment holds the same row lock: whoever is first wins, never both.
create or replace function public.proof_guard_sweep(p_dry boolean default false, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  still record;
  pr public.proof_requests;
  ln public.loans;
  n_remove integer;
  out jsonb := '[]'::jsonb;
  blocked boolean := false;
begin
  -- Catches what no trigger sees: a link that expired, or the switch turned on or off.
  if not p_dry then perform app_private.sync_proof_holds(); end if;
  if not p_dry and not (select is_on from app_private.proof_guard_settings()) then
    return jsonb_build_object('on', false, 'items', out);
  end if;

  -- More than 5 removals in one go is not a normal day: remove none and let the team look.
  select count(*) into n_remove from app_private.proof_guard_rows(p_now) g where g.action = 'remove';
  blocked := n_remove > 5;

  for r in select * from app_private.proof_guard_rows(p_now) g where g.action is not null order by g.proof_id loop
    if r.action = 'remove' and blocked then continue; end if;
    if p_dry then
      select * into pr from public.proof_requests p where p.id = r.proof_id;
      select * into ln from public.loans l where l.id = r.loan_id;
    else
      select * into pr from public.proof_requests p where p.id = r.proof_id for update skip locked;
      if not found then continue; end if;
      -- Look again now that we hold the row: they may have just sent it, or the team just chose to fund.
      select * into still from app_private.proof_guard_rows(p_now) g
      where g.proof_id = r.proof_id and g.loan_id = r.loan_id and g.action = r.action;
      if not found then continue; end if;

      if r.action = 'remove' then
        begin
          delete from public.loans l
          where l.id = r.loan_id and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
          returning l.* into ln;
          if not found then continue; end if;
        exception when others then
          raise warning 'proof guard: could not remove %: %', r.loan_id, sqlerrm;
          continue;
        end;
        update public.proof_requests p
        set loan_removed_at = p_now,
            removed_loan = jsonb_build_object('id', ln.id, 'tracking_id', ln.tracking_id, 'amount', ln.loan_amount,
                                              'total', ln.total_repayment_amount, 'due_date', ln.due_date, 'created_at', ln.created_at),
            expires_at = greatest(p.expires_at, p_now + interval '7 days')
        where p.id = r.proof_id;
        insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
        values (null, 'loan_request_removed', 'loans', ln.id, r.user_id, jsonb_build_object(
          'tracking_id', ln.tracking_id, 'loan_amount', ln.loan_amount, 'reason_code', 'info_not_sent',
          'proof_request_id', r.proof_id, 'via', 'proof_guard'));
      else
        select * into ln from public.loans l where l.id = r.loan_id;
        update public.proof_requests p
        set team_told_at = case when r.action in ('elsewhere', 'review_due') then p_now else p.team_told_at end,
            reminded_at = case when r.action in ('remind', 'remind_funded') then p_now else p.reminded_at end,
            last_call_at = case when r.action = 'last_call' then p_now else p.last_call_at end,
            last_call_ok = case when r.action = 'last_call' then false else p.last_call_ok end,
            expires_at = greatest(p.expires_at, coalesce(r.remove_at, p_now) + interval '1 day')
        where p.id = r.proof_id;
      end if;
    end if;
    out := out || jsonb_build_array(jsonb_build_object(
      'action', r.action, 'proof_id', r.proof_id, 'user_id', r.user_id, 'loan_id', r.loan_id, 'token', pr.token,
      'items', pr.items, 'asked_by', pr.created_by, 'asked_at', coalesce(pr.sent_at, pr.created_at), 'opened_at', pr.opened_at,
      'remove_at', r.remove_at, 'amount', ln.loan_amount, 'tracking_id', ln.tracking_id));
  end loop;
  return jsonb_build_object('on', true, 'items', out, 'too_many', case when blocked then n_remove end);
end;
$$;

-- What the Fund popup reads, live, before any money moves. Null = nothing was asked, or it's all reviewed.
--   {gone: true}                    the request isn't there any more (removed, or funded by someone else)
--   {state: 'open' | 'submitted'}   still waiting for them / they sent it and nobody has reviewed it
create or replace function public.proof_ask_for_loan(p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ln public.loans;
  pr public.proof_requests;
  rm timestamptz;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  select * into ln from public.loans l where l.id = p_loan;
  if not found or ln.loan_status <> 'Requested' then return jsonb_build_object('gone', true); end if;
  select * into pr from public.proof_requests p
  where p.user_id = ln.borrower_user_id
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if not found or pr.status = 'reviewed' or (pr.status = 'open' and pr.expires_at <= now()) then return null; end if;
  if (select s.is_on from app_private.proof_guard_settings() s) then
    select g.remove_at into rm from app_private.proof_guard_rows(now()) g where g.proof_id = pr.id and g.loan_id = p_loan;
  end if;
  return jsonb_build_object(
    'state', pr.status,
    'proof_id', pr.id,
    'labels', (select coalesce(jsonb_agg(i->>'label'), '[]'::jsonb) from jsonb_array_elements(pr.items) i),
    'asked_by', pr.created_by,
    'asked_at', coalesce(pr.sent_at, pr.created_at),
    'opened_at', pr.opened_at,
    'submitted_at', pr.submitted_at,
    'remove_at', rm,
    'elsewhere', pr.status = 'open' and app_private.proof_sent_elsewhere(pr.user_id, coalesce(pr.sent_at, pr.created_at)),
    'fund_anyway', case when pr.funded_anyway_loan = p_loan
      then jsonb_build_object('reason', pr.funded_anyway_reason, 'by', pr.funded_anyway_by, 'at', pr.funded_anyway_at) end
  );
end;
$$;

-- "Fund anyway": the reason is saved and posted to the team, and this request is no longer removed on its own
-- (so it can't disappear while the money is on its way).
create or replace function public.fund_without_proof(p_loan uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
  pr public.proof_requests;
  borrower uuid;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Write why (at least 10 letters)'; end if;
  select l.borrower_user_id into borrower from public.loans l where l.id = p_loan and l.loan_status = 'Requested';
  if not found then raise exception 'This request is gone: removed or already funded'; end if;
  select * into pr from public.proof_requests p
  where p.user_id = borrower
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1
  for update;
  if not found then raise exception 'Nothing was asked'; end if;
  -- The removal holds the same lock: if it got there first, the request is gone now.
  if not exists (select 1 from public.loans l where l.id = p_loan and l.loan_status = 'Requested') then
    raise exception 'This request is gone: removed or already funded';
  end if;
  select coalesce(a.display_name, 'admin') into who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;
  update public.proof_requests
  set funded_anyway_loan = p_loan, funded_anyway_at = now(), funded_anyway_by = coalesce(who, 'admin'),
      funded_anyway_reason = left(trim(p_reason), 500)
  where id = pr.id;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
  values (auth.uid(), 'fund_without_proof', 'loans', p_loan, borrower,
          jsonb_build_object('proof_request_id', pr.id, 'reason', left(trim(p_reason), 500)));
  perform app_private.proof_request_call('proof_fund_anyway', pr.id);
  return public.proof_ask_for_loan(p_loan);
end;
$$;

-- Their own open link, for the borrower's parked request ("Send my info").
create or replace function public.my_open_proof_token()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when n.status = 'open' and n.expires_at > now() then n.token end
  from (select p.status, p.expires_at, p.token from public.proof_requests p
        where p.user_id = auth.uid()
        order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) n;
$$;

revoke all on function app_private.proof_sent_elsewhere(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.proof_hold_needed(public.loans) from public, anon, authenticated;
revoke all on function app_private.hold_request_awaiting_proof() from public, anon, authenticated;
revoke all on function app_private.sync_proof_holds(uuid) from public, anon, authenticated;
revoke all on function app_private.proof_request_syncs_holds() from public, anon, authenticated;
revoke all on function public.my_open_proof_token() from public, anon;
grant execute on function public.my_open_proof_token() to authenticated;
revoke all on function app_private.proof_guard_settings() from public, anon, authenticated;
revoke all on function app_private.proof_guard_daytime(timestamptz) from public, anon, authenticated;
revoke all on function app_private.proof_guard_rows(timestamptz) from public, anon, authenticated;
revoke all on function public.proof_guard_sweep(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.proof_guard_sweep(boolean, timestamptz) to service_role;
revoke all on function public.proof_ask_for_loan(uuid) from public, anon;
grant execute on function public.proof_ask_for_loan(uuid) to authenticated;
revoke all on function public.fund_without_proof(uuid, text) from public, anon;
grant execute on function public.fund_without_proof(uuid, text) to authenticated;
