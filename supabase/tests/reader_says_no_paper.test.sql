-- What the reader says of a picture that is no paper → the kind on the card. All made up. Run by reader_says_no_paper.sh.
create function pg_temp.kinds(p_want text, variadic p text[]) returns setof text language plpgsql as $$ declare r text; begin
  foreach r in array p loop
    if app_private.read_kind(r) is distinct from p_want then raise exception 'FAILED: "%" is %, not %', r, coalesce(app_private.read_kind(r), 'null'), coalesce(p_want, 'null'); end if;
    return next 'ok - ' || coalesce(p_want, 'null') || ': ' || r;
  end loop; end $$;
select pg_temp.kinds('photo', 'Not proof of income: blurry avatar or abstract graphic, not a financial document', 'Blurry logo, not a financial document', 'Not proof of income: a blurred landscape', 'Abstract graphic, not a document');
select pg_temp.kinds('id_card', 'Not proof of income: company ID card, blurred');
select pg_temp.kinds('home_screen', 'Not proof of income: GCash home screen, no list');
select pg_temp.kinds(null, 'Not proof of income', 'Not proof of income: too blurry to read', 'Image is too blurry, not a financial document', 'Possibly a logo, not a financial document', 'Not proof of income: a blurry document', 'Not proof of income: a page of text', null);
-- Whatever had a kind keeps it.
do $$ declare r text; begin
  foreach r in array array['Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'GCash home screen, ₱0 balance', 'A sales receipt from a shop', 'Credit card statement', 'Loan schedule with monthly amortization', 'Messenger chat with an employer', 'Blank white picture, nothing on it', 'Too blurry to read', 'Person''s bank statement, blurred'] loop
    if app_private.read_kind(r) is distinct from app_private.read_kind_before(r) then raise exception 'FAILED: "%" changed', r; end if;
  end loop; end $$;
select 'ok - what had a kind keeps it';
select case when has_function_privilege('authenticated', 'app_private.read_kind(text)', 'execute') then 'FAILED' else 'ok - only the server' end;
