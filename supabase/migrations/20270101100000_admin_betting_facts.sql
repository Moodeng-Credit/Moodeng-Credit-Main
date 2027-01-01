-- Betting on the dashboard, all in one place (George, 2027-01-01: "build up the dashboard ui so it's more clear").
--
-- A request that waits because of betting said one number and no more. The opened request on Admin → Requests now shows every day
-- and every paper it came from. Which papers count is asked of app_private.betting_finds, so the page can never count another
-- paper than the rule does. Only read, for admins: nobody is held, approved, turned down or told anything.
-- Undo: drop function public.admin_betting_facts(uuid).
create or replace function public.admin_betting_facts(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_since timestamptz;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select now() - make_interval(days => s.days) into v_since from app_private.request_decline_settings() s;
  return jsonb_build_object(
    'limit', app_private.small_bets_under(),
    'papers', coalesce((
      select jsonb_agg(jsonb_build_object('src', f.src, 'at', f.at, 'php', f.php, 'open', f.open, 'names', to_jsonb(f.names), 'type', d.type,
                                          'days', coalesce(d.days, '[]'::jsonb)) order by f.at desc)
      from app_private.betting_finds(p_user, v_since) f
      left join lateral (
        -- The same paper again, for its days. The rows' own days, or else what was read on its photos and long PDFs.
        select null::text as type,
               case when jsonb_typeof(b.bet_by_day) = 'array' and jsonb_array_length(b.bet_by_day) > 0 then b.bet_by_day
                    else (select jsonb_agg(y) from jsonb_array_elements(case when jsonb_typeof(b.files) = 'array' then b.files else '[]'::jsonb end) x
                          cross join lateral jsonb_array_elements(case when jsonb_typeof(x->'bet'->'days') = 'array' then x->'bet'->'days' else '[]'::jsonb end) y) end as days
        from public.borrower_statements b where f.src = 'statement' and b.user_id = p_user and b.created_at = f.at
        union all
        select i.doc_type::text, x->'bet'->'days'
        from public.income_documents i
        cross join lateral jsonb_array_elements(case when jsonb_typeof(i.flags) = 'array' then i.flags else '[]'::jsonb end) x
        where f.src = 'paper' and i.user_id = p_user and i.created_at = f.at and x->>'code' = 'gambling'
        union all
        select null, p.grade->'gambling'->'bet'->'days'
        from public.pre_screenings p where f.src = 'sign-up' and p.user_id = p_user and p.created_at = f.at
        union all
        select null, q.bet_find->'days'
        from public.proof_requests q where f.src = 'proof link' and q.user_id = p_user and (q.bet_find->>'at')::timestamptz = f.at
        limit 1) d on true), '[]'::jsonb),
    'repaid', (select count(*) from public.loans l
               where l.borrower_user_id = p_user and l.funded_at is not null and l.refunded_at is null and l.repayment_status::text = 'Paid'),
    'whose', (select jsonb_build_object('whose', w.whose, 'facts', w.facts, 'read_at', w.read_at) from public.bet_whose w where w.user_id = p_user));
end;
$$;
revoke all on function public.admin_betting_facts(uuid) from public, anon;
grant execute on function public.admin_betting_facts(uuid) to authenticated;
