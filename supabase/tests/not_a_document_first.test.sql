-- "Not a financial document" said first → the kind on the card. All made up. Run by not_a_document_first.sh.
create function pg_temp.kinds(p_want text, variadic p text[]) returns setof text language plpgsql as $$ declare r text; begin
  foreach r in array p loop
    if app_private.read_kind(r) is distinct from p_want then raise exception 'FAILED: "%" is %, not %', r, coalesce(app_private.read_kind(r), 'null'), coalesce(p_want, 'null'); end if;
    return next 'ok - ' || coalesce(p_want, 'null') || ': ' || r;
  end loop; end $$;
select pg_temp.kinds('photo', 'Not a financial document: a selfie of a woman', 'Not a financial document; abstract or blurred illustration of a person', 'Not a document - a blurred landscape', 'Not a paper: abstract graphic', 'Not proof of income: not a financial document: a cartoon');
select pg_temp.kinds('id_card', 'Not a financial document: company ID card');
select pg_temp.kinds('home_screen', 'Not a financial document: GCash home screen');
select pg_temp.kinds('receipt', 'Not a pay document: receipt from a shop');
-- Only blurry, not sure, or maybe a paper of theirs: nothing, as before.
select pg_temp.kinds(null, 'Not a financial document', 'Not a financial document.', 'Not a financial document: too blurry to read', 'Not a financial document: possibly a selfie', 'Not a financial document; might be an ID card',
  'Not a financial document: a blurry page of text', 'Not a financial document: a person holding a payslip', 'Not a document we can read: blurred', null);
-- Whatever had a kind keeps it.
do $$ declare r text; begin
  foreach r in array array['Not proof of income: company ID card, blurred', 'Not proof of income: a blurred landscape', 'Not proof of income: possibly a selfie', 'Blurry logo, not a financial document', 'Abstract graphic, not a document', 'Possibly a logo, not a financial document',
    'Selfie-style picture of a person, no document and no text', 'GCash home screen, ₱0 balance', 'A sales receipt from a shop', 'Credit card statement', 'Loan schedule with monthly amortization', 'Messenger chat with an employer', 'Too blurry to read', 'Bank statement, blurred'] loop
    if app_private.read_kind(r) is distinct from app_private.read_kind_before(r) then raise exception 'FAILED: "%" changed', r; end if;
  end loop; end $$;
select 'ok - what had a kind keeps it';
select case when has_function_privilege('authenticated', 'app_private.read_kind(text)', 'execute') then 'FAILED' else 'ok - only the server' end;
