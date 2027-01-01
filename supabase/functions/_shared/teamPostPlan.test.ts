import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { applyPlan, askTeamPlan, hasActionButtons, type TeamPlan } from './teamPostPlan.ts';
import { callTelegramApi, sendTelegramMessage } from './telegram.ts';

// Made-up people only (no real borrower data in the repo).
const MARK = 'NEEDS YOU · ';
const plan = (over: Partial<TeamPlan> = {}): TeamPlan => ({
   on: true,
   send: true,
   silent: false,
   reply_to: null,
   mark: null,
   bold: false,
   strip: MARK,
   ...over
});
type Ent = { type: string; offset: number; length: number };
/** The words each entity covers, cut the way Telegram counts. */
const covered = (p: Record<string, unknown>) =>
   ((p.entities ?? []) as Ent[]).map((e) => [e.type, String(p.text).slice(e.offset, e.offset + e.length)]);

Deno.test('hasActionButtons: only a button that calls back counts', () => {
   assertEquals(hasActionButtons({}), false);
   assertEquals(hasActionButtons({ reply_markup: { force_reply: true } }), false);
   assertEquals(hasActionButtons({ reply_markup: { inline_keyboard: [[{ text: 'Open', url: 'https://example.com' }]] } }), false);
   assertEquals(
      hasActionButtons({ reply_markup: { inline_keyboard: [[{ text: 'Open', url: 'https://example.com' }], [{ text: 'Yes', callback_data: 'x:1' }]] } }),
      true
   );
});

Deno.test('applyPlan: a plan with nothing to do changes nothing', () => {
   const payload = { chat_id: '-1', text: '✅ Ana Reyes\nline 2' };
   assertEquals(applyPlan(payload, plan(), 'sendMessage'), payload);
});

Deno.test('applyPlan: the mark in front, bold over the whole first line, emoji counted as Telegram does', () => {
   const out = applyPlan({ text: '👨‍👩‍👧 Ana 🎥 Reyes\nsecond line' }, plan({ mark: MARK, bold: true }), 'sendMessage');
   assertEquals(out.text, `${MARK}👨‍👩‍👧 Ana 🎥 Reyes\nsecond line`);
   assertEquals(covered(out), [['bold', `${MARK}👨‍👩‍👧 Ana 🎥 Reyes`]]);
   // Longer at its end only: the same entities still fit.
   assertEquals(covered({ ...out, text: `${out.text}\n\nmore` }), covered(out));
});

Deno.test('applyPlan: entities of the caller stay on their words', () => {
   const text = '🆘 Ana\nBen wrote';
   const entities = [{ type: 'text_link', offset: text.indexOf('Ben'), length: 3, url: 'https://example.com' }];
   const out = applyPlan({ text, entities }, plan({ mark: MARK, bold: true }), 'sendMessage');
   assertEquals(covered(out), [
      ['bold', `${MARK}🆘 Ana`],
      ['text_link', 'Ben']
   ]);
   assertEquals(entities[0].offset, text.indexOf('Ben'));
});

Deno.test('applyPlan: an empty or very long first line is not bold', () => {
   for (const text of ['\nsecond', 'x'.repeat(301)]) assertEquals(applyPlan({ text }, plan({ bold: true }), 'sendMessage').entities, undefined);
   assertEquals(covered(applyPlan({ text: 'x'.repeat(300) }, plan({ bold: true }), 'sendMessage')).length, 1);
});

Deno.test('applyPlan: with parse_mode the mark still goes in, but no entities', () => {
   const out = applyPlan({ text: '<b>Ana</b>', parse_mode: 'HTML' }, plan({ mark: MARK, bold: true }), 'sendMessage');
   assertEquals(out, { text: `${MARK}<b>Ana</b>`, parse_mode: 'HTML' });
});

Deno.test('applyPlan: a mark never makes the post too long for Telegram', () => {
   const text = 'x'.repeat(4090);
   assertEquals(applyPlan({ text }, plan({ mark: MARK }), 'sendMessage').text, text);
});

