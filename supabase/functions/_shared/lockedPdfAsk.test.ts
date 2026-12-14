import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import {
   awaitingUnlock,
   isLockedPdf,
   lockedPdfText,
   looksLikePassword,
   passwordGuesses,
   passwordTriable,
   SCREENSHOTS_TEXT
} from './lockedPdfAsk.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const LOCKED = bytes('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 5 0 R >>\n%%EOF');
const OPEN = bytes('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');

Deno.test('locked PDF: by its bytes, whatever the type or name says', () => {
   assert(isLockedPdf({ name: 'statement.pdf', mime: 'application/pdf', bytes: LOCKED }));
   assert(isLockedPdf({ name: 'file', mime: 'application/octet-stream', bytes: LOCKED }));
   assert(!isLockedPdf({ name: 'statement.pdf', mime: 'application/pdf', bytes: OPEN }));
   assert(!isLockedPdf({ name: 'photo.jpg', mime: 'image/jpeg', bytes: bytes('\xff\xd8\xff /Encrypt ') }));
});

Deno.test('the ask: the password, or open it and send screenshots in this chat — in their language', () => {
   for (const lang of ['en', 'fil', 'id'] as const) {
      const text = lockedPdfText('Maria Santos', lang);
      assert(text.startsWith('H'), lang);
      assert(text.includes('Maria') && !text.includes('Santos'), lang);
      assert(!text.includes('ilovepdf'), lang);
      assert(text.includes('1️⃣') && text.includes('2️⃣') && text.includes('📸'), lang);
      assert(/screenshot/i.test(SCREENSHOTS_TEXT[lang]), lang);
   }
   assert(lockedPdfText('Maria', 'en').includes('password'));
   assert(lockedPdfText('Maria', 'en').includes('screenshots of every page here in this chat'));
});

Deno.test('a password is tried for 2 days after the ask, even after a ❌', () => {
   const now = Date.parse('2026-11-30T12:00:00Z');
   const asked = (h: number) => ({ grade: { pdf_unlock_asked_at: new Date(now - h * 3_600_000).toISOString() } });
   assertEquals(passwordTriable(asked(1), now), true);
   assertEquals(passwordTriable({ ...asked(1), team_decision: 'not_fit' } as never, now), true);
   assertEquals(passwordTriable(asked(49), now), false);
   assertEquals(passwordTriable(null, now), false);
});

Deno.test('replies are copied for 2 days after the ask, not after a ❌', () => {
   const now = Date.parse('2026-11-30T12:00:00Z');
   const asked = (h: number) => ({ team_decision: null, grade: { pdf_unlock_asked_at: new Date(now - h * 3_600_000).toISOString() } });
   assertEquals(awaitingUnlock(asked(1), now), true);
   assertEquals(awaitingUnlock(asked(47), now), true);
   assertEquals(awaitingUnlock(asked(49), now), false);
   assertEquals(awaitingUnlock({ ...asked(1), team_decision: 'not_fit' }, now), false);
   assertEquals(awaitingUnlock({ team_decision: null, grade: {} }, now), false);
   assertEquals(awaitingUnlock(null, now), false);
});

Deno.test('passwordGuesses: whole reply, after "password", each word', () => {
   assertEquals(passwordGuesses('abc12345'), ['abc12345']);
   const g = passwordGuesses('the password is "abc12345" po');
   assertEquals(g.includes('abc12345'), true);
   assertEquals(g.length <= 8, true);
   assertEquals(passwordGuesses('ok'), []);
});

Deno.test('looksLikePassword: one word with a digit', () => {
   assertEquals(looksLikePassword('abc12345'), true);
   assertEquals(looksLikePassword('About the 15,000. Thru cash.'), false);
   assertEquals(looksLikePassword('okay'), false);
   assertEquals(looksLikePassword('09171234567'), false);
   assertEquals(looksLikePassword('+639171234567'), false);
   assertEquals(looksLikePassword('01151990'), true);
   assertEquals(looksLikePassword('15000'), false);
   assertEquals(looksLikePassword('15,000'), false);
});
