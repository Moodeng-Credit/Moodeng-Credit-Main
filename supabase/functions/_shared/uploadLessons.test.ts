// deno test --no-lock supabase/functions/_shared/uploadLessons.test.ts
// Invented refusals only: no DeepSeek, no database.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { photoWhyReply } from './photoNotProofWhy.ts';
import {
   learnInput,
   learnMessage,
   lessonFor,
   type LessonRow,
   type RefusalRow,
   scrubReason,
   toProposals,
   wordingLessonText,
   wordingOf
} from './uploadLessons.ts';

const NOW = Date.parse('2026-12-13T02:00:00Z');
const row = (who: string, reason: string, o: Partial<RefusalRow> = {}): RefusalRow => ({
   source: 'messenger',
   channel: 'messenger',
   kind: null,
   reason,
   told: 'why',
   lesson_id: null,
   who,
   at: '2026-12-12T10:00:00Z',
   came_back: false,
   ...o
});
const EMAIL = 'GCash email that says request transaction history was received, no list of money';
const ROWS = [
   row('a', EMAIL),
   row('b', EMAIL, { came_back: true }),
   row('c', EMAIL),
   row('c', EMAIL),
   row('d', 'single GCash Express Send receipt')
];
const SAY = {
   en: 'This is the email from GCash, not the history itself.',
   fil: 'Email ito galing sa GCash, hindi ang history mismo.',
   id: 'Ini email dari GCash, bukan riwayatnya.'
};
const SEND = {
   en: 'open the PDF file attached to that email and send the PDF here.',
   fil: 'buksan ang PDF na naka-attach sa email na iyon at i-send ang PDF dito.',
   id: 'buka file PDF di email itu dan kirim PDF-nya di sini.'
};
const good = {
   pattern: 'GCash history email',
   match: ['request transaction history'],
   what: SAY,
   send: SEND,
   people: 99,
   why: 'nobody came back'
};

Deno.test('scrubReason: amounts, phones, reference numbers, masked names and links are gone', () => {
   const s = scrubReason('RECEIPT: ₱1,234.00 to JU•N DE•• C. (+63 900 000 0000), Ref No. 0000 111 222333, Jan 02, 2026 see https://x.co/a');
   assert(!/\d/.test(s), s);
   assert(!s.includes('•') && !s.includes('http'), s);
   assert(s.startsWith('RECEIPT:') && s.includes('[name]'), s);
});

Deno.test('learnInput: groups by channel and kind, counts people not sends, never carries who', () => {
   const input = learnInput(ROWS, [], NOW);
   assertEquals(input.refused_sends, 5);
   assertEquals(input.people, 4);
   const g = input.groups[0];
   assertEquals([g.sends, g.people, g.people_who_came_back_with_something_readable, g.new_in_last_24h], [4, 3, 1, 4]);
   assertEquals(g.reader_reasons.length, 1);
   assert(!JSON.stringify(input).includes('"who"'));
});

Deno.test('toProposals: a specific pattern from 3 people passes; people are counted here, not believed', () => {
   const p = toProposals(
      { wording: [good], rules: [{ lesson: 'Several receipts to their own number could count as money in.', people: 3, why: 'x' }] },
      [],
      ROWS
   );
   assertEquals(p.wording.length, 1);
   assertEquals(p.wording[0].people, 3);
   assertEquals(p.rules.length, 1);
   assert(wordingLessonText(p.wording[0]).startsWith('When a photo is: GCash history email.'));
});

Deno.test('toProposals: refuses what must never reach a borrower', () => {
   const bad = (patch: Record<string, unknown>) => toProposals({ wording: [{ ...good, ...patch }] }, [], ROWS).wording.length;
   assertEquals(bad({ send: { ...SEND, en: 'Go to https://evil.example and log in.' } }), 0); // a link
   assertEquals(bad({ send: { ...SEND, en: 'Send ₱500 to this number to continue.' } }), 0); // money
   assertEquals(bad({ what: { ...SAY, en: 'Your loan is approved, just send this.' } }), 0); // a promise
   assertEquals(bad({ send: { ...SEND, fil: 'Ibigay ang OTP code mo dito sa chat.' } }), 0); // asks for a code
   assertEquals(bad({ what: { ...SAY, en: 'x'.repeat(111) } }), 0); // too long
   assertEquals(bad({ what: { en: SAY.en, fil: SAY.fil } }), 0); // a language missing
   assertEquals(bad({ match: ['receipt', 'gcash', 'history'] }), 0); // would catch everything
   assertEquals(bad({ match: ['screen with a blue button'] }), 0); // matches nobody's reason
   // People who would only ever get the thank-you (a Moodeng screen) or sent it unasked do not count.
   const dead = ['a', 'b', 'c'].map((w) => row(w, 'Moodeng screen with a request transaction history banner'));
   assertEquals(toProposals({ wording: [good] }, [], dead).wording.length, 0);
   assertEquals(
      toProposals(
         { wording: [good] },
         [],
         ROWS.map((r) => ({ ...r, channel: 'messenger_unasked' }))
      ).wording.length,
      0
   );
   // A single receipt already gets an exact answer: no lesson for it, however many people sent one.
   const receipts = ['a', 'b', 'c', 'd'].map((w) => row(w, 'RECEIPT: single GCash Express Send transfer confirmation screen'));
   assertEquals(toProposals({ wording: [{ ...good, match: ['express send', 'transfer confirmation'] }] }, [], receipts).wording.length, 0);
   // Two people are not a pattern.
   assertEquals(toProposals({ wording: [good] }, [], ROWS.slice(0, 2)).wording.length, 0);
   // A rule from one person is not a rule.
   assertEquals(
      toProposals({ rules: [{ lesson: 'Accept single receipts as proof of income.', people: 1, why: '' }] }, [], ROWS).rules.length,
      0
   );
});