Deno.test('applyPlan: quiet and the reply are for a new post only, and a reply is never overwritten', () => {
   const quiet = plan({ silent: true, reply_to: 7 });
   assertEquals(applyPlan({ text: 'a' }, quiet, 'sendMessage'), {
      text: 'a',
      disable_notification: true,
      reply_to_message_id: 7,
      allow_sending_without_reply: true
   });
   for (const own of [{ reply_to_message_id: 3 }, { reply_parameters: { message_id: 3 } }, { message_thread_id: 3 }]) {
      assertEquals(applyPlan({ text: 'a', ...own }, quiet, 'sendMessage'), { text: 'a', ...own, disable_notification: true });
   }
   assertEquals(applyPlan({ text: 'a' }, quiet, 'editMessageText'), { text: 'a' });
});

Deno.test('applyPlan: an edit takes the old mark out, at the start of lines only', () => {
   const text = `✅ APPROVED — Ana\n\n${MARK}🎥 Pre-screening: Ana\nshe said ${MARK}ok\nBen`;
   const entities = [
      { type: 'italic', offset: text.indexOf('🎥'), length: 2 },
      { type: 'italic', offset: text.indexOf('Ben'), length: 3 }
   ];
   const out = applyPlan({ text, entities }, plan({ bold: true }), 'editMessageText');
   assertEquals(out.text, `✅ APPROVED — Ana\n\n🎥 Pre-screening: Ana\nshe said ${MARK}ok\nBen`);
   assertEquals(covered(out), [
      ['bold', '✅ APPROVED — Ana'],
      ['italic', '🎥'],
      ['italic', 'Ben']
   ]);
   // Still waiting after the edit: one mark, not two.
   assertEquals(applyPlan({ text: `${MARK}🆘 Ana` }, plan({ mark: MARK }), 'editMessageText').text, `${MARK}🆘 Ana`);
});

/** A pretend Telegram and database: `answer` is what team_post_plan says. Returns every call but the lookups. */
const withPlan = async (answer: () => Response, work: () => Promise<unknown>) => {
   const env: Record<string, string> = {
      TELEGRAM_API_TOKEN: 'test-token',
      SUPABASE_URL: 'https://db.example.com',
      SUPABASE_SERVICE_ROLE_KEY: 'test-key',
      TEAM_TELEGRAM_CHAT_ID: '-1'
   };
   const names = [...Object.keys(env), 'TELEGRAM_API_URL'];
   const before = names.map((n) => Deno.env.get(n));
   const real = { fetch: globalThis.fetch, warn: console.warn };
   const calls: Array<{ to: string; body: Record<string, unknown> }> = [];
   for (const n of names) env[n] ? Deno.env.set(n, env[n]) : Deno.env.delete(n);
   console.warn = () => {};
   globalThis.fetch = (url, init) => {
      const to = new URL(String(url)).pathname.split('/').pop()!;
      if (to === 'telegram_bot_settings') return Promise.resolve(Response.json([]));
      if (to === 'users') return Promise.resolve(Response.json([{ id: 'u1', username: 'anareyes', facebook_name: 'An Rey' }]));
      calls.push({ to, body: JSON.parse(String(init?.body)) });
      if (to === 'team_post_plan') return Promise.resolve(answer());
      if (to === 'log_team_post') return Promise.resolve(Response.json(1));
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 77 } }));
   };
   try {
      return { result: await work(), calls };
   } finally {
      globalThis.fetch = real.fetch;
      console.warn = real.warn;
      names.forEach((n, i) => (before[i] === undefined ? Deno.env.delete(n) : Deno.env.set(n, before[i]!)));
   }
};
const TEXT = '🆘 @anareyes says hi';
const FB = '\n\n👤 Facebook: An Rey — no Messenger chat yet';

