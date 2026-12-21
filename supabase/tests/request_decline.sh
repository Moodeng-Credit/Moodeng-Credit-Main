#!/bin/bash
# Runs 20261221100000_request_decline.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on the
# stand-ins of request_decline.test.sql, twice (it must be safe to re-run), then checks what it decides.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=request_decline_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "$1"; }

run -f supabase/tests/request_decline.test.sql
run -f supabase/migrations/20261221100000_request_decline.sql
run -f supabase/migrations/20261221100000_request_decline.sql

ok=0
n=0
check() { # name, sql, expected
  n=$((n + 1))
  local got
  got=$(val "$2")
  if [ "$got" = "$3" ]; then ok=$((ok + 1)); else echo "FAIL $1: got [$got], want [$3]"; fi
}

G=00000000-0000-0000-0000-00000000000a   # gambling in the statement step
P=00000000-0000-0000-0000-00000000000b   # gambling flag on a paper
C=00000000-0000-0000-0000-00000000000c   # paid in cash, pay not landed
N=00000000-0000-0000-0000-00000000000d   # nothing found
T=00000000-0000-0000-0000-00000000000e   # test account with gambling
S=00000000-0000-0000-0000-00000000000f   # team pass with gambling
O=00000000-0000-0000-0000-000000000010   # gambling only 120 days ago
X=00000000-0000-0000-0000-000000000011   # not checked for gambling (Gemini down): never a find
L=00000000-0000-0000-0000-000000000012   # landed: cash answer alone is not a reason
run -c "insert into public.users (id, is_test, market, loan_access_status) values
  ('$G', false, null, 'approved'), ('$P', false, null, 'approved'), ('$C', false, null, 'approved'), ('$N', false, null, 'approved'),
  ('$T', true, null, 'approved'), ('$S', false, null, 'approved'), ('$O', false, null, 'approved'), ('$X', false, null, 'approved'),
  ('$L', false, null, 'approved');
  insert into public.borrower_statements (user_id, bet_names) values ('$G', '{Play Zone}'), ('$T', '{Play Zone}'), ('$S', '{Casino Plus}'), ('$N', '{}');
  insert into public.borrower_statements (user_id, created_at, bet_names) values ('$O', now() - interval '120 days', '{Play Zone}');
  insert into public.income_documents (user_id, flags) values ('$P', '[{\"code\": \"gambling\", \"severity\": \"red\"}]'),
    ('$X', '[{\"code\": \"gambling_not_checked\"}]'), ('$N', 'null');
  insert into public.pre_screenings (user_id, grade) values ('$X', '{\"gambling\": {\"count\": 0, \"error\": \"timed out\"}}'), ('$N', '{\"gambling\": null}');
  insert into public.pay_landings values ('$C', 'not_landed', now(), '2026-12-15'), ('$L', 'landed', now(), '2026-12-15');
  insert into public.paid_in_cash_says values ('$C', now()), ('$L', now());
  insert into public.paper_passes (user_id, ends_at) values ('$S', now() + interval '3 days');"

reasons() { echo "select coalesce(string_agg(x, ','), '-') from jsonb_array_elements_text(coalesce(app_private.request_decline_reasons('$1')->'reasons', '[]')) x"; }
check 'statement betting' "$(reasons $G)" 'gambling'
check 'paper flag' "$(reasons $P)" 'gambling'
check 'cash not landed' "$(reasons $C)" 'cash_not_landed'
check 'clean' "$(reasons $N)" '-'
check 'old find (120 days)' "$(reasons $O)" '-'
check 'not checked is never a find' "$(reasons $X)" '-'
check 'landed + cash answer' "$(reasons $L)" '-'
check 'test account skipped' "select app_private.request_decline_reasons('$T')->>'skip'" 'test or Indonesia'
check 'team pass wins' "select app_private.request_decline_reasons('$S')->>'skip'" 'team pass'
check 'dry run lists the three' "select count(*) from app_private.request_decline_dry_run()" '3'

