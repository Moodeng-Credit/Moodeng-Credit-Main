-- "Most of the money leaves with no name on it, and the account it goes to is not here" is an open issue (George, 2026-12-28).
-- The papers check (moreAsks.ts, spending_account_not_sent) already stops the automatic yes on that send. "All clean"
-- (clean_for_loan) and the last check read open_issues, which did not know it, so a typed answer could have made it clean.
-- Only on a send nobody decided: a yes from the team settles it, and the flag goes when the other account comes in.
-- ROLLBACK: open_issues without the block "Where the money goes".
-- In place, on what is live.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.open_issues(uuid,boolean)'::regprocedure);
  v_old text := $a$  out := out || app_private.unanswered_questions(p_user);$a$;
  v_new text := $a$  -- Where the money goes
  select f->>'detail' into v_text
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
   where d.user_id = p_user and d.created_at >= v_since and d.decision is null and f->>'code' = 'spending_account_not_sent'
   order by d.created_at desc limit 1;
  if v_text is not null then
    out := out || jsonb_build_object('key', 'spending_account', 'text', left(v_text, 240));
  end if;
$a$;
begin
  if position('spending_account_not_sent' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'open_issues changed: the last line is not there once';
  end if;
  execute replace(v_def, v_old, v_new || v_old);
end;
$patch$;
