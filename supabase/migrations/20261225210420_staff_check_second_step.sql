-- The team's second sign-in step was checked only by the admin page. Now the two staff checks ask for it too, and so do
-- the two owner-only fee-discount functions, which look the owner up themselves:
-- someone on the team who has set up a second step must have passed it in this session.
--
-- Nothing changes today: 4 active staff, none with a second step set up. Once someone sets one up, their sign-ins
-- without the code stop reading team data. The question sits inside the staff lookup, so everyone who is not staff
-- never reaches it (these checks run in 117 row policies).
-- All four bodies are the live ones of 2026-12-25 plus that one condition (md5 of prosrc before:
-- current_user_is_admin e8760755c19b7ca46e9a5cd3da54b9f4, is_moodeng_admin e9658e119074f1df165d462b41f1b7f1,
-- fee_discount_admin_set_reserve 1d5694501d3c2dfdd255cb356dc39035, fee_discount_admin_resolve
-- f7f79552fbf13569177f8e2e8a69bafa). Their grants stay as they are.
-- The block at the end refuses the whole file if a team member without a second step would lose access:
-- run it in one transaction. Safe to run again.
--
-- ROLLBACK (the bodies before this file):
--   create or replace function private.current_user_is_admin()
--    returns boolean language sql stable security definer set search_path to '' as $function$
--      select exists (
--         select 1 from public.admin_users where user_id = auth.uid() and active = true
--      );
--   $function$;
--   create or replace function app_private.is_moodeng_admin()
--    returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
--     select exists (
--       select 1
--       from public.admin_users au
--       where au.user_id = auth.uid()
--         and au.active = true
--         and au.role in ('owner', 'admin', 'support')
--     );
--   $function$;
--   The two fee_discount functions: the same bodies without the line "if not private.current_user_is_admin()", so the
--   check starts with "if not exists (select 1 from public.admin_users a" (20261130090000 and 20261201140000).

create or replace function private.current_user_is_admin()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
   select exists (
      select 1 from public.admin_users au
       where au.user_id = auth.uid() and au.active = true
         -- Someone with a second step must have passed it in this session.
         and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
              or not exists (select 1 from auth.mfa_factors f
                              where f.user_id = au.user_id and f.status = 'verified'))
   );
$function$;

create or replace function app_private.is_moodeng_admin()
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.active = true
      and au.role in ('owner', 'admin', 'support')
      -- Someone with a second step must have passed it in this session.
      and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
           or not exists (select 1 from auth.mfa_factors f
                           where f.user_id = au.user_id and f.status = 'verified'))
  );
$function$;

create or replace function public.fee_discount_admin_set_reserve(p_wallet text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_wallet text := lower(btrim(coalesce(p_wallet, '')));
begin
  if not private.current_user_is_admin() -- asks for the second step
     or not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can set the reserve wallet' using errcode = '42501';
  end if;
  if v_wallet <> '' and v_wallet !~ '^0x[0-9a-f]{40}$' then
    return jsonb_build_object('error', 'bad_address');
  end if;
  insert into public.telegram_bot_settings (key, value, updated_at) values ('fee_discount_reserve_wallet', v_wallet, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.fee_discount_events (kind, user_id, detail)
  values ('config', auth.uid(), jsonb_build_object('reserve_wallet', v_wallet));
  return jsonb_build_object('ok', true, 'reserve_wallet', v_wallet);
end $$;

create or replace function public.fee_discount_admin_resolve(p_loan_id uuid, p_note text, p_tx_hash text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_use public.fee_discount_uses;
  v_hash text := nullif(lower(btrim(coalesce(p_tx_hash, ''))), '');
begin
  if not private.current_user_is_admin() -- asks for the second step
     or not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can resolve a top-up by hand' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then return jsonb_build_object('error', 'note_required'); end if;
  if v_hash is not null and v_hash !~ '^0x[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad_hash'); end if;
  perform public.fee_discount_lock();
  perform 1 from public.loans l where l.id = p_loan_id for update;
  select u.* into v_use from public.fee_discount_uses u where u.loan_id = p_loan_id for update;
  if not found or v_use.state not in ('top_up_pending', 'claimed') then return jsonb_build_object('error', 'not_pending'); end if;
  if v_hash is not null and public.fee_discount_hash_explained(v_hash, p_loan_id) then return jsonb_build_object('error', 'hash_belongs_to_another_loan'); end if;

  update public.fee_discount_top_up_attempts a
     set outcome = case when v_hash is not null and a.tx_hash = v_hash then 'confirmed' else 'dead' end,
         detail = 'resolved by hand: ' || left(p_note, 300), updated_at = now()
   where a.loan_id = p_loan_id and a.outcome in ('prepared', 'broadcast');
  update public.fee_discount_uses
     set state = 'sent', tx_hash = v_hash, settled_at = now(), resolved_note = left(p_note, 500),
         needs_person_at = null, last_error = null, updated_at = now()
   where id = v_use.id;
  perform public.fee_discount_loan_set(p_loan_id, null, 'sent');
  if v_hash is not null then
    insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p_loan_id) on conflict (hash) do nothing;
  end if;
  insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, tx_hash, detail)
  values ('resolved_by_hand', auth.uid(), p_loan_id, v_use.credit_id, v_use.top_up_amount, v_hash, jsonb_build_object('note', left(p_note, 500)));
  return jsonb_build_object('ok', true);
end $$;

do $$
declare
  r record;
begin
  for r in
    select au.user_id, au.role from public.admin_users au
     where au.active and au.user_id is not null
       and not exists (select 1 from auth.mfa_factors f where f.user_id = au.user_id and f.status = 'verified')
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    if not private.current_user_is_admin()
       or (r.role in ('owner', 'admin', 'support') and not app_private.is_moodeng_admin()) then
      raise exception 'staff check would lock out a team member: nothing changed';
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
