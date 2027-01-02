// Claude's waiting line (claudeLine.ts): made-up papers, a line kept in memory, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { withToday } from './aiToday.ts';
import {
   answeredAs,
   byClaude,
   CLAUDE_MODEL,
   claudeInstead,
   type LineQuestion,
   type LineRow,
   type LineStore,
   questionOf,
   readerIsClaude,
   setLineStore,
   SIGNUP_GRADE,
   WAITED_TOO_LONG_MS,
   waitedTooLong,
   WAITS_STATUS,
   waitsForClaude,
   withoutToday
} from './claudeLine.ts';
import { geminiFetch } from './geminiModel.ts';
import { type Extracted, readIncomeDoc } from './incomeDocs.ts';
import { chatFetch, setMainAi } from './mainAi.ts';
import { CLAUDE_WAIT_MIN, isOutage, waitAfter } from './paperWait.ts';
import { makePhotoReader } from './photoReader.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const DAY = 86_400_000;
const picture = (byte: number) => btoa(String.fromCharCode(0xff, 0xd8, 0xff, byte));
const ask = (system: string, parts: Any[], json = true) =>
   JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: json ? { responseMimeType: 'application/json' } : {}
   });
const photoAsk = (byte: number, at = Date.now()) =>
   ask(withToday('Read the paper.', at), [
      { text: 'Photo 1 of 1 (a.jpg):' },
      { inlineData: { mimeType: 'image/jpeg', data: picture(byte) } },
      { text: 'Reply in json.' }
   ]);

/** A line in memory. `on` = the switch; `broken` = the database does not answer. */
const line = (opts: { on?: boolean; broken?: boolean } = {}) => {
   const rows = new Map<string, LineRow & { q: LineQuestion }>();
   const asked = { find: 0, add: 0 };
   const store: LineStore = {
      on: () => Promise.resolve(opts.on !== false),
      find: (hash) => {
         asked.find++;
         if (opts.broken) return Promise.reject(new Error('no database'));
         return Promise.resolve(rows.get(hash) ?? null);
      },
      add: (q) => {
         asked.add++;
         if (!rows.has(q.hash)) rows.set(q.hash, { status: 'waiting', answer: null, q });
         return Promise.resolve();
      }
   };
   /** What the batch does: every waiting question gets its answer. */
   const answerAll = (give: (q: LineQuestion) => unknown) => {
      for (const r of rows.values()) if (r.status === 'waiting') Object.assign(r, { status: 'answered', answer: give(r.q) });
   };
   return { store, rows, asked, answerAll };
};
const noGemini = () => {
   const real = globalThis.fetch;
   const calls: string[] = [];
   globalThis.fetch = ((url: Any) => {
      calls.push(String(url));
      return Promise.resolve(new Response('must not be asked', { status: 500 }));
   }) as typeof fetch;
   return { calls, done: () => void (globalThis.fetch = real) };
};

Deno.test('the switch: only "claude" is on', () => {
   assertEquals([' Claude ', '"claude"', 'gemini', 'on', '', null].map(readerIsClaude), [true, true, false, false, false, false]);
});

Deno.test('a question: the same one tomorrow is the same; pictures go out as files; what Claude can not take is left', async () => {
   const today = await questionOf('income_read', photoAsk(1));
   const tomorrow = await questionOf('income_read', photoAsk(1, Date.now() + 3 * DAY));
   const other = await questionOf('income_read', photoAsk(2));
   assert(today && tomorrow && other);
   assertEquals(today.hash, tomorrow.hash);
   assert(today.hash !== other.hash);
   assertEquals(today.system, 'Read the paper.');
   assertEquals(withoutToday('No date line.\n\nRead.'), 'No date line.\n\nRead.');
   assertEquals(
      today.files.map((f) => [f.name, f.mime, f.data]),
      [[`${today.files[0].sha}.jpg`, 'image/jpeg', picture(1)]]
   );
   assertEquals(today.turns, [
      {
         role: 'user',
         parts: [{ text: 'Photo 1 of 1 (a.jpg):' }, { file: today.files[0].name, mime: 'image/jpeg' }, { text: 'Reply in json.' }]
      }
   ]);
   // The row in the database holds no picture.
   assert(!JSON.stringify(today.turns).includes(picture(1)));
   const no = [
      ask('s', [{ text: 'hello' }], false),
      ask('s', [{ fileData: { fileUri: 'https://x/video' } }]),
      ask('s', [{ inlineData: { mimeType: 'video/mp4', data: 'AAAA' } }]),
      ask('s', [{ inlineData: { mimeType: 'audio/ogg', data: 'AAAA' } }]),
      ask('s', []),
      'not json'
   ];
   for (const body of no) assertEquals(await questionOf('x', body), null, body.slice(0, 80));
});

