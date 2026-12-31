-- The reader says itself that a picture is no paper: "Not proof of income: blurry avatar or abstract graphic, not a financial document" (2027-01-01).
-- app_private.read_kind (20261231200000) read "Not proof of income" as the thing on the picture and gave nothing, so the card had no kind for it.
-- Now those first words are taken off before anything is looked at, and a picture the reader calls no paper, and names, is a "photo" when nothing else
-- fits. Not when it is only blurry, when the reader is not sure, or when it may be a paper of theirs: the same words as saidNoPaper in
-- supabase/functions/_shared/unreadPhotos.ts. Only the card's picture and words change; it decides nothing.
-- DRY RUN: supabase/queries/dryrun_20270101120000.sql. TEST: supabase/tests/reader_says_no_paper.sh.
-- ROLLBACK: read_kind from 20261231200000.
do $piece$
declare
  d text := pg_get_functiondef('app_private.read_kind(text)'::regprocedure);
  a1 constant text := $a$(select btrim(lower(coalesce(p_reason, ''))) as whole)$a$;
  b1 constant text := $b$(select regexp_replace(btrim(lower(coalesce(p_reason, ''))), '^not (a )?(valid )?proof of income\s*[:,.–—-]+\s*', '') as whole)$b$;
  a2 constant text := $a$              when s.head ~ '\m(not|no|or|and|several|multiple|two|three)\M' then null$a$;
  b2 constant text := $b$              -- 20270101120000: the reader says it is no paper, and what it is.
              when lower(p_reason) ~ '^\s*not (a )?(valid )?proof of income\M|\mnot an? (financial |money |pay )?(document|paper)\M'
                   and lower(p_reason) !~ '\m(maybe|perhaps|possibly|probably|may be|might|could be|seems?|looks like)\M'
                   and s.said !~ '\m(pay ?slips?|statements?|histor(y|ies)|receipts?|bills?|invoices?|cards?|ids?|certificates?|documents?|papers?|permits?|contracts?|letters?|forms?|notebooks?|lists?|tables?|records?|registration|slips?|licen[cs]e|passport|cheques?|checks?|money|cash|screens?|screen ?shots?|apps?|chats?|gcash|maya|wallets?|banks?|numbers?|figures|amounts?|text|(hand)?writing|pages?|websites?|games?|maps?|calendars?|emails?|messages?)\M'
                   and regexp_replace(s.said, '\m(too|very|so|blurr\w*|dark|small|faint|bright|low|quality|resolution|unreadable|illegible|unclear|clear\w*|pixelat\w*|out|of|focus|glare|image|photo|picture|file|the|an?|is|are|was|to|be|read|see|seen|and|or|with|in|on|it|this|can|not|cannot|completely|mostly|extremely|heavily|contents?|anything|nothing|details?)\M', '', 'g') ~ '[a-z]{2}' then 'photo'
$b$;
begin
  if position('20270101120000' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1 or (length(d) - length(replace(d, a2, ''))) / length(a2) <> 1 then
    raise exception 'read_kind is not the text this change was written for';
  end if;
  execute replace(replace(d, a1, b1), a2, b2 || a2);
end $piece$;
revoke all on function app_private.read_kind(text) from public, anon, authenticated;
