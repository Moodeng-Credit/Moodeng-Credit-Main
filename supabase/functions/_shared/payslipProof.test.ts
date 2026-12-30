import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { chatDateFlag, chatFitsNote, onlyAiStamp, otherSlipInChat, originalPhotoQuestion, pairAnswers, parseSourceRead, payslipProofQuestions, photoAnswerPath, slipEnds, sourceDateFlag, sourceLine } from './incomeDocs.ts';
import { awaitIdFor, docsReply, questionLine } from './messengerIncomeDocReply.ts';

// Made-up borrower; no real data.
const UID = '11111111-2222-3333-4444-555555555555';

Deno.test('payslip proof questions: edit question first, then the chat screenshot, in their language', () => {
   const ph = payslipProofQuestions('Philippines');
   assertEquals(ph.map((q) => [q.id, q.kind]), [['p1', 'text'], ['p2', 'photo']]);
   assertStringIncludes(ph[0].en, 'edit or enhance');
   for (const m of ['Philippines', 'Indonesia'] as const) assertStringIncludes(payslipProofQuestions(m)[0].local ?? '', 'Remini');
   assertStringIncludes(ph[1].en, 'the email, the chat, or your company’s payslip page');
   assertStringIncludes(ph[1].local ?? '', 'payslip');
   assertStringIncludes(payslipProofQuestions('Indonesia')[1].local ?? '', 'slip gaji');
});

Deno.test('an AI stamp alone: the original is asked for, as new files; an AI maker’s name is not that', () => {
   const f = (...codes: string[]) => codes.map((code) => ({ code }));
   assertEquals([onlyAiStamp(f('ai_label', 'story_mismatch')), onlyAiStamp(f('ai_label', 'ai_generator')), onlyAiStamp(f('ai_image_size')), onlyAiStamp([])], [true, false, false, false]);
   for (const m of ['Philippines', 'Indonesia'] as const) {
      const q = originalPhotoQuestion(m);
      assertEquals([q.id, q.kind], ['p8', 'file']);
      for (const text of [q.en, q.local ?? '']) {
         assertStringIncludes(text, 'Remini');
         assert(!/fake|fraud|peke|palsu/i.test(text), text);
      }
   }
});

Deno.test('photo answer path: only from their own folder', () => {
   assertEquals(photoAnswerPath(`photo:${UID}/answers/a.jpg`, UID), `${UID}/answers/a.jpg`);
   assertEquals(photoAnswerPath('photo:someone-else/a.jpg', UID), null);
   assertEquals(photoAnswerPath(`photo:${UID}/../x/a.jpg`, UID), null);
   assertEquals(photoAnswerPath('yes I did', UID), null);
   assertEquals(photoAnswerPath(null, UID), null);
});

Deno.test('chat date vs pay period: sent on the first day of a 15-day period is red', () => {
   const f = sourceDateFlag('2026-10-15', '2026-10-30');
   assertEquals(f?.code, 'payslip_sent_before_period_end');
   assertEquals(f?.severity, 'red');
   assertStringIncludes(f!.detail, '15 days BEFORE');
});

Deno.test('chat date vs pay period: a day or two before payday is normal, after is fine', () => {
   assertEquals(sourceDateFlag('2026-10-28', '2026-10-30')?.severity, 'info');
   assertEquals(sourceDateFlag('2026-10-30', '2026-10-30'), null);
   assertEquals(sourceDateFlag('2026-11-02', '2026-10-30'), null);
   assertEquals(sourceDateFlag(null, '2026-10-30'), null);
   assertEquals(sourceDateFlag('2026-10-15', null), null);
});

Deno.test('source read: cleans what the model sent', () => {
   assertEquals(parseSourceRead({ sent_date: '2026-10-15', shows_payslip: true, notes: ' Looks like recruitment. ' }), {
      sent_date: '2026-10-15',
      shown_end: null,
      shows_payslip: true,
      notes: 'Looks like recruitment.'
   });
   assertEquals(parseSourceRead({ sent_date: 'Oct 15', shows_payslip: 'yes', shown_end: '2026-13-45' }), { sent_date: null, shows_payslip: false, shown_end: null, notes: '' });
   assertEquals(parseSourceRead(null), { sent_date: null, shows_payslip: false, shown_end: null, notes: '' });
});

