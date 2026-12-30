-- What was each "Web Pay" payment (George, 2026-12-30)? The histories of one person, for the admin website, which works it out
-- (supabase/functions/_shared/webPayRead.ts). Reads only. Nobody with no "Web Pay" line in anything = an empty list.
-- The same papers as public.bet_whose_load (120 days, pesos), also the ones with one or two lines: a single screenshot counts.
create or replace function public.admin_web_pay_papers(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_docs jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  select jsonb_agg(jsonb_build_object('type', d.doc_type, 'holder', d.holder, 'rows', d.rows) order by d.created_at desc)
  into v_docs
  from (
    select x.created_at, x.doc_type, x.extracted ->> 'holder_name' as holder, x.extracted -> 'transactions' as rows
    from (
      select s.created_at, s.doc_type, s.extracted from public.document_scans s where s.user_id = p_user
      union all
      select i.created_at, i.doc_type, i.extracted from public.income_documents i where i.user_id = p_user and i.status = 'done'
    ) x
    where x.created_at > now() - interval '120 days'
      and case when jsonb_typeof(x.extracted -> 'transactions') = 'array' then jsonb_array_length(x.extracted -> 'transactions') > 0 else false end
      and coalesce(nullif(x.extracted ->> 'currency', ''), 'PHP') = 'PHP'
    order by x.created_at desc
    limit 60
  ) d;

  if v_docs is null or v_docs::text !~* 'web\s?pay' then
    return jsonb_build_object('papers', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'papers', v_docs,
    'merchants', coalesce((select case when jsonb_typeof(m.v) = 'array' then m.v end
                           from (select s.value::jsonb as v from public.telegram_bot_settings s where s.key = 'gambling_merchants') m), '[]'::jsonb),
    'name', coalesce(
      (select k.full_name from public.kyc_identities k where k.user_id = p_user and btrim(coalesce(k.full_name, '')) <> ''
       order by k.session_created_at desc nulls last limit 1),
      (select p.name from public.pre_screenings p where p.user_id = p_user and btrim(coalesce(p.name, '')) <> ''
       order by p.created_at desc limit 1)),
    -- Betting by name found on photos leaves no lines here, only this mark.
    'betting', exists (select 1 from public.income_documents i where i.user_id = p_user and i.flags @> '[{"code": "gambling"}]'::jsonb)
      or exists (select 1 from public.borrower_statements b where b.user_id = p_user and cardinality(coalesce(b.bet_names, '{}'::text[])) > 0));
end;
$$;

revoke all on function public.admin_web_pay_papers(uuid) from public, anon;
grant execute on function public.admin_web_pay_papers(uuid) to authenticated, service_role;
