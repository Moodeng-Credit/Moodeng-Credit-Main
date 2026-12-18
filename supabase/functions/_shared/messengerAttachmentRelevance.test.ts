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
