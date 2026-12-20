-- Scheduled jobs: wait 60 s for the edge function, not pg_net's default 5 s.
--
-- 25 pg_cron jobs call an edge function with net.http_post and no timeout_milliseconds, so the database stopped
-- waiting after 5 s. A function that starts cold can take longer than that to accept the request (seen 2026-12-20:
-- unsent-loan-requests-15min at 11:41 UTC got no answer, the function booted at 11:41:05; 2-3 such timeouts an hour
-- across all jobs before that), and then the run is lost. This adds timeout_milliseconds := 60000 to each of those
-- commands and changes nothing else: same schedule, same active flag (a job the dispatcher runs stays paused and the
-- dispatcher runs the row's current command), same url, headers and body.
--
-- Only commands of the one known shape are touched: exactly one net.http_post, first argument named (url :=), no
-- wait of their own, no net.http_get. Each new command is parsed (prepare, nothing runs) before it is saved; any
-- surprise stops the whole file. Jobs that already have a wait keep it. Safe to run again: nothing is left to match.
do $$
declare
  r record;
  v_new text;
  v_n int := 0;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  for r in
    select jobid, jobname, command
      from cron.job
     where command ~ 'net\.http_post\(\s*url\s*:='
       and command !~ 'timeout_milliseconds'
       and (length(command) - length(replace(command, 'net.http_post', ''))) / length('net.http_post') = 1
       and command !~ 'net\.http_get'
     order by jobname
  loop
    v_new := regexp_replace(r.command, 'net\.http_post\(', 'net.http_post(timeout_milliseconds := 60000, ');
    if replace(v_new, 'timeout_milliseconds := 60000, ', '') <> r.command then
      raise exception 'cron wait: unexpected rewrite for %', r.jobname;
    end if;
    execute 'prepare _cron_wait_chk as ' || v_new;
    deallocate _cron_wait_chk;
    perform cron.alter_job(r.jobid, command := v_new);
    v_n := v_n + 1;
  end loop;
  raise notice 'cron wait: % jobs now wait 60 s', v_n;
end $$;
