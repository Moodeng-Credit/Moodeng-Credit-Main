-- An invoice sent for the payslip row waits for the team, it is never "wrong paper" (George, 2026-12-26: "can we make it
-- more flexible"). Someone with no payslip sends the service invoices they write; the reader saves those as `other` +
-- needs_review (incomeDocs.ts invoicePatch), like a seller's own sales record. Nothing approves one by itself, and once a
-- person approves it the row is done. Both pieces are changed in place, on what is live.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.paper_states(uuid,text)'::regprocedure);
  v_old text := $a$elsif x->>'label' = 'Proof of what you earn' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record$a$;
  v_new text := $a$elsif x->>'id' = 'papers_payslips' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record, or an invoice they wrote$a$;
begin
  if position('or an invoice they wrote' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'paper_states changed: the piece is not there once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure);
  v_old text := $a$and d.created_at >= v_since and app_private.is_earnings_paper(d.doc_type)
                   and d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%')$a$;
  v_new text := $a$and d.created_at >= v_since
                   -- `other` = an invoice they wrote: only ever a person's yes
                   and (app_private.is_earnings_paper(d.doc_type) or d.doc_type = 'other')
                   and d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%')$a$;
begin
  if position('an invoice they wrote' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'papers_check changed: the piece is not there once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
