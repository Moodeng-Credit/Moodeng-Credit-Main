-- /follow-up: every card says if the person came through Mahjid's code or not (George 2026-12-22: "show it was referred
-- by Mahjid or not"). Mahjid was banned that day: borrowers paid money to TarsiCash that never reached Moodeng.
--
-- The board now also carries "mahjid": the row keys of the people who signed up with the code MAHJID and have an open
-- loan. Each row of the Calls tab carries "mahjid": true or false. The second half of this file is
-- the call list itself (one new table).
--
--   app_private.is_mahjid_referral(user)
--   app_private.followup_mahjid()
--   public.my_followup_board()          as in 20261223030000, plus "mahjid"
--   public.admin_followup_board(text)   as in 20261223030000, plus "mahjid"
--   public.followup_call_list()         as in 20261221140000, plus "mahjid" on each row
--
-- Needs 20261223030000_followup_extend.sql and 20261221140000_followup_calls_due.sql first. Re-running those, or any
-- older follow-up migration, undoes it: run this one again after.
-- Rollback: re-run 20261221140000 (followup_call_list only) and 20261223030000, then drop the functions and the table
-- named *mahjid*.

create or replace function app_private.is_mahjid_referral(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.users u
    join public.referral_codes c on c.id = u.redeemed_referral_code_id
    where u.id = p_user and upper(c.code) = 'MAHJID')
$$;
revoke all on function app_private.is_mahjid_referral(uuid) from public, anon, authenticated;

create or replace function app_private.followup_mahjid()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  -- The same key as the cards (app_private.followup_board_for).
  select coalesce(jsonb_agg(md5(u.id::text || 'followup')), '[]'::jsonb)
  from public.users u
  join public.referral_codes c on c.id = u.redeemed_referral_code_id
  where upper(c.code) = 'MAHJID'
    and exists (select 1 from public.loans l
                where l.borrower_user_id = u.id and l.loan_status::text = 'Lent' and l.repayment_status::text <> 'Paid')
$$;
revoke all on function app_private.followup_mahjid() from public, anon, authenticated;

create or replace function public.my_followup_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_contract jsonb;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    return jsonb_build_object('allowed', false);
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
    return jsonb_build_object('allowed', true, 'contract_needed', true, 'contract', v_contract);
  end if;
  -- An admin with no helper row sees everyone's contacts on this page, so a missed call by anyone counts.
  return app_private.followup_board_for(v_me)
    || jsonb_build_object('allowed', true, 'contract', v_contract,
         'call_again', app_private.followup_call_again(
           case when exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then v_me end),
         'open_calls', app_private.followup_open_calls(v_me),
         'stuck', app_private.followup_stuck(),
         'extend', app_private.followup_extend(),
         'mahjid', app_private.followup_mahjid());
end;
$$;
revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;

create or replace function public.admin_followup_board(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
  v_username text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id, username into v_id, v_username from public.users where id = v_who::uuid;
  else
    select id, username into v_id, v_username from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_id) then
    raise exception '% is not a follow-up helper', p_who using errcode = 'P0002';
  end if;
  return app_private.followup_board_for(v_id)
    || jsonb_build_object('allowed', true, 'viewing', coalesce(nullif(trim(v_username), ''), v_who),
                          'contract', app_private.followup_contract_for(v_id),
                          'call_again', app_private.followup_call_again(v_id),
                          'stuck', app_private.followup_stuck(),
                          'extend', app_private.followup_extend(),
                          'mahjid', app_private.followup_mahjid());
end;
$$;
revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;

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
    select jsonb_agg(a.r || jsonb_build_object('mahjid', app_private.is_mahjid_referral((a.r ->> 'user_id')::uuid)) order by a.place, a.n)
    from (
      select x.r, case when x.r ->> 'kind' in ('asked', 'promised') then 1 else 3 end as place, x.n
      from jsonb_array_elements(v_list -> 'rows') with ordinality x(r, n)
      where not exists (select 1 from app_private.followup_hidden fh where fh.user_id::text = x.r ->> 'user_id')
      union all
      select q.r, 2, row_number() over (order by q.days_left, (q.r ->> 'owed')::numeric desc, q.user_id)
      from app_private.followup_due_rows(v_me) q
      -- The page is off or not hers yet (contract unsigned): no rows at all.
      where v_list ->> 'allowed' = 'true' and v_list ->> 'on' = 'true'
        and not exists (select 1 from jsonb_array_elements(v_list -> 'rows') y where y ->> 'user_id' = q.user_id::text)
    ) a
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.followup_call_list() from public, anon;
grant execute on function public.followup_call_list() to authenticated;

