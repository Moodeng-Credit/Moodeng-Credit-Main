-- The person page: where the betting was found and how much, and who said yes to what (George, 2026-12-28: "where the
-- gambling is", "it looks like we approved them, did Emma approve him"). Only what the page is told changes: the checklist
-- itself, and every rule that reads it (clean_for_loan, the Telegram card), stays as it was.
create or replace function public.admin_person_checklist(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  c jsonb;
  v_betting jsonb;
  v_decided jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  c := app_private.person_checklist(p_user);
  if c is null then return null; end if;
  -- One of these failing never takes the checklist away.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('src', b.src, 'at', b.at, 'php', b.php, 'open', coalesce(b.open, 0) > 0, 'names', to_jsonb(coalesce(b.names, '{}'::text[])))
             order by b.php desc nulls last, b.at desc), '[]'::jsonb) into v_betting
      from app_private.betting_finds(p_user, now() - interval '90 days') b;
    c := c || jsonb_build_object('betting', v_betting);
  exception when others then
    raise warning 'admin_person_checklist(%) betting: %', p_user, sqlerrm;
  end;
  begin
    -- A yes for a loan stands above a yes for a call. Nobody is named for it: that is not kept on the account.
    select case
             when u.loan_access_status::text = 'approved' then jsonb_build_object('what', 'loan', 'at', u.loan_access_approved_at)
             when u.loan_access_status::text = 'rejected' then jsonb_build_object('what', 'no')
             when p.team_decision = 'good' then jsonb_build_object('what', 'call', 'by', p.team_decided_by, 'at', p.team_decided_at)
             when p.team_decision = 'not_fit' then jsonb_build_object('what', 'no', 'by', p.team_decided_by, 'at', p.team_decided_at)
           end into v_decided
      from public.users u
      -- The one the checklist reads.
      left join lateral (select x.team_decision, x.team_decided_by, x.team_decided_at from public.pre_screenings x
                          where x.user_id = u.id and x.graded_at is not null
                          order by x.sent_at desc nulls last, x.created_at desc limit 1) p on true
     where u.id = p_user;
    c := c || jsonb_build_object('decided', v_decided);
  exception when others then
    raise warning 'admin_person_checklist(%) decided: %', p_user, sqlerrm;
  end;
  return c;
end;
$$;
revoke all on function public.admin_person_checklist(uuid) from public, anon;
grant execute on function public.admin_person_checklist(uuid) to authenticated, service_role;
