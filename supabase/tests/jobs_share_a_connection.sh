#!/bin/bash
# Runs jobs_share_a_connection.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): a stand-in for pg_cron,
# the dispatcher of 1 December, the migration twice, the tests, and last a job that really hangs.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=jobs_share_$$
createdb "$db"
trap 'dropdb --force "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -d "$db" -c "$1"; }
run -f supabase/tests/jobs_share_a_connection.test.sql 2>/dev/null
run -1 -f supabase/migrations/20261202130000_cron_dispatch.sql >/dev/null
# As on live: only the jobs of 1 December were in it, for weeks, and one more was added since.
run >/dev/null <<'SQL'
insert into private.cron_tasks (jobname, every_min, offset_min, expected_schedule, priority) values ('wrong-network-scan', 15, 4, '4-59/15 * * * *', 60);
select private.cron_fold('wrong-network-scan');
update private.cron_tasks set folded_at = now() - interval '26 days' where folded_at is not null;
SQL
for _ in 1 2; do run -1 -f supabase/migrations/20261227231000_jobs_share_a_connection.sql >/dev/null 2>&1; done
out=$(psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/jobs_share_a_connection.test.sql 2>&1 | grep -v '^$')
echo "$out"
# A job that hangs: the guard stops the run, the job is named, and the next run does the others.
val "update cron.job set command = 'select pg_sleep(60)' where jobname = 'request-decline-sweep'; truncate public.ran;
     update private.cron_tasks set last_slot = last_slot - make_interval(mins => every_min), last_error = null, last_error_at = null where utc_hours is null" >/dev/null
psql -qX -d "$db" -c 'call private.cron_dispatch()' >/dev/null 2>&1 &
sleep 2
before=$(val "select count(*) from public.ran")
export PGOPTIONS='-c client_min_messages=error'
stopped=$(val "select private.cron_dispatch_guard('1 second')")
wait || true
named=$(val "select jobname from private.cron_tasks where last_error like 'ran too long%'")
val "call private.cron_dispatch()" >/dev/null
after=$(val "select count(distinct jobname) from public.ran")
echo "hanging job: stopped $stopped, named $named, ran before $before, after the next minute $after"
[ "$stopped" = 1 ] && [ "$named" = request-decline-sweep ] && [ "$after" -gt "$before" ] && [ "$after" -ge 30 ] && ! grep -q '^FAIL\|ERROR' <<<"$out" && echo "all good"
