-- The month's cap applies from the moment the new ladder went live, not from 2026-12-08 (George, 2026-12-01).
--
-- Why: the gate opened 2026-12-01 09:13 Bangkok (ladder_deploy_state.functions_deployed_at). A loan funded
-- before ladder5_from() (2026-12-08) still grows by its old rule, and until 2026-12-08 that rule was NOT cut
-- to the tier's monthly cap, so a repayment in that week gave the full old +$10 step (cut only at the
-- ceiling). First case: a tier-3 borrower went $15 -> $25 on 2026-12-01; George set her to $20 by hand
-- (tier 3: one step of +$5) and asked that nobody else gets the oversized step.
--
-- Change: app_private.month_cap_from() = the earlier of ladder5_from() and the gate-open time. The three
-- places that started the monthly cap at ladder5_from() now start it there:
--   * app_private.apply_loan_progression_core_at  (old-rule step / first-rules spin: cut to what is left
--     of the month, one tier step at most - the existing code path that already runs from 2026-12-08)
--   * app_private.unlock_limit_spins_at           (waiting first-rules spins: same cut at unlock)
--   * app_private.next_limit_spin_at              (the app's "spin opens on ..." date: same rule)
-- Nothing else moves: the rule a loan goes by is still chosen by ladder5_from() (old step / first spin /
-- tier rule), and the sure path (sure_bump_at) still starts on 2026-12-08.
--
-- Done by rewriting the live function bodies in place (one exact text swap each, checked), so this file
-- does not carry three copies of 26k-character functions. A LATER migration that re-creates one of these
-- functions from an older file's text would undo this swap: re-create it with month_cap_from() in place.
--
-- ROLLBACK: create or replace function app_private.month_cap_from() ... returns app_private.ladder5_from().

create or replace function app_private.month_cap_from()
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $$
  select least(
    app_private.ladder5_from(),
    coalesce((select d.functions_deployed_at from public.ladder_deploy_state d limit 1), app_private.ladder5_from())
  );
$$;

revoke all on function app_private.month_cap_from() from public, anon, authenticated;

do $$
declare
  v_fn regprocedure;
  v_def text;
  v_new text;
  v_old constant text := 'p_now >= app_private.ladder5_from()';
  v_rep constant text := 'p_now >= app_private.month_cap_from()';
  v_hits integer;
begin
  foreach v_fn in array array[
    'app_private.apply_loan_progression_core_at(uuid, text, numeric, numeric, numeric, timestamptz, numeric)'::regprocedure,
    'app_private.unlock_limit_spins_at(timestamptz)'::regprocedure,
    'app_private.next_limit_spin_at(uuid, timestamptz)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(v_fn);
    v_hits := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
    if v_hits = 0 and position(v_rep in v_def) > 0 then
      raise notice '% already uses month_cap_from()', v_fn;
      continue;
    end if;
    if v_hits <> 1 then
      raise exception '% has % matches of "%", expected exactly 1: stop and look', v_fn, v_hits, v_old;
    end if;
    v_new := replace(v_def, v_old, v_rep);
    execute v_new;
  end loop;
end;
$$;
