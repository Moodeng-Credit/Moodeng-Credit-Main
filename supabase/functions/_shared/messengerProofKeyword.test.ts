import { assertEquals } from 'jsr:@std/assert@1';

import { isProofKeyword, photoReply, prescreenReason, proofRequiredFrom } from './messengerPhotoIntake.ts';

Deno.test('PROOF keyword: the word alone, any case, a little punctuation', () => {
   for (const t of ['PROOF', 'proof', ' Proof. ', 'proofs', 'photo', 'PHOTOS!', 'litrato']) assertEquals(isProofKeyword(t), true, t);
});

Deno.test('PROOF keyword: not inside a sentence', () => {
   for (const t of ['proof of income', 'i sent the photo', 'DOCS', 'proofread', '']) assertEquals(isProofKeyword(t), false, t);
});

const H = 3_600_000;
const NOW = Date.parse('2026-11-21T12:00:00Z');
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * H).toISOString();

Deno.test('pre-screening: a photo during it (started < 24h, nothing sent yet) is proof', () => {
   assertEquals(prescreenReason({ created_at: at(2), income_files: [], status: 'open' }, 0, NOW), 'prescreen_open');
   assertEquals(prescreenReason({ created_at: at(30), income_files: [], status: 'open' }, 0, NOW), null);
   assertEquals(prescreenReason({ created_at: at(2), income_files: [], status: 'open' }, 1, NOW), null);
});

Deno.test('pre-screening: after it went in without proof, a photo is that proof (until one comes)', () => {
   assertEquals(prescreenReason({ created_at: at(100), sent_at: at(99), income_files: [], status: 'graded' }, 0, NOW), 'prescreen_skipped');
   assertEquals(prescreenReason({ created_at: at(100), sent_at: at(99), income_files: [], status: 'graded' }, 1, NOW), null);
});

Deno.test('pre-screening: within 48h after it went in with proof, a photo is more proof', () => {
   const files = [{ path: 'x' }];
   assertEquals(prescreenReason({ created_at: at(10), sent_at: at(9), income_files: files, status: 'sent' }, 0, NOW), 'prescreen_recent');
   assertEquals(prescreenReason({ created_at: at(60), sent_at: at(50), income_files: files, status: 'graded' }, 0, NOW), null);
});

Deno.test('pre-screening: an income-questions one still open waits for its proof for 7 days, even after a first photo', () => {
   assertEquals(
      prescreenReason({ created_at: at(30), income_files: [], status: 'open', intake_flow: true }, 0, NOW, true),
      'prescreen_open'
   );
   assertEquals(
      prescreenReason({ created_at: at(30), income_files: [], status: 'open', intake_flow: true }, 1, NOW, true),
      'prescreen_open'
   );
   assertEquals(prescreenReason({ created_at: at(8 * 24), income_files: [], status: 'open', intake_flow: true }, 0, NOW, true), null);
   assertEquals(prescreenReason({ created_at: at(30), income_files: [], status: 'open', intake_flow: false }, 0, NOW, true), null);
   // Switch off: today's 24-hour rule.
   assertEquals(prescreenReason({ created_at: at(30), income_files: [], status: 'open', intake_flow: true }, 0, NOW, false), null);
   assertEquals(
      prescreenReason({ created_at: at(2), income_files: [], status: 'open', intake_flow: true }, 0, NOW, false),
      'prescreen_open'
   );
});

Deno.test('proof required: statement_required on and proof_required not off', () => {
   assertEquals(
      proofRequiredFrom([
         { key: 'statement_required', value: 'on' },
         { key: 'proof_required', value: 'on' }
      ]),
      true
   );
   assertEquals(proofRequiredFrom([{ key: 'statement_required', value: 'on' }]), true);
   assertEquals(
      proofRequiredFrom([
         { key: 'statement_required', value: 'on' },
         { key: 'proof_required', value: 'off' }
      ]),
      false
   );
   assertEquals(
      proofRequiredFrom([
         { key: 'statement_required', value: 'test' },
         { key: 'proof_required', value: 'on' }
      ]),
      false
   );
   assertEquals(proofRequiredFrom(null), false);
});

Deno.test('photo reply: a waiting pre-screening gets the way back to "I sent it"', () => {
   assertEquals(photoReply('en', 1, 'photo', false).includes('continue'), false);
   const w = photoReply('en', 2, 'photo', true);
   assertEquals(w.includes('We received your 2 photos'), true);
   assertEquals(w.includes('“I sent it”') && w.includes('https://moodeng.app/continue?via=bot'), true);
   assertEquals(photoReply('fil', 1, 'file', true).includes('Na-send ko na'), true);
});
