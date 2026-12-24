-- MAHJID PROGRAM: A CONTRACT AND ITS OWN CATEGORY (George, 2026-12-24: "for those under the mahjid program make them
-- sign a contract and put them in a special category in the database, have to add the 1 dollar fee on top all future
-- loans, and contract to repay etc. and work together on future police report if necessary").
--
-- 1. public.old_loan_contracts: the name they typed, when, and the exact words. One per plan, kept when the plan or the
--    account goes. The words live only in app_private.old_loan_contract_text (the app shows what the server sends).
-- 2. my_old_loan_plan() also says `signed`, and sends the contract while it is not signed.
--    sign_old_loan_contract() keeps the signature; for somebody who has not started yet the signature is their yes.
-- 3. No new request without it: trg_old_loan_contract on public.loans (borrower's own inserts, plan started, not paid
--    off yet, contract not signed).
-- 4. public.borrower_categories: one row per person and category, admins only. 'mahjid_program' follows old_loan_plans
--    by itself (added when offered, gone when the plan is removed).
-- 5. admin_old_loan_plans() also lists the signature.
-- The $1 itself is not changed: it is already asked on each new loan until the old loan is paid (20261224100000).
--
-- SWITCH: telegram_bot_settings.old_loan_contract (on | off). Starts off: turned on once the app that can show the
-- contract is live, or people would be stopped with nothing to sign.
-- ROLLBACK: set it to off; signatures and categories stay.
set lock_timeout = '5s';

create table if not exists public.old_loan_contracts (
   id uuid primary key default gen_random_uuid(),
   plan_id uuid unique references public.old_loan_plans (id) on delete set null,
   user_id uuid references public.users (id) on delete set null,
   signed_name text not null check (length(btrim(signed_name)) between 3 and 120),
   -- The name on their ID that day.
   id_name text,
   lang text not null check (lang in ('en', 'fil')),
   owed numeric not null,
   per_loan numeric not null,
   -- The exact words they signed.
   body text not null,
   signed_at timestamptz not null default clock_timestamp()
);
create index if not exists old_loan_contracts_user on public.old_loan_contracts (user_id);
comment on table public.old_loan_contracts is 'Mahjid program: the contract each person signs with their full name (sign_old_loan_contract).';
alter table public.old_loan_contracts enable row level security;
revoke all on public.old_loan_contracts from public, anon, authenticated;
grant select on public.old_loan_contracts to authenticated, service_role;
drop policy if exists old_loan_contracts_admin_read on public.old_loan_contracts;
create policy old_loan_contracts_admin_read on public.old_loan_contracts for select to authenticated using (private.current_user_is_admin());

create table if not exists public.borrower_categories (
   user_id uuid not null references public.users (id) on delete cascade,
   category text not null check (category in ('mahjid_program')),
   since timestamptz not null default now(),
   primary key (user_id, category)
);
create index if not exists borrower_categories_category on public.borrower_categories (category);
comment on table public.borrower_categories is 'Special groups of borrowers, for the team only. mahjid_program = has a row in old_loan_plans that is not cancelled.';
alter table public.borrower_categories enable row level security;
revoke all on public.borrower_categories from public, anon, authenticated;
grant select on public.borrower_categories to authenticated, service_role;
drop policy if exists borrower_categories_admin_read on public.borrower_categories;
create policy borrower_categories_admin_read on public.borrower_categories for select to authenticated using (private.current_user_is_admin());

create or replace function app_private.sync_mahjid_category()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
   if new.status <> 'cancelled' then
      insert into public.borrower_categories (user_id, category, since) values (new.user_id, 'mahjid_program', new.offered_at)
      on conflict do nothing;
   elsif not exists (select 1 from public.old_loan_plans p where p.user_id = new.user_id and p.status <> 'cancelled') then
      delete from public.borrower_categories where user_id = new.user_id and category = 'mahjid_program';
   end if;
   return null;
end;
$$;
revoke all on function app_private.sync_mahjid_category() from public, anon, authenticated;
drop trigger if exists old_loan_plans_category on public.old_loan_plans;
create trigger old_loan_plans_category after insert or update of status on public.old_loan_plans
   for each row execute function app_private.sync_mahjid_category();
insert into public.borrower_categories (user_id, category, since)
select p.user_id, 'mahjid_program', p.offered_at from public.old_loan_plans p where p.status <> 'cancelled'
on conflict do nothing;

-- The words. The first line of a group is its heading; a blank line between groups (src/app/screen/deal/agreementText.ts
-- draws it). They never read "Mahjid" or "program". Nothing here says somebody was tricked: not all of them told us so.
-- src/lib/oldLoanContractSample.ts has the same text for the preview, checked by a test.
create or replace function app_private.old_loan_contract_text(p_lang text, p_owed numeric, p_per_loan numeric)
returns text
language sql immutable set search_path = ''
as $$
   -- FIL: native check
   select replace(replace(replace(case when p_lang = 'fil' then
'Ang old loan ko
Isinasara ng Moodeng ang old loan ko, kaya hindi ko babayaran nang isang bagsak ang {owed}
Utang ko pa rin ang {owed}. Babayaran ko ito nang {step} sa bawat bagong loan

Ang mga bagong loan ko
May dagdag na {step} sa bayad ng bawat bagong loan, hanggang mabayaran ang {owed}. Halimbawa: {back} ang babayaran sa $15 na loan
Babayaran ko nang buo ang bawat loan, sa due date o mas maaga
Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao
Hindi ko ibibigay kahit kanino ang account ko o ang mga code ko

Kung may nanloko sa akin
Sasabihin ko sa Moodeng ang totoo kung saan napunta ang pera
Kung kailangan ng police report tungkol sa taong kumuha nito, tutulong ako sa Moodeng: ang kuwento ko, mga chat ko at mga resibo ko

Mabuting malaman
Kapag hindi ko binayaran ang isang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan
Hindi pa ito bagong loan kapag pumirma ako. Tinitingnan muna ng Moodeng ang bawat request'
   else
'My old loan
Moodeng closes my old loan, so I do not pay the {owed} all at once
I still owe the {owed}. I pay it back {step} at a time, with each new loan

My new loans
Each new loan pays back {step} more, until the {owed} is paid. Example: a $15 loan pays back {back}
I pay back every loan in full, on its due date or earlier
I pay only in the Moodeng app, never to a person
I never share my account or my codes with anyone

If someone tricked me
I tell Moodeng the truth about where the money went
If a police report about the person who took it is needed, I work on it with Moodeng: my story, my chats and my receipts

Good to know
If I do not pay back a loan, Moodeng can stop giving me new loans
Signing is not a new loan yet. Moodeng checks each request first'
   end,
   '{owed}', '$' || regexp_replace(to_char(p_owed, 'FM999990.00'), '\.00$', '')),
   '{step}', '$' || regexp_replace(to_char(p_per_loan, 'FM999990.00'), '\.00$', '')),
   '{back}', '$' || regexp_replace(to_char(app_private.fixed_loan_repayment(15, false) + p_per_loan, 'FM999990.00'), '\.00$', ''));
$$;
revoke all on function app_private.old_loan_contract_text(text, numeric, numeric) from public, anon, authenticated;

create or replace function app_private.old_loan_contract_on()
returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.telegram_bot_settings s where s.key = 'old_loan_contract' and s.value = 'on') $$;
revoke all on function app_private.old_loan_contract_on() from public, anon, authenticated;

