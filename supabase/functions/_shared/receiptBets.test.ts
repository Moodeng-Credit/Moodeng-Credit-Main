// deno test --no-check -A supabase/functions/_shared/receiptBets.test.ts
// Betting on a Messenger photo that is not proof of income: found, told once, nothing automatic. Made-up people and names.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { betsSeen, receiptBet } from './betFind.ts';
import { namesInWords, pesosInWords, receiptFind, receiptPost, tellReceiptBets, tryReceiptBets } from './receiptBets.ts';
import type { PhotoCheck } from './statementGambling.ts';

const LIST = ['Lucky Test Bet'];
const FROM = { merchants: LIST, own: ['Ana Sample'], paths: ['u/messenger-1.jpg'], at: '2026-12-25T08:52:00.000Z' };
const WORDS = 'Single payment receipt for ₱3,000.00 paid to Lucky Test Bet via Sample Bank, not proof of income';
const photo = (over: Partial<PhotoCheck> = {}): PhotoCheck => ({ files: 1, ok: true, lines: 1, listed: [], ai: [], error: null, ...over });
const seenOnPhoto = photo({ listed: [{ name: 'Lucky Test Bet', count: 1 }], bet: { php: 3000, open: 0, days: [{ d: '2026-12-24', php: 3000 }] } });

Deno.test('a receipt to a name on the list: the name, the pesos and the day, and never automatic', () => {
   const f = receiptFind({ words: WORDS, photos: seenOnPhoto }, FROM);
   assertEquals(f?.names, [{ name: 'Lucky Test Bet', count: 1 }]);
   assertEquals([f?.php, f?.open, f?.from, f?.to, f?.counts, f?.maybe], [3000, 0, '2026-12-24', '2026-12-24', false, undefined]);
});

Deno.test('the photo read gave nothing: the reader’s own words are enough', () => {
   for (const photos of [null, photo({ ok: false, lines: 0, error: 'timeout' }), photo({ lines: 0 })]) {
      const f = receiptFind({ words: WORDS, photos }, FROM);
      assertEquals([f?.names[0].name, f?.php, f?.open], ['Lucky Test Bet', 3000, 0]);
   }
   // No amount in the words: not read, never ₱0.
   const open = receiptFind({ words: 'Receipt of a payment to LUCKY TEST BET. Not proof of income' }, FROM);
   assertEquals([open?.php, open?.open], [0, 1]);
   assert(receiptPost(open!, 'Ana', null).lines[0].includes('amount not read'));
});

Deno.test('a history with one or two rows, sent unasked: the rows are looked at', () => {
   const f = receiptFind({ rows: [{ date: '2026-12-20', description: 'Payment to Lucky Test Bet', amount: -300 }, { date: '2026-12-21', description: 'Sample Load', amount: -20 }] }, FROM);
   assertEquals([f?.names, f?.php, f?.from], [[{ name: 'Lucky Test Bet', count: 1 }], 300, '2026-12-20']);
});

Deno.test('the app or company the reader named counts too', () => {
   assertEquals(receiptFind({ words: 'Screenshot of an app, not a financial document', institution: 'Lucky Test Bet' }, FROM)?.names[0].name, 'Lucky Test Bet');
});

Deno.test('only the AI, the backup reader or a general word: may be, a person looks', () => {
   assertEquals(receiptFind({ photos: photo({ ai: ['Sample Gaming Corp'] }) }, FROM)?.maybe, ['Sample Gaming Corp']);
   assertEquals(receiptFind({ photos: photo({ ok: false, backup: { ok: true, names: ['Lucky Test Bet'] } }) }, FROM)?.maybe, ['Lucky Test Bet']);
   const word = receiptFind({ words: 'Photo of a casino receipt, not proof of income' }, FROM);
   assertEquals([word?.names, word?.maybe, word?.php, word?.open], [[], ['casino'], 0, 0]);
   assert(receiptPost(word!, 'Ana', null).title.startsWith('🎰 May be betting, please look: Ana'));
});

