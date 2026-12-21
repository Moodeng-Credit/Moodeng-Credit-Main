-- Evidence record, phase 3a (team request, 2026-12-07): the sign-up business branch. A borrower who sells, freelances
-- or has side income from selling / rides / other work picks the kind of business, sends up to four photos for it
-- (from the one table in src/lib/intake/business.ts), then answers one or two questions. Behind the evidence_business
-- switch AND the evidence_signup switch (20261207100000; both default off). No rule, limit, tier, score, pass mark or
-- decision reads these rows; they are notes for the team.
--
-- 1) app_private.evidence_business_asks(): the questions per kind of business (a mirror of BIZ_TABLE[type].asks;
--    src/test/evidenceBusiness.test.ts fails when the two differ), and app_private.evidence_business_photos(): how many
--    photo cards each kind has (slots 0..3).
-- 2) public.evidence_business_save(p_key, p_value) → jsonb {ok, reason?}. For the signed-in person (auth.uid()) only,
--    only when app_private.evidence_switch_on for BOTH 'evidence_signup' and 'evidence_business', and not on the
--    Indonesia track. Claim 'business', source 'signup', their newest open pre-screening. Keys and values:
--      business:type          {type: food | sari | stall | online | rides | services | farm | other}
--                             (a different kind than before clears that kind's photo rows 0..3, "can't" rows and answers)
--      business:permit        {permit: barangay | dti | mayor | none}   (a change clears the permit photo row)
--      business:ask:<id>      tap {v} (or {v: 'other', text: 1..80 chars} where the question has "Something else");
--                             number {n: 0..100,000}; peso {n: 0..9,999,999}. The ask must belong to the saved type.
--                             For 'keep' (online selling) the server copies the orders figure the photo reader found
--                             (business:photo:<slot>, photo dashboard / orders) into the row: the phone never sends it.
--      business:call:<slot>   {status: skip | cant}  slot 0..3 (within the kind's photos), permit, cash
--                             (stored with shown_in_call_needed: true: a person asks on the call)
--    business:photo:<slot> (what a photo shows and the numbers on it) is written by the SERVER's reader only
--    (check-loan-input → _shared/intakeRead.ts, service role); a borrower cannot write it here.
-- 3) public.intake_save_read also takes cards biz0..biz3, bizp, bizc (service role only). A photo card read again
--    clears that photo's old rows (business:photo:<slot>, business:call:<slot> and an answer copied from it). The rest
--    of the body is the same as 20261207150000. DIFF LIVE BEFORE APPLYING: if the live function differs from that
--    file, stop and merge by hand. With the switch off nothing reads or writes a business card, so nothing changes.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. No edge function of its own (check-loan-input must be redeployed
-- for the photo reads; until then a business photo is not read and the phone moves on after its tries).
-- ROLLBACK: drop function public.evidence_business_save(text, jsonb); drop function app_private.evidence_business_asks();
--           drop function app_private.evidence_business_photos();
--           and re-create public.intake_save_read from 20261207150000 (rows already written are harmless; to remove
--           them: delete from public.borrower_evidence where key like 'business:%';).
-- Tests: supabase/tests/evidence_business.test.sql.

-- 1) The table's questions and photo counts (mirror of src/lib/intake/business.ts) -----------------------------------
create or replace function app_private.evidence_business_asks()
returns table (type text, id text, kind text, options text[], other boolean)
language sql
immutable
set search_path to ''
as $function$
  -- BUSINESS ASKS (mirror of src/lib/intake/business.ts)
  values
    ('food', 'plates', 'number', null::text[], false),
    ('food', 'buy', 'tap', array['daily', 'few_days', 'weekly'], false),
    ('sari', 'restock', 'tap', array['weekly', 'two_weeks', 'monthly'], false),
    ('sari', 'owed', 'peso', null::text[], false),
    ('stall', 'days', 'tap', array['every_day', 'most_days', 'weekends'], false),
    ('stall', 'fee', 'peso', null::text[], false),
    ('online', 'keep', 'peso', null::text[], false),
    ('rides', 'own', 'tap', array['own', 'boundary', 'rent'], false),
    ('rides', 'fuel', 'peso', null::text[], false),
    ('services', 'customers', 'number', null::text[], false),
    ('farm', 'harvest', 'tap', array['this_month', 'next_month', 'later'], false),
    ('farm', 'between', 'tap', array['job', 'family', 'savings', 'small_sales'], true)
  -- END BUSINESS ASKS