Deno.test('telegram: no plan, a broken plan or a plan that is off sends exactly the old payload', async () => {
   const answers = [
      () => Response.json({ on: false, send: true }),
      () => Response.json({ on: false, send: false, mark: MARK }),
      () => new Response('no such function', { status: 404 }),
      () => new Response('not json')
   ];
   for (const answer of answers) {
      const { calls } = await withPlan(answer, () => sendTelegramMessage('-1', TEXT));
      assertEquals(calls.map((c) => c.to), ['team_post_plan', 'sendMessage', 'log_team_post']);
      assertEquals(calls[1].body, { chat_id: '-1', text: TEXT + FB, disable_web_page_preview: true });
   }
});

Deno.test('telegram: the plan is asked with the original text and applied over the text with the Facebook line', async () => {
   const { calls } = await withPlan(
      () => Response.json({ on: true, level: 'act', send: true, silent: false, reply_to: 5, mark: MARK, bold: true, strip: MARK }),
      () => sendTelegramMessage('-1', TEXT, { inlineKeyboard: [[{ text: 'Yes', callback_data: 'x' }]] })
   );
   const [ask, sent, log] = calls.map((c) => c.body);
   assertEquals([ask.p_text, ask.p_mentioned, ask.p_has_action_buttons, ask.p_has_reply, ask.p_is_edit], [TEXT, ['u1'], true, false, false]);
   assertEquals(sent.text, MARK + TEXT + FB);
   assertEquals(covered(sent), [['bold', MARK + TEXT]]);
   assertEquals(sent.reply_to_message_id, 5);
   assertEquals([log.p_text, log.p_message_id], [TEXT, 77]);
});

Deno.test('telegram: a held post never reaches Telegram, but is saved', async () => {
   const { result, calls } = await withPlan(
      () => Response.json({ on: true, level: 'log', send: false }),
      () => sendTelegramMessage('-1', TEXT)
   );
   assertEquals(result, { message_id: 0, held: true });
   assertEquals(calls.map((c) => c.to), ['team_post_plan', 'log_team_post']);
   assertEquals(calls[1].body.p_message_id, null);
});

Deno.test('telegram: an edit is always sent', async () => {
   const { calls } = await withPlan(
      () => Response.json({ on: true, level: 'log', send: false, strip: MARK }),
      () => callTelegramApi('editMessageText', { chat_id: '-1', message_id: 9, text: `done\n${MARK}old` })
   );
   assertEquals(calls.find((c) => c.to === 'editMessageText')?.body.text, 'done\nold');
});

Deno.test('telegram: ownFacebookNames adds no Facebook line, the post is still planned and saved', async () => {
   const { calls } = await withPlan(
      () => Response.json({ on: true, send: true, strip: MARK }),
      () => sendTelegramMessage('-1', TEXT, { ownFacebookNames: true, entities: [{ type: 'bold', offset: 0, length: 2 }] })
   );
   assertEquals(calls.map((c) => c.to), ['team_post_plan', 'sendMessage', 'log_team_post']);
   assertEquals(calls[1].body.text, TEXT);
   assertEquals(covered(calls[1].body), [['bold', '🆘']]);
   assertEquals(calls[0].body.p_mentioned, ['u1']);
});

Deno.test('telegram: a chat that is not the team never asks for a plan', async () => {
   const { calls } = await withPlan(
      () => Response.json({ on: true, send: false }),
      () => sendTelegramMessage(555, 'Hi Ana')
   );
   assertEquals(calls.map((c) => c.to), ['sendMessage']);
});

Deno.test('askTeamPlan: null without the database address, and never throws', async () => {
   const before = Deno.env.get('SUPABASE_URL');
   Deno.env.delete('SUPABASE_URL');
   try {
      const none = await askTeamPlan({ chatId: '-1', text: 'a', about: [], mentioned: [], hasActionButtons: false, hasReply: false, isEdit: false, buttons: [] });
      assert(none === null);
   } finally {
      if (before !== undefined) Deno.env.set('SUPABASE_URL', before);
   }
});
