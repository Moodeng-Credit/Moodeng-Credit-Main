-- Mule score: an ignored "shared payout destination" alert no longer counts as a known-bad address.
--
-- Before: flagged_dest took every shared_payout_destination alert ever written, whatever its review status.
-- The fund-flow tracer wrote 59 false ones (it followed repayments through the lender's wallet into the next
-- borrower's cash-out, fixed 2026-12-13), so a borrower whose own exchange address was "shared" got +40
-- "funds a flagged shared-payout destination" for good, even after the alert was cleared.
-- After: only alerts not marked ignored count. Live body otherwise unchanged.
--
-- Run by hand on prod the same day (data, not schema): the alerts the re-trace no longer supports were set to
-- review_status = 'ignored' with a note, never deleted.

CREATE OR REPLACE FUNCTION app_private.score_borrower_mule_risk_impl(top_n integer DEFAULT 50, fast_offramp_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  result jsonb;
begin
  with
  -- Edges: borrower ↔ terminal destination (drop rows with no borrower).
  -- Mirrors scan_payout_convergence's false-positive filters: skip TEST-account
  -- borrowers and ignore-list destinations (DEX routers/pools/known contracts),
  -- so the score never flags a real customer for hitting a shared DeFi contract.
  edges as (
    select f.borrower_user_id as uid,
           f.terminal_destination as dest,
           f.loan_id,
           f.is_exchange_deposit,
           f.funded_at,
           f.first_out_at
    from public.loan_fund_flow f
    join public.users bu on bu.id = f.borrower_user_id
    where f.borrower_user_id is not null
      and not coalesce(bu.is_test, false)
      and f.terminal_destination not in (select address from public.flow_ignore_destinations)
  ),
  -- Seed set 1: banned / blocked borrowers (known-bad nodes).
  banned as (
    select id as uid from public.users where account_status in ('banned', 'blocked')
  ),
  -- Seed set 2: destinations already flagged as a shared payout (herder sink).
  flagged_dest as (
    select subject_key as dest
    from public.fraud_signal_alerts
    where signal_type = 'shared_payout_destination'
      -- 2026-12-13: an alert the team (or the re-trace clean-up) marked ignored is not a known-bad address.
      and coalesce(review_status, 'open') <> 'ignored'
  ),
  -- Fan-in per destination: how many DISTINCT borrowers funnel into it.
  dest_fanin as (
    select dest, count(distinct uid) as borrower_count
    from edges group by dest
  ),
  -- 1-hop neighbourhood: for each borrower, the destinations they touch and who else
  -- touches them, flagged where a co-borrower is banned or the dest is known-bad.
  dest_flags as (
    select e.dest,
           bool_or(b.uid is not null)                              as has_banned_borrower,
           (fd.dest is not null)                                   as is_flagged_dest,
           max(df.borrower_count)                                  as fanin
    from edges e
    left join banned b on b.uid = e.uid
    left join flagged_dest fd on fd.dest = e.dest
    left join dest_fanin df on df.dest = e.dest
    group by e.dest, fd.dest
  ),
  -- 2-hop propagation: a destination is "near badness" when it shares a borrower with
  -- ANOTHER destination that is itself flagged/banned-adjacent.
  dest_two_hop as (
    select distinct e1.dest
    from edges e1
    join edges e2 on e2.uid = e1.uid and e2.dest <> e1.dest
    join dest_flags df2 on df2.dest = e2.dest
    where df2.has_banned_borrower or df2.is_flagged_dest
  ),
  -- Per-borrower feature roll-up across all destinations they touch.
  borrower_features as (
    select e.uid,
           bool_or(dfl.has_banned_borrower)                        as near_banned,
           bool_or(dfl.is_flagged_dest)                            as on_flagged_dest,
           bool_or(dfl.fanin > 1)                                  as on_shared_dest,
           bool_or(th.dest is not null)                            as two_hop_to_bad,
           bool_or(e.is_exchange_deposit
                   and e.funded_at is not null and e.first_out_at is not null
                   and e.first_out_at <= e.funded_at + make_interval(hours => fast_offramp_hours))
                                                                   as fast_offramp,
           greatest(max(dfl.fanin) - 1, 0)                         as max_co_borrowers,
           jsonb_agg(distinct e.dest)                              as destinations
    from edges e
    join dest_flags dfl on dfl.dest = e.dest
    left join dest_two_hop th on th.dest = e.dest
    group by e.uid
  ),
  scored as (
    select bf.*,
           least(100,
             (case when bf.near_banned      then 45 else 0 end)
           + (case when bf.on_flagged_dest  then 40 else 0 end)
           + (case when bf.fast_offramp     then 20 else 0 end)
           + (case when bf.two_hop_to_bad   then 15 else 0 end)
           + least(bf.max_co_borrowers * 10, 20)
           ) as score
    from borrower_features bf
  )
  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.score desc), '[]'::jsonb)
  into result
  from (
    select s.uid                                as user_id,
           u.username,
           u.account_status,
           s.score,
           -- Human-readable reasons, so a reviewer can defend the number.
           (select jsonb_agg(r) from (select unnest(array_remove(array[
              case when s.near_banned     then 'shares a payout address with a banned account' end,
              case when s.on_flagged_dest then 'funds a flagged shared-payout destination' end,
              case when s.fast_offramp    then 'loan hit an exchange within '||fast_offramp_hours||'h' end,
              case when s.two_hop_to_bad  then 'two hops from a known-bad destination' end,
              case when s.max_co_borrowers > 0 then s.max_co_borrowers||' other borrower(s) share a destination' end
           ], null)) as r) reasons)             as reasons,
           s.max_co_borrowers,
           s.destinations
    from scored s
    join public.users u on u.id = s.uid
    where s.score > 0
    order by s.score desc
    limit top_n
  ) t;

  return result;
end;
$function$;
