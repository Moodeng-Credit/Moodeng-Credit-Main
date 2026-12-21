-- "How do you pay it?" under the rent (answer checks, part A, 2026-12-15).
--
-- Where a borrower says they pay or share rent ("Your money now" on the loan form, and the rent question at sign-up), two
-- optional chips ask how: GCash or bank, or cash. Cash opens one optional row to add a rent receipt or agreement. The
-- team sees the result under the rent on Emma's list (src/app/admin/scorecard/answerChecks.ts). For the team's eyes only:
-- nothing here holds, rejects, grades or changes a limit, and no other function reads these rows.
--
--   app_private.rent_how_on(user)   the switch, for a Philippine borrower
--   public.rent_how()               my own: {on, via, paper} (paper = a rent paper of mine was read)
--   public.save_rent_how(via)       save my own answer → borrower_evidence bills:rent_via {via, at}
--   evidence_card_attempts.card     also 'rent' (the receipt's tries, apart from the bill's: the papers step shows the
--                                   newest BILL try, so a receipt we could not read must never look like a bad bill)
--   public.evidence_card_begin      REPLACED: also card 'rent', opened by this switch only. Copied from its newest body,
--                                   20261215230000_papers_before_send.sql; bill and gscore are unchanged.
-- The read itself is written by the server (supabase/functions/_shared/evidenceCardRead.ts) as bills:rent_paper.
--
-- Why its own row and not a key inside the rent answer: the two places save that answer through different checks
-- (pre_screening_intake_save refuses any extra key, save_loan_checkin drops it), so an extra key could cost the whole
-- answer. One row per person, the newest tap wins, whichever screen it was on.
--
-- Switch (telegram_bot_settings key/value; missing or anything but 'on' = off):  rent_how   off | on
-- ROLLBACK: re-run public.evidence_card_begin from 20261215230000; drop function public.rent_how();
--   drop function public.save_rent_how(text); drop function app_private.rent_how_on(uuid);
--   delete from public.telegram_bot_settings where key = 'rent_how'; (rows with bills:rent_* are harmless records)
-- Tests: supabase/tests/answer_checks.test.sql.
set lock_timeout = '5s';

-- 1) The switch -------------------------------------------------------------------------------------------------
insert into public.telegram_bot_settings (key, value) values ('rent_how', 'off')
on conflict (key) do nothing;

create or replace function app_private.rent_how_on(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  return coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'rent_how'), false)
     and exists (select 1 from public.users u where u.id = p_user and coalesce(u.market, 'PH') <> 'ID');
exception when others then
  raise warning 'rent_how_on failed: %', sqlerrm;
  return false;
end;
$function$;
revoke all on function app_private.rent_how_on(uuid) from public, anon, authenticated;

-- 2) My own answer ---------------------------------------------------------------------------------------------
create or replace function public.rent_how()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not app_private.rent_how_on(v_me) then
    return jsonb_build_object('on', false);
  end if;
  return jsonb_build_object(
    'on', true,
    'via', (select e.value -> 'via' from public.borrower_evidence e where e.user_id = v_me and e.key = 'bills:rent_via'),
    'paper', exists (select 1 from public.borrower_evidence e
                      where e.user_id = v_me and e.key = 'bills:rent_paper' and e.value -> 'readable' = 'true'::jsonb));
exception when others then
  raise warning 'rent_how failed: %', sqlerrm;
  return jsonb_build_object('on', false);
end;
$function$;
revoke all on function public.rent_how() from public, anon;
grant execute on function public.rent_how() to authenticated;

-- true = saved. Optional on the screen: a refusal is a false, never an error the screen must handle.
create or replace function public.save_rent_how(p_via text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or p_via is null or p_via not in ('bank', 'cash') or not app_private.rent_how_on(v_me) then
    return false;
  end if;
  insert into public.borrower_evidence (user_id, claim, key, value, source, updated_at)
  values (v_me, 'bills', 'bills:rent_via', jsonb_build_object('via', p_via, 'at', now()), 'dashboard', now())
  on conflict (user_id, key) do update
    set claim = excluded.claim, value = excluded.value, source = excluded.source, updated_at = excluded.updated_at;
  return true;
end;
$function$;
revoke all on function public.save_rent_how(text) from public, anon;
grant execute on function public.save_rent_how(text) to authenticated;

-- 3) The receipt's tries and its gate ----------------------------------------------------------------------------
alter table public.evidence_card_attempts drop constraint if exists evidence_card_attempts_card_check;
alter table public.evidence_card_attempts add constraint evidence_card_attempts_card_check check (card in ('bill', 'gscore', 'rent'));

create or replace function public.evidence_card_begin(p_user uuid, p_card text, p_path text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_count int;
  v_id bigint;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if p_card is null or p_card not in ('bill', 'gscore', 'rent') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  if p_path is null or p_path !~ ('^' || p_user::text || '/evidence/' || p_card || '-[A-Za-z0-9-]{1,64}\.(jpg|png|webp|heic|heif|pdf)$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  -- The rent receipt (20261215270000) is opened by its own switch only, and that switch opens nothing else.
  if not ((p_card = 'rent' and app_private.rent_how_on(p_user))
          or (p_card <> 'rent'
              and (app_private.evidence_switch_on('evidence_dashboard', p_user)
                   or (p_card = 'bill'
                       and lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_needs_proof'), 'off'))) = 'on')
                   -- The loan form's papers step (20261215230000): the bill and the GScore are sent from there.
                   or app_private.papers_rule_on())))
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_card_begin:' || p_user::text || ':' || p_card, 0));
  select count(*) into v_count from public.evidence_card_attempts a
   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.evidence_card_attempts (user_id, card, path) values (p_user, p_card, p_path) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

revoke all on function public.evidence_card_begin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.evidence_card_begin(uuid, text, text) to service_role;
