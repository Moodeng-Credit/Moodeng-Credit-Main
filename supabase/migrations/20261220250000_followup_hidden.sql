-- Two things the team sets by hand for the follow-up helper's page (/follow-up):
--   1. Hidden people: someone the team takes off her lists (Overdue / Due soon / New, and the "Calls" tab).
--   2. Team notes: a short note on a person that she reads on that person's card. The person stays on her lists.
-- Needs 20261220030000_followup_board.sql and 20261220200000_call_queue.sql first. Run alone, stop here.
do $$
begin
  if to_regprocedure('app_private.followup_open_loans(uuid)') is null
     or to_regprocedure('app_private.followup_board_for(uuid)') is null
     or to_regprocedure('public.call_queue_list()') is null then
    raise exception 'Apply 20261220030000_followup_board.sql and 20261220200000_call_queue.sql first';
  end if;
end $$;

-- Pieces:
--   app_private.followup_hidden        who is off her lists (added and removed by hand).
--   app_private.followup_team_notes    one note per person (set, changed and removed by hand), at most 300 characters.
--   app_private.followup_open_loans()  re-created from 20261220030000 with one line more: nobody in followup_hidden.
--                                      Her three lists and the admin's read-only view of her board read it, and so do
--                                      log_followup_contact and the "Call today" copy trigger (20261220220000): she
--                                      cannot log a contact for a hidden person, and a call-page tap about one is not
--                                      copied to her contacts.
--   app_private.followup_board_for()   re-created from 20261220030000 with one key more on every person row:
--                                      team_note (the text, or null). my_followup_board() and admin_followup_board()
--                                      both return it.
--   public.followup_call_list()        her "Calls" tab: public.call_queue_list() without hidden people's rows.
--                                      Admins and everyone else get call_queue_list() unchanged.
-- Not changed: her pay, her "done" numbers and her contact log. A loan already credited to her stays credited, and
-- earlier contacts with a hidden person stay in her log.
-- Careful: running 20261220030000 again puts back the old two functions, without the hidden filter or team_note.
--
-- HIDE someone (by hand on live):
--   insert into app_private.followup_hidden (user_id, note)
--   select id, '<why>' from public.users where username = '<username>'
--   on conflict (user_id) do nothing;
-- SHOW them again:
--   delete from app_private.followup_hidden where user_id = (select id from public.users where username = '<username>');
-- SET or CHANGE a team note:
--   insert into app_private.followup_team_notes (user_id, note)
--   select id, '<note>' from public.users where username = '<username>'
--   on conflict (user_id) do update set note = excluded.note, updated_at = now();
-- REMOVE a team note:
--   delete from app_private.followup_team_notes where user_id = (select id from public.users where username = '<username>');
--
-- Safe to run twice. ROLLBACK:
--   drop function if exists public.followup_call_list();
--   re-run app_private.followup_open_loans and app_private.followup_board_for from 20261220030000_followup_board.sql,
--   then drop table if exists app_private.followup_hidden; drop table if exists app_private.followup_team_notes;
--   (the website's helper "Calls" tab calls followup_call_list: deploy the website without it first.)

create table if not exists app_private.followup_hidden (
  user_id uuid primary key references public.users(id) on delete cascade,
  note text check (note is null or char_length(note) <= 300),
  hidden_at timestamptz not null default now()
);
alter table app_private.followup_hidden enable row level security;
revoke all on app_private.followup_hidden from public, anon, authenticated;
comment on table app_private.followup_hidden is
  'People taken off the follow-up helper''s lists (/follow-up: Overdue, Due soon, New and Calls). Added and removed by hand.';

create table if not exists app_private.followup_team_notes (
  user_id uuid primary key references public.users(id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 1 and 300),
  updated_at timestamptz not null default now()
);
alter table app_private.followup_team_notes enable row level security;
revoke all on app_private.followup_team_notes from public, anon, authenticated;
comment on table app_private.followup_team_notes is
  'A short team note on a person, shown on their card in /follow-up (the helper and the admin view). Set by hand.';

-- From 20261220030000, one line more (marked): nobody in app_private.followup_hidden.
create or replace function app_private.followup_open_loans(v_me uuid)
returns table (
  user_id uuid, first_name text, full_name text, username text, facebook_name text, facebook_url text,
  whatsapp text, whatsapp_verified boolean, past_due_at timestamptz, tz text, repaid numeric,
  funded_at timestamptz, amount numeric, owed numeric, total_left numeric, extensions integer,
  is_overdue boolean, is_soon boolean, is_new boolean
)
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select
    o.*,
    o.past_due_at <= now() as is_overdue,
    o.past_due_at > now() and o.past_due_at <= now() + interval '10 days' as is_soon,
    -- Funded in the last 14 days, deadline still ahead, nothing paid back yet, and no cash-out since that funding.
    (o.funded_at >= now() - interval '14 days'
     and o.past_due_at > now()
     and o.repaid < 0.005
     and not exists (
       select 1 from public.withdrawals w
       where w.borrower_user_id = o.user_id and w.created_at >= o.funded_at
     )) as is_new
  from (
    select
      l.borrower_user_id as user_id,
      coalesce(nullif(split_part(trim(u.display_name), ' ', 1), ''), nullif(trim(u.username), ''), 'Friend') as first_name,
      nullif(trim(u.display_name), '') as full_name,
      nullif(trim(u.username), '') as username,
      nullif(trim(u.facebook_name), '') as facebook_name,
      coalesce(
        case when u.facebook_profile_url ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_profile_url end,
        case when u.facebook_contact ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_contact end
      ) as facebook_url,
      -- Digits only, so the page can build a wa.me / tel: link; anything too short to be a number is dropped.
      case when length(regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g')) >= 8
           then regexp_replace(u.whatsapp_number, '\D', '', 'g') end as whatsapp,
      -- Only a confirmed number gets a message that names the debt (the page words it by this flag).
      (u.whatsapp_verified_at is not null) as whatsapp_verified,
      app_private.loan_past_due_at(l) as past_due_at,
      -- The same zone loan_past_due_at uses, so the dates and the deadline agree.
      case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as tz,
      coalesce(l.repaid_amount, 0) as repaid,
      coalesce(l.funded_at, l.created_at) as funded_at,
      coalesce(l.loan_amount, 0) as amount,
      -- owed = the payment due on that deadline (one part of a two-part loan); total_left = everything still owed.
      app_private.followup_next_payment(l) as owed,
      greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) as total_left,
      -- How many times the due day was moved (for the card's short summary).
      (select count(*)::integer from public.loan_extensions e where e.loan_id = l.id) as extensions
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    where v_me is not null
      and l.borrower_user_id <> v_me
      and l.loan_status = 'Lent'
      and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
      -- Taken off her lists by hand (app_private.followup_hidden, 20261220250000).
      and not exists (select 1 from app_private.followup_hidden fh where fh.user_id = l.borrower_user_id)
  ) o;
$$;

revoke all on function app_private.followup_open_loans(uuid) from public, anon, authenticated;

-- From 20261220030000, one key more (marked): team_note on every person row (in summary).
create or replace function app_private.followup_board_for(v_me uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with
  -- Her "done" numbers start when she started; an admin without a row sees this month and last month.
  since as (
    select coalesce(
      (select h.since from app_private.followup_helpers h where h.user_id = v_me),
      (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila'
    ) as at
  ),
  open_loans as (
    select * from app_private.followup_open_loans(v_me)
  ),
  overdue as (
    -- One row per borrower: their oldest past-due loan sets the days late; owed adds up all their past-due loans.
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_overdue
    group by user_id
  ),
  due_soon as (
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_soon
    group by user_id
  ),
  new_funded as (
    select user_id, min(first_name) as first_name, min(full_name) as full_name, min(username) as username,
           min(facebook_name) as facebook_name, min(facebook_url) as facebook_url, min(whatsapp) as whatsapp, bool_or(whatsapp_verified) as whatsapp_verified,
           min(past_due_at) as past_due_at, min(tz) as tz, max(funded_at) as funded_at,
           round(sum(amount)::numeric, 2) as amount, round(sum(owed)::numeric, 2) as owed,
           round(sum(total_left)::numeric, 2) as total_left, count(*) as loans,
           -- The loan that sets the row (earliest deadline): when it was funded and how much; paid and moved on all.
           (array_agg(funded_at order by past_due_at, funded_at))[1] as b_funded_at,
           (array_agg(tz order by past_due_at, funded_at))[1] as b_tz,
           (array_agg(amount order by past_due_at, funded_at))[1] as b_amount,
           round(sum(repaid)::numeric, 2) as paid_so_far, sum(extensions)::integer as extensions
    from open_loans
    where is_new
    group by user_id
  ),
  -- HER latest contact with each person (never another helper's), how many in the last 30 days, and on how
  -- many Manila days (tries: two calls on one day are one try).
  mine as (
    select
      c.borrower_user_id as user_id,
      jsonb_build_object(
        'last_contact_at', c.created_at,
        'last_channel', c.channel,
        'last_result', c.result,
        'last_promise_date', c.promise_date,
        'last_contact_id', c.id,
        'contacts', c.n30,
        'tries', c.tries,
        'contacted_today', (c.created_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date
      ) as j
    from (
      select distinct on (x.borrower_user_id) x.*
      from (
        select c0.*,
               count(*) filter (where c0.created_at >= now() - interval '30 days')
                 over (partition by c0.borrower_user_id) as n30,
               (select count(distinct (c1.created_at at time zone 'Asia/Manila')::date)
                  from app_private.followup_contacts c1
                 where c1.helper_user_id = v_me and c1.borrower_user_id = c0.borrower_user_id
                   and c1.created_at >= now() - interval '30 days') as tries
        from app_private.followup_contacts c0
        where c0.helper_user_id = v_me
      ) x
      order by x.borrower_user_id, x.created_at desc, x.id desc
    ) c
  ),
  -- A short summary of each person on her lists: their earlier fully repaid loans (how many late, same rule as
  -- "done"), and HER newest note about them (never another helper's).
  -- "Before" = repaid before their oldest open loan was funded (two loans at once do not count each other).
  first_open as (
    select o.user_id, min(o.funded_at) as funded_at from open_loans o group by o.user_id
  ),
  history as (
    select l.borrower_user_id as user_id, count(*)::integer as loans_repaid,
           count(*) filter (where app_private.followup_repaid_late(l))::integer as loans_repaid_late
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    join first_open fo on fo.user_id = l.borrower_user_id
    where (l.repaid_at is null or l.repaid_at <= fo.funded_at)
      and l.loan_status = 'Lent'
      and l.repayment_status::text = 'Paid'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
    group by l.borrower_user_id
  ),
  my_notes as (
    select distinct on (c.borrower_user_id) c.borrower_user_id as user_id, c.note, c.created_at
    from app_private.followup_contacts c
    where v_me is not null and c.helper_user_id = v_me
      and nullif(trim(coalesce(c.note, '')), '') is not null
    order by c.borrower_user_id, c.created_at desc, c.id desc
  ),
  -- A helper (any helper) marked this number as not theirs, and the person has not confirmed a number since.
  -- It stays true after her later contacts, so nothing that names the debt is offered for that number again.
  wrong as (
    select distinct c.borrower_user_id as user_id
    from app_private.followup_contacts c
    join public.users u on u.id = c.borrower_user_id
    where c.result = 'wrong_number'
      and (u.whatsapp_verified_at is null or c.created_at > u.whatsapp_verified_at)
  ),
  summary as (
    select o.user_id, jsonb_build_object(
      'loans_repaid', coalesce(h.loans_repaid, 0),
      'loans_repaid_late', coalesce(h.loans_repaid_late, 0),
      'my_last_note', n.note,
      'my_last_note_at', n.created_at,
      'wrong_number', (w.user_id is not null),
      -- The team's note on this person (app_private.followup_team_notes, 20261220250000), or null.
      'team_note', nullif(btrim(tn.note), '')
    ) as j
    from (select distinct user_id from open_loans) o
    left join history h on h.user_id = o.user_id
    left join my_notes n on n.user_id = o.user_id
    left join wrong w on w.user_id = o.user_id
    left join app_private.followup_team_notes tn on tn.user_id = o.user_id
  ),
  no_contact as (
    select jsonb_build_object(
      'last_contact_at', null, 'last_channel', null, 'last_result', null, 'last_promise_date', null,
      'last_contact_id', null, 'contacts', 0, 'tries', 0, 'contacted_today', false) as j
  ),
  -- Loans fully repaid since she started, by repaid_at (set by the server when a loan turns Paid).
  -- Only loans that were on her lists: repaid in the 10 days before their (first) deadline, or after it.
  -- A loan paid off earlier than that never showed on Due soon, so it is not her work and is not counted.
  -- Late = paid at or after the deadline, or a part of a two-part loan was paid late, or the due day was
  -- moved (loan_extensions) after the old one had already passed.
  -- contacted = credited to her (app_private.followup_credited); those are the loans her pay counts.
  repaid as (
    select
      (l.repaid_at at time zone 'Asia/Manila') as repaid_local,
      app_private.followup_repaid_late(l) as late,
      app_private.followup_credited(v_me, l.borrower_user_id, l.repaid_at, coalesce(l.funded_at, l.created_at)) as contacted
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    cross join since s
    where v_me is not null
      and l.borrower_user_id <> v_me
      and l.repayment_status::text = 'Paid'
      and l.repaid_at is not null
      and l.repaid_at >= s.at
      and l.repaid_at >= coalesce(app_private.loan_next_part_due_at(l, 0), app_private.loan_past_due_at(l)) - interval '10 days'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and not coalesce(u.is_test, false)
      and l.market is distinct from 'ID'
      and u.market is distinct from 'ID'
      and l.repaid_at >= (date_trunc('month', now() at time zone 'Asia/Manila') - interval '1 month') at time zone 'Asia/Manila'
  ),
  months as (
    select date_trunc('month', now() at time zone 'Asia/Manila') as this_start
  ),
  counts as (
    select
      count(*) filter (where r.repaid_local >= m.this_start and not r.late) as this_on_time,
      count(*) filter (where r.repaid_local >= m.this_start and r.late) as this_late,
      count(*) filter (where r.repaid_local >= m.this_start and not r.late and r.contacted) as this_c_on_time,
      count(*) filter (where r.repaid_local >= m.this_start and r.late and r.contacted) as this_c_late,
      count(*) filter (where r.repaid_local < m.this_start and not r.late) as last_on_time,
      count(*) filter (where r.repaid_local < m.this_start and r.late) as last_late,
      count(*) filter (where r.repaid_local < m.this_start and not r.late and r.contacted) as last_c_on_time,
      count(*) filter (where r.repaid_local < m.this_start and r.late and r.contacted) as last_c_late,
      min(m.this_start) as this_start
    from months m left join repaid r on true
  )
  select jsonb_build_object(
    'overdue', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          -- The number she dials: the same digits as whatsapp.
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          -- The last day they could pay on time, in the loan's own timezone.
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_late', greatest(1, ((now() at time zone tz)::date - ((past_due_at - interval '1 second') at time zone tz)::date)),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by past_due_at asc, owed desc), '[]'::jsonb)
      from overdue left join mine c using (user_id) left join summary s using (user_id)
    ),
    'due_soon', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          -- 0 = due today, 1 = tomorrow, ...
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by past_due_at asc, owed desc), '[]'::jsonb)
      from due_soon left join mine c using (user_id) left join summary s using (user_id)
    ),
    'new_funded', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', md5(user_id::text || 'followup'),
          'first_name', first_name,
          'full_name', full_name,
          'username', username,
          'facebook_name', facebook_name,
          'facebook_url', facebook_url,
          'whatsapp', whatsapp,
          'phone', whatsapp,
          'whatsapp_verified', whatsapp is not null and whatsapp_verified,
          'funded_date', (funded_at at time zone tz)::date,
          'amount', amount,
          'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
          'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
          'owed', owed,
          'total_left', total_left,
          'loans', loans,
          'borrowed_date', (b_funded_at at time zone b_tz)::date,
          'borrowed_amount', round(b_amount::numeric, 2),
          'paid_so_far', coalesce(paid_so_far, 0),
          'extensions', coalesce(extensions, 0)
        ) || coalesce(c.j, (select j from no_contact)) || coalesce(s.j, '{}'::jsonb) order by funded_at desc, amount desc), '[]'::jsonb)
      from new_funded left join mine c using (user_id) left join summary s using (user_id)
    ),
    'done', (
      select jsonb_build_object(
        'this_month', jsonb_build_object('on_time', this_on_time, 'late', this_late,
                                         'contacted_on_time', this_c_on_time, 'contacted_late', this_c_late),
        'last_month', jsonb_build_object('on_time', last_on_time, 'late', last_late,
                                         'contacted_on_time', last_c_on_time, 'contacted_late', last_c_late))
      from counts
    ),
    'log', (
      select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb)
      from (
        select c.id, c.created_at, jsonb_build_object(
          'id', c.id,
          'name', coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.username), ''), 'Friend'),
          'channel', c.channel,
          'list', c.list,
          'result', c.result,
          'promise_date', c.promise_date,
          'note', c.note,
          'created_at', c.created_at,
          -- Same rule as her pay: an Overdue / Due soon contact, a real (not test, not refunded) loan funded
          -- before it and fully repaid within 10 days after it.
          'repaid_after', c.list in ('overdue', 'soon') and exists (
            select 1 from public.loans l
            where l.borrower_user_id = c.borrower_user_id
              and l.repayment_status::text = 'Paid'
              and l.refunded_at is null
              and not coalesce(l.is_test, false)
              and l.market is distinct from 'ID'
              and coalesce(l.funded_at, l.created_at) <= c.created_at
              and l.repaid_at > c.created_at
              and l.repaid_at <= c.created_at + interval '10 days')
        ) as j
        from app_private.followup_contacts c
        join public.users u on u.id = c.borrower_user_id
        where v_me is not null and c.helper_user_id = v_me
        order by c.created_at desc, c.id desc
        limit 30
      ) x
    ),
    'pay', (
      select jsonb_build_object(
        'enabled', coalesce((
          select h.fixed_usd > 0 or h.per_loan_usd > 0 or h.on_time_bonus_usd > 0 or h.backlog_pct > 0
          from app_private.followup_helpers h where h.user_id = v_me), false),
        'this_month', app_private.followup_pay_month(
          v_me,
          k.this_start at time zone 'Asia/Manila',
          (k.this_start + interval '1 month') at time zone 'Asia/Manila',
          (k.this_c_on_time + k.this_c_late)::integer),
        'last_month', app_private.followup_pay_month(
          v_me,
          (k.this_start - interval '1 month') at time zone 'Asia/Manila',
          k.this_start at time zone 'Asia/Manila',
          (k.last_c_on_time + k.last_c_late)::integer))
      from counts k
    )
  );
$$;

revoke all on function app_private.followup_board_for(uuid) from public, anon, authenticated;

-- Her "Calls" tab. call_queue_list() checks who is asking (auth.uid(), call_page_allowed()); this function keeps
-- the caller's sign-in, so that still works. A follow-up helper gets the same answer without the rows of people in
-- app_private.followup_hidden (same order, every other key unchanged). Admins and anyone else: unchanged.
create or replace function public.followup_call_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_list jsonb := public.call_queue_list();
begin
  if v_me is null
     or app_private.is_moodeng_admin()
     or not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
     or jsonb_typeof(v_list) <> 'object'
     or jsonb_typeof(v_list -> 'rows') is distinct from 'array' then
    return v_list;
  end if;
  return jsonb_set(v_list, '{rows}', coalesce((
    select jsonb_agg(x.r order by x.n)
    from jsonb_array_elements(v_list -> 'rows') with ordinality x(r, n)
    where not exists (select 1 from app_private.followup_hidden fh where fh.user_id::text = x.r ->> 'user_id')
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.followup_call_list() from public, anon;
grant execute on function public.followup_call_list() to authenticated;