Deno.test('team line: red date first, unreadable says so', () => {
   const flag = sourceDateFlag('2026-10-15', '2026-10-30');
   const line = sourceLine({ sent_date: '2026-10-15', shows_payslip: true, notes: '' }, flag);
   assertStringIncludes(line, '🔴');
   assertStringIncludes(sourceLine({ sent_date: '2026-11-01', shows_payslip: true, notes: '' }, null), '✅');
   assertStringIncludes(sourceLine({ sent_date: null, shows_payslip: false, notes: '' }, null), 'No payslip visible');
   assertStringIncludes(sourceLine(null, null), 'couldn’t read');
});

Deno.test('photo answers show as a screenshot, not a storage path', () => {
   const [p1, p2] = payslipProofQuestions('Philippines');
   const pairs = pairAnswers([p1, p2], [
      { id: 'p1', a: 'No', at: '', via: 'page' },
      { id: 'p2', a: `photo:${UID}/answers/a.jpg`, at: '', via: 'page' }
   ]);
   assertEquals(pairs.map((p) => p.answer), ['No', '📸 sent a screenshot']);
});

Deno.test('Messenger: a photo question points to /documents and the bot does not wait for a reply', () => {
   const [p1, p2] = payslipProofQuestions('Philippines');
   assertStringIncludes(questionLine(p2, 'en'), 'moodeng.app/documents');
   assertStringIncludes(questionLine(p2, 'fil'), 'Dito mo i-add ang photo');
   assertStringIncludes(questionLine(p2, 'en'), 'Add the photo here');
   assertEquals(awaitIdFor(p1), 'p1');
   assertEquals(awaitIdFor(p2), null);
   const doc = { id: 'd', status: 'done', decision: null, verdict: 'looks_good', questions: [p1, p2], answers: [{ id: 'p1' }], messenger_asked_at: null, messenger_asked_id: null };
   const r = docsReply(doc, 'en');
   assertEquals(r.asks, null);
   assert(r.text.includes('screenshot'));
});

Deno.test('approved by itself: the payslip questions stay open on Messenger; a team decision closes them', async () => {
   const { questionsOpen } = await import('./messengerIncomeDocReply.ts');
   const [p1, p2] = payslipProofQuestions('Philippines');
   const base = { id: 'd', status: 'done', verdict: 'looks_good', questions: [p1, p2], answers: [], messenger_asked_at: null, messenger_asked_id: null };
   const auto = docsReply({ ...base, decision: 'approved', decided_by: 'auto ($40 step)' }, 'en');
   assert(auto.text.startsWith('Your proof of income is approved ✅ One quick question'));
   assertEquals(auto.asks, 'p1');
   const team = docsReply({ ...base, decision: 'approved', decided_by: 'george' }, 'en');
   assertEquals(team, { text: 'Your proof of income is approved ✅', asks: null });
   assert(questionsOpen({ decision: null, decided_by: null }));
   assert(questionsOpen({ decision: 'approved', decided_by: 'auto (AI lend x3, score 80)' }));
   assert(!questionsOpen({ decision: 'declined', decided_by: 'auto' }));
});

// The chat can show an older payslip than the one they sent us (their two halves of a month came on two days).
Deno.test('a chat with another payslip in it says nothing against ours', () => {
   const read = { sent_date: '2026-10-18', shows_payslip: true, shown_end: '2026-10-15', notes: '' };
   assertEquals(otherSlipInChat(read, '2026-10-31'), true);
   assertEquals(chatDateFlag(read, '2026-10-31'), null);
   const line = sourceLine(read, chatDateFlag(read, '2026-10-31'), '2026-10-31');
   assertEquals(line.includes('not the one they sent us'), true);
});

Deno.test('the same payslip, or a period nobody could read, is held against ours as before', () => {
   const same = { sent_date: '2026-10-15', shows_payslip: true, shown_end: '2026-10-30', notes: '' };
   assertEquals(chatDateFlag(same, '2026-10-30')?.severity, 'red');
   assertEquals(chatDateFlag({ ...same, shown_end: null }, '2026-10-30')?.severity, 'red');
});

Deno.test('another payslip sent before ITS period ended is still red', () => {
   assertEquals(chatDateFlag({ sent_date: '2026-10-01', shows_payslip: true, shown_end: '2026-10-15', notes: '' }, '2026-10-31')?.severity, 'red');
});

// Two payslips sent together, and an email about the first one with a closed PDF in it (2026-12-29): the send date was held
// against the newest payslip, got a red flag, and the AI said no.
const TWO = ['2026-12-05', '2026-11-20'];
const EMAIL = { sent_date: '2026-11-30', shows_payslip: false, shown_end: null, payout_date: '2026-11-30', notes: '' };

