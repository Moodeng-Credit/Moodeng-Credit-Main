import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { categoryFromText, KEEP, keepCategory, photoRelevance, readCategory } from './messengerAttachmentRelevance.ts';

Deno.test('readCategory accepts only our categories', () => {
   assertEquals(readCategory({ category: 'payslip' }), 'payslip');
   assertEquals(readCategory({ category: 'wallet_screen' }), 'wallet_screen');
   // One word for payslips and wallet balances alike until 2026-12-19.
   assertEquals(readCategory({ category: 'proof_of_income' }), null);
   assertEquals(readCategory({ category: ' Meme_or_Sticker ' }), 'meme_or_sticker');
   assertEquals(readCategory({ category: 'cat picture' }), null);
   assertEquals(readCategory(null), null);
   assertEquals(readCategory('id'), null);
});

Deno.test('documents, IDs, receipts and screenshots are kept; selfies, memes and random photos are not', () => {
   assertEquals(
      KEEP.filter((c) => !keepCategory(c)),
      []
   );
   assertEquals(
      ['person_photo', 'meme_or_sticker', 'other_photo'].map((c) => keepCategory(c as never)),
      [false, false, false]
   );
});

Deno.test('files skip the AI look; no key means keep', async () => {
   const svc = { rpc: () => Promise.resolve({ data: null }) };
   assertEquals(await photoRelevance(svc, { mime: 'application/pdf', bytes: new Uint8Array([1]) }), { keep: true, category: 'file', second: null });
   assertEquals(await photoRelevance(svc, { mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8]) }), { keep: true, category: 'unchecked', second: null });
});

Deno.test('categoryFromText reads whole and cut-off replies', () => {
   assertEquals(categoryFromText('{"category": "screenshot"}'), 'screenshot');
   assertEquals(categoryFromText('{"category": "payment_proof", "why": "a GCash rec'), 'payment_proof');
   assertEquals(categoryFromText('{"categ'), null);
   assertEquals(categoryFromText(''), null);
});

// ── Two AIs look ──────────────────────────────────────────────────────────────
const JPEG = { mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) };
type Look = { google: number | 'down'; word?: string; deepseek?: string | number; off?: boolean; key?: boolean; photo?: typeof JPEG };

const look = async (o: Look) => {
   const asked: string[] = [];
   const q: Record<string, unknown> = { maybeSingle: () => Promise.resolve({ data: o.off ? { value: 'off' } : null, error: null }) };
   for (const k of ['select', 'eq']) q[k] = () => q;
   const svc = { from: () => q, rpc: () => Promise.resolve({ data: 'key' }) };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string) => {
      if (String(url).includes('deepseek')) {
         asked.push('deepseek');
         if (typeof o.deepseek === 'number') return Promise.resolve(new Response('no', { status: o.deepseek }));
         const content = JSON.stringify({ category: o.deepseek });
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] })));
      }
      asked.push('google');
      if (o.google === 'down') return Promise.reject(new Error('timed out'));
      const text = JSON.stringify({ category: o.word });
      return Promise.resolve(new Response(o.google === 200 ? JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) : 'no', { status: o.google }));
   }) as typeof fetch;
   if (o.key !== false) Deno.env.set('DEEPSEEK_API_KEY', 'k');
   try {
      return { ...(await photoRelevance(svc, o.photo ?? JPEG)), asked };
   } finally {
      globalThis.fetch = real;
      Deno.env.delete('DEEPSEEK_API_KEY');
   }
};

const said = async (o: Look) => {
   const { keep, category, second } = await look(o);
   return [keep, category, second];
};

Deno.test('both answer: both labels are kept, so the team sees when they differ', async () => {
   assertEquals(await said({ google: 200, word: 'payslip', deepseek: 'payslip' }), [true, 'payslip', 'payslip']);
   assertEquals(await said({ google: 200, word: 'payslip', deepseek: 'id' }), [true, 'payslip', 'id']);
});

Deno.test('a photo is left out only when neither AI wants it', async () => {
   assertEquals(await said({ google: 200, word: 'meme_or_sticker', deepseek: 'other_photo' }), [false, 'meme_or_sticker', 'other_photo']);
   assertEquals(await said({ google: 200, word: 'other_photo', deepseek: 'payslip' }), [true, 'other_photo', 'payslip']);
   // DeepSeek down: Google decides, as before.
   assertEquals(await said({ google: 200, word: 'meme_or_sticker', deepseek: 402 }), [false, 'meme_or_sticker', null]);
});

Deno.test('Google down, or no word of ours: DeepSeek names it, alone, and the photo is always kept', async () => {
   for (const google of [400, 402, 429, 503, 'down'] as const) {
      assertEquals(await said({ google, deepseek: 'money_history' }), [true, 'money_history', null]);
   }
   assertEquals(await said({ google: 200, word: 'a cat', deepseek: 'bill' }), [true, 'bill', null]);
   assertEquals(await said({ google: 402, deepseek: 'person_photo' }), [true, 'person_photo', null]);
});

Deno.test('neither can say: it waits', async () => {
   assertEquals(await said({ google: 402, deepseek: 402 }), [true, 'unchecked', null]);
   assertEquals(await said({ google: 402, deepseek: 'a cat' }), [true, 'unchecked', null]);
   assertEquals(await said({ google: 400, deepseek: 503 }), [true, 'unsorted', null]);
});

Deno.test('switched off, no key, or an iPhone HEIC: DeepSeek never sees the photo', async () => {
   for (const o of [{ off: true }, { key: false }, { photo: { ...JPEG, mime: 'image/heic' } }]) {
      assertEquals(await look({ google: 200, word: 'id', deepseek: 'bill', ...o }), { keep: true, category: 'id', second: null, asked: ['google'] });
   }
});
