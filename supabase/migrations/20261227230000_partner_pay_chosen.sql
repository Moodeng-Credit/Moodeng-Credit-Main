-- A new partner's pay is agreed with them, so nobody gets $5 by itself any more (George, 2026-12-27).
-- The team types the pay per friend when it approves an application or makes a new code. Codes that exist keep theirs.

drop function if exists public.admin_create_affiliate_invite(text, text);
create or replace function public.admin_create_affiliate_invite(p_code text, p_label text default null, p_payout numeric default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_row public.referral_codes%rowtype;
  v_token text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only';
  end if;
  if v_code !~ '^[A-Z0-9]{3,20}$' then
    raise exception 'code must be 3-20 letters or numbers';
  end if;
  if p_payout is not null and not (p_payout > 0 and p_payout <= 100) then
    raise exception 'pay per friend must be above $0 and up to $100';
  end if;

  select * into v_row from public.referral_codes where upper(code) = v_code;
  if found and v_row.owner_user_id is not null then
    raise exception 'code % already has an owner', v_row.code;
  end if;
  if v_row.id is null then
    if p_payout is null then
      raise exception 'Type the pay per friend first. If you see no box for it, reload this page.';
    end if;
    insert into public.referral_codes (code, label, channel, payout_amount)
    values (v_code, nullif(btrim(coalesce(p_label, '')), ''), 'person', p_payout)
    returning * into v_row;
  elsif p_payout is not null and v_row.payout_amount is distinct from p_payout then
    update public.referral_codes set payout_amount = p_payout where id = v_row.id;
  end if;

  select token into v_token from public.affiliate_invites
   where referral_code_id = v_row.id and claimed_by is null
   order by created_at desc limit 1;
  if v_token is null then
    v_token := replace(gen_random_uuid()::text, '-', '');
    insert into public.affiliate_invites (token, referral_code_id, created_by) values (v_token, v_row.id, auth.uid());
  end if;
  return v_token;
end;
$$;
revoke all on function public.admin_create_affiliate_invite(text, text, numeric) from public, anon;
grant execute on function public.admin_create_affiliate_invite(text, text, numeric) to authenticated;

drop function if exists public.admin_decide_creator_application(uuid, text, text);
create or replace function public.admin_decide_creator_application(
  p_id uuid, p_decision text, p_code text default null, p_payout numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.creator_applications%rowtype;
  v_token text;
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if not app_private.is_moodeng_admin() then raise exception 'admin only'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'decision must be approved or rejected'; end if;
  if p_decision = 'approved' and p_payout is null then
    raise exception 'Type the pay per friend first. If you see no box for it, reload this page.';
  end if;
  select * into r from public.creator_applications where id = p_id for update;
  if not found or r.status = 'unverified' then raise exception 'application not found'; end if;
  if r.status <> 'pending' then raise exception 'already %', r.status; end if;
  if p_decision = 'approved' then
    v_token := public.admin_create_affiliate_invite(v_code, r.full_name, p_payout);
    update public.creator_applications
       set status = 'approved', referral_code = v_code, invite_token = v_token, decided_at = now(), decided_by = auth.uid()
     where id = p_id;
  else
    update public.creator_applications set status = 'rejected', decided_at = now(), decided_by = auth.uid() where id = p_id;
  end if;
  perform private.creator_app_notify(jsonb_build_object('event', p_decision, 'id', p_id));
  return jsonb_build_object('status', p_decision, 'code', nullif(v_code, ''),
    'partner_link', case when v_token is not null then 'https://moodeng.app/partner/' || v_token end);
end;
$$;
revoke all on function public.admin_decide_creator_application(uuid, text, text, numeric) from public, anon;
grant execute on function public.admin_decide_creator_application(uuid, text, text, numeric) to authenticated;
