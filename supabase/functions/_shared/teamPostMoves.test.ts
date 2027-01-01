// deno test --no-check -A supabase/functions/_shared/teamPostMoves.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { keepPosted, postedCard } from './postedCard.ts';
import { standingRequestCard } from './requestCard.ts';
import { chatOf, namedMessage, realChat, rememberMove, sentTo } from './teamPostMoves.ts';
import { buttonWords } from './teamPostPlan.ts';
import { callTelegramApi, sendTelegramFiles, sendTelegramMessage } from './telegram.ts';

type Body = Record<string, unknown>;
type World = {
   /** What team_post_plan answers. */
   plan?: Body;
   /** team_post_moves: "asked:message" → the real chat. */
   moves?: Record<string, string>;
   /** Groups Telegram does not take a message in. */
   closed?: string[];
   /** What a look in team_post_moves does: an error, or nothing for ever. */
   lookup?: 'down' | 'slow';
   save?: 'down';
};
let message = 1000;
/** A pretend Telegram and database. The teams: -11111 (asked), -22222 (the area's), -33333. Every call is kept but the settings. */
const inWorld = async <T>(w: World, work: () => Promise<T>) => {
   const env: Record<string, string> = {
      TELEGRAM_API_TOKEN: 'test-token',
      SUPABASE_URL: 'https://db.example.com',
      SUPABASE_SERVICE_ROLE_KEY: 'test-key'
   };
   const names = [
      ...Object.keys(env),
      'TELEGRAM_API_URL',
      'TEAM_TELEGRAM_CHAT_ID',
      'TELEGRAM_TEAM_GROUP_CHAT_ID',
      'FRAUD_ALERT_TELEGRAM_CHAT_ID'
   ];
   const before = names.map((n) => Deno.env.get(n));
   for (const n of names) env[n] ? Deno.env.set(n, env[n]) : Deno.env.delete(n);
   const real = { fetch: globalThis.fetch, warn: console.warn, error: console.error };
   console.warn = console.error = () => {};
   const moves = (w.moves ??= {});
   const calls: Array<{ to: string; chat?: string; body: Body }> = [];
   globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      const to = u.pathname.split('/').pop()!;
      if (to === 'telegram_bot_settings')
         return Response.json(['-11111', '-22222', '-33333'].map((value, i) => ({ key: `t${i}_chat_id`, value })));
      if (to === 'users') return Response.json([]);
      if (to === 'team_post_moves') {
         if (init?.method === 'POST') {
            const row = JSON.parse(String(init.body));
            calls.push({ to: 'save move', body: row });
            if (w.save === 'down') return new Response('', { status: 503 });
            moves[`${row.asked_chat}:${row.message_id}`] = row.real_chat;
            return new Response(null, { status: 201 });
         }
         calls.push({ to: 'look', body: {} });
         if (w.lookup === 'down') return new Response('no', { status: 500 });
         if (w.lookup === 'slow') await new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new Error('timed out'))));
         const hit = moves[`${u.searchParams.get('asked_chat')!.slice(3)}:${u.searchParams.get('message_id')!.slice(3)}`];
         return Response.json(hit ? [{ real_chat: hit }] : []);
      }
      const body: Body = init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init?.body));
      if (to === 'team_post_plan') return (calls.push({ to: 'plan', body }), Response.json(w.plan ?? { on: false }));
      if (to === 'log_team_post') return (calls.push({ to: 'log', chat: String(body.p_chat_id), body }), Response.json(1));
      calls.push({ to, chat: String(body.chat_id), body });
      if (w.closed?.includes(String(body.chat_id)))
         return Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 });
      return Response.json({ ok: true, result: { message_id: ++message, chat: { id: Number(body.chat_id) } } });
   }) as typeof fetch;
   try {
      return { result: await work(), calls, moves, telegram: calls.filter((c) => /^(send|edit|delete)/.test(c.to)) };
   } finally {
      Object.assign(globalThis, { fetch: real.fetch });
      console.warn = real.warn;
      console.error = real.error;
      names.forEach((n, i) => (before[i] === undefined ? Deno.env.delete(n) : Deno.env.set(n, before[i]!)));
   }
};
const PLAN = { on: true, send: true, silent: false, reply_to: 5, mark: 'NEEDS YOU · ', strip: 'NEEDS YOU · ', bold: true };
const TO = { ...PLAN, chat: '-22222' };
const FILE = { name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1]) };
const KEYS = [
   [
      { text: 'Fit', callback_data: 'ps:yes:1' },
      { text: 'Ask', callback_data: 'pq:ask:1' }
   ],
   [{ text: 'Open', url: 'https://example.com' }]
];

