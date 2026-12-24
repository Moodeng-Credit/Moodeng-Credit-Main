-- FIRST LOAN CARD + PAPERS AGREEMENT (George, 2026-12-24: "in the beginning of them submitting documents make a card
-- that clearly states first loans are usually $15 to repay at 10% fee so 16.5 ... and then a contract ... they can sign
-- by typing in their name ... and then they can begin the process of submitting documents").
--
-- Two screens on /screen, right before the income questions and papers. The site asks first_loan_agreement_state();
-- needed only for a signed-in person who has not signed, never had a loan paid out, and is not on the Indonesia track.
-- first_loan_agreement_sign() keeps the typed name and the exact words, in the language they read.
-- It is an agreement about their papers, not a loan contract: nothing here creates, promises or changes a loan.
--
-- SWITCH: telegram_bot_settings.first_loan_agreement (on | off). On from the start: the site before this never asks.
-- ROLLBACK: update public.telegram_bot_settings set value = 'off' where key = 'first_loan_agreement'; signatures stay.
set lock_timeout = '5s';

create table if not exists public.papers_agreements (
  id uuid primary key default gen_random_uuid(),
  -- The record stays when the account goes. One signature a person.
  user_id uuid unique references public.users(id) on delete set null,
  signed_name text not null check (length(btrim(signed_name)) between 3 and 120),
  lang text not null check (lang in ('en', 'fil')),
  -- The exact words they signed.
  body text not null,
  signed_at timestamptz not null default clock_timestamp()
);
comment on table public.papers_agreements is 'Signed before the first income papers at sign-up: the typed name and the exact words (first_loan_agreement_sign).';
alter table public.papers_agreements enable row level security;
revoke all on public.papers_agreements from public, anon, authenticated;
grant select on public.papers_agreements to authenticated;
drop policy if exists papers_agreements_admin_read on public.papers_agreements;
create policy papers_agreements_admin_read on public.papers_agreements for select to authenticated using (private.current_user_is_admin());

-- The words. One place: the page shows them and the signature keeps them. A blank line between groups; the first line
-- of a group is its heading (src/app/screen/deal/agreementText.ts is the same text, checked by a test).
create or replace function app_private.papers_agreement_text(p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- FIL: native check
  select case when p_lang = 'fil' then
'Ang ipapadala ko
Mga sagot ko tungkol sa sweldo at mga bayarin ko
Proof of income: payslip, o kahit anong nagpapakita ng kinikita ko
Isang buong buwan (30 araw) ng GCash, Maya o bank history ko
Isang bagong bill, tulad ng kuryente. Okay lang kung ibang pangalan ang nakasulat

Ang pangako ko
Sa akin ang payslip at history na ipapadala ko
Totoo, kumpleto at hindi in-edit ang lahat ng ipapadala ko
Tapat akong sasagot
Puwedeng i-check ng Moodeng ang lahat ng ito

Ang gagawin ng Moodeng
Gagamitin lang ito para i-check ang loan ko at panatilihing ligtas ang account ko
Hindi ito ibebenta kailanman
Isasara ang account ko kapag nagpadala ako ng pekeng papel

Ang loan
Kadalasan $15 ang unang loan na may 10% fee, kaya $16.50 ang babayaran
Hindi pa ito loan kapag pumirma ako. Iche-check muna ng Moodeng ang lahat bago magdesisyon'
  else
'What I will send
My answers about my pay and my bills
Proof of income: payslips, or anything that shows what I earn
A full month (30 days) of my GCash, Maya or bank history
One recent bill, like electricity. Another name on it is okay

My promise
The payslips and history I send are my own
Everything I send is real, complete and not edited
I answer honestly
Moodeng may check all of it

What Moodeng does
Uses it only to check my loan and keep my account safe
Never sells it
Closes my account if I send a fake paper

The loan
First loans are usually $15 with a 10% fee, so $16.50 to pay back
Signing is not a loan yet. Moodeng checks everything first, then decides'
  end;
$$;

create or replace function app_private.papers_agreement_needed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
    and exists (select 1 from public.telegram_bot_settings s where s.key = 'first_loan_agreement' and s.value = 'on')
    and exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID')
    and not exists (select 1 from public.papers_agreements a where a.user_id = p_user)
    and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null);
$$;

create or replace function public.first_loan_agreement_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.papers_agreement_needed(auth.uid()) then jsonb_build_object(
    'needed', true,
    'rate', public.get_usd_php_rate() -> 'rate',
    'text', jsonb_build_object('en', app_private.papers_agreement_text('en'), 'fil', app_private.papers_agreement_text('fil')))
  else jsonb_build_object('needed', false) end;
$$;

create or replace function public.first_loan_agreement_sign(p_name text, p_lang text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_lang text := case when p_lang = 'fil' then 'fil' else 'en' end;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  -- A second tap, or signed on another phone: the first signature stands.
  if exists (select 1 from public.papers_agreements a where a.user_id = v_uid) then return jsonb_build_object('ok', true); end if;
  if cardinality(app_private.name_words(v_name)) < 2 then return jsonb_build_object('ok', false, 'reason', 'name'); end if;
  insert into public.papers_agreements (user_id, signed_name, lang, body)
  values (v_uid, v_name, v_lang, app_private.papers_agreement_text(v_lang))
  on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function app_private.papers_agreement_text(text), app_private.papers_agreement_needed(uuid) from public, anon, authenticated;
revoke all on function public.first_loan_agreement_state(), public.first_loan_agreement_sign(text, text) from public, anon;
grant execute on function public.first_loan_agreement_state(), public.first_loan_agreement_sign(text, text) to authenticated;

insert into public.telegram_bot_settings (key, value) values ('first_loan_agreement', 'on') on conflict (key) do nothing;
