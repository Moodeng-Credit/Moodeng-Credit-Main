-- What the photos of a history say about its newest end, for the fix card (2026-12-31). RECORD ONLY: nothing about what counts changes.
--
-- The photo reader now writes down if the top of the list is in the photos (extracted.list_top: shown | not_shown) and the date the
-- screen prints for it (extracted.as_of), supabase/functions/_shared/listTop.ts. paper_saw hands both on for a history that is too short or
-- too old: saw.top, saw.as_of. No card uses them yet. A read without them gives the same row as before; so does one with two accounts.
--
-- Nothing is sent. Safe to run again. ROLLBACK: take the piece marked 20261231140000 out of paper_saw.
do $piece$
declare
  v_def text := pg_get_functiondef('app_private.paper_saw(uuid,text,text,uuid,timestamptz)'::regprocedure);
  v_old text := $o$    -- photos or pdf, from whatever door
$o$;
  v_new text := $n$    -- 20261231140000: is the newest end of the list in the photos, and the date the screen prints for it
    if v_history and jsonb_typeof(e -> 'accounts') is distinct from 'array' then
      out := out || jsonb_strip_nulls(jsonb_build_object('top', case when e ->> 'list_top' in ('shown', 'not_shown') then e ->> 'list_top' end,
                                                         'as_of', app_private.evidence_try_date(e ->> 'as_of')));
    end if;
    -- photos or pdf, from whatever door
$n$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'paper_saw does not have the expected text once'; end if;
  execute replace(v_def, v_old, v_new);
end $piece$;