create or replace function public.my_old_loan_plan(p_loan uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
   select jsonb_build_object(
      'status', case when p.status = 'active' and p.owed - s.paid <= 0 then 'done' else p.status end,
      'owed', x.owed,
      'paid', s.paid,
      'left', greatest(x.owed - s.paid, 0),
      'per_loan', p.per_loan,
      'extra', app_private.old_loan_extra(p.user_id, p_loan),
      -- what the card shows: the limit now, and what they can borrow (once they say yes, or by now)
      'limit', floor(app_private.effective_limit(u.cs)),
      'borrow', app_private.old_loan_borrow(p.user_id, p.status = 'offered'))
      -- The contract to read and sign. Not there = nothing to sign (signed, all paid, or the switch is off).
      || case when app_private.old_loan_contract_on() and x.owed - s.paid > 0
                   and not exists (select 1 from public.old_loan_contracts c where c.plan_id = p.id)
              then jsonb_build_object('contract', jsonb_build_object(
                 'en', app_private.old_loan_contract_text('en', x.owed, p.per_loan),
                 'fil', app_private.old_loan_contract_text('fil', x.owed, p.per_loan)))
              else '{}'::jsonb end
     from public.old_loan_plans p
     join public.loans l on l.id = p.old_loan_id
     join public.users u on u.id = p.user_id
     cross join lateral app_private.old_loan_plan_sums(p.id) s
     cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
    where p.user_id = auth.uid()
      and (p.status = 'active'
           or (p.status = 'offered' and l.loan_status::text = 'Lent' and l.repayment_status::text <> 'Paid' and l.refunded_at is null));
$$;

-- {ok: true, plan} or {ok: false, reason: 'name'}. Anything else is an error, and then nothing is saved or started.
create or replace function public.sign_old_loan_contract(p_name text, p_lang text default 'en')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
   v_uid uuid := auth.uid();
   v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
   v_lang text := case when p_lang = 'fil' then 'fil' else 'en' end;
   v_typed text[] := app_private.name_words(p_name);
   v_id_name text;
   v_id text[];
   v_plan public.old_loan_plans;
   v_owed numeric;
begin
   if v_uid is null then
      raise exception 'Sign in first.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where user_id = v_uid and status <> 'cancelled' for update;
   if not found then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   -- A second tap, or signed on another phone: the first signature stands.
   if not exists (select 1 from public.old_loan_contracts c where c.plan_id = v_plan.id) then
      if cardinality(v_typed) < 2 then
         return jsonb_build_object('ok', false, 'reason', 'name');
      end if;
      select k.full_name into v_id_name from public.kyc_identities k
       where k.user_id = v_uid and k.session_status ilike 'approved' and k.full_name is not null order by k.session_created_at desc limit 1;
      v_id := app_private.name_words(v_id_name);
      if cardinality(v_id) >= 2 and (select count(*) from unnest(v_typed) w where w = any (v_id)) < 2 then
         return jsonb_build_object('ok', false, 'reason', 'name');
      end if;
      select coalesce(v_plan.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) into v_owed
        from public.loans l where l.id = v_plan.old_loan_id;
      insert into public.old_loan_contracts (plan_id, user_id, signed_name, id_name, lang, owed, per_loan, body)
      values (v_plan.id, v_uid, v_name, v_id_name, v_lang, v_owed, v_plan.per_loan,
              app_private.old_loan_contract_text(v_lang, v_owed, v_plan.per_loan));
   end if;
   if v_plan.status = 'offered' then
      perform public.accept_old_loan_plan(); -- closes the old loan and tells the team
   end if;
   return jsonb_build_object('ok', true, 'plan', public.my_old_loan_plan());
end;
$$;
revoke all on function public.sign_old_loan_contract(text, text) from public, anon;
grant execute on function public.sign_old_loan_contract(text, text) to authenticated;

-- The borrower's own answer only, for the trigger below (it runs as them).
create or replace function public.my_old_loan_unsigned()
returns boolean
language sql stable security definer set search_path = ''
as $$
   select app_private.old_loan_contract_on() and exists (
      select 1 from public.old_loan_plans p
       where p.user_id = auth.uid() and p.status = 'active'
         and app_private.old_loan_extra(p.user_id) > 0
         and not exists (select 1 from public.old_loan_contracts c where c.plan_id = p.id));
$$;
revoke all on function public.my_old_loan_unsigned() from public, anon;
grant execute on function public.my_old_loan_unsigned() to authenticated;

create or replace function app_private.enforce_old_loan_contract()
returns trigger
language plpgsql set search_path = ''
as $$
begin
   if current_user = 'authenticated' and coalesce(public.my_old_loan_unsigned(), false) then
      raise exception 'loans: sign the agreement about your old loan first. Refresh the page and open the loan form again.';
   end if;
   return new;
end;
$$;
drop trigger if exists trg_old_loan_contract on public.loans;
create trigger trg_old_loan_contract before insert on public.loans for each row execute function app_private.enforce_old_loan_contract();

create or replace function public.admin_old_loan_plans(p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   return coalesce((
      select jsonb_agg(jsonb_build_object(
         'id', p.id, 'user_id', p.user_id,
         'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username, left(u.id::text, 8)),
         'username', u.username,
         'status', case when p.status = 'active' and x.owed - s.paid <= 0 then 'done'
                        when p.status = 'offered' and (l.repayment_status::text = 'Paid' or l.refunded_at is not null) then 'closed'
                        else p.status end,
         'owed', x.owed, 'paid', s.paid, 'left', greatest(x.owed - s.paid, 0), 'per_loan', p.per_loan,
         'offered_at', p.offered_at, 'started_at', p.started_at, 'started_via', p.started_via,
         'contract', (select jsonb_build_object('name', c.signed_name, 'at', c.signed_at, 'lang', c.lang, 'body', c.body)
                        from public.old_loan_contracts c where c.plan_id = p.id),
         'blocked', coalesce(u.loan_requests_blocked, false),
         'limit', floor(app_private.effective_limit(u.cs)),
         'limit_before', case when p.loan_before ->> 'cs' is not null then floor(app_private.effective_limit((p.loan_before ->> 'cs')::numeric)) end,
         'start_limit', app_private.old_loan_start_limit(),
         'old_loan', jsonb_build_object('id', l.id, 'tracking_id', l.tracking_id, 'amount', l.loan_amount,
            'total', l.total_repayment_amount, 'due_date', l.due_date, 'vault', l.vault_address is not null),
         'loans', coalesce((select jsonb_agg(jsonb_build_object('loan_id', n.id, 'amount', n.loan_amount, 'total', n.total_repayment_amount,
               'extra', a.amount, 'due_date', n.due_date, 'funded', n.funded_at is not null, 'paid', n.repayment_status::text = 'Paid')
               order by a.created_at desc)
             from public.old_loan_plan_loans a join public.loans n on n.id = a.loan_id
            where a.plan_id = p.id and app_private.old_loan_plan_counts(n)), '[]'::jsonb))
         order by p.offered_at desc, p.id)
        from public.old_loan_plans p
        join public.users u on u.id = p.user_id
        join public.loans l on l.id = p.old_loan_id
        cross join lateral app_private.old_loan_plan_sums(p.id) s
        cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
       where p.status <> 'cancelled' and (p_user is null or p.user_id = p_user)
   ), '[]'::jsonb);
end;
$$;

insert into public.telegram_bot_settings (key, value) values ('old_loan_contract', 'off') on conflict (key) do nothing;
