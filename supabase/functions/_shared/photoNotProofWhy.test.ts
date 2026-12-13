// deno test --no-lock supabase/functions/_shared/photoNotProofWhy.test.ts
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { photoKindOf, photoWhyReply, walletOf } from './photoNotProofWhy.ts';

Deno.test('photoKindOf: the reader\'s reason → what the photo is', () => {
   assertEquals(photoKindOf("Two single GCash 'Express Send' transfer receipts (₱1,000.00 each), not a transaction history"), 'receipt');
   assertEquals(photoKindOf('a single Sent transfer of ₱500'), 'receipt');
   assertEquals(photoKindOf('GCash home screen, ₱120 balance, no history'), 'home');
   assertEquals(photoKindOf('a GCash QR code'), 'qr');
   assertEquals(photoKindOf('a selfie'), 'id');
   // "balance" / "screen" in the reason must not turn these into a wallet home screen.
   assertEquals(photoKindOf('Moodeng dashboard screen showing a $0 balance'), 'other');
   assertEquals(photoKindOf('GCrypto home screen, ₱0 balance, no history'), 'other');
   assertEquals(photoKindOf('an error page: something went wrong'), 'other');
   assertEquals(photoKindOf(null), 'other');
});

Deno.test('walletOf: the wallet in the photo, else the usual ones', () => {
   assertEquals(walletOf('en', 'GCash'), 'GCash');
   assertEquals(walletOf('fil', 'Maya Bank'), 'Maya');
   assertEquals(walletOf('en', null), 'GCash or Maya');
   assertEquals(walletOf('id', null), 'e-wallet atau bank kamu');
});

Deno.test('photoWhyReply: ten receipts → what they are and the one thing to send', () => {
   const text = photoWhyReply('en', { kind: 'receipt', files: 10, institution: 'GCash' });
   assertEquals(
      text,
      'We checked your 10 photos 🦛 These are single receipts: one payment each. We can’t see your income from them.\n\n' +
         'Please send this instead 👉 open GCash → Transactions → screenshot every page for the last 30 days. Send the screenshots here.'
   );
});

Deno.test('photoWhyReply: one photo, every kind and language says what to send', () => {
   for (const lang of ['en', 'fil', 'id'] as const) {
      for (const kind of ['home', 'receipt', 'qr', 'id', 'payslip', 'bill', 'other'] as const) {
         const text = photoWhyReply(lang, { kind, files: 1 });
         assert(text.includes('👉') && text.includes('30'), `${lang}/${kind}: ${text}`);
         assert(!text.includes('undefined'), `${lang}/${kind}: ${text}`);
      }
   }
   assert(photoWhyReply('en', { kind: 'home', files: 1, institution: 'Maya' }).includes('This is the Maya home screen.'));
   assert(photoWhyReply('en', { kind: 'receipt', files: 0 }).includes('your photo 🦛 This is one receipt'));
});