Deno.test('a recorded answer: only in the score of a sign-up, and the type without its codecs', async () => {
   const clip = (mimeType: string) => ask('s', [{ inlineData: { mimeType, data: 'AAAA' } }]);
   const types = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/quicktime', 'audio/wav', 'audio/mp4'];
   const taken = await Promise.all(types.map((t) => questionOf(SIGNUP_GRADE, clip(t))));
   assertEquals(taken.map((q) => q?.files[0].name.split('.')[1]), ['mp4', 'webm', 'mov', 'wav', 'm4a']);
   assertEquals([taken[1]?.files[0].mime, taken[1]?.turns[0].parts], ['video/webm', [{ file: taken[1]!.files[0].name, mime: 'video/webm' }]]);
   for (const t of types) for (const other of ['income_read', 'prescreen_gambling', 'x']) assertEquals(await questionOf(other, clip(t)), null);
   assertEquals(await questionOf(SIGNUP_GRADE, clip('audio/ogg')), null);
});

Deno.test('Gemini off: a question older than 20 hours keeps waiting, for a clip and for a paper', async () => {
   const l = line();
   await claudeInstead('income_read', photoAsk(1), l.store);
   for (const r of l.rows.values()) r.asked_at = new Date(Date.now() - 21 * 3_600_000).toISOString();
   assertEquals(await claudeInstead('income_read', photoAsk(1), l.store), null, 'Gemini on: handed over, as before');
   assertEquals((await claudeInstead('income_read', photoAsk(1), l.store, true))?.status, WAITS_STATUS);
   setLineStore(l.store);
   const net = noGemini();
   try {
      const post = { method: 'POST' as const, headers: {}, body: photoAsk(1) };
      assertEquals((await geminiFetch('switched-off', post, undefined, undefined, 'income_read')).status, WAITS_STATUS);
      assertEquals(net.calls.length, 0);
   } finally {
      net.done();
      setLineStore(null);
   }
});

Deno.test("the door: off = Gemini; on = saved once and waits; answered = Claude in Gemini's shape; failed or broken = Gemini", async () => {
   assertEquals(await claudeInstead('income_read', photoAsk(1), line({ on: false }).store), null);
   assertEquals(await claudeInstead('income_read', photoAsk(1), null), null);

   const l = line();
   for (let i = 0; i < 3; i++) {
      const res = await claudeInstead('income_read', photoAsk(1), l.store);
      assert(res && byClaude(res));
      assertEquals(res.status, WAITS_STATUS);
      const text = await res.text();
      assert(waitsForClaude(`photo reader: gemini ${res.status}: ${text}`));
      // To the paper flow this is our AI not answering: the paper waits, and no try is used up.
      assert(isOutage(`read failed: photo reader: gemini ${res.status}: ${text}`));
   }
   assertEquals([l.rows.size, l.asked.add], [1, 1]);

   l.answerAll(() => ({ readable: true, transactions: [] }));
   const res = await claudeInstead('income_read', photoAsk(1, Date.now() + DAY), l.store);
   assert(res && byClaude(res));
   assertEquals(res.status, 200);
   const body = await res.json();
   assertEquals(JSON.parse(body.candidates[0].content.parts[0].text), { readable: true, transactions: [] });
   assertEquals([body.candidates[0].finishReason, body.modelVersion, body.usageMetadata.promptTokenCount], ['STOP', CLAUDE_MODEL, 0]);
   assertEquals(await (await answeredAs('{"a":1}').json()).candidates[0].content.parts[0].text, '{"a":1}');

   for (const r of l.rows.values()) r.status = 'failed';
   assertEquals(await claudeInstead('income_read', photoAsk(1), l.store), null);
   assertEquals(await claudeInstead('income_read', photoAsk(1), line({ broken: true }).store), null);
});

