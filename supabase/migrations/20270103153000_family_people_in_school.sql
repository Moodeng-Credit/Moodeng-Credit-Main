-- "Your family": the card says back how many kids are in school (2027-01-02). "About you" asks the number
-- (users.about_kids_in_school, 20270103120000); the card asks what school costs. Asked once: the card's school question shows
-- that number, and opens on "None" when it was 0.
--
--   family_people_state()   + in_school. Nothing else in it changed; grants stay as they are.
--
-- Back: run family_people_state() from 20270103123000_family_people.sql again (the website then shows the plain hint).
create or replace function public.family_people_state()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', auth.uid() is not null and public.family_people_on(),
    'show', coalesce(public.family_people_on()
                     and (select u.family is null and coalesce(u.market, 'PH') <> 'ID' from public.users u where u.id = auth.uid()), false),
    'kids', (select u.about_kids from public.users u where u.id = auth.uid()),
    'others', (select u.about_others from public.users u where u.id = auth.uid()),
    'in_school', (select u.about_kids_in_school from public.users u where u.id = auth.uid()),
    -- Woman or Man from "About you": only so the card can draw the partner beside them.
    'gender', (select u.about_gender from public.users u where u.id = auth.uid()),
    'helper', (select case coalesce(l.c #>> '{answers,billsby,who}', l.c #>> '{sign_up,billsby,who}') when 'family' then 'parents' when 'partner' then 'partner' end
                 from (select private.loan_checkin_for_team(auth.uid()) c) l),
    'sends', coalesce((select jsonb_typeof(u.pay_answers -> 'remit') = 'number' and (u.pay_answers ->> 'remit')::numeric > 0
                         from public.users u where u.id = auth.uid()), false),
    'saved', (select u.family from public.users u where u.id = auth.uid()));
$$;