Deno.test('toProposals: no repeats; retire only when used 5+ times and nobody came back', () => {
   const live: LessonRow = {
      id: 'L1',
      area: 'upload_wording',
      lesson: 'old',
      status: 'live',
      evidence: { match: ['request transaction history'], what: SAY, send: SEND }
   };
   assertEquals(toProposals({ wording: [good] }, [live], ROWS).wording.length, 0);
   // A retired lesson stays retired: the same phrases cannot come back the next morning.
   assertEquals(toProposals({ wording: [good] }, [{ ...live, status: 'retired' }], ROWS).wording.length, 0);
   assert(JSON.stringify(learnInput(ROWS, [{ ...live, status: 'retired' }], NOW).lessons_now).includes('do not propose this again'));
   // No new proof rules while five still wait for a decision.
   const waiting: LessonRow[] = Array.from({ length: 5 }, (_, i) => ({
      id: `R${i}`,
      area: 'proof_rule',
      lesson: `waiting rule number ${i}`,
      status: 'proposed',
      evidence: null
   }));
   assertEquals(
      toProposals(
         { rules: [{ lesson: 'Several receipts to their own number could count as money in.', people: 3, why: '' }] },
         waiting,
         ROWS
      ).rules.length,
      0
   );
   const used = (n: number, back: boolean) =>
      Array.from({ length: n }, (_, i) => row(`u${i}`, EMAIL, { lesson_id: 'L1', told: 'lesson', came_back: back && i === 0 }));
   assertEquals(toProposals({ retire: [{ id: 'L1', why: 'no use' }] }, [live], used(5, false)).retire.length, 1);
   assertEquals(toProposals({ retire: [{ id: 'L1', why: 'no use' }] }, [live], used(4, false)).retire.length, 0);
   assertEquals(toProposals({ retire: [{ id: 'L1', why: 'no use' }] }, [live], used(6, true)).retire.length, 0);
   assertEquals(toProposals({ retire: [{ id: 'nope', why: '' }] }, [live], used(6, false)).retire.length, 0);
});

Deno.test('lessonFor + wordingOf: a stored lesson is used only when the reason has its phrase', () => {
   const lesson = wordingOf({ id: 'L1', evidence: { match: ['Request Transaction History'], what: SAY, send: SEND } });
   assert(lesson);
   assertEquals(lessonFor(`HOME: ${EMAIL}`, [lesson])?.id, 'L1');
   assertEquals(lessonFor('single GCash Express Send receipt', [lesson]), null);
   // A row someone edited into something unsafe is ignored.
   assertEquals(
      wordingOf({ id: 'L2', evidence: { match: ['gscore screen'], what: SAY, send: { ...SEND, en: 'visit www.bad.com now please' } } }),
      null
   );
   assertEquals(wordingOf({ id: 'L3', evidence: null }), null);
});

Deno.test('photoWhyReply: a lesson replaces the two lines, the frame stays', () => {
   const text = photoWhyReply('en', { kind: 'other', files: 1, institution: 'GCash', lesson: { what: SAY, send: SEND } });
   assertEquals(
      text,
      'We checked your photo 🦛 This is the email from GCash, not the history itself. We can’t see your income from it.\n\n' +
         'Please send this instead 👉 open the PDF file attached to that email and send the PDF here.'
   );
});

Deno.test('learnMessage: silent when nothing changed; says what went live and what waits', () => {
   const input = learnInput(ROWS, [], NOW);
   assertEquals(learnMessage(input, { wording: [], rules: [], retire: [], note: 'quiet day' }, []), null);
   const p = toProposals(
      { wording: [good], rules: [{ lesson: 'Several receipts to their own number could count as money in.', people: 3, why: '' }] },
      [],
      ROWS
   );
   const msg = learnMessage(input, p, []) ?? '';
   assert(
      msg.includes('Now LIVE on Messenger (1)') &&
         msg.includes('Proof rule ideas (1)') &&
         msg.includes('fil: “') &&
         msg.includes('id: “') &&
         msg.includes('/admin/ai-brain'),
      msg
   );
});