$function$;

create or replace function app_private.evidence_business_photos()
returns table (type text, photos integer)
language sql
immutable
set search_path to ''
as $function$
  -- BUSINESS PHOTOS (mirror of src/lib/intake/business.ts)
  values ('food', 4), ('sari', 3), ('stall', 2), ('online', 3), ('rides', 3), ('services', 4), ('farm', 2), ('other', 1)
  -- END BUSINESS PHOTOS
$function$;

revoke all on function app_private.evidence_business_asks() from public, anon, authenticated;
revoke all on function app_private.evidence_business_photos() from public, anon, authenticated;

-- 2) The writer the phone calls ----------------------------------------------------------------------------------
create or replace function public.evidence_business_save(p_key text, p_value jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
  v_ps uuid;
  v_type text;
  v_old text;
  v_ask record;
  v_slot text;
  v_value jsonb;
  v_text text;
  v_n numeric;
  v_fig record;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not (app_private.evidence_switch_on('evidence_signup', v_me) and app_private.evidence_switch_on('evidence_business', v_me)) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  -- Philippines only: the Indonesia track sees nothing new and records nothing here.
  if exists (select 1 from public.users u where u.id = v_me and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_key is null or p_value is null or jsonb_typeof(p_value) <> 'object' or length(p_value::text) > 500 then
    return jsonb_build_object('ok', false, 'reason', 'bad_value');
  end if;
  select e.value ->> 'type' into v_type from public.borrower_evidence e where e.user_id = v_me and e.key = 'business:type';

  if p_key = 'business:type' then
    if exists (select 1 from jsonb_object_keys(p_value) k where k <> 'type')
       or jsonb_typeof(p_value -> 'type') is distinct from 'string'
       or not exists (select 1 from app_private.evidence_business_photos() b where b.type = p_value ->> 'type') then
      return jsonb_build_object('ok', false, 'reason', 'bad_value');
    end if;
    v_value := jsonb_build_object('type', p_value ->> 'type');
    -- A different kind of business: the photos and answers for the old kind are about something else now.
    if v_type is not null and v_type <> p_value ->> 'type' then
      delete from public.borrower_evidence e
       where e.user_id = v_me
         and (e.key in ('business:photo:0', 'business:photo:1', 'business:photo:2', 'business:photo:3',
                        'business:call:0', 'business:call:1', 'business:call:2', 'business:call:3')
           or e.key like 'business:ask:%');
    end if;
  elsif p_key = 'business:permit' then
    if exists (select 1 from jsonb_object_keys(p_value) k where k <> 'permit')
       or jsonb_typeof(p_value -> 'permit') is distinct from 'string'
       or p_value ->> 'permit' not in ('barangay', 'dti', 'mayor', 'none') then
      return jsonb_build_object('ok', false, 'reason', 'bad_value');
    end if;
    if v_type is null then
      return jsonb_build_object('ok', false, 'reason', 'no_type');
    end if;
    v_value := jsonb_build_object('permit', p_value ->> 'permit');
    select e.value ->> 'permit' into v_old from public.borrower_evidence e where e.user_id = v_me and e.key = 'business:permit';
    if v_old is distinct from p_value ->> 'permit' then
      delete from public.borrower_evidence e
       where e.user_id = v_me and e.key in ('business:photo:permit', 'business:call:permit');
    end if;
  elsif p_key like 'business:ask:%' then
    if v_type is null then
      return jsonb_build_object('ok', false, 'reason', 'no_type');
    end if;
    select a.* into v_ask from app_private.evidence_business_asks() a where a.type = v_type and 'business:ask:' || a.id = p_key;
    if v_ask.id is null then
      return jsonb_build_object('ok', false, 'reason', 'unknown_ask');
    end if;
    if v_ask.kind = 'tap' then
      if exists (select 1 from jsonb_object_keys(p_value) k where k not in ('v', 'text'))
         or jsonb_typeof(p_value -> 'v') is distinct from 'string' then
        return jsonb_build_object('ok', false, 'reason', 'bad_value');
      end if;
      if p_value ->> 'v' = 'other' and v_ask.other then
        v_text := btrim(coalesce(p_value ->> 'text', ''));
        if jsonb_typeof(p_value -> 'text') is distinct from 'string' or length(v_text) not between 1 and 80 then
          return jsonb_build_object('ok', false, 'reason', 'bad_text');
        end if;
        v_value := jsonb_build_object('v', 'other', 'text', v_text);
      elsif p_value ->> 'v' = any (v_ask.options) and not (p_value ? 'text') then
        v_value := jsonb_build_object('v', p_value ->> 'v');
      else
        return jsonb_build_object('ok', false, 'reason', 'bad_option');
      end if;
    else
      if exists (select 1 from jsonb_object_keys(p_value) k where k <> 'n') or jsonb_typeof(p_value -> 'n') is distinct from 'number' then
        return jsonb_build_object('ok', false, 'reason', 'bad_value');
      end if;
      v_n := (p_value ->> 'n')::numeric;
      if v_n <> trunc(v_n) or v_n < 0 or v_n > (case v_ask.kind when 'number' then 100000 else 9999999 end) then
        return jsonb_build_object('ok', false, 'reason', 'bad_amount');
      end if;
      v_value := jsonb_build_object('n', v_n::bigint);
      -- The figure the question showed comes from the server's own photo row, never from the phone.
      if v_ask.id = 'keep' then
        select e.value -> 'numbers' -> 'orders_total' as total, right(e.key, 1) as slot into v_fig
          from public.borrower_evidence e
         where e.user_id = v_me and e.source = 'system'
           and e.key in ('business:photo:0', 'business:photo:1', 'business:photo:2', 'business:photo:3')
           and e.value ->> 'photo' in ('dashboard', 'orders')
           and (e.value -> 'matches_ask') = 'true'::jsonb
           and jsonb_typeof(e.value -> 'numbers' -> 'orders_total') = 'number'
           and (e.value -> 'numbers' ->> 'orders_total')::numeric > 0
         order by case e.value ->> 'photo' when 'dashboard' then 0 else 1 end
         limit 1;
        if v_fig.slot is not null then
          v_value := v_value || jsonb_build_object('orders_total', v_fig.total, 'from_slot', v_fig.slot);
        end if;
      end if;
    end if;
  elsif p_key like 'business:call:%' then
    v_slot := substr(p_key, length('business:call:') + 1);
    if v_type is null then
      return jsonb_build_object('ok', false, 'reason', 'no_type');
    end if;
    if not (v_slot in ('permit', 'cash')
            or (v_slot in ('0', '1', '2', '3')
                and exists (select 1 from app_private.evidence_business_photos() b where b.type = v_type and v_slot::int < b.photos))) then
      return jsonb_build_object('ok', false, 'reason', 'bad_value');
    end if;
    if exists (select 1 from jsonb_object_keys(p_value) k where k <> 'status')
       or jsonb_typeof(p_value -> 'status') is distinct from 'string'
       or p_value ->> 'status' not in ('skip', 'cant') then
      return jsonb_build_object('ok', false, 'reason', 'bad_value');
    end if;
    v_value := jsonb_build_object('status', p_value ->> 'status', 'shown_in_call_needed', true);
  else
    -- business:photo:* included: what a photo shows is written by the server's reader only.
    return jsonb_build_object('ok', false, 'reason', 'bad_value');
  end if;

  select p.id into v_ps from public.pre_screenings p
   where p.user_id = v_me and p.status = 'open'
   order by p.created_at desc
   limit 1;
  insert into public.borrower_evidence (user_id, pre_screening_id, claim, key, value, source)
  values (v_me, v_ps, 'business', p_key, v_value, 'signup')
  on conflict (user_id, key) do update
     set value = excluded.value,
         claim = 'business',
         source = 'signup',
         pre_screening_id = coalesce(excluded.pre_screening_id, public.borrower_evidence.pre_screening_id),
         updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.evidence_business_save(text, jsonb) from public, anon;
grant execute on function public.evidence_business_save(text, jsonb) to authenticated;

-- 3) Business photo reads are kept with the other card reads; a photo read again clears its old rows ---------------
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
  if p_card not in ('proof', 'bill', 'gcash', 'extra', 'gscore', 'biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc')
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
  return v_saved;
end;
$function$;

-- As in 20261129200000: the service role only (restated; create or replace keeps the live grants anyway).
revoke all on function public.intake_save_read(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.intake_save_read(uuid, text, jsonb) to service_role;
