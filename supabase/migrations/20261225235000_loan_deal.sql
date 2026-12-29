-- A SMALL EXTRA ON THE NEXT LOAN, AGREED WITH ONE BORROWER (George, 2026-12-25). Example: $15 pays back $17.50, not $16.50.
-- Not the old loan plan (20261224100000): this borrower owes nothing, so nothing here says "old loan", moves their limit
-- or puts them in a category.
--
-- 1. public.loan_deals: who, how much extra, on how many loans, and the contract they signed (name, time, exact words).
--    Rows are added by the team in the database, only for somebody whose loans are all paid: the contract says so.
-- 2. The borrower signs in the app before the loan form (my_loan_deal, sign_loan_deal). No request without it.
-- 3. The request pays back the usual 10% plus the extra, to the cent. public.loan_deal_loans says which loans carry it; a
--    request that is deleted or runs out frees it. Never on a loan in 2 parts, like the old loan plan.
--
-- No row in loan_deals = nothing changes for anybody.
-- ROLLBACK: update public.loan_deals set status = 'cancelled'; (signatures stay)
set lock_timeout = '5s';

create table if not exists public.loan_deals (
   id uuid primary key default gen_random_uuid(),
   user_id uuid references public.users (id) on delete set null,
   extra numeric not null check (extra > 0 and extra <= 5 and extra = round(extra, 2)),
   loans integer not null default 1 check (loans between 1 and 24),
   -- The loan amount in the contract's example.
   example_amount numeric not null check (example_amount > 0 and example_amount = round(example_amount, 2)),
   status text not null default 'active' check (status in ('active', 'cancelled')),
   note text,
   created_at timestamptz not null default now(),
   signed_at timestamptz,
   signed_name text check (length(btrim(signed_name)) between 3 and 120),
   -- The name on their ID that day.
   id_name text,
   lang text check (lang in ('en', 'fil')),
   body text,
   check ((signed_at is null) = (signed_name is null) and (signed_at is null) = (body is null) and (signed_at is null) = (lang is null))
);
create unique index if not exists loan_deals_one_active on public.loan_deals (user_id) where status = 'active';
create table if not exists public.loan_deal_loans (
   loan_id uuid primary key references public.loans (id) on delete cascade,
   deal_id uuid not null references public.loan_deals (id) on delete cascade,
   amount numeric not null check (amount > 0),
   created_at timestamptz not null default now()
);
create index if not exists loan_deal_loans_deal on public.loan_deal_loans (deal_id);
comment on table public.loan_deals is 'A small extra one borrower agreed to pay back on their next loan(s), with the contract they signed. Not an old loan.';
alter table public.loan_deals enable row level security;
alter table public.loan_deal_loans enable row level security;
revoke all on public.loan_deals, public.loan_deal_loans from public, anon, authenticated;
grant select on public.loan_deals, public.loan_deal_loans to authenticated, service_role;
drop policy if exists loan_deals_admin_read on public.loan_deals;
create policy loan_deals_admin_read on public.loan_deals for select to authenticated using (private.current_user_is_admin());
drop policy if exists loan_deal_loans_admin_read on public.loan_deal_loans;
create policy loan_deal_loans_admin_read on public.loan_deal_loans for select to authenticated using (private.current_user_is_admin());

-- Their deal while it still has a loan to go on. p_except_loan: the request being edited does not count as used.
create or replace function app_private.loan_deal_open(p_user uuid, p_except_loan uuid default null)
returns setof public.loan_deals
language sql stable security definer set search_path = ''
as $$
   select d.* from public.loan_deals d
    where d.user_id = p_user and d.status = 'active'
      and not exists (select 1 from public.old_loan_plans p where p.user_id = p_user and p.status <> 'cancelled')
      and (select count(*) from public.loan_deal_loans x join public.loans l on l.id = x.loan_id
            where x.deal_id = d.id and x.loan_id is distinct from p_except_loan and app_private.old_loan_plan_counts(l)) < d.loans;
$$;
revoke all on function app_private.loan_deal_open(uuid, uuid) from public, anon, authenticated;

