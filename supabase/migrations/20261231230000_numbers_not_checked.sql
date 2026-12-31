-- One more look that can end without an answer (2026-12-31): numbers on a picture that look changed (supabase/functions/_shared/changedNumbers.ts,
-- switch changed_numbers, off without a row). Its mark on a proof of income is "numbers_not_checked". app_private.papers_not_looked reads it next to
-- the other three, so nobody is "all clean" while it is there. Nothing else changes, and nothing at all while the switch is off.
--
-- Nothing is sent. Safe to run again. Before the switch goes on. ROLLBACK: take the code out again.
-- Dry run: not needed for people of today, no paper has the mark: select count(*) from public.income_documents
--   where flags @> '[{"code": "numbers_not_checked"}]';  MUST BE 0 before it. Tests: supabase/tests/links_nobody_looked.sh.
do $piece$
declare
  d text := pg_get_functiondef('app_private.papers_not_looked(uuid,uuid)'::regprocedure);
  c_old constant text := $o$'other_accounts_not_checked')$o$;
  c_new constant text := $n$'other_accounts_not_checked', 'numbers_not_checked')$n$;
begin
  if position(c_new in d) > 0 then return; end if;
  if (length(d) - length(replace(d, c_old, ''))) <> length(c_old) then raise exception 'papers_not_looked does not have the expected text once'; end if;
  execute replace(d, c_old, c_new);
end $piece$;
