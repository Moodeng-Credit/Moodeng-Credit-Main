-- What the second set of made-up test papers found, for the paper rows (2026-12-31). What counts as enough is not changed.
--
-- 1) PAYSLIPS OF TWO EMPLOYERS. Half a month from one employer and the other half from another are not a month of pay (payslipMonth.ts), and
--    nothing told her why. paper_saw, half_month: "employers": 2 and "employer_slips": [{"from", "to", "n"}], one for each employer, the
--    newest first, over every payslip we hold (also from earlier sends). Never a name. payslip_ask: "want" goes by the payslips of the
--    employer of the newest one only, so the half of the other employer is never "have", and never in the way.
-- 2) WHY A PAPER COULD NOT BE READ. paper_saw, unreadable: "why": "covered" = the net pay on a payslip is covered, cut off, folded or in glare
--    (extracted.net_pay_hidden), "low_res" = the picture is too small (extracted.low_res, or the reader's own words).
--
-- Nothing is sent. Safe to run again. ROLLBACK: payslips_held from 20261230230000 (drop it first: it returns more now), the pieces of
-- payslip_ask and paper_saw back, drop employer_key and same_employer.

-- The employer as payslipMonth.ts compares it: small letters, without "Inc" and the like. Two are the same when one is in the other, or not printed.
create or replace function app_private.employer_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '\m(inc|corp|corporation|co|company|ltd|opc)\M', '', 'g'), '[^a-z0-9]', '', 'g') $$;

create or replace function app_private.same_employer(p_a text, p_b text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_a, '') = '' or coalesce(p_b, '') = '' or strpos(p_a, p_b) > 0 or strpos(p_b, p_a) > 0 $$;

do $held$
declare
  r record;
  v_def text := pg_get_functiondef('app_private.payslips_held(uuid)'::regprocedure);
begin
  if position('employer' in v_def) > 0 then return; end if;
  for r in
    select * from (values
      ('frequency text, sent timestamp with time zone)', 'frequency text, sent timestamp with time zone, employer text)'),
      ($o$sl ->> 'frequency', d.at$o$, $n$sl ->> 'frequency', d.at,
         app_private.employer_key(coalesce(sl ->> 'employer', sl -> 'payslip' ->> 'employer'))$n$)
    ) t(old, new)
  loop
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'payslips_held does not have the expected text once: %', r.old; end if;
    v_def := replace(v_def, r.old, r.new);
  end loop;
  drop function app_private.payslips_held(uuid);
  execute v_def;
end $held$;
revoke all on function app_private.employer_key(text), app_private.same_employer(text, text), app_private.payslips_held(uuid) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.payslip_ask(uuid,boolean,date)', $o$s where s.day_from = x.a and s.day_to = x.z)$o$,
       $n$s where s.day_from = x.a and s.day_to = x.z and app_private.same_employer(s.employer, n.employer))$n$),
      ('app_private.payslip_ask(uuid,boolean,date)', $o$is distinct from (x.a, x.z))$o$,
       $n$is distinct from (x.a, x.z) and app_private.same_employer(s.employer, n.employer))$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$when d.resend_reason in ('scanned_pdf', 'unsupported_file') then 'file'
                                                                  else app_private.read_why(e ->> 'unreadable_reason') end$o$,
       $n$when d.resend_reason in ('scanned_pdf', 'unsupported_file') then 'file'
                                                                  -- 20261231160000
                                                                  when e -> 'net_pay_hidden' = 'true'::jsonb then 'covered'
                                                                  when e -> 'low_res' = 'true'::jsonb then 'low_res'
                                                                  else coalesce(app_private.read_why(e ->> 'unreadable_reason'),
                                                                                case when e ->> 'unreadable_reason' ~* '\m(low[- ]res(olution)?|pixelated|thumbnail)\M'
                                                                                      and e ->> 'unreadable_reason' !~* '\m(not|no|isn.t|blur|blurry|blurred|dark|glare)\M' then 'low_res' end) end$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$  return nullif(out, '{}'::jsonb);
exception when others then$o$, $n$  -- 20261231160000: payslips of more than one employer, of the last month and a half before the newest one
  if p_code = 'half_month' and v_pay then
    declare
      v_each jsonb;
    begin
      with s as (select distinct h.day_from, h.day_to, h.employer from app_private.payslips_held(p_user) h
                  where h.employer <> '' and h.day_from < h.day_to and h.day_to <= v_sent + 40),
      near as (select s.* from s where s.day_to > (select max(x.day_to) from s x) - 45),
      -- "abc" and "abc trading" are one employer: they go by the shortest name
      named as (select n.day_from, n.day_to, (select m.employer from near m where app_private.same_employer(m.employer, n.employer) order by length(m.employer), m.employer limit 1) as who from near n),
      each as (select min(a.day_from) as f, max(a.day_to) as t, count(*) as n from named a group by a.who)
      select case when count(*) between 2 and 5 then jsonb_agg(jsonb_build_object('from', e2.f, 'to', e2.t, 'n', e2.n) order by e2.t desc, e2.f desc) end into v_each from each e2;
      if v_each is not null then out := out || jsonb_build_object('employers', jsonb_array_length(v_each), 'employer_slips', v_each); end if;
    end;
  end if;
  return nullif(out, '{}'::jsonb);
exception when others then$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once: %', r.fn, left(r.old, 60); end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
