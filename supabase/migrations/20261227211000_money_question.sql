-- "DOES MONEY FOR OTHER PEOPLE PASS THROUGH YOUR GCASH OR BANK?" (George, 2026-12-27)
--
-- In prescreen_config.v2_questions the question with the id gaming asks about other people's money instead of naming betting:
-- "if we keep telling them upfront users will find ways to hiding it". The sign-up page shows it as taps (MoneyPicker.tsx); a
-- page from before shows a box to type in, so its hint says how to answer there too.
--
-- A yes is never a no by itself. It counts as work for a betting site only when the name they give is one, or when betting was
-- found in what they sent (_shared/freetimeGambling.ts agentSaidIn).
--
-- People already mid-way keep the question their sign-up started with, and its taps. Answers to all older ones are still read.
--
-- DEPLOY ORDER: the site and the functions first (they read both), then this file.
-- ROLLBACK: run the question of 20261226070000 again for the item with the id gaming. The page and the functions know both.
-- Idempotent.

update public.telegram_bot_settings s
set value = jsonb_set(
      s.value::jsonb,
      '{v2_questions}',
      (
        select jsonb_agg(
                 case when q.item ->> 'id' = 'gaming' then
                   jsonb_build_object(
                     'id', 'gaming',
                     'kind', 'text',
                     'min', 1,
                     'text', 'Does money for other people pass through your GCash or bank?',
                     'hint', 'If yes, for what, and about how much a month? If no, just type "No".',
                     'good', '"No" or "only my own money" is a full, good answer (score 8-10). Somebody who says yes and tells us what for, for which app, site or business, and about how much they earn gave an honest, full answer too (score 8-10): the team decides about that separately, never lower the score for it, whatever the work is. Weak (score 0-2): they will not say, or the answer has nothing to do with the question.'
                   )
                 else q.item end
                 order by q.n)
        from jsonb_array_elements(s.value::jsonb -> 'v2_questions') with ordinality as q(item, n)
      )
    )::text
where s.key = 'prescreen_config'
  and jsonb_typeof(s.value::jsonb -> 'v2_questions') = 'array'
  and s.value::jsonb -> 'v2_questions' @> '[{"id": "gaming"}]'::jsonb;
