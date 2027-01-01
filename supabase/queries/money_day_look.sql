-- The money of the last 7 days as the post of 21:06 would say it, one row a day (20270102140000 must be applied). Read only. No names.
-- A day runs from 21:00 to 21:00 in Bangkok. in = repaid + lenders funded + vault lent us. out = to borrowers + partners + vault + lenders.
-- cashed_out is in no sum. later_parts = second parts of a loan that no row has an amount for. odd = lines under "Look at".
-- "post" = false: nothing moved that day, so there would be no post.
select to_char((f->>'till')::timestamptz at time zone 'Asia/Bangkok', 'Dy DD Mon') as day,
       (f#>>'{repaid,sum}')::numeric + (f#>>'{funded,sum}')::numeric + (f#>>'{vault_in,sum}')::numeric as money_in,
       (f#>>'{funded,sum}')::numeric + (f#>>'{partners,sum}')::numeric + (f#>>'{vault_out,sum}')::numeric + (f#>>'{lenders,sum}')::numeric as money_out,
       (f#>>'{repaid,n}') || ' · $' || (f#>>'{repaid,sum}') as repaid, (f#>>'{auto,n}') || ' · $' || (f#>>'{auto,sum}') as of_it_auto_pay, f#>>'{repaid,parts}' as of_it_parts, f->>'parts_open' as later_parts,
       (f#>>'{funded,n}') || ' · $' || (f#>>'{funded,sum}') as funded, (f#>>'{cashed_out,n}') || ' · $' || (f#>>'{cashed_out,sum}') as cashed_out,
       (f#>>'{partners,n}') || ' · $' || (f#>>'{partners,sum}') as partners, (f#>>'{vault_out,n}') || ' · $' || (f#>>'{vault_out,sum}') as vault, (f#>>'{lenders,n}') || ' · $' || (f#>>'{lenders,sum}') as lenders,
       jsonb_array_length(f->'odd') as odd,
       (select sum((f->k->>'n')::int) from unnest(array['repaid', 'funded', 'cashed_out', 'partners', 'vault_out', 'vault_in', 'lenders']) k) + (f->>'parts_open')::int > 0
         or exists (select 1 from jsonb_array_elements(f->'odd') o where (o->>'today')::boolean) as post
  from (select public.money_day_facts(now() - n * interval '1 day') as f from generate_series(0, 6) n) d
 order by (f->>'till')::timestamptz;
