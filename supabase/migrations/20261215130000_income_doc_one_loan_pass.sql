-- One-loan pass on the proof-of-income months rule (owner, 2026-12-15).
-- The team can OK one borrower for one loan up to an amount although their document covers fewer months than the
-- step asks. Setting income_doc_passes = [{"user": uuid, "max_usd": 70, "from": timestamptz, "until": timestamptz}].
-- It ends at `until` or once a loan funded after `from` exists, whichever is first. A usable document is still
-- needed, and above max_usd the normal steps apply. No pass (or a malformed setting) = the setting's steps, unchanged.
create or replace function app_private.income_doc_tiers_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_tiers jsonb;
  v_max numeric;
  v_over jsonb;
begin
  select value::jsonb into v_tiers from public.telegram_bot_settings where key = 'income_doc_tiers';
  v_tiers := coalesce(v_tiers, '[]'::jsonb);
  begin
    select max((p->>'max_usd')::numeric) into v_max
    from public.telegram_bot_settings s, jsonb_array_elements(s.value::jsonb) p
    where s.key = 'income_doc_passes'
      and p->>'user' = p_user::text
      and now() between (p->>'from')::timestamptz and (p->>'until')::timestamptz
      and not exists (
        select 1 from public.loans l
        where l.borrower_user_id = p_user and l.funded_at > (p->>'from')::timestamptz
      );
    if v_max is null then return v_tiers; end if;

    -- The step that covered max_usd goes on from the next dollar, unless a step starts there already.
    select t || jsonb_build_object('min', v_max + 1) into v_over
    from jsonb_array_elements(v_tiers) t
    where (t->>'min')::numeric <= v_max
    order by (t->>'min')::numeric desc
    limit 1;

    return (
      select coalesce(jsonb_agg(x order by (x->>'min')::numeric), '[]'::jsonb)
      from (
        select case when (t->>'min')::numeric <= v_max then t || '{"months": 0, "fresh": false}'::jsonb else t end as x
        from jsonb_array_elements(v_tiers) t
        union all
        select v_over where v_over is not null
          and not exists (select 1 from jsonb_array_elements(v_tiers) t where (t->>'min')::numeric = v_max + 1)
      ) s
    );
  exception when others then
    return v_tiers;
  end;
end;
$$;

revoke all on function app_private.income_doc_tiers_for(uuid) from public, anon, authenticated;

create or replace function public.get_income_doc_requirement()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with recent as (
    select d.*
    from public.income_documents d
    where d.user_id = auth.uid()
      and d.created_at > now() - interval '90 days'
      and d.decision is distinct from 'declined'
      and (d.decision = 'approved' or d.verdict is distinct from 'resend')
  )
  select jsonb_build_object(
    'tiers', app_private.income_doc_tiers_for(auth.uid()),
    'doc', (
      select jsonb_build_object(
        'created_at', r.created_at,
        'months', (r.metrics->>'months_covered')::numeric,
        'read', r.status in ('done', 'failed', 'skipped'),
        'approved', r.decision = 'approved'
      )
      from recent r
      where app_private.income_doc_useful(r)
      order by r.created_at desc
      limit 1
    ),
    'latest', (
      select jsonb_build_object(
        'id', d.id,
        'created_at', d.created_at,
        'read', d.status in ('done', 'skipped'),
        'failed', d.status = 'failed',
        'useful', app_private.income_doc_useful(d)
      )
      from public.income_documents d
      where d.user_id = auth.uid()
      order by d.created_at desc
      limit 1
    ),
    'last_funded_at', (
      select max(l.funded_at) from public.loans l
      where l.borrower_user_id = auth.uid() and l.funded_at is not null and coalesce(l.is_test, false) = false
    ),
    'min_score', app_private.income_doc_min_score(),
    'min_usd', null,
    'ok', true
  );
$function$;