Deno.test('nothing about betting: no find', () => {
   for (const words of [
      'Single payment receipt for ₱500.00 paid to Sample Store via Sample Bank, not proof of income',
      'A chat, not a casino receipt',
      'Photo of an ID card',
      null
   ])
      assertEquals(receiptFind({ words, photos: photo() }, FROM), null, String(words));
   // Their own surname is not a casino.
   assertEquals(receiptFind({ words: 'Receipt sent to Ana Casino' }, { ...FROM, own: ['Ana Casino'] }), null);
});

Deno.test('words: a name from the list always counts, one clear amount is read', () => {
   assertEquals(namesInWords('This is not income but a Lucky Test Bet receipt', LIST, []), ['Lucky Test Bet']);
   assertEquals([pesosInWords('paid ₱1,250.50 to x'), pesosInWords('PHP 300 paid'), pesosInWords('₱300 and ₱20 fee'), pesosInWords('$20 paid'), pesosInWords('receipt 12345')], [1250.5, 300, null, null, null]);
});

Deno.test('the post: who, how much, their open request, and that nothing was done', () => {
   const p = receiptPost(receiptFind({ words: WORDS, photos: seenOnPhoto }, FROM)!, 'Ana (@ana_sample)', { amount: 29 });
   const text = p.lines.join('\n');
   assertEquals(p.title, '🎰 BETTING on a photo from Messenger: Ana (@ana_sample)');
   for (const s of ['Lucky Test Bet: ₱3,000 bet in all, 24 Dec.', 'They have a $29 request open.', 'Nothing was done automatically: you decide.']) assert(text.includes(s), s);
});

Deno.test('on the person’s page: yellow, never the big one, the photo in the private bucket', () => {
   const row = { bet_find: receiptFind({ words: WORDS, photos: seenOnPhoto }, FROM) };
   assertEquals(receiptBet(row), {
      from: 'receipt',
      text: 'Lucky Test Bet, ₱3,000 bet in all (24 Dec), on a photo they sent on Messenger',
      big: false,
      unsure: true,
      paths: ['u/messenger-1.jpg'],
      origin: null
   });
   const none = { links: [], statements: [], papers: [] };
   assertEquals(betsSeen({ ...none, receipts: [row] })?.length, 1);
   // Not loaded is not the same as none.
   assertEquals([betsSeen({ ...none, receipts: null }), betsSeen({ ...none, receipts: [] }), betsSeen(none)], [null, [], []]);
});

// ── saving and telling ──
type Saved = { id: string; user_id: string; hashes: string[]; told_at: string | null };
const db = (opts: { rows?: Saved[]; broken?: boolean } = {}) => {
   const rows = opts.rows ?? [];
   const kept: Array<Record<string, unknown>> = [];
   const from = (table: string) => {
      if (opts.broken) throw new Error('down');
      if (table === 'admin_message_refs') return { insert: (v: Record<string, unknown>) => (kept.push(v), Promise.resolve({ error: null })) };
      const f: { user?: string; hashes?: string[]; id?: string; insert?: Partial<Saved>; update?: Partial<Saved> } = {};
      const run = () => {
         if (f.insert) {
            const row = { id: `r${rows.length + 1}`, told_at: null, ...f.insert } as Saved;
            rows.push(row);
            return { data: { id: row.id }, error: null };
         }
         if (f.update) {
            for (const r of rows) if (r.id === f.id) Object.assign(r, f.update);
            return { data: null, error: null };
         }
         return { data: rows.find((r) => r.user_id === f.user && (f.hashes ?? []).every((h) => r.hashes.includes(h))) ?? null, error: null };
      };
      // deno-lint-ignore no-explicit-any
      const q: any = {
         select: () => q,
         order: () => q,
         limit: () => q,
         eq: (col: string, v: string) => ((col === 'id' ? (f.id = v) : (f.user = v)), q),
         contains: (_c: string, v: string[]) => ((f.hashes = v), q),
         insert: (v: Partial<Saved>) => ((f.insert = v), q),
         update: (v: Partial<Saved>) => ((f.update = v), q),
         maybeSingle: () => Promise.resolve(run()),
         then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok)
      };
      return q;
   };
   return { svc: { from }, rows, kept };
};
/** Every web call the code makes, answered here: nothing leaves the test. */
const withFetch = async (ok: boolean, run: (calls: string[]) => Promise<void>) => {
   const real = globalThis.fetch;
   const calls: string[] = [];
   globalThis.fetch = ((input: string | URL | Request) => {
      calls.push(String(input instanceof Request ? input.url : input));
      return Promise.resolve(new Response(JSON.stringify(ok ? { ok: true, result: { message_id: 7 } } : { ok: false, description: 'no' }), { status: ok ? 200 : 400 }));
   }) as typeof fetch;
   try {
      await run(calls);
   } finally {
      globalThis.fetch = real;
   }
};
const look = () => receiptFind({ words: WORDS, photos: seenOnPhoto }, FROM);
const SEND = { userId: 'u1', who: 'Ana', chat: '-100', hashes: ['h1'], uploads: [{ name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1]) }] };