# A person's decision wins over each find; the AI's own approval does not.
A1=00000000-0000-0000-0000-000000000021; A2=00000000-0000-0000-0000-000000000022; A3=00000000-0000-0000-0000-000000000023
A4=00000000-0000-0000-0000-000000000024; A5=00000000-0000-0000-0000-000000000025; A6=00000000-0000-0000-0000-000000000026
run -c "insert into public.users (id) values ('$A1'), ('$A2'), ('$A3'), ('$A4'), ('$A5'), ('$A6');
  insert into public.income_documents (user_id, flags, decision, decided_by) values
    ('$A1', '[{\"code\": \"gambling\"}]', 'approved', 'Jimmy'), ('$A2', '[{\"code\": \"gambling\"}]', 'approved', 'AI (auto)');
  insert into public.pre_screenings (user_id, grade, team_decision, team_decided_by) values
    ('$A3', '{\"gambling\": {\"count\": 2}}', 'good', '@jimmymoodengcredit'),
    ('$A4', '{\"gambling\": {\"count\": 2}}', 'good', 'AI (85/100, no red flags)');
  insert into public.pay_landings values ('$A5', 'not_landed', now(), '2026-12-15'), ('$A6', 'not_landed', now() - interval '2 days', '2026-12-15');
  insert into public.paid_in_cash_says values ('$A5', now()), ('$A6', now());
  insert into app_private.t_link_ok values ('$A5', 'papers_pay_lands');
  insert into public.income_documents (user_id, doc_type, flags) values ('$A6', 'gcash_history', '[]');"
check 'paper a person approved' "$(reasons $A1)" '-'
check 'paper the AI approved still counts' "$(reasons $A2)" 'gambling'
check 'pre-screening a person passed' "$(reasons $A3)" '-'
check 'pre-screening the AI passed still counts' "$(reasons $A4)" 'gambling'
check 'cash a person accepted' "$(reasons $A5)" '-'
check 'landing older than the newest history' "$(reasons $A6)" '-'

ins() { run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id) values ('$1', $2, 'Requested', '$3')"; }
hold() { val "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = '$1'"; }

# Switch off (the default): nothing written, nothing held.
ins off1 20 "$G"
check 'off: not held' "$(echo "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = 'off1'")" '-'
check 'off: nothing written' "select count(*) from public.request_declines" '0'

# Observe: written, not held.
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"observe\"}' where key = 'request_decline'"
ins obs1 20 "$G"
ins obs2 20 "$N"
check 'observe: not held' "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = 'obs1'" '-'
check 'observe: written once, for the one with a reason' "select string_agg(mode || ':' || tracking_id, ',') from public.request_declines" 'observe:obs1'

# On: held as not_sent, before the papers hold; an over-cap hold is left alone.
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"ON \"}' where key = 'request_decline'"
ins on1 77 "$G"
ins on2 20 "$N"
ins on3 2000 "$G"
ins on4 20 "$C"
check 'on: gambling held not_sent (not awaiting_proof)' "select on_hold_reason from public.loans where tracking_id = 'on1'" 'not_sent'
check 'on: clean not held' "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = 'on2'" '-'
check 'on: over cap stays over cap' "select on_hold_reason from public.loans where tracking_id = 'on3'" 'over_cap'
check 'on: cash held' "select on_hold_reason from public.loans where tracking_id = 'on4'" 'not_sent'
check 'on: rows' "select string_agg(tracking_id || '=' || array_to_string(reasons, '+'), ',' order by tracking_id) from public.request_declines where mode = 'on'" 'on1=gambling,on4=cash_not_landed'
check 'on: test loan never held' "$(echo "with i as (insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id, is_test) values ('on5', 20, 'Requested', '$G', true) returning on_hold_reason) select coalesce(on_hold_reason, '-') from i")" '-'

# A bad setting reads as off.
run -c "update public.telegram_bot_settings set value = 'not json' where key = 'request_decline'"
ins bad1 20 "$G"
check 'bad setting = off' "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = 'bad1'" '-'

# A broken check never stops a request.
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"on\"}' where key = 'request_decline'"
run -c "alter table public.pay_landings rename to pay_landings_gone"
ins err1 20 "$G"
check 'error: request still made, not held' "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = 'err1'" '-'
run -c "alter table public.pay_landings_gone rename to pay_landings"

# The sweep: a request still parked not_sent after 10 minutes is announced again, at most 3 times.
run -c "update public.loans set created_at = now() - interval '20 minutes' where tracking_id = 'on1'"
check 'sweep: one old parked request' "select app_private.request_decline_sweep()" '1'
run -c "select app_private.request_decline_sweep(); select app_private.request_decline_sweep(); select app_private.request_decline_sweep();" >/dev/null
check 'sweep: three tries at most' "select count(*) from private.t_announced" '3'
check 'sweep: a told row is never retried' "update public.request_declines set told_at = now(), retries = 0; select app_private.request_decline_sweep()" '0'
check 'authenticated cannot read the table' "select has_table_privilege('authenticated', 'public.request_declines', 'select')" 'f'

echo "request_decline: $ok/$n passed"
[ "$ok" = "$n" ]
