-- Who lives with this borrower, for the team only (George 2026-12-15): an applicant typed their housemate's name at
-- sign-up and was on the same home internet, and nobody was told because the housemate was in good standing (the
-- linked sweep only speaks up about bad or still-new borrowers). Informs only: holds and rejects nobody.
--
-- household_links(user) = { said, self, started, links: [...] }
--   said   what they typed in "Anyone you live with already on Moodeng?" (users.household_declared_who)
--   self   they typed their own name (it happens a lot), in any word order: not a housemate
--   started  they have begun the pre-screening (an empty extra account has not)
--   links  other accounts in the home. i_said = they named that account, they_said = that account named them,
--          via = linked_accounts (same home internet, device...), same_name = same name as them (maybe a 2nd account).
-- A typed name only counts as an account when it is exactly the name / Facebook name / username of ONE account, or
-- when linked_accounts ties the two as well. Affiliates are left out when only the internet ties them (people sign
-- up on their Wi-Fi), as in linked_hold_links.

create or replace function public.household_links(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $$
  with people as (
    select u.id, u.household_declared, u.household_declared_who,
           array_remove(array[
             nullif(regexp_replace(lower(coalesce(u.display_name, '')), '[^[:alnum:]]', '', 'g'), ''),
             nullif(regexp_replace(lower(coalesce(u.facebook_name, '')), '[^[:alnum:]]', '', 'g'), ''),
             nullif(regexp_replace(lower(coalesce(u.username, '')), '[^[:alnum:]]', '', 'g'), '')
           ], null) as names,
           case when u.household_declared
             then nullif(regexp_replace(lower(coalesce(u.household_declared_who, '')), '[^[:alnum:]]', '', 'g'), '') end as said
      from public.users u
     where u.id = p_user
        or (not coalesce(u.is_test, false) and u.user_role::text is distinct from 'lender')
  ),
  me as (
    select p.*,
           coalesce(p.said = any (p.names), false)
           -- two or more words, every one of them in their own names: "Person New" for New Person
           or coalesce((select count(*) >= 2 and bool_and(position(w in array_to_string(p.names, ' ')) > 0)
                          from regexp_split_to_table(lower(btrim(p.household_declared_who)), '[^[:alnum:]]+') w
                         where p.said is not null and char_length(w) >= 3), false) as self
      from people p where p.id = p_user
  ),
  others as (select * from people where id <> p_user),
  linked as (
    select (x ->> 'user_id')::uuid as other,
           array(select jsonb_array_elements_text(x -> 'via')) as via,
           coalesce((x ->> 'bad')::boolean, false) as bad
      from jsonb_array_elements(public.linked_accounts(p_user)) x
  ),
  i_said as (
    select o.id as other, count(*) over () as n
      from me join others o on me.said = any (o.names)
     where char_length(me.said) >= 5 and not me.self
  ),
  they_said as (
    select o.id as other,
           -- how many accounts carry the name they typed (me included)
           (select count(*) from people p where o.said = any (p.names)) as n
      from me join others o on o.said = any (me.names)
     where char_length(o.said) >= 5 and not (o.said = any (o.names))
  ),
  home as (
    select o.id,
           coalesce(l.via, '{}'::text[]) as via,
           coalesce(l.bad, false) as bad,
           (i.other is not null and (i.n = 1 or l.other is not null)) as i_said,
           (t.other is not null and (t.n = 1 or l.other is not null)) as they_said,
           (l.other is not null and o.names && me.names) as same_name
      from others o
      cross join me
      left join linked l on l.other = o.id
      left join i_said i on i.other = o.id
      left join they_said t on t.other = o.id
     where l.other is not null or i.other is not null or t.other is not null
  ),
  kept as (
    select h.* from home h
     where (cardinality(h.via) > 0 or h.i_said or h.they_said)
       and (h.i_said or h.they_said or h.via <> array['same home internet']
            or not exists (select 1 from public.referral_codes rc
                            where rc.owner_user_id = h.id and rc.is_active
                              and (coalesce(rc.current_uses, 0) >= 10 or coalesce(rc.is_ambassador, false))))
  ),
  facts as (
    select k.*, u.username, u.loan_access_status as status, u.created_at,
           coalesce(s.funded, 0) as funded, coalesce(s.on_time, 0) as on_time, coalesce(s.late, 0) as late,
           coalesce(s.owed, 0) as owed, s.due, coalesce(s.overdue, false) as overdue, coalesce(s.requested, 0) as requested,
           (coalesce(u.loan_access_status, 'none') not in ('approved', 'rejected') and u.ghosted_at is null
             and exists (select 1 from public.pre_screenings ps
                          where ps.user_id = u.id and ps.team_decision is distinct from 'not_fit'
                            and ps.created_at > now() - interval '30 days')) as applying
      from kept k
      join public.users u on u.id = k.id
      left join lateral (
        select count(*) filter (where l.funded_at is not null and l.refunded_at is null) as funded,
               count(*) filter (where app_private.is_loan_repaid_on_time(l)) as on_time,
               count(*) filter (where app_private.is_loan_fully_repaid(l) and not app_private.is_loan_repaid_on_time(l)) as late,
               sum(greatest(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 0)) filter (where o.open) as owed,
               min(l.due_date) filter (where o.open) as due,
               bool_or(o.open and app_private.loan_past_due_at(l) < now()) as overdue,
               sum(l.loan_amount) filter (where l.loan_status = 'Requested' and l.created_at > now() - interval '30 days') as requested
          from public.loans l
          cross join lateral (select l.loan_status = 'Lent' and l.repayment_status::text <> 'Paid' and l.refunded_at is null as open) o
         where l.borrower_user_id = k.id and not coalesce(l.is_test, false)
      ) s on true
  )
  select jsonb_build_object(
    'said', (select nullif(btrim(me.household_declared_who), '') from me where me.household_declared),
    'self', coalesce((select me.self from me), false),
    'started', exists (select 1 from public.pre_screenings ps where ps.user_id = p_user),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', f.id, 'username', f.username, 'status', f.status, 'via', to_jsonb(f.via), 'bad', f.bad,
               'i_said', f.i_said, 'they_said', f.they_said, 'same_name', f.same_name,
               'funded', f.funded, 'on_time', f.on_time, 'late', f.late, 'owed', f.owed, 'due', f.due,
               'overdue', f.overdue, 'requested', f.requested, 'applying', f.applying)
             order by (f.i_said or f.they_said) desc, f.owed desc, f.funded desc, f.created_at)
        from facts f), '[]'::jsonb));
$$;

revoke all on function public.household_links(uuid) from public, anon, authenticated;
grant execute on function public.household_links(uuid) to service_role;

-- Who the team was already told about, so each housemate is said once. Not linked_account_alerts: a row there stops
-- the sweep's later warning about a bad account.
create table if not exists public.household_alerts (
  user_id uuid not null references public.users (id) on delete cascade,
  other_key text not null,
  told_at timestamptz not null default now(),
  primary key (user_id, other_key)
);
alter table public.household_alerts enable row level security;
revoke all on table public.household_alerts from public, anon, authenticated;
grant select, insert, update, delete on table public.household_alerts to service_role;
