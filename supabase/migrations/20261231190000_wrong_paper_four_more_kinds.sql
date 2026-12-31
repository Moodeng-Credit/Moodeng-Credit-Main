-- What a wrong paper is, four more kinds (2026-12-31): paper_saw "kind" = id_card, credit_card, loan_schedule, chat. Found with made-up papers.
--
-- The reader starts its reason with what the paper is ("GCash home screen, …": incomeDocs.ts SYSTEM), and read_kind sorts those first words by set
-- words. That is how "receipt" and "home_screen" get theirs, and the new four do the same: no new question to the reader.
-- The new kinds, and a home screen named first, go by how the reason STARTS, so an "and" later in it ("home screen showing only the balance and
-- quick actions") does not hide them. The old rule for the rest is not changed: a reason that names two things is null.
-- A receipt in the reader's own standard words ("a receipt or bill for something they paid or bought") is one when it says receipt again after them.
-- loan_schedule: a loan paper or app, and the reason speaks of a schedule or instalments. A loan app's other screens stay null.
--
-- Only the word on the card changes: the row was wrong_paper before and still is. Nothing is sent. Safe to run again.
-- ROLLBACK: read_kind from 20261230140000.
create or replace function app_private.read_kind(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
              when s.head ~ '^((an?|the|one|company|employee|employer|staff|work|office|school|student|government|national|valid|philippine) ){0,5}(id|identification) (card|badge)\M(?! (?:or|and)\M)'
                or s.head ~ '^((an?|the) )?(company|employee|staff|work|office|school|student|national|government) id\M(?! (?:or|and)\M)' then 'id_card'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,4}credit card (statement|bill|billing|account)\M(?! (?:or|and)\M)' then 'credit_card'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,3}(loan|lending)\M' and s.whole ~ '\m(schedule|amortization|instal?lments?)\M' then 'loan_schedule'
              when s.head ~ '^((an?|the|one|messenger|facebook|viber|whatsapp|telegram|text|sms) ){0,3}(chat|conversation)\M(?! (?:or|and)\M)' or s.head ~ '^((an?|the) )?screen ?shot of an? ([\w]+ ){0,2}(chat|conversation)\M(?! (?:or|and)\M)' then 'chat'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,3}home ?screen\M(?! (?:or|and)\M)' and s.head !~ '\m(moodeng|loan|lending|phone|game|receipt)\M' then 'home_screen'
              when s.whole ~ '^an? receipt or bill for something they paid or bought\M' and s.rest ~ '\mreceipt\M' and s.rest !~ '\m(bill|receipts|remittance|payslip)\M' then 'receipt'
              when s.head ~ '\m(not|no|or|and|several|multiple|two|three)\M' then null
              when s.head ~ '\mhome ?screen\M' and s.head !~ '\m(moodeng|loan|lending|phone|game|receipt)\M' then 'home_screen'
              when s.head ~ '\mreceipt\M' and s.head !~ '\m(receipts|remittance|payslip|statement|history|list|screen ?shots)\M' then 'receipt' end
    from (select btrim(split_part(regexp_replace(w.whole, '[,;:.(\n—–]', '|', 'g'), '|', 1)) as head, w.whole, regexp_replace(w.whole, '^[^,;:.(\n—–]*', '') as rest
            from (select btrim(lower(coalesce(p_reason, ''))) as whole) w) s;
$$;
revoke all on function app_private.read_kind(text) from public, anon, authenticated;
