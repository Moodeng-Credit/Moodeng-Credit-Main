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
   assertEquals(await photoRelevance(svc, { mime: 'application/pdf', bytes: new Uint8Array([1]) }), { keep: true, category: 'file' });
   assertEquals(await photoRelevance(svc, { mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8]) }), { keep: true, category: 'unchecked' });
});

Deno.test('categoryFromText reads whole and cut-off replies', () => {
   assertEquals(categoryFromText('{"category": "screenshot"}'), 'screenshot');
   assertEquals(categoryFromText('{"category": "payment_proof", "why": "a GCash rec'), 'payment_proof');
   assertEquals(categoryFromText('{"categ'), null);
   assertEquals(categoryFromText(''), null);
});

// ── Google can't look: DeepSeek gives the label ──────────────────────────────────────────────────────────────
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

Deno.test('Google answers: DeepSeek never sees the photo', async () => {
   assertEquals(await look({ google: 200, word: 'payslip', deepseek: 'id' }), { keep: true, category: 'payslip', asked: ['google'] });
   assertEquals(await look({ google: 200, word: 'meme_or_sticker' }), { keep: false, category: 'meme_or_sticker', asked: ['google'] });
   assertEquals(await look({ google: 400, deepseek: 'id' }), { keep: true, category: 'unsorted', asked: ['google'] });
});

Deno.test('Google out of credit or not answering: DeepSeek names it', async () => {
   for (const google of [402, 429, 503, 'down'] as const) {
      assertEquals(await look({ google, deepseek: 'money_history' }), { keep: true, category: 'money_history', asked: ['google', 'deepseek'] });
   }
});

Deno.test('a photo DeepSeek calls a selfie or a meme is still kept', async () => {
   assertEquals(await look({ google: 402, deepseek: 'person_photo' }), { keep: true, category: 'person_photo', asked: ['google', 'deepseek'] });
});

Deno.test('neither can say, no key, or switched off: it waits', async () => {
   for (const o of [{ deepseek: 402 }, { deepseek: 'a cat' }] as Array<Partial<Look>>) {
      const r = await look({ google: 402, ...o });
      assertEquals([r.keep, r.category], [true, 'unchecked']);
   }
   assertEquals(await look({ google: 402, deepseek: 'id', off: true }), { keep: true, category: 'unchecked', asked: ['google'] });
   assertEquals(await look({ google: 402, deepseek: 'id', key: false }), { keep: true, category: 'unchecked', asked: ['google'] });
   // DeepSeek does not take an iPhone's HEIC.
   assertEquals(await look({ google: 402, deepseek: 'id', photo: { ...JPEG, mime: 'image/heic' } }), { keep: true, category: 'unchecked', asked: ['google'] });
});