Deno.test("a call that names no line is never Claude's, whatever the switch says", async () => {
   const l = line();
   setLineStore(l.store);
   const real = globalThis.fetch;
   let gemini = 0;
   globalThis.fetch = (() => {
      gemini++;
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{}' }] } }] }));
   }) as typeof fetch;
   try {
      const init = { method: 'POST' as const, headers: {}, body: photoAsk(1) };
      assertEquals((await geminiFetch('k', init)).status, 200);
      assertEquals([gemini, l.asked.find], [1, 0]);
      assertEquals((await geminiFetch('k', init, undefined, undefined, 'income_read')).status, WAITS_STATUS);
      assertEquals([gemini, l.rows.size], [1, 1]);
   } finally {
      globalThis.fetch = real;
      setLineStore(null);
   }
});

const row = (date: string, amount: number, description: string) => ({
   date,
   amount,
   description,
   balance: null,
   page: 1,
   source_text: description
});
const history = (transactions: Any[]) => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Juan Sample',
   institution: 'GCash',
   currency: 'PHP',
   period_start: null,
   period_end: null,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions,
   visual_anomalies: []
});
const photo = (name: string, byte: number) => ({ name, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, byte]) });

Deno.test(
   'photos: every picture of the send gets into the line at once, the read is our failure, and Gemini is never asked; after the batch the same code gives the rows, signed by Claude',
   async () => {
      const l = line();
      setLineStore(l.store);
      setMainAi({ gemini: true, key: 'k' });
      const g = noGemini();
      const reader = () =>
         makePhotoReader({
            key: () => Promise.resolve('test-key'),
            calls: { backoffMs: [0, 0], minTryMs: 1 },
            alert: () => Promise.reject(new Error('no alert for a paper that waits')),
            line: true
         });
      const files = [photo('a.jpg', 1), photo('b.jpg', 2)];
      try {
         const first = await readIncomeDoc('ds', files, { splitAccounts: true, photoReader: reader() });
         assertEquals([first.failed, first.doc, first.read.readable], [true, null, false]);
         assert(waitsForClaude(first.read.problem), first.read.problem ?? '');
         assertEquals(l.rows.size, 2);

         // Still no answer: nothing new is added, and the paper still waits.
         const second = await readIncomeDoc('ds', files, { splitAccounts: true, photoReader: reader() });
         assertEquals([second.failed, l.rows.size, l.asked.add], [true, 2, 2]);

         l.answerAll((q) =>
            history(
               JSON.stringify(q.turns).includes('a.jpg')
                  ? [row('2026-12-01', 500, 'Pay A'), row('2026-12-02', -40, 'Load')]
                  : [row('2026-12-02', -40, 'Load'), row('2026-12-03', -70, 'Jeep')]
            )
         );
         const r = reader();
         const { doc, read, failed } = await readIncomeDoc('ds', files, { splitAccounts: true, photoReader: r });
         assertEquals([failed, read.readable], [undefined, true]);
         assertEquals(
            (doc as Extracted).transactions.map((t) => [t.date, t.amount, t.page]),
            [
               ['2026-12-01', 500, 1],
               ['2026-12-02', -40, 1],
               ['2026-12-03', -70, 2]
            ]
         );
         assertEquals([(doc as Extracted).read_by, r.model], [CLAUDE_MODEL, CLAUDE_MODEL]);
         assertEquals(g.calls, []);
      } finally {
         g.done();
         setLineStore(null);
         setMainAi({ gemini: false, key: null });
      }
   }
);

