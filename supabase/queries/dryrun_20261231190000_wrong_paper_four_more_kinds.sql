-- DRY RUN of 20261231190000_wrong_paper_four_more_kinds. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement. The last line raises an error on purpose: everything
-- is rolled back (the migration too) and the comparison comes back in the error text. It only reads; read_kind is asked by paper_saw alone, for
-- the words on the card of a wrong paper.
-- "read"      reasons of papers our reader could not use, last 60 days · "changed" of them, how many get another kind
-- "lost"      must be 0: a kind it had before and has no more. "other" must be 0: from one kind to another one.
-- "by_kind"   how many get each new kind. "samples" = up to 8 reasons of each, to LOOK AT: is the word right? Never paste them anywhere.
do $do$
declare
  v_was jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select jsonb_object_agg(r.w, app_private.read_kind(r.w)) into v_was
    from (select distinct i.extracted ->> 'unreadable_reason' as w from public.income_documents i
           where i.created_at > now() - interval '60 days' and i.doc_type = 'other' and coalesce(i.extracted ->> 'unreadable_reason', '') <> '') r;
  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;
  with r as (select e.key as w, e.value #>> '{}' as was, app_private.read_kind(e.key) as now_is from jsonb_each(coalesce(v_was, '{}')) e)
  select jsonb_build_object('read', (select count(*) from r), 'changed', (select count(*) from r where was is distinct from now_is),
    'lost', (select count(*) from r where was is not null and now_is is null), 'other', (select count(*) from r where was is not null and now_is is not null and was <> now_is),
    'by_kind', (select jsonb_object_agg(k.now_is, k.n) from (select now_is, count(*) as n from r where was is null and now_is is not null group by now_is) k),
    'samples', (select jsonb_object_agg(k.now_is, k.s) from (select now_is, (array_agg(left(w, 140)))[1:8] as s from r where was is null and now_is is not null group by now_is) k)) into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