Deno.test('pure: the message a call names, the words of its buttons, the chat of an answer', () => {
   assertEquals(namedMessage({ message_id: 7 }), 7);
   assertEquals(namedMessage({ reply_to_message_id: 8 }), 8);
   assertEquals(namedMessage({ reply_parameters: { message_id: 9 } }), 9);
   for (const none of [{}, { message_id: 0 }, { message_id: 'x' }, { reply_parameters: null }]) assertEquals(namedMessage(none), null);
   assertEquals(buttonWords({ reply_markup: { inline_keyboard: KEYS } }), ['ps', 'pq']);
   assertEquals(buttonWords({ reply_markup: { force_reply: true } }), []);
   assertEquals(chatOf({ chat: { id: -2 } }, '-1'), '-2');
   for (const none of [null, undefined, {}, { message_id: 0, held: true }]) assertEquals(chatOf(none, -1), '-1');
});

Deno.test('a post goes to the group of its kind, and its place is saved', async () => {
   const { result, calls, telegram, moves } = await inWorld({ plan: TO }, () =>
      sendTelegramMessage('-11111', '📈 FX today', { inlineKeyboard: KEYS })
   );
   assertEquals(
      calls.map((c) => c.to),
      ['plan', 'sendMessage', 'save move']
   );
   const ask = calls[0].body;
   assertEquals([ask.p_chat_id, ask.p_can_move, ask.p_buttons], ['-11111', true, ['ps', 'pq']]);
   assertEquals([telegram[0].chat, telegram[0].body.reply_to_message_id, telegram[0].body.text], ['-22222', 5, 'NEEDS YOU · 📈 FX today']);
   const sent = result as { message_id: number; chat: { id: number } };
   assertEquals(sent.chat.id, -22222);
   assertEquals(moves, { [`-11111:${sent.message_id}`]: '-22222' });
});

Deno.test('no chat in the plan, an odd one, or a plan that is off: the post stays, and nothing is saved', async () => {
   for (const plan of [PLAN, { ...PLAN, chat: null }, { ...PLAN, chat: 'soon' }, { ...PLAN, chat: -22222 }, { ...TO, on: false }]) {
      const { telegram, calls } = await inWorld({ plan }, () => sendTelegramMessage('-11111', 'x y'));
      assertEquals(
         telegram.map((c) => c.chat),
         ['-11111'],
         JSON.stringify(plan)
      );
      assert(!calls.some((c) => c.to === 'save move'));
   }
});

Deno.test('the group of its kind does not take it: it goes where it always went, once, without the thread of the other group', async () => {
   const { telegram, calls } = await inWorld({ plan: TO, closed: ['-22222'] }, () => sendTelegramMessage('-11111', 'x y'));
   assertEquals(
      telegram.map((c) => c.chat),
      ['-22222', '-11111']
   );
   assertEquals([telegram[1].body.reply_to_message_id, telegram[1].body.text], [undefined, 'NEEDS YOU · x y']);
   assert(!calls.some((c) => c.to === 'save move'));
   // Not taken anywhere: the error comes to the sender, as before.
   await inWorld({ plan: TO, closed: ['-22222', '-11111'] }, () =>
      sendTelegramMessage('-11111', 'x y').then(
         () => assert(false),
         (e) => assertEquals(e.message, 'Bad Request: chat not found')
      )
   );
});

Deno.test('an answer goes where its post really is, whatever its own rule says', async () => {
   // The same function, a moment later: no question to the database.
   const { telegram, calls } = await inWorld({ plan: TO }, async () => {
      const card = (await sendTelegramMessage('-11111', 'card')) as { message_id: number };
      await sendTelegramMessage('-11111', 'under it', { replyToMessageId: card.message_id });
   });
   assertEquals(
      telegram.map((c) => c.chat),
      ['-22222', '-22222']
   );
   assert(!calls.some((c) => c.to === 'look'));
   // Another function: it looks. Also with reply_parameters.
   for (const reply of [{ reply_to_message_id: 41 }, { reply_parameters: { message_id: 41 } }]) {
      const other = await inWorld({ plan: { ...TO, chat: '-33333' }, moves: { '-11111:41': '-22222' } }, () =>
         callTelegramApi('sendMessage', { chat_id: '-11111', text: 'x y', ...reply })
      );
      assertEquals(
         other.telegram.map((c) => c.chat),
         ['-22222']
      );
      const ask = other.calls.find((c) => c.to === 'plan')!.body;
      assertEquals([ask.p_chat_id, ask.p_has_reply, ask.p_can_move], ['-22222', true, false]);
   }
   // Its post never went elsewhere: it stays, though its own kind has another group.
   const stays = await inWorld({ plan: TO }, () => sendTelegramMessage('-11111', 'x y', { replyToMessageId: 42 }));
   assertEquals(
      stays.telegram.map((c) => c.chat),
      ['-11111']
   );
});