Deno.test('told once, with the photo; the same photo again is not told again', async () => {
   const { svc, rows, kept } = db();
   await withFetch(true, async (calls) => {
      assertEquals(await tellReceiptBets(svc, look, SEND), 'told');
      // Its place is kept; a sure find asks for nobody (only "May be betting, please look" does).
      assertEquals([kept.length, kept[0].kind, kept[0].asks], [1, 'bets', undefined]);
      assertEquals([rows.length, rows[0].hashes, typeof rows[0].told_at], [1, ['h1'], 'string']);
      assert(calls.some((u) => u.endsWith('/sendMessage')) && calls.some((u) => u.endsWith('/sendPhoto')));
      const before = calls.length;
      assertEquals(await tellReceiptBets(svc, look, SEND), 'before');
      assertEquals([calls.length, rows.length], [before, 1]);
      // Another photo is another post.
      assertEquals(await tellReceiptBets(svc, look, { ...SEND, hashes: ['h2'] }), 'told');
      assertEquals(rows.length, 2);
      // An old one sent together with a new one is told: the new one is news.
      assertEquals(await tellReceiptBets(svc, look, { ...SEND, hashes: ['h1', 'h3'] }), 'told');
   });
});

Deno.test('a post that reached nobody is tried again with the same row', async () => {
   const { svc, rows } = db();
   await withFetch(false, async () => assertEquals(await tellReceiptBets(svc, look, SEND), 'failed'));
   assertEquals([rows.length, rows[0].told_at], [1, null]);
   await withFetch(true, async () => assertEquals(await tellReceiptBets(svc, look, SEND), 'told'));
   assertEquals([rows.length, typeof rows[0].told_at], [1, 'string']);
});

Deno.test('nothing found = nothing saved or sent; a surprise never gets out', async () => {
   const { svc, rows } = db();
   await withFetch(true, async (calls) => {
      assertEquals(await tellReceiptBets(svc, () => null, SEND), 'none');
      assertEquals([rows.length, calls.length], [0, 0]);
      assertEquals(await tellReceiptBets(db({ broken: true }).svc, look, SEND), 'failed');
      assertEquals(
         await tellReceiptBets(
            svc,
            () => {
               throw new Error('odd data');
            },
            SEND
         ),
         'failed'
      );
   });
});

Deno.test('the test door only takes a file in somebody’s own folder', async () => {
   for (const p of ['../x.jpg', 'a/b.jpg', '00000000-0000-0000-0000-0000000000c1/../x.jpg', '00000000-0000-0000-0000-0000000000c1/a/b.jpg'])
      assertEquals(await tryReceiptBets({}, p), { ok: false, error: 'bad path' }, p);
});
