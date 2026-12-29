-- A question about a paper that was already settled in the Messenger chat is not asked again (George, 2026-12-28): somebody
-- was told "your papers aren't complete yet" about things they had answered in the chat, and about things we had called clear.
-- _shared/settledInChat.ts reads the chat right before that message goes out. What it finds goes to one of two places:
--   answered  they answered it in the chat, in their own words: saved as their answer (save_income_doc_answer), as before
--   cleared   WE told them it is fine or not needed: kept here. The app and Messenger stop asking. It is not an answer: the
--             team still sees the question as open, and nothing is approved by it.
alter table public.income_documents add column if not exists questions_settled jsonb not null default '[]'::jsonb;
comment on column public.income_documents.questions_settled is
  'Questions we told them in the chat are fine or not needed: [{id, en, words, said_at, at}]. Not asked again; not an answer.';

create or replace function public.paper_question_settled(p_doc uuid, p_user uuid, p_qid text, p_words text, p_said_at timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d public.income_documents;
  v_en text;
begin
  select * into d from public.income_documents where id = p_doc and user_id = p_user for update;
  if not found or jsonb_typeof(d.questions) is distinct from 'array' or btrim(coalesce(p_words, '')) = '' then return false; end if;
  select q ->> 'en' into v_en from jsonb_array_elements(d.questions) q where q ->> 'id' = p_qid limit 1;
  if not found then return false; end if;
  -- With the question's own words: another question that gets the same id later is asked.
  if not exists (select 1 from jsonb_array_elements(d.questions_settled) s where s ->> 'id' = p_qid and s ->> 'en' is not distinct from v_en) then
    update public.income_documents
    set questions_settled = d.questions_settled || jsonb_build_array(jsonb_build_object(
          'id', p_qid, 'en', v_en, 'words', left(btrim(p_words), 300), 'said_at', p_said_at, 'at', now()))
    where id = p_doc;
  end if;
  return true;
end;
$$;
revoke all on function public.paper_question_settled(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.paper_question_settled(uuid, uuid, text, text, timestamptz) to service_role;

-- Two lines of the live functions change; it stops here if a line is not there exactly once.
do $patch$
declare
  x record;
  v_def text;
begin
  for x in select * from (values
    ('app_private.my_income_doc_questions()'::regprocedure,
     'where not exists (select 1 from jsonb_array_elements(coalesce(n.answers, ''[]''::jsonb)) a where a->>''id'' = q->>''id'')',
     'where not exists (select 1 from jsonb_array_elements(coalesce(n.answers, ''[]''::jsonb)) a where a->>''id'' = q->>''id'')
              -- we told them in the chat that it is fine (paper_question_settled)
              and not exists (select 1 from jsonb_array_elements(n.questions_settled) s where s->>''id'' = q->>''id'' and s->>''en'' is not distinct from q->>''en'')'),
    ('public.paper_questions_to_tell(boolean)'::regprocedure,
     '''question'', v_open->0->>''q'', ''count''',
     '''open'', v_open, ''question'', v_open->0->>''q'', ''count''')
  ) t(fn, old, new) loop
    v_def := pg_get_functiondef(x.fn);
    continue when position(x.new in v_def) > 0;
    if (length(v_def) - length(replace(v_def, x.old, ''))) / length(x.old) <> 1 then
      raise exception '% is not the version this was written for', x.fn;
    end if;
    execute replace(v_def, x.old, x.new);
  end loop;
end;
$patch$;
