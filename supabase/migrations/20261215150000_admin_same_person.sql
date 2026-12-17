-- Admin person page: "this looks like a second account, the real one is …".
-- Team-only and read-only. Unlike admin_other_accounts (accounts PROVEN to be one person by the same Messenger,
-- WhatsApp, phone or ID), this is a hint: the same full name AND something shared (home internet, device, wallet…,
-- public.linked_accounts). It changes no rule: no hold, no reject, no merge reads it.
create or replace function public.admin_same_person(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return coalesce((
    with me as (
      select array_remove(array[
               lower(regexp_replace(btrim(u.display_name), '\s+', ' ', 'g')),
               lower(regexp_replace(btrim(u.facebook_name), '\s+', ' ', 'g'))], null) as names
        from public.users u where u.id = p_user_id
    ),
    links as (
      select (j ->> 'user_id')::uuid as other, j -> 'via' as via
        from jsonb_array_elements(coalesce(public.linked_accounts(p_user_id), '[]'::jsonb)) j
    )
    select jsonb_agg(jsonb_build_object(
             'user_id', o.id,
             'username', o.username,
             'name', coalesce(o.display_name, o.facebook_name),
             'status', o.loan_access_status,
             'created_at', o.created_at,
             'via', l.via,
             'loans', (select count(*) from public.loans x where x.borrower_user_id = o.id and x.funded_at is not null and x.refunded_at is null),
             'open_loans', (select count(*) from public.loans x where x.borrower_user_id = o.id and x.funded_at is not null
                              and x.refunded_at is null and x.repayment_status::text <> 'Paid')
           ) order by o.created_at)
      from links l
      join public.users o on o.id = l.other
      cross join me
     -- a full name (two words or more): one shared first name is not a match
     where exists (
       select 1 from unnest(me.names) n
        where position(' ' in n) > 0
          and n in (lower(regexp_replace(btrim(coalesce(o.display_name, '')), '\s+', ' ', 'g')),
                    lower(regexp_replace(btrim(coalesce(o.facebook_name, '')), '\s+', ' ', 'g'))))
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.admin_same_person(uuid) from public, anon;
grant execute on function public.admin_same_person(uuid) to authenticated;