-- The one number the request rules add to the 10% (enforce_new_loan_terms, edit_loan_request): the old loan plan's
-- dollar as before, or else a signed deal's extra.
create or replace function app_private.old_loan_extra(p_user uuid, p_except_loan uuid default null)
returns numeric
language sql stable security definer set search_path = ''
as $$
   select coalesce((
      select greatest(least(p.per_loan, p.owed - s.attached), 0)
        from public.old_loan_plans p
        cross join lateral app_private.old_loan_plan_sums(p.id, p_except_loan) s
       where p.user_id = p_user and p.status = 'active' and p.old_loan_id is distinct from p_except_loan
   ), (select d.extra from app_private.loan_deal_open(p_user, p_except_loan) d where d.signed_at is not null), 0);
$$;
revoke all on function app_private.old_loan_extra(uuid, uuid) from public, anon, authenticated;

-- The words. First line of a group = its heading, a blank line between groups (src/app/screen/deal/agreementText.ts).
-- src/lib/loanDealSample.ts has the same text for the preview, checked by a test.
create or replace function app_private.loan_deal_text(p_lang text, p_extra numeric, p_loans integer, p_example numeric)
returns text
language sql immutable set search_path = ''
as $$
   -- FIL: native check
   select replace(replace(replace(replace(case when p_lang = 'fil' then
      case when p_loans = 1 then
'Ang susunod na loan ko
May dagdag na {step} sa bayad ng susunod na loan ko. Halimbawa: {back} ang babayaran sa {amount} na loan
Sa isang loan lang na ito ang dagdag na {step}. Pagkatapos nito, balik sa dati ang bayad sa mga loan ko'
      else
'Ang mga susunod na loan ko
May dagdag na {step} sa bayad ng bawat isa sa susunod na {n} loan ko. Halimbawa: {back} ang babayaran sa {amount} na loan
Pagkatapos ng {n} loan na ito, balik sa dati ang bayad sa mga loan ko'
      end || '
Hindi ito para sa old loan. Bayad na nang buo ang mga old loan ko

Paano ako magbabayad
Babayaran ko nang buo ang bawat loan, sa due date o mas maaga
Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao
Hindi ko ibibigay kahit kanino ang account ko o ang mga code ko

Mabuting malaman
Kapag hindi ko binayaran ang isang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan
Hindi pa ito loan kapag pumirma ako. Tinitingnan muna ng Moodeng ang bawat request'
   else
      case when p_loans = 1 then
'My next loan
My next loan pays back {step} more than usual. Example: a {amount} loan pays back {back}
The extra {step} is on this one loan only. After it, my loans pay back the usual amount'
      else
'My next loans
Each of my next {n} loans pays back {step} more than usual. Example: a {amount} loan pays back {back}
After those {n} loans, my loans pay back the usual amount'
      end || '
It is not for an old loan. My old loans are fully paid

How I pay
I pay back every loan in full, on its due date or earlier
I pay only in the Moodeng app, never to a person
I never share my account or my codes with anyone

Good to know
If I do not pay back a loan, Moodeng can stop giving me new loans
Signing is not a loan yet. Moodeng checks each request first'
   end,
   '{step}', '$' || regexp_replace(to_char(p_extra, 'FM999990.00'), '\.00$', '')),
   '{amount}', '$' || regexp_replace(to_char(p_example, 'FM999990.00'), '\.00$', '')),
   '{back}', '$' || regexp_replace(to_char(app_private.fixed_loan_repayment(p_example, false) + p_extra, 'FM999990.00'), '\.00$', '')),
   '{n}', p_loans::text);
$$;
revoke all on function app_private.loan_deal_text(text, numeric, integer, numeric) from public, anon, authenticated;

