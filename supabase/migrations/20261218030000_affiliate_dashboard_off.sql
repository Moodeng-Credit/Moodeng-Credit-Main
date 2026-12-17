-- Turn one person's own affiliate dashboard off (2026-12-18: a partner we no longer work with).
-- A row in app_private.affiliate_dashboard_off makes every /affiliate call they make return nothing:
-- no friends, no names, no Facebook, no WhatsApp, no late list, no money lines, and no new claims or invoices.
-- The team's Admin view (admin_affiliate_*) is untouched: it calls the app_private helpers directly.
-- Their own borrower account, loans and repayments are not affected.
-- Turn off:  insert into app_private.affiliate_dashboard_off (user_id, note) values ('<user id>', '<why>');
-- Turn on:   delete from app_private.affiliate_dashboard_off where user_id = '<user id>';

create table if not exists app_private.affiliate_dashboard_off (
  user_id uuid primary key references public.users(id) on delete cascade,
  off_at timestamptz not null default now(),
  note text
);
revoke all on app_private.affiliate_dashboard_off from public, anon, authenticated;

create or replace function app_private.affiliate_dashboard_is_off(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from app_private.affiliate_dashboard_off where user_id = p_user);
$$;
revoke all on function app_private.affiliate_dashboard_is_off(uuid) from public, anon;

create or replace function public.my_affiliate_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb);
  end if;
  if app_private.affiliate_dashboard_is_off(v_me) then
    return jsonb_build_object('codes', '[]'::jsonb, 'referrals', '[]'::jsonb, 'claims', '[]'::jsonb, 'closed', true);
  end if;
  -- Every borrower has a personal code; make it on first visit.
  perform public.get_my_invite_code();
  return app_private.affiliate_dashboard_for(v_me);
end;
$function$;

create or replace function public.my_affiliate_due_soon_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or app_private.affiliate_dashboard_is_off(auth.uid()) then
    return '[]'::jsonb;
  end if;
  return app_private.affiliate_due_soon_for(auth.uid());
end;
$function$;

create or replace function public.my_affiliate_overdue_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or app_private.affiliate_dashboard_is_off(auth.uid()) then
    return '[]'::jsonb;
  end if;
  return app_private.affiliate_overdue_for(auth.uid());
end;
$function$;

create or replace function public.my_affiliate_payments()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select app_private.affiliate_payments_for(auth.uid())
  where auth.uid() is not null and not app_private.affiliate_dashboard_is_off(auth.uid());
$function$;

create or replace function public.my_affiliate_invoice()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select app_private.affiliate_invoice_state(auth.uid())
  where auth.uid() is not null and not app_private.affiliate_dashboard_is_off(auth.uid());
$function$;

create or replace function public.submit_affiliate_invoice(p_note text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user uuid := auth.uid();
  v_month date := app_private.affiliate_invoice_month();
  v_state jsonb;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if app_private.affiliate_dashboard_is_off(v_user) then raise exception 'affiliate_closed' using errcode = '42501'; end if;
  if v_month is null then raise exception 'invoice_window_closed' using errcode = 'P0001'; end if;
  if exists (select 1 from public.affiliate_invoices where owner_user_id = v_user and month = v_month) then
    raise exception 'invoice_already_sent' using errcode = 'P0001';
  end if;
  v_state := app_private.affiliate_invoice_state(v_user);
  if (v_state->>'amount')::numeric <= 0 then raise exception 'nothing_owed' using errcode = 'P0001'; end if;
  insert into public.affiliate_invoices (owner_user_id, month, owed, ahead, amount, items, wallet_address, note)
  values (v_user, v_month, (v_state->>'owed')::numeric, (v_state->>'ahead')::numeric, (v_state->>'amount')::numeric,
          v_state->'items', v_state->>'wallet_address', nullif(left(trim(coalesce(p_note, '')), 500), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'month', v_month, 'amount', (v_state->>'amount')::numeric);
end;
$function$;

create or replace function public.submit_referral_claim(p_friend_name text, p_friend_contact text default null::text, p_facebook_url text default null::text)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_me uuid := auth.uid();
  v_code_id uuid;
  v_name text := left(regexp_replace(trim(coalesce(p_friend_name, '')), '\s+', ' ', 'g'), 80);
  v_contact text := nullif(left(trim(coalesce(p_friend_contact, '')), 120), '');
  v_fb_raw text := nullif(left(trim(coalesce(p_facebook_url, '')), 300), '');
  v_fb text;
  v_digits text;
  v_limit int;
  v_suggest uuid;
  v_matches int;
  v_id uuid;
  project_url text;
  service_key text;
begin
  if v_me is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if app_private.affiliate_dashboard_is_off(v_me) then
    raise exception 'affiliate_closed' using errcode = '42501';
  end if;
  select id into v_code_id from public.referral_codes where owner_user_id = v_me order by created_at limit 1;
  if v_code_id is null then
    perform public.get_my_invite_code();
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Enter your friend''s name' using errcode = '22023';
  end if;
  if v_fb_raw is not null then
    v_fb := app_private.normalize_facebook_url(v_fb_raw);
    if v_fb is null then
      raise exception 'facebook_invalid' using errcode = '22023';
    end if;
  end if;
  v_limit := case when v_code_id is null then 3 else 20 end;
  if (select count(*) from public.referral_claims where owner_user_id = v_me and status = 'pending') >= v_limit then
    raise exception 'You have % friends waiting for us to check. We''ll get to them soon.', v_limit using errcode = '54000';
  end if;
  if exists (select 1 from public.referral_claims
             where owner_user_id = v_me and status = 'pending' and lower(friend_name) = lower(v_name)) then
    raise exception 'You already added % — we''re checking it.', v_name using errcode = '23505';
  end if;

  v_digits := right(regexp_replace(coalesce(v_contact, ''), '\D', '', 'g'), 10);
  with hits as (
    select u.id from public.users u
    where v_fb is not null and v_fb in (app_private.normalize_facebook_url(u.facebook_profile_url),
                                        app_private.normalize_facebook_url(u.facebook_contact))
    union
    select u.id from public.users u
    where char_length(v_digits) = 10 and right(regexp_replace(coalesce(u.whatsapp_number, ''), '\D', '', 'g'), 10) = v_digits
    union
    select au.id from auth.users au
    where char_length(v_digits) = 10 and right(regexp_replace(coalesce(au.phone, ''), '\D', '', 'g'), 10) = v_digits
  )
  select count(*), min(id::text)::uuid into v_matches, v_suggest from hits;
  if v_matches = 1 and v_suggest = v_me then
    raise exception 'self_claim' using errcode = '22023';
  end if;
  if v_matches <> 1 then
    v_suggest := null;
  end if;

  insert into public.referral_claims (referral_code_id, owner_user_id, friend_name, friend_contact, friend_facebook_url, suggested_user_id)
  values (v_code_id, v_me, v_name, v_contact, v_fb_raw, v_suggest)
  returning id into v_id;

  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1;
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1;
  if project_url is not null and service_key is not null then
    perform net.http_post(
      url := project_url || '/functions/v1/referral-payout-telegram-notification',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
      body := jsonb_build_object('claimId', v_id));
  end if;
  return v_id;
end;
$function$;

-- Their old invoices list friends' names: hide them from a direct table read too.
grant execute on function app_private.affiliate_dashboard_is_off(uuid) to authenticated;
alter policy affiliate_invoices_own on public.affiliate_invoices
  using (owner_user_id = auth.uid() and not app_private.affiliate_dashboard_is_off(auth.uid()));
