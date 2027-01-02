-- An unfinished interview was picked up again for 20 hours only. Later the app opened a new empty one, while our reminders
-- say "your answers are saved". Now: answers saved in the last 30 days come back, as long as the files are still here.
-- Nothing saved = as before, a new one after 20 hours.
-- Patched on top of whatever is live, and it stops when the line is not there exactly once.
do $do$
declare
  src text := pg_get_functiondef('public.pre_screening_start_base(text,text,text,text[])'::regprocedure);
  old_line constant text := $q$     where user_id = uid and status = 'open' and created_at > now() - interval '20 hours'
     order by created_at desc limit 1;$q$;
  new_line constant text := $q$     where user_id = uid and status = 'open'
       and (created_at > now() - interval '20 hours'
            or (draft_answers <> '{}'::jsonb and files_removed_at is null and created_at > now() - interval '30 days'))
     order by (draft_answers <> '{}'::jsonb) desc, created_at desc limit 1;$q$;
begin
  if position(new_line in src) > 0 then return; end if;
  if (length(src) - length(replace(src, old_line, ''))) <> length(old_line) then
    raise exception 'pre_screening_start_base changed: look again';
  end if;
  execute replace(src, old_line, new_line);

  src := pg_get_functiondef('public.my_next_step'::regproc);
  if (length(src) - length(replace(src, $q$p.status = 'open' and p.created_at > now() - interval '20 hours') then 'finish_interview'$q$, '')))
     <> length($q$p.status = 'open' and p.created_at > now() - interval '20 hours') then 'finish_interview'$q$) then
    raise exception 'my_next_step changed: look again';
  end if;
  execute replace(src, $q$p.status = 'open' and p.created_at > now() - interval '20 hours') then 'finish_interview'$q$,
    $q$p.status = 'open' and (p.created_at > now() - interval '20 hours'
                           or (p.draft_answers <> '{}'::jsonb and p.files_removed_at is null and p.created_at > now() - interval '30 days'))) then 'finish_interview'$q$);
end
$do$;
