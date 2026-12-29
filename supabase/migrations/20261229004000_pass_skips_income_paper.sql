-- A team pass skips the income paper too, under $60 (George, 2026-12-29).
-- "Let them send without papers" (paper_passes) took away the papers step, but the loan form's last step ("proof of
-- income", src/lib/incomeDocSteps.ts) reads its steps from here, and its first one starts at $1: somebody with a pass
-- and no income paper was still stopped there. While a pass runs, the steps under $60 are gone. From $60 on nothing
-- changes, and nothing changes for anybody without a pass. As 20261215130000_income_doc_one_loan_pass.sql otherwise.
create or replace function app_private.income_doc_tiers_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_tiers jsonb;
  v_max numeric;
  v_over jsonb;
begin
  select value::jsonb into v_tiers from public.telegram_bot_settings where key = 'income_doc_tiers';
  v_tiers := coalesce(v_tiers, '[]'::jsonb);
  begin
    -- The team let them send without papers (paper_passes): no income paper either, under $60.
    if app_private.papers_pass(p_user) then
      select coalesce(jsonb_agg(t order by (t->>'min')::numeric), '[]'::jsonb) into v_tiers
      from jsonb_array_elements(v_tiers) t
      where (t->>'min')::numeric >= 60;
    end if;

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
$function$;
