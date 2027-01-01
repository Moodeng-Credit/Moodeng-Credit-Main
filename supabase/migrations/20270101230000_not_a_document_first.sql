-- The other word order of "it is no paper" (2027-01-01): "Not a financial document: a selfie of a woman", "Not a financial document; abstract or
-- blurred illustration of a person". app_private.read_kind (20270101120000) took only "Not proof of income" off the front, so these had no kind and the
-- card had no picture of its own. Now both are taken off, also one after the other. Not when the reader is not sure: then nothing changes.
-- What comes after is looked at with the same rules as before: only blurry, or maybe a paper of theirs = still nothing.
-- Only the card's picture and words change; it decides nothing.
-- DRY RUN: supabase/queries/dryrun_20270101230000.sql. TEST: supabase/tests/not_a_document_first.sh.
-- ROLLBACK: read_kind from 20261231200000, then 20270101120000.
do $piece$
declare
  d text := pg_get_functiondef('app_private.read_kind(text)'::regprocedure);
  a constant text := $a$(select regexp_replace(btrim(lower(coalesce(p_reason, ''))), '^not (a )?(valid )?proof of income\s*[:,.–—-]+\s*', '') as whole)$a$;
  b constant text := $b$(-- 20270101230000: "not a financial document: ..." too, when the reader is sure.
                  select regexp_replace(btrim(lower(coalesce(p_reason, ''))),
                         case when lower(p_reason) ~ '\m(maybe|perhaps|possibly|probably|may be|might|could be|seems?|looks like)\M'
                              then '^not (a )?(valid )?proof of income\s*[:,.–—-]+\s*'
                              else '^(not ((a )?(valid )?proof of income|an? (financial |money |pay )?(document|paper))\s*[:;,.–—-]+\s*)+' end, '') as whole)$b$;
begin
  if position('20270101230000' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then
    raise exception 'read_kind is not the text this change was written for';
  end if;
  execute replace(d, a, b);
end $piece$;
revoke all on function app_private.read_kind(text) from public, anon, authenticated;
