-- "DO YOU PLAY GAMES, BET, OR WORK AS AN AGENT FOR A BETTING SITE?" (George, 2026-12-26)
--
-- What it does:
--   1. In prescreen_config.v2_questions, the question freetime_money ("Do you earn anything from that, or from online
--      games or entertainment?") becomes the question gaming. The sign-up page shows it as taps (GamingPicker.tsx); a page
--      from before shows a box to type in, so its hint says how to answer there too.
--   2. betting_agents = on: somebody who told us at sign-up that they work as an agent for a betting site, and whose history
--      shows other people's money going through, is held for a person instead of turned down automatically for betting
--      (_shared/incomeDocGambling.ts). Nothing is approved by itself.
--
-- People already mid-way keep the questions their sign-up started with. Answers to the old question are still read.
--
-- DEPLOY ORDER: the site and the functions first (they read both questions), then this file.
-- OFF: betting_agents = off. ROLLBACK of the question: put freetime_money back in its place in prescreen_config.
-- Idempotent.

update public.telegram_bot_settings s
set value = jsonb_set(
      s.value::jsonb,
      '{v2_questions}',
      (
        select jsonb_agg(
                 case when q.item ->> 'id' = 'freetime_money' then
                   jsonb_build_object(
                     'id', 'gaming',
                     'kind', 'text',
                     'min', 1,
                     'text', 'Do you play games, bet, or work as an agent for a betting site?',
                     'hint', 'If yes, which one, and about how much a month? If no, just type "No".',
                     'good', '"No" is a full, good answer (score 8-10). So is playing games for fun: gaming is not gambling. An agent for a betting site who says what they do there, which site and how much they earn gave an honest, full answer (score 8-10): the team decides about that separately, never lower the score for it. Weak (score 0-2): they bet or play casino games themselves often or for a lot of money, or will not say.'
                   )
                 else q.item end
                 order by q.n)
        from jsonb_array_elements(s.value::jsonb -> 'v2_questions') with ordinality as q(item, n)
      )
    )::text
where s.key = 'prescreen_config'
  and jsonb_typeof(s.value::jsonb -> 'v2_questions') = 'array'
  and s.value::jsonb -> 'v2_questions' @> '[{"id": "freetime_money"}]'::jsonb
  and not s.value::jsonb -> 'v2_questions' @> '[{"id": "gaming"}]'::jsonb;

insert into public.telegram_bot_settings (key, value)
values ('betting_agents', 'on')
on conflict (key) do nothing;
