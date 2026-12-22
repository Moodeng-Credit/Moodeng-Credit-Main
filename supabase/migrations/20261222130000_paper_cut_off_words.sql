-- A CUT-OFF HISTORY GETS ITS OWN ASK (2026-12-21, with the cut-off refusal in incomeDocs.ts moneyCutOff).
--
-- A history whose amount / balance columns are cut off is refused with resend_reason 'cut_off' (before: 'unreadable').
-- The loan form's row for it then said "We can't read this. Send a clearer one.", but the photo is clear: the amounts
-- are missing. paper_states now gives the code 'cut_off', and the form says "The amounts are cut off. Send the whole
-- page, with the amount and balance." (papersStep.paperFixLine).
--
-- One line added to the live paper_states, by text patch like 20261218120000_paper_checks.sql (the live body is that
-- migration's patched one, not the last full copy in 20261217220000). Safe to run twice. An old app that does not know
-- the code shows its default line ("We can't read this"), as before.

create or replace function pg_temp.patch(p_fn text, p_old text, p_new text, p_times int default 1)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn::regprocedure);
  n int := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if strpos(v_def, p_new) > 0 then return; end if;   -- run twice
  if n <> p_times then raise exception '% has the text % times, not %: %', p_fn, n, p_times, p_old; end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

do $do$
begin
  perform pg_temp.patch('app_private.paper_states(uuid, text)',
    $a$                      when 'not_financial' then 'wrong_paper'
$a$,
    $b$                      when 'not_financial' then 'wrong_paper'
                      when 'cut_off' then 'cut_off'
$b$);
end;
$do$;
