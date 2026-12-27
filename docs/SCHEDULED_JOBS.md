# Scheduled jobs

The database allows 60 connections, and the website and file storage hold about 50 of them. A pg_cron job opens its own connection, so
many jobs in one minute means some fail with "connection failed" and don't run.

- **More than once a day:** the job runs inside `private.cron_dispatch()`, one after another on one connection, every minute.
  Its row in `cron.job` stays and says `active = false`. **That does not mean it is off.** The dispatcher runs the command in that row.
- **auto-repay** moves money and is its own pg_cron job, every 2 minutes. Don't move it into the dispatcher.
- **Once a day or a week:** its own pg_cron job, in a minute nobody else uses.
- `cron-dispatch-guard` stops a dispatcher run that hangs for 4 minutes. The job that hung waits for its next turn.

## How is a job doing?

```sql
select jobname, folded_at is not null as in_dispatcher, last_ok_at, last_ms, runs, errors, last_error, last_error_at
from private.cron_tasks order by last_error_at desc nulls last;
```

Jobs in the dispatcher are not in `cron.job_run_details`; only `cron-dispatch` itself is.

## Add a job

`cron.schedule(...)` as always, with its own `timeout_milliseconds` in `net.http_post`. If it runs more than once a day, also add a row to
`private.cron_tasks` (`every_min`, `offset_min` and `utc_hours` must mean the same as the schedule) and call `select private.cron_fold('<jobname>');`.
It must be quick: every other job waits for it. Send the work to an edge function and return.

## Change or stop a job

- New command: `cron.schedule` with the same name and time. It stays in the dispatcher.
- New time: `cron.schedule` or `cron.alter_job`. The dispatcher hands the job back to pg_cron. To move it in again, correct its row in
  `private.cron_tasks` and fold it again.
- Stop it: `cron.unschedule('<jobname>')`. Setting `active := false` does **not** stop a job that is in the dispatcher.
- Out of the dispatcher: `select private.cron_unfold('<jobname>');`
