-- A new income_documents row kept its first 6 files and dropped the rest without a word: 17 bank screenshots sent on
-- Messenger (2026-12-23), and the website link, which takes 10. Now 30, the most Messenger sends in one message.
-- Only the number changes. The app's own forms keep their limits (submit_income_document 6, submit_send_link 10), and
-- only those and the bot can add a row.
create or replace function app_private.fg_income_documents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r jsonb := to_jsonb(new);
begin
  if not (r ? 'files') then
    return new;
  end if;
  -- (set through jsonb_populate_record so the function compiles whatever columns the table has)
  new := jsonb_populate_record(new, jsonb_build_object('files', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'path', left(f ->> 'path', 300),
             'name', left(f ->> 'name', 200),
             'mime', left(f ->> 'mime', 100),
             'size', case when jsonb_typeof(f -> 'size') = 'number' then f -> 'size' end)) order by i)
    from jsonb_array_elements(case when jsonb_typeof(r -> 'files') = 'array' then r -> 'files' else '[]'::jsonb end) with ordinality t(f, i)
    where i <= 30 and jsonb_typeof(f) = 'object'), '[]'::jsonb)));
  return new;
end;
$function$;
