-- Graded, and nobody said yes or no: they stay on the list until somebody does (research 2026-12-28, people forgotten for weeks).
-- The list (Stuck people, "Who is close to a loan" on Home, the Telegram posts) shows them however long they wait
-- (waitsForYesNo in _shared/stuckList.ts), but stuck_people_rows itself let go of them 45 days after the grading.
-- One condition in one place, so the function on live is changed and not written again. Runs twice without harm.
do $do$
declare
  v_def text := pg_get_functiondef('app_private.stuck_people_rows(integer)'::regprocedure);
  v_old constant text := 'and coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since)';
  v_new constant text := 'and (coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since
                              -- 20261228130000: graded and no yes or no yet, whatever its age
                              or (s.status = ''graded'' and s.team_decision is null and u.loan_access_status::text = ''none'')))';
begin
  if position('20261228130000' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'stuck_people_rows is not the version this was written for';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;