-- ── The Mahjid call list (George 2026-12-22: "calling all people associated with Mahjid, and track it") ──
--
-- Everyone who signed up with the code MAHJID, for the helper to call once: what happened with Mahjid / TarsiCash.
-- One shared list: a result saved by anyone on the team shows for everyone, so nobody is called twice.
--   app_private.followup_mahjid_calls   → one row per saved result (the newest one counts)
--   public.followup_mahjid_list()       → the people and the newest result of each. Never an email, wallet or user id.
--   public.followup_mahjid_save(...)    → saves one result. Someone on her Overdue / Soon / New lists also gets it as a
--                                         normal contact there ("Called today"), so she does not call them twice.
create table if not exists app_private.followup_mahjid_calls (
  id bigint generated always as identity primary key,
  helper_user_id uuid not null references public.users(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  -- 'contacted' = someone on the team already talked to them, set by hand: the row then has no call button. To add one:
  --   insert into app_private.followup_mahjid_calls (helper_user_id, user_id, result, by_name)
  --   values ('<team member>', '<person>', 'contacted', 'Name');
  result text not null check (result in ('paid_outside', 'not_paid', 'no_answer', 'wrong_number', 'contacted')),
  -- Only for paid_outside, as they told her: pesos and the day.
  amount_php numeric check (amount_php is null or (amount_php > 0 and amount_php <= 1000000)),
  paid_on date,
  note text check (note is null or char_length(note) <= 500),
  -- The name to show, for a row set by hand; null = the caller's own first name.
  by_name text check (char_length(btrim(by_name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists followup_mahjid_calls_user_idx on app_private.followup_mahjid_calls (user_id, created_at desc, id desc);
alter table app_private.followup_mahjid_calls enable row level security;
revoke all on app_private.followup_mahjid_calls from public, anon, authenticated;
comment on table app_private.followup_mahjid_calls is
  'What people who joined with the code MAHJID said when the team called them (paid TarsiCash / gave money, or not).';

-- Signed in as a helper (contract signed, when she has one) or an admin.
create or replace function app_private.followup_mahjid_allowed(v_me uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_contract jsonb;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) or app_private.is_moodeng_admin()) then
    return false;
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  return not (coalesce((v_contract ->> 'enabled')::boolean, false) and not coalesce((v_contract ->> 'signed')::boolean, false));
end;
$$;
revoke all on function app_private.followup_mahjid_allowed(uuid) from public, anon, authenticated;

-- Who is on the list: his code, or added by hand (a row in followup_mahjid_calls). Not: herself, test users, closed accounts, people the team took off her lists.
create or replace function app_private.followup_mahjid_people(v_me uuid)
returns table (user_id uuid)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select u.id
  from public.users u
  where (app_private.is_mahjid_referral(u.id) or exists (select 1 from app_private.followup_mahjid_calls m where m.user_id = u.id))
    and u.id <> v_me
    and not coalesce(u.is_test, false)
    and u.account_status::text = 'active'
    and not exists (select 1 from app_private.followup_hidden fh where fh.user_id = u.id)
$$;
revoke all on function app_private.followup_mahjid_people(uuid) from public, anon, authenticated;

create or replace function public.followup_mahjid_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
begin
  if not app_private.followup_mahjid_allowed(v_me) then
    return jsonb_build_object('allowed', false);
  end if;
  return jsonb_build_object('allowed', true, 'rows', coalesce((
    with open_loans as (
      -- The payment due first, as on her cards.
      select distinct on (o.user_id) o.user_id, o.owed,
             ((o.past_due_at - interval '1 second') at time zone o.tz)::date as due_on,
             (now() at time zone o.tz)::date as today
      from app_private.followup_open_loans(v_me) o
      order by o.user_id, o.past_due_at
    ), last_call as (
      select distinct on (m.user_id) m.*
      from app_private.followup_mahjid_calls m
      order by m.user_id, m.created_at desc, m.id desc
    )
    select jsonb_agg(jsonb_build_object(
        'key', md5(u.id::text || 'followup'),
        'first_name', coalesce(nullif(split_part(trim(u.display_name), ' ', 1), ''), nullif(trim(u.username), ''), 'Friend'),
        'full_name', nullif(trim(u.display_name), ''),
        'username', nullif(trim(u.username), ''),
        'facebook_name', nullif(trim(u.facebook_name), ''),
        'facebook_url', coalesce(
          case when u.facebook_profile_url ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_profile_url end,
          case when u.facebook_contact ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then u.facebook_contact end),
        'phone', case when length(regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g')) >= 8
                      then regexp_replace(u.whatsapp_number, '\D', '', 'g') end,
        'phone_ok', u.whatsapp_verified_at is not null,
        'owed', ol.owed, 'due_on', ol.due_on, 'days_late', greatest(0, ol.today - ol.due_on),
        'team_note', (select tn.note from app_private.followup_team_notes tn where tn.user_id = u.id),
        'result', lc.result, 'amount_php', lc.amount_php, 'paid_on', lc.paid_on, 'note', lc.note, 'called_at', lc.created_at,
        'by', case when lc.id is null then null when lc.helper_user_id = v_me and lc.result <> 'contacted' then 'You' else (
          select coalesce(lc.by_name, nullif(split_part(trim(hu.display_name), ' ', 1), ''), nullif(trim(hu.username), ''), 'Team')
          from public.users hu where hu.id = lc.helper_user_id) end,
        'tries', (select count(distinct (m.created_at at time zone 'Asia/Manila')::date) from app_private.followup_mahjid_calls m where m.user_id = u.id)
      ) order by (ol.user_id is null), ol.due_on, (u.whatsapp_number is null), u.created_at, u.id)
    from app_private.followup_mahjid_people(v_me) p
    join public.users u on u.id = p.user_id
    left join open_loans ol on ol.user_id = u.id
    left join last_call lc on lc.user_id = u.id
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.followup_mahjid_list() from public, anon;
grant execute on function public.followup_mahjid_list() to authenticated;

create or replace function public.followup_mahjid_save(
  p_key text, p_result text, p_amount_php numeric default null, p_paid_on date default null, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_user uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_paid boolean := p_result = 'paid_outside';
  v_contact bigint;
begin
  if not app_private.followup_mahjid_allowed(v_me) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_result is null or p_result not in ('paid_outside', 'not_paid', 'no_answer', 'wrong_number') then
    raise exception 'bad result' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'note too long' using errcode = '22023';
  end if;
  if v_paid and (p_amount_php <= 0 or p_amount_php > 1000000) then
    raise exception 'bad amount' using errcode = '22023';
  end if;
  if v_paid and p_paid_on > (now() at time zone 'Asia/Manila')::date then
    raise exception 'that day has not come yet' using errcode = '22023';
  end if;
  select p.user_id into v_user from app_private.followup_mahjid_people(v_me) p where md5(p.user_id::text || 'followup') = p_key;
  if v_user is null then
    raise exception 'not on the list' using errcode = 'P0002';
  end if;
  if (select m.result from app_private.followup_mahjid_calls m where m.user_id = v_user order by m.created_at desc, m.id desc limit 1) = 'contacted' then
    raise exception 'already contacted by the team' using errcode = 'P0002';
  end if;

  insert into app_private.followup_mahjid_calls (helper_user_id, user_id, result, amount_php, paid_on, note)
  values (v_me, v_user, p_result, case when v_paid then p_amount_php end, case when v_paid then p_paid_on end, v_note);

  -- Also on her normal lists: the same call shows there. A result she already saved for it stays.
  if exists (select 1 from app_private.followup_open_loans(v_me) o
             where o.user_id = v_user and (o.is_overdue or o.is_soon or o.is_new)) then
    v_contact := (public.log_followup_contact(p_key, 'call', 'overdue') ->> 'id')::bigint;
    if exists (select 1 from app_private.followup_contacts c where c.id = v_contact and c.result is null) then
      perform public.save_followup_result(v_contact,
        case p_result when 'no_answer' then 'no_answer' when 'wrong_number' then 'wrong_number' else 'talked' end,
        null, left('Mahjid call. ' || coalesce(v_note, ''), 500));
    end if;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.followup_mahjid_save(text, text, numeric, date, text) from public, anon;
grant execute on function public.followup_mahjid_save(text, text, numeric, date, text) to authenticated;