Deno.test('the chat door: Claude answers before the Gemini key is looked at, in the shape the callers read', async () => {
   const l = line();
   setLineStore(l.store);
   setMainAi({ gemini: true, key: null });
   const g = noGemini();
   const init = {
      method: 'POST' as const,
      headers: {},
      body: JSON.stringify({
         response_format: { type: 'json_object' },
         messages: [
            { role: 'system', content: withToday('Read it.') },
            { role: 'user', content: 'page 1: Salary 9,250' }
         ]
      })
   };
   try {
      assertEquals((await chatFetch(init)).status, 401);
      const waits = await chatFetch(init, undefined, 'income_read');
      assertEquals(waits.status, WAITS_STATUS);
      assert(waitsForClaude(await waits.text()));
      l.answerAll(() => ({ readable: true }));
      const body = await (await chatFetch(init, undefined, 'income_read')).json();
      assertEquals(
         [body.model, body.choices[0].finish_reason, JSON.parse(body.choices[0].message.content)],
         [CLAUDE_MODEL, 'stop', { readable: true }]
      );
      assertEquals(g.calls, []);
   } finally {
      g.done();
      setLineStore(null);
      setMainAi({ gemini: false, key: null });
   }
});

Deno.test(
   'a paper that waits for Claude: looked at again after 7 hours at the latest, no try used up, and given to the team after a week',
   () => {
      const now = Date.parse('2026-12-28T03:00:00Z');
      const error =
         'read failed: photo reader: gemini 529: {"error":{"code":529,"message":"waits for Claude: it is read at the next batch"}}';
      assertEquals(waitAfter({ error, tries: 0, createdAt: new Date(now).toISOString(), now }), {
         read_retry_at: new Date(now + CLAUDE_WAIT_MIN * 60_000).toISOString(),
         read_tries: 0
      });
      assertEquals(waitAfter({ error, tries: 3, createdAt: new Date(now - 2 * DAY).toISOString(), now })?.read_tries, 2);
      assertEquals(waitAfter({ error, tries: 1, createdAt: new Date(now - 8 * DAY).toISOString(), now }), null);
      assertStringIncludes(error, 'waits for Claude');
   }
);

Deno.test('no batch came: after 20 hours the paper stops waiting and Gemini reads it; a later answer still counts', async () => {
   const l = line();
   const body = photoAsk(7);
   const first = await claudeInstead('income_read', body, l.store);
   assertEquals(first?.status, 529);
   const row = [...l.rows.values()][0];
   // Asked 6 hours ago: one batch missed, it still waits.
   row.asked_at = new Date(Date.now() - 6 * 3_600_000).toISOString();
   assertEquals((await claudeInstead('income_read', body, l.store))?.status, 529);
   // Asked 21 hours ago: Gemini is asked (null), and the question is still in the line.
   row.asked_at = new Date(Date.now() - 21 * 3_600_000).toISOString();
   assertEquals(await claudeInstead('income_read', body, l.store), null);
   assertEquals(row.status, 'waiting');
   // A late batch answers it: the answer is Claude's from then on.
   l.answerAll(() => ({ doc_type: 'payslip' }));
   assertEquals((await claudeInstead('income_read', body, l.store))?.status, 200);
});

Deno.test('waitedTooLong: only a waiting question with a time, past the limit', () => {
   const old = new Date(Date.now() - WAITED_TOO_LONG_MS - 60_000).toISOString();
   assertEquals(waitedTooLong({ status: 'waiting', asked_at: old }), true);
   assertEquals(waitedTooLong({ status: 'waiting', asked_at: new Date().toISOString() }), false);
   assertEquals(waitedTooLong({ status: 'waiting', asked_at: null }), false);
   assertEquals(waitedTooLong({ status: 'answered', asked_at: old }), false);
   assertEquals(waitedTooLong(null), false);
});
