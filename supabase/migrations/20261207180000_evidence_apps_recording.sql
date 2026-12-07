-- Evidence record, phase 3b (owner, 2026-12-07: "i also want that screen recording required... we have faced a lot of
-- gambling addicts we have given loans to"): the sign-up apps screen recording. A borrower records their own phone
-- screen while swiping through their apps and sends it; when they can't, screenshots of every page of apps; when they
-- still can't, they show it in their call. Behind the evidence_apps_recording switch AND the evidence_signup switch
-- (20261207100000; both default off). No rule, limit, tier, score, pass mark, meter or decision reads these rows; they
-- are notes for the team.
--
-- 1) public.evidence_apps_save(p_key, p_value) → jsonb {ok, reason?}. For the signed-in person (auth.uid()) only, only
--    when app_private.evidence_switch_on for BOTH 'evidence_signup' and 'evidence_apps_recording', and not on the
--    Indonesia track. Claim 'apps', source 'signup', their newest open pre-screening. One key only:
--      apps:call   {status: 'call'}   "Show us in your call" (stored with shown_in_call_needed: true)
--    apps:recording (the app names the reader saw, in groups, with counts and the quality) is written by the SERVER's
--    reader only (check-loan-input → _shared/intakeRead.ts readAppsUpload, service role); a borrower cannot write it.
-- 2) public.intake_save_read also takes cards apps (the recording) and appsshots (the screenshots) (service role only).
--    Either one saved clears the old apps:recording and apps:call rows (the reader then writes the new apps:recording).
--    The rest of the body is the same as 20261207160000_evidence_business.sql. DIFF LIVE BEFORE APPLYING: if the live
--    function differs from that file, stop and merge by hand. With the switch off nothing reads or writes an apps card.
--
-- 3) public.evidence_switches() (from 20261207100000, same keys and shape): evidence_apps_recording is false on the
--    Indonesia track, so the phone never shows the card there (Philippines only). Every other key is as before.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function of its own (check-loan-input must be redeployed
-- for the reads; until then a recording is not read: the phone waits, then moves on with the file on record).
-- ROLLBACK: drop function public.evidence_apps_save(text, jsonb); re-create public.evidence_switches() from 20261207100000;
--           and re-create public.intake_save_read from 20261207160000 (rows already written are harmless; to remove
--           them: delete from public.borrower_evidence where key like 'apps:%';).
-- Tests: supabase/tests/evidence_apps_recording.test.sql.

-- 1) The writer the phone calls ----------------------------------------------------------------------------------
create or replace function public.evidence_apps_save(p_key text, p_value jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_ps uuid;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not (app_private.evidence_switch_on('evidence_signup', v_me) and app_private.evidence_switch_on('evidence_apps_recording', v_me)) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  -- Philippines only: the Indonesia track sees nothing new and records nothing here.
  if exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  -- apps:recording included: what the recording shows is written by the server's reader only.
  if p_key is distinct from 'apps:call' then
    return jsonb_build_object('ok', false, 'reason', 'bad_key');
  end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_value) k where k <> 'status')
     or p_value -> 'status' is distinct from '"call"'::jsonb then
    return jsonb_build_object('ok', false, 'reason', 'bad_value');
  end if;

  select p.id into v_ps from public.pre_screenings p
   where p.user_id = v_me and p.status = 'open'
   order by p.created_at desc
   limit 1;
  insert into public.borrower_evidence (user_id, pre_screening_id, claim, key, value, source)
  values (v_me, v_ps, 'apps', 'apps:call', jsonb_build_object('status', 'call', 'shown_in_call_needed', true), 'signup')
  on conflict (user_id, key) do update
     set value = excluded.value,
         claim = 'apps',
         source = 'signup',
         pre_screening_id = coalesce(excluded.pre_screening_id, public.borrower_evidence.pre_screening_id),
         updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_apps_save(text, jsonb) from public, anon;
grant execute on function public.evidence_apps_save(text, jsonb) to authenticated;

-- 2) Apps reads are kept with the other card reads; a recording or screenshots sent again clear the old apps rows ---
create or replace function public.intake_save_read(p_id uuid, p_card text, p_read jsonb)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
  v_saved boolean;
  v_slot text;
begin
  if p_card not in ('proof', 'bill', 'gcash', 'extra', 'gscore', 'biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc', 'apps', 'appsshots')
     or jsonb_typeof(p_read) <> 'object' or length(p_read::text) > 8000 then
    raise exception 'bad_read';
  end if;
  update public.pre_screenings
     set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object(p_card, p_read)
   where id = p_id and intake_flow
  returning user_id into v_user;
  v_saved := found;
  -- EVIDENCE (read-then-ask): the answers about the document this card had before are about a document that is gone.
  if v_saved and v_user is not null and p_card in ('proof', 'gcash', 'extra') then
    delete from public.borrower_evidence e
     where e.user_id = v_user
       and (e.key like 'income:sender:' || p_card || ':%'
         or e.key like 'income:cash_in:' || p_card || ':%'
         or e.key like 'debts:deduction:' || p_card || ':%'
         or e.key = 'debts:deduction_lump:' || p_card
         or (e.key = 'job_start:paper' and e.value ->> 'card' = p_card));
  end if;
  -- EVIDENCE (business): a photo sent again: what the old photo showed, "I can't" for it, and a figure copied from it go.
  if v_saved and v_user is not null and p_card in ('biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc') then
    v_slot := case p_card when 'bizp' then 'permit' when 'bizc' then 'cash' else right(p_card, 1) end;
    delete from public.borrower_evidence e
     where e.user_id = v_user
       and (e.key = 'business:photo:' || v_slot
         or e.key = 'business:call:' || v_slot
         or (e.key like 'business:ask:%' and e.value ->> 'from_slot' = v_slot));
  end if;
  -- EVIDENCE (apps recording): a recording or screenshots sent again: the old read of the apps and "in the call" go.
  if v_saved and v_user is not null and p_card in ('apps', 'appsshots') then
    delete from public.borrower_evidence e
     where e.user_id = v_user and e.key in ('apps:recording', 'apps:call');
  end if;
  return v_saved;
end;
$function$;

-- As in 20261129200000: the service role only (restated; create or replace keeps the live grants anyway).
revoke all on function public.intake_save_read(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.intake_save_read(uuid, text, jsonb) to service_role;

-- 3) The switches the phone reads: the apps card is Philippines only ---------------------------------------------
create or replace function public.evidence_switches()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
  v_apps boolean;
begin
  -- Its own block: if the Indonesia check ever fails, only the apps card is off; the other switches are as before.
  begin
    v_apps := app_private.evidence_switch_on('evidence_apps_recording', v_me)
              and not exists (select 1 from public.users u where u.id = v_me and u.market = 'ID');
  exception when others then
    v_apps := false;
  end;
  return jsonb_build_object(
    'evidence_signup', app_private.evidence_switch_on('evidence_signup', v_me),
    'evidence_business', app_private.evidence_switch_on('evidence_business', v_me),
    'evidence_apps_recording', coalesce(v_apps, false),
    'evidence_dashboard', app_private.evidence_switch_on('evidence_dashboard', v_me));
exception when others then
  return jsonb_build_object('evidence_signup', false, 'evidence_business', false,
                            'evidence_apps_recording', false, 'evidence_dashboard', false);
end;
$function$;

revoke all on function public.evidence_switches() from public, anon;
grant execute on function public.evidence_switches() to authenticated;
