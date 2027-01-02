-- While nobody can read a paper on the spot (gemini_via = off), a paper that was uploaded counts as proof, but it stayed in
-- the folder: the sign-up arrived with no papers, so the score said "no proof". Now a sign-up that is sent without any paper
-- takes the ones in its folder with it: each different picture once (the same one is often sent again and again), 12 at most.
create or replace function app_private.unread_signup_papers(p_token text) returns jsonb
language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'path', x.name, 'name', 'statement', 'mime', x.mime, 'size', x.size,
           'kind', case when x.name like p_token || '/intake-gcash-%' then 'gcash' end)) order by x.created_at), '[]'::jsonb)
    from (
      select d.* from (
        select distinct on (coalesce(o.metadata->>'eTag', o.name)) o.name, o.created_at, o.metadata->>'mimetype' as mime, coalesce((o.metadata->>'size')::bigint, 0) as size
          from storage.objects o
         where o.bucket_id = 'pre-screenings' and p_token ~ '^[0-9a-f]{32}$'
           and (o.name like p_token || '/intake-gcash-%' or o.name like p_token || '/intake-proof-%')
         order by coalesce(o.metadata->>'eTag', o.name), o.created_at desc) d
       order by d.created_at desc limit 12) x;
$function$;
revoke all on function app_private.unread_signup_papers(text) from public, anon, authenticated;

create or replace function app_private.pre_screenings_unread_papers() returns trigger
language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
begin
  if new.status = 'sent' and old.status = 'open' and coalesce(new.intake_flow, false)
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(new.income_files) = 'array' then new.income_files else '[]'::jsonb end) f
                      where f->>'kind' is distinct from 'bill')
     and exists (select 1 from public.telegram_bot_settings t where t.key = 'gemini_via' and lower(btrim(t.value)) = 'off') then
    v := app_private.unread_signup_papers(new.token);
    if jsonb_array_length(v) > 0 then
      new.income_files := (case when jsonb_typeof(new.income_files) = 'array' then new.income_files else '[]'::jsonb end) || v;
    end if;
  end if;
  return new;
exception when others then
  -- Never in the way of a send.
  raise warning 'unread papers of a sign-up: %', sqlerrm;
  return new;
end;
$function$;

-- After pre_screenings_proof_gate (triggers run by name).
drop trigger if exists pre_screenings_unread_papers on public.pre_screenings;
create trigger pre_screenings_unread_papers before update of status on public.pre_screenings
  for each row execute function app_private.pre_screenings_unread_papers();
