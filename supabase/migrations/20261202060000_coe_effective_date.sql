-- COE / salary notice evidence, fix 1 (on top of 20261202040000_coe_income_evidence.sql; live 2026-12-02).
--
-- WHAT WE LEARNED from the first real reads (backfill of 7 strong COEs, 2026-12-02): the official city
-- salary notice that started this work (a "Notice of Salary Adjustment", P19,716 a month, all 3 reads
-- agreed) prints NO issue date, only the date the new salary takes EFFECT. The rule "an issue date must be
-- printed" therefore refused exactly the document it was built for.
--
-- NOW: the date that must be within 365 days before grading (and not after it) is the issue date, or, when
-- none is printed, the date the salary takes effect (coe_read.effective_on, read by _shared/coeSalary.ts
-- v2). A future effective date still does not count (that salary is not earned yet). Nothing else changes.
-- Reads saved before v2 have no effective_on: re-read them with kyc-cross-check
-- {"coe_read": "<pre-screening id>", "force": true, "dry": false}.
--
-- Safe to run more than once. ROLLBACK: re-run section 2 of 20261202040000.
-- Tests: supabase/tests/coe_income_evidence.test.sql (A21-A23).

create or replace function app_private.prescreen_coe_monthly_php(p_read jsonb, p_seen date)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_amount numeric;
  v_issued date;
  v_monthly numeric;
begin
  if p_read is null or jsonb_typeof(p_read) <> 'object' or p_seen is null then
    return null;
  end if;
  if coalesce(p_read->>'agreed', '') <> 'true'
     or coalesce(p_read->>'readable', '') <> 'true'
     or coalesce(p_read->>'name_matches', '') <> 'true'
     or coalesce(p_read->>'kind', '') not in ('coe', 'salary_notice')
     or upper(coalesce(p_read->>'currency', '')) <> 'PHP'
  then
    return null;
  end if;
  if p_read ? 'warnings' and jsonb_typeof(p_read->'warnings') <> 'null' then
    if jsonb_typeof(p_read->'warnings') <> 'array' or jsonb_array_length(p_read->'warnings') > 0 then
      return null;
    end if;
  end if;
  -- The issue date; a salary notice that prints none is dated by when its salary takes effect.
  v_issued := coalesce(app_private.safe_date(p_read->>'issued_on'), app_private.safe_date(p_read->>'effective_on'));
  if v_issued is null or v_issued > p_seen or v_issued < p_seen - 365 then
    return null;
  end if;
  v_amount := app_private.safe_num(p_read->>'amount');
  if v_amount is null or v_amount <= 0 then
    return null;
  end if;
  v_monthly := case p_read->>'per'
    when 'month' then v_amount
    when 'half_month' then v_amount * 2
    when 'year' then v_amount / 13
  end;
  if v_monthly is null then
    return null;
  end if;
  if coalesce(p_read->>'basis', '') <> 'net' then
    v_monthly := v_monthly * 0.85;
  end if;
  v_monthly := round(v_monthly);
  if v_monthly <= 0 or v_monthly > 500000 then
    return null;
  end if;
  return v_monthly;
exception when others then
  return null;
end;
$function$;

revoke all on function app_private.prescreen_coe_monthly_php(jsonb, date) from public, anon, authenticated;