-- What the loan forms ask. null = no deal, or its loans are used up. `contract` is there only while it is not signed.
create or replace function public.my_loan_deal(p_loan uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
   select jsonb_build_object('extra', d.extra)
      || case when d.signed_at is null then jsonb_build_object('contract', jsonb_build_object(
            'en', app_private.loan_deal_text('en', d.extra, d.loans, d.example_amount),
            'fil', app_private.loan_deal_text('fil', d.extra, d.loans, d.example_amount))) else '{}'::jsonb end
     from app_private.loan_deal_open(auth.uid(), p_loan) d;
$$;
revoke all on function public.my_loan_deal(uuid) from public, anon;
grant execute on function public.my_loan_deal(uuid) to authenticated;

-- {ok: true, deal} or {ok: false, reason: 'name'}. The same name check as sign_old_loan_contract.
create or replace function public.sign_loan_deal(p_name text, p_lang text default 'en')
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
   v_deal public.loan_deals;
begin
   if v_uid is null then
      raise exception 'Sign in first.' using errcode = 'P0001';
   end if;
   select * into v_deal from public.loan_deals where user_id = v_uid and status = 'active' for update;
   if not found then
      raise exception 'This agreement is no longer there.' using errcode = 'P0001';
   end if;
   -- A second tap, or signed on another phone: the first signature stands.
   if v_deal.signed_at is null then
      if cardinality(v_typed) < 2 then
         return jsonb_build_object('ok', false, 'reason', 'name');
      end if;
      select k.full_name into v_id_name from public.kyc_identities k
       where k.user_id = v_uid and k.session_status ilike 'approved' and k.full_name is not null order by k.session_created_at desc limit 1;
      v_id := app_private.name_words(v_id_name);
      if cardinality(v_id) >= 2 and (select count(*) from unnest(v_typed) w where w = any (v_id)) < 2 then
         return jsonb_build_object('ok', false, 'reason', 'name');
      end if;
      update public.loan_deals
         set signed_at = now(), signed_name = v_name, id_name = v_id_name, lang = v_lang,
             body = app_private.loan_deal_text(v_lang, extra, loans, example_amount)
       where id = v_deal.id;
   end if;
   return jsonb_build_object('ok', true, 'deal', public.my_loan_deal());
end;
$$;
revoke all on function public.sign_loan_deal(text, text) from public, anon;
grant execute on function public.sign_loan_deal(text, text) to authenticated;

-- The borrower's own request: signed first, and the total they agreed to. Its name puts it before
-- trg_enforce_new_loan_terms, which checks the same total but would call the extra "your old loan".
create or replace function app_private.enforce_loan_deal()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
   v_deal public.loan_deals;
   v_back numeric;
   v_days numeric := extract(epoch from (new.due_date - now())) / 86400;
begin
   if auth.uid() is null or auth.uid() is distinct from new.borrower_user_id then
      return new;
   end if;
   select * into v_deal from app_private.loan_deal_open(new.borrower_user_id);
   if not found then
      return new;
   end if;
   if v_deal.signed_at is null then
      raise exception 'loans: sign your agreement first. Refresh the page and open the loan form again.';
   end if;
   if jsonb_typeof(new.repayment_schedule) = 'array' and jsonb_array_length(new.repayment_schedule) > 0 then
      return new;
   end if;
   v_back := app_private.fixed_loan_repayment(new.loan_amount, false) + v_deal.extra;
   if new.total_repayment_amount is distinct from v_back or v_days < 6 or v_days > 41 then
      raise exception 'loans: pick a repayment date 7 to 40 days away, with 10%% on top and the $% you agreed to ($% back). Refresh the page and send it again.',
         to_char(v_deal.extra, 'FM999999990.00'), to_char(v_back, 'FM999999990.00');
   end if;
   return new;
end;
$$;
revoke all on function app_private.enforce_loan_deal() from public, anon, authenticated;
drop trigger if exists trg_enforce_loan_deal on public.loans;
create trigger trg_enforce_loan_deal before insert on public.loans for each row execute function app_private.enforce_loan_deal();

-- Which request carries the extra: set when it is sent, checked again when it is edited, fixed once it is funded.
create or replace function app_private.attach_loan_deal()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
   v_deal public.loan_deals;
begin
   if new.loan_status::text <> 'Requested' or new.funded_at is not null then
      return null;
   end if;
   select * into v_deal from app_private.loan_deal_open(new.borrower_user_id, new.id);
   if found and v_deal.signed_at is not null
      and new.total_repayment_amount = app_private.fixed_loan_repayment(new.loan_amount, false) + v_deal.extra then
      insert into public.loan_deal_loans (loan_id, deal_id, amount) values (new.id, v_deal.id, v_deal.extra) on conflict (loan_id) do nothing;
   else
      delete from public.loan_deal_loans where loan_id = new.id;
   end if;
   return null;
end;
$$;
revoke all on function app_private.attach_loan_deal() from public, anon, authenticated;
drop trigger if exists zz_loan_deal_attach on public.loans;
create trigger zz_loan_deal_attach after insert or update of loan_amount, total_repayment_amount on public.loans
   for each row execute function app_private.attach_loan_deal();

reset lock_timeout;