Deno.test('several payslips: a send date that fits any of them is no red flag', () => {
   assertEquals(chatDateFlag(EMAIL, TWO), null);
   // The payday it names is a help, not a must.
   assertEquals(chatDateFlag({ ...EMAIL, payout_date: undefined }, TWO), null);
   assertEquals(chatDateFlag({ ...EMAIL, sent_date: '2026-11-18' }, TWO)?.severity, 'info');
   assertEquals(chatDateFlag({ ...EMAIL, sent_date: null }, TWO), null);
   // Before even the first one was over: still red.
   const early = chatDateFlag({ ...EMAIL, sent_date: '2026-11-10' }, TWO);
   assertEquals(early?.severity, 'red');
   assertStringIncludes(early!.detail, '2026-11-20');
});

Deno.test('one payslip sent early stays red, also when the message names its payday or another one', () => {
   for (const payout_date of [undefined, '2026-11-30', '2026-12-05', '2026-12-15']) {
      const read = { ...EMAIL, payout_date };
      assertEquals(chatDateFlag(read, ['2026-12-05'])?.severity, 'red');
      assertEquals(chatDateFlag(read, slipEnds({ period_end: '2026-12-05', slips: [{ period_end: '2026-12-05' }] } as never))?.severity, 'red');
   }
});

Deno.test('the last days a chat is held against: every payslip’s own, else the paper’s', () => {
   const doc = (period_end: string | null, ...ends: Array<string | null>) => ({ period_end, slips: ends.map((e) => ({ period_end: e })) }) as never;
   assertEquals(slipEnds(doc('2026-12-05', '2026-11-20', '2026-12-05', '2026-12-05')), TWO);
   assertEquals(slipEnds(doc('2026-12-05', '2026-12-05')), ['2026-12-05']);
   assertEquals(slipEnds(doc('2026-12-05', null, 'Nov 20ish', '2026-12-05')), ['2026-12-05']);
   assertEquals(slipEnds({ period_end: '2026-12-05' } as never), ['2026-12-05']);
   assertEquals(slipEnds(doc(null)), []);
});

Deno.test('several payslips: the team and the AI hear which one the date fits, and that it proves nothing about the newer one', () => {
   const line = sourceLine(EMAIL, chatDateFlag(EMAIL, TWO), TWO);
   assert(!line.includes('🔴') && !line.includes('after the pay period ended'), line);
   assertStringIncludes(line, 'fits the one up to 2026-11-20');
   assertStringIncludes(line, 'says nothing about the one up to 2026-12-05');
   // The message names the first payday, sent on again later: it is still about the first one.
   assertStringIncludes(chatFitsNote({ ...EMAIL, sent_date: '2026-12-16' }, TWO)?.text ?? '', 'up to 2026-11-20, so');
   // The newest one was over too, one payslip, a red date, no date: nothing to add.
   assertEquals(chatFitsNote({ ...EMAIL, sent_date: '2026-12-16', payout_date: '2026-12-15' }, TWO), null);
   assertEquals([chatFitsNote(EMAIL, ['2026-12-05']), chatFitsNote({ ...EMAIL, sent_date: '2026-11-10' }, TWO), chatFitsNote({ ...EMAIL, sent_date: null }, TWO)], [null, null, null]);
});

Deno.test('several payslips: the chat seems to show the newer one before it was over: no red flag, but a person looks', () => {
   const read = { ...EMAIL, shows_payslip: true, shown_end: '2026-12-05' };
   assertEquals(chatDateFlag(read, TWO), null);
   assertEquals(chatFitsNote(read, TWO)?.look, true);
   assertStringIncludes(sourceLine(read, null, TWO), '🟠 They sent 2 payslips');
   // An older payslip than both of theirs, sent when it was over: nothing against theirs.
   const older = { ...EMAIL, sent_date: '2026-10-18', payout_date: undefined, shows_payslip: true, shown_end: '2026-10-15' };
   assertEquals([otherSlipInChat(older, TWO), chatDateFlag(older, TWO)], [true, null]);
   assertStringIncludes(sourceLine(older, null, TWO), 'not one of those they sent us');
});

Deno.test('source read: the payday written in the message is kept, anything else is not', () => {
   assertEquals(parseSourceRead({ payout_date: '2026-11-30' }).payout_date, '2026-11-30');
   assertEquals(['payout_date' in parseSourceRead({ payout_date: null }), 'payout_date' in parseSourceRead({ payout_date: 'Nov 30' })], [false, false]);
});