Deno.test('an edit, a delete, new buttons and the files under a card go where the message is; an edit is never routed', async () => {
   const moves = { '-11111:51': '-22222' };
   const { telegram } = await inWorld({ plan: { ...TO, chat: '-33333' }, moves }, async () => {
      await callTelegramApi('editMessageText', { chat_id: '-11111', message_id: 51, text: 'done' });
      await callTelegramApi('editMessageReplyMarkup', { chat_id: -11111, message_id: 51 });
      await callTelegramApi('deleteMessage', { chat_id: '-11111', message_id: 51 });
      assertEquals(await sendTelegramFiles('-11111', [FILE], { replyToMessageId: 51 }), 1);
      // By its real place: the same.
      await callTelegramApi('editMessageText', { chat_id: '-22222', message_id: 51, text: 'done' });
      // Never moved.
      await callTelegramApi('editMessageText', { chat_id: '-11111', message_id: 52, text: 'done' });
      await sendTelegramFiles('-11111', [FILE], { replyToMessageId: 52 });
   });
   assertEquals(
      telegram.map((c) => [c.to, c.chat]),
      [
         ['editMessageText', '-22222'],
         ['editMessageReplyMarkup', '-22222'],
         ['deleteMessage', '-22222'],
         ['sendPhoto', '-22222'],
         ['editMessageText', '-22222'],
         ['editMessageText', '-11111'],
         ['sendPhoto', '-11111']
      ]
   );
});

Deno.test('the look is down or slow: as before, and a slow one waits 1.5 seconds at most', async () => {
   for (const lookup of ['down', 'slow'] as const) {
      const began = Date.now();
      const { telegram } = await inWorld({ lookup, moves: { '-11111:61': '-22222' } }, () =>
         callTelegramApi('editMessageText', { chat_id: '-11111', message_id: 61, text: 'done' })
      );
      assertEquals(
         telegram.map((c) => c.chat),
         ['-11111'],
         lookup
      );
      assert(Date.now() - began < 2500);
   }
});

Deno.test('the place can not be saved: the post is out, tried twice, and this function still finds it', async () => {
   const { telegram, calls } = await inWorld({ plan: TO, save: 'down' }, async () => {
      const card = (await sendTelegramMessage('-11111', 'x y')) as { message_id: number };
      await sendTelegramFiles('-11111', [FILE], { replyToMessageId: card.message_id });
   });
   assertEquals(
      telegram.map((c) => c.chat),
      ['-22222', '-22222']
   );
   assertEquals(calls.filter((c) => c.to === 'save move').length, 2);
});

Deno.test('a person’s own chat and a group that is not the team’s are never looked up, planned or moved', async () => {
   const { telegram, calls } = await inWorld({ plan: TO, moves: { '555:71': '-22222', '-99999:71': '-22222' } }, async () => {
      await sendTelegramMessage(555, 'Hi Ana');
      await callTelegramApi('editMessageText', { chat_id: 555, message_id: 71, text: 'Hi' });
      await sendTelegramMessage('-99999', 'New request', { replyToMessageId: 71 });
   });
   assertEquals(
      telegram.map((c) => c.chat),
      ['555', '555', '-99999']
   );
   assertEquals(calls.length, 3);
});

/** admin_message_refs and loan_request_cards, newest last. */
const db = (rows: Body[], card: Body | null = null) => {
   const q: Record<string, unknown> = {
      insert: (b: Body) => (rows.push(b), Promise.resolve({ error: null })),
      maybeSingle: () => Promise.resolve({ data: card }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [...rows].reverse(), error: null }).then(ok)
   };
   for (const k of ['select', 'eq', 'order', 'limit']) q[k] = () => q;
   return { from: () => q };
};
Deno.test('a kept post is found by the group its sender asks for, and carries the group it is in', async () => {
   await inWorld({ moves: { '-11111:81': '-22222' } }, async () => {
      const rows: Body[] = [];
      const svc = db(rows);
      assert(await keepPosted(svc, 'proof_read', 'p:1', '-11111', { message_id: 81, chat: { id: -22222 } }, 'text'));
      assertEquals([rows[0].chat_id, rows[0].message_id], ['-22222', '81']);
      assertEquals((await postedCard(svc, 'proof_read', 'p:1', '-11111'))?.chat, '-22222');
      assertEquals((await postedCard(svc, 'proof_read', 'p:1', '-22222'))?.message, 81);
      // The card of the same loan in another group is another card.
      assertEquals(await postedCard(svc, 'loan', 'l1', '-33333'), null);
      assertEquals(await standingRequestCard(db([], { chat_id: '-22222', message_id: 81 }), 'l1', '-11111'), {
         chat: '-22222',
         message: 81
      });
      assertEquals(await standingRequestCard(db([], { chat_id: '-33333', message_id: 82 }), 'l1', '-11111'), null);
      assertEquals(
         [await sentTo('-11111', { chat: '-22222', message: 81 }), await sentTo('-11111', { chat: '-22222', message: 82 })],
         [true, false]
      );
   });
});

Deno.test('without the database address nothing is asked', async () => {
   const had = Deno.env.get('SUPABASE_URL');
   Deno.env.delete('SUPABASE_URL');
   try {
      await rememberMove('-11111', 91, '-22222');
      assertEquals(await realChat('-11111', 91), '-22222');
      assertEquals(await realChat('-11111', 92), '-11111');
   } finally {
      if (had !== undefined) Deno.env.set('SUPABASE_URL', had);
   }
});
