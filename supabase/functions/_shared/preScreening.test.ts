import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { aboutYouFrom, buildGrade, carriedPdfRead, lockedPdfFacts, lockedPdfState, openedBefore, otherNamesFrom, verdictFor } from './preScreening.ts';

const QUESTIONS = [
   { id: 'work', text: 'Job?' },
   { id: 'purpose', text: 'What for?' },
   { id: 'repay', text: 'How repay?' }
];

Deno.test('pre-screening: averages the three answers into a 0-100 score', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'I sell rice', purpose: 'stock', repay: 'from sales on Friday' },
      {
         summary: 'Sells rice.',
         answers: [
            { q: 'work', score: 8, note: 'clear' },
            { q: 'purpose', score: 6, note: 'ok' },
            { q: 'repay', score: 10, note: 'plan' }
         ]
      }
   );
   assertEquals(grade.overall, 80);
   assertEquals(grade.verdict, 'good');
   assertEquals(
      grade.answers.map((a) => a.score),
      [8, 6, 10]
   );
});

Deno.test('pre-screening: an unheard answer is left out of the score, not counted as a bad answer', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'driver', purpose: null, repay: 'salary' },
      {
         answers: [
            { q: 'work', score: 9 },
            { q: 'repay', score: 9 },
            { q: 'purpose', score: 10 }
         ]
      }
   );
   assertEquals(grade.overall, 90);
   assertEquals(grade.verdict, 'good');
   assertEquals(grade.unheard, 1);
   assertEquals(grade.answers[1].transcript, null);
   assertEquals(grade.answers[1].score, null);
});

Deno.test('pre-screening: no number when nothing was heard or the model skipped a heard answer', () => {
   assertEquals(buildGrade(QUESTIONS, {}, null).overall, null);
   const partial = buildGrade(QUESTIONS, { work: 'driver', purpose: 'load', repay: 'salary' }, { answers: [{ q: 'work', score: 9 }] });
   assertEquals(partial.overall, null);
   assertEquals(partial.verdict, null);
});

Deno.test('pre-screening: clamps scores the model sends out of range', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'a', purpose: 'b', repay: 'c' },
      {
         answers: [
            { q: 'work', score: 99 },
            { q: 'purpose', score: -4 },
            { q: 'repay', score: '7' }
         ]
      }
   );
   assertEquals(
      grade.answers.map((a) => a.score),
      [10, 0, 7]
   );
});

Deno.test('pre-screening: maps scores to verdicts', () => {
   assertEquals(verdictFor(70), 'good');
   assertEquals(verdictFor(69), 'ok');
   assertEquals(verdictFor(44), 'weak');
   assertEquals(verdictFor(null), null);
});

const READ = {
   readable: true,
   problem: null,
   doc_type: 'gcash_history' as const,
   holder_name: 'Sample Person',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-10-15',
   period_end: '2026-11-14',
   months_covered: 1,
   transactions: 30,
   monthly_in: 12000,
   monthly_income_usd: 210,
   net_pay: null,
   warnings: []
};

Deno.test('pre-screening: a read proof of income counts as one more item in the score', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'driver', purpose: 'stock', repay: 'salary' },
      {
         answers: [
            { q: 'work', score: 8 },
            { q: 'purpose', score: 8 },
            { q: 'repay', score: 8 }
         ],
         income: { score: 4, note: 'Thin.' },
         flags: ['Said ₱30k a month, document shows ₱12k', '', 7]
      },
      { files: 2, read: READ }
   );
   assertEquals(grade.overall, 70);
   assertEquals(grade.income?.score, 4);
   assertEquals(grade.income?.files, 2);
   assertEquals(grade.flags, ['Said ₱30k a month, document shows ₱12k']);
});

Deno.test('pre-screening: a proof of income the AI could not read is not scored and does not pull the score down', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'driver', purpose: 'stock', repay: 'salary' },
      { answers: QUESTIONS.map((q) => ({ q: q.id, score: 9 })), income: { score: 0 } },
      { files: 1, read: { ...READ, readable: false, problem: 'password-protected' } }
   );
   assertEquals(grade.overall, 90);
   assertEquals(grade.income?.score, null);
   assertEquals(grade.income?.note.includes('password-protected'), true);
});

Deno.test('pre-screening: no proof of income sent = no income part', () => {
   const grade = buildGrade(QUESTIONS, { work: 'a', purpose: 'b', repay: 'c' }, { answers: QUESTIONS.map((q) => ({ q: q.id, score: 5 })) });
   assertEquals(grade.overall, 50);
   assertEquals(grade.income, null);
   assertEquals(grade.flags, []);
});

import { borrowerLine, confirmText, parsePreScreeningCallback, parseReasonPrompt, reasonFromConfirm } from './preScreeningDecision.ts';

Deno.test('pre-screening: decision buttons parse, and nothing else does', () => {
   const id = '0df3967b-1633-48ed-a5a6-17df9940e020';
   assertEquals(parsePreScreeningCallback(`ps:good:${id}`), { step: 'good', id, reason: null });
   assertEquals(parsePreScreeningCallback(`ps:no_yes:${id}`), { step: 'no_yes', id, reason: null });
   assertEquals(parsePreScreeningCallback(`ps:nr:family:${id}`), { step: 'no_yes', id, reason: 'Loan for sick family' });
   assertEquals(parsePreScreeningCallback(`ps:nr:madeup:${id}`), null);
   assertEquals(parsePreScreeningCallback(`pi:approve:${id}`), null);
   assertEquals(parsePreScreeningCallback(`ps:delete:${id}`), null);
   assertEquals(parsePreScreeningCallback(`ps:type:${id}`), { step: 'type', id, reason: null });
   assertEquals(parsePreScreeningCallback(`ps:oc:${id}`), { step: 'oc', id, reason: null });
   assertEquals(parsePreScreeningCallback(`ps:ox:${id}`), { step: 'ox', id, reason: null });
   assertEquals(parsePreScreeningCallback(undefined), null);
});

import { combineReads, flagsOnce } from './preScreening.ts';

Deno.test('pre-screening: 3 reads are averaged per answer, flags merged without repeats', () => {
   const out = combineReads([
      { summary: 'A', answers: [{ q: 'work', score: 8, note: 'n1' }], income: { score: 6, note: 'i1' }, flags: ['x'] },
      { summary: 'B', answers: [{ q: 'work', score: 6 }], income: { score: 8 }, flags: ['x', 'y'] },
      { summary: 'C', answers: [{ q: 'work', score: 7 }], flags: [] }
   ]);
   assertEquals(out?.summary, 'A');
   assertEquals(out?.answers, [{ q: 'work', score: 7, note: 'n1' }]);
   assertEquals(out?.income, { score: 7, note: 'i1' });
   assertEquals(out?.flags, ['x', 'y']);
   assertEquals(combineReads([]), null);
});

Deno.test('pre-screening: reads that disagree a lot are flagged for a human look', () => {
   const out = combineReads([
      { summary: 'A', answers: [{ q: 'purpose', score: 9 }], flags: [] },
      { summary: 'B', answers: [{ q: 'purpose', score: 3 }], flags: [] }
   ]);
   assertEquals(out?.answers, [{ q: 'purpose', score: 6, note: '' }]);
   assertEquals((out?.flags as string[])[0].includes('disagreed on: purpose'), true);
});

Deno.test('pre-screening: a clip with nobody on camera and nothing said scores 0, not "not heard"', () => {
   const grade = buildGrade(
      QUESTIONS,
      { work: 'I sell rice', purpose: 'stock', repay: null },
      {
         summary: 'x',
         answers: [
            { q: 'work', score: 8, note: 'clear' },
            { q: 'purpose', score: 6, note: 'ok' }
         ]
      },
      null,
      new Set(['repay'])
   );
   assertEquals(grade.answers[2].score, 0);
   assertEquals(grade.unheard, 0);
   assertEquals(grade.overall, 47);
});

Deno.test('❌ Other: typed reason round-trips through the prompt tag and confirm text', () => {
   const id = '0b5c7f3e-1d2a-4c8e-9f00-123456789abc';
   assertEquals(parseReasonPrompt(`✍️ @x: why is A not a fit? Reply with the reason.\n(not-fit ${id} · card 42)`), { id, cardMsg: 42 });
   assertEquals(parseReasonPrompt('(ref nope · card 1)'), null);
   assertEquals(reasonFromConfirm(confirmText('Ana B', 'Too many loans: ₱3.7k left')), 'Too many loans: ₱3.7k left');
   assertEquals(reasonFromConfirm('something else'), null);
});

Deno.test('otherNamesFrom: account and Facebook names that differ from the typed name', () => {
   assertEquals(otherNamesFrom('Juan Dela Cruz', ['AJ Lee', 'AJ Lee', null]), ['AJ Lee']);
   assertEquals(otherNamesFrom('Juan Dela Cruz', ['juan  dela cruz', '', undefined]), []);
});

Deno.test('aboutYouFrom: the sign-up card answers for the story check', () => {
   assertEquals(aboutYouFrom({ about_gender: 'female', about_age: 27, about_kids: 2 }), { gender: 'woman', age: 27, kids: '2' });
   assertEquals(aboutYouFrom({ about_gender: 'male', about_age: 40, about_kids: 5 })?.kids, '5 or more');
   assertEquals(aboutYouFrom({ about_gender: 'female', about_age: 27, about_kids: 0 })?.kids, '0');
   assertEquals(aboutYouFrom({ about_gender: null, about_age: 27, about_kids: 1 }), null);
   assertEquals(aboutYouFrom(null), null);
});

// The card's links survive a keyboard that is rebuilt from scratch (auto ✅ / auto ❌): ▶️ Watch the answers
// always, 💰 Income check only when the income questions were asked.
Deno.test('card links: Watch the answers always, Income check only when the income questions were asked', async () => {
   const { autoGoodRows, autoNotFitRows, preScreeningLinkRows } = await import('./preScreening.ts');
   const id = '00000000-0000-0000-0000-000000000001';
   const urls = (rows: Array<Array<{ text: string; url?: string }>>) => rows.flat().filter((b) => b.url).map((b) => `${b.text} ${b.url}`);
   const watch = `https://moodeng.app/admin/pre-screening?screen=${id}`;
   const check = `💰 Income check https://moodeng.app/admin/income-checks/${id}`;
   for (const rows of [preScreeningLinkRows(id, true), autoGoodRows(id, true), autoNotFitRows(id, true)]) {
      const list = urls(rows as Array<Array<{ text: string; url?: string }>>);
      if (list.length !== 2 || !list[0].endsWith(watch) || list[1] !== check) throw new Error(`both links expected, got ${JSON.stringify(list)}`);
   }
   for (const rows of [preScreeningLinkRows(id), autoGoodRows(id), autoNotFitRows(id, false)]) {
      const list = urls(rows as Array<Array<{ text: string; url?: string }>>);
      if (list.length !== 1 || !list[0].endsWith(watch)) throw new Error(`only the answers link expected, got ${JSON.stringify(list)}`);
   }
   // the auto ✅ card keeps its overrule button first
   const first = autoGoodRows(id, true)[0][0] as { callback_data?: string };
   if (first.callback_data !== `ps:no:${id}`) throw new Error('overrule button missing');
});

// 👤 Open profile (adminProfile.ts): on every keyboard built from scratch once they have an account, beside
// ▶️ Watch the answers (or on its own row next to the long auto ❌ button); none before sign-up.
Deno.test('card links: 👤 Open profile once they have an account, kept on the auto ✅ / ❌ keyboards', async () => {
   const { autoGoodRows, autoNotFitRows, preScreeningLinkRows } = await import('./preScreening.ts');
   const id = '00000000-0000-0000-0000-000000000001';
   const user = '00000000-0000-4000-8000-0000000000aa';
   const profile = { text: '👤 Open profile', url: `https://moodeng.app/admin/user/${user}` };
   assertEquals(preScreeningLinkRows(id, false, user), [[{ text: '▶️ Watch the answers', url: `https://moodeng.app/admin/pre-screening?screen=${id}` }, profile]]);
   assertEquals(autoGoodRows(id, true, user)[1][1], profile);
   assertEquals(autoGoodRows(id, true, user).length, 3);
   // The long auto ❌ link stays alone; the profile button sits beside the short 💰 Income check, or on its own row.
   assertEquals(autoNotFitRows(id, true, user)[1][1], profile);
   assertEquals(autoNotFitRows(id, false, user)[1], [profile]);
   for (const rows of [preScreeningLinkRows(id, true, null), autoGoodRows(id, true), autoNotFitRows(id, false, undefined)]) {
      assertEquals(rows.flat().some((b) => b.text === '👤 Open profile'), false);
   }
});

// ── locked proof-of-income PDF opened with the password they sent on Messenger ─────────────────────────────
const LOCKED = { passwords: {}, stillLocked: ['statement.pdf'], unlock: null };

Deno.test('lockedPdfState: nothing opens it → locked, "could not open" (the ask goes out)', () => {
   const s = lockedPdfState(LOCKED, undefined);
   assertEquals([s.locked, s.how, s.stillLocked], [true, 'failed', ['statement.pdf']]);
});

Deno.test('lockedPdfState: the password they typed opens it → not locked, "typed", password for the reader only', () => {
   const s = lockedPdfState(LOCKED, { 'statement.pdf': 'pw-1' });
   assertEquals([s.locked, s.how, s.stillLocked, s.passwords], [false, 'typed', [], { 'statement.pdf': 'pw-1' }]);
});

Deno.test('lockedPdfState: a re-grade after it was opened (read on the row) → not locked again, no second ask', () => {
   const s = lockedPdfState(LOCKED, undefined, ['statement.pdf']);
   assertEquals([s.locked, s.how], [false, 'typed']);
});

Deno.test('lockedPdfState: the published-rule password still wins and says "standard"', () => {
   const s = lockedPdfState({ passwords: { 'statement.pdf': 'rule' }, stillLocked: [], unlock: 'standard' }, { 'statement.pdf': 'typed' });
   assertEquals([s.locked, s.how, s.passwords], [false, 'standard', { 'statement.pdf': 'rule' }]);
});

Deno.test('lockedPdfState: two locked files, the typed password opens one → the other still counts as locked', () => {
   const s = lockedPdfState({ passwords: {}, stillLocked: ['a.pdf', 'b.pdf'], unlock: null }, { 'a.pdf': 'pw' });
   assertEquals([s.locked, s.how, s.stillLocked], [true, 'typed', ['b.pdf']]);
});

Deno.test('lockedPdfState: one of two opened earlier → the re-grade still knows nobody has read the other', () => {
   const files = [{ path: 'tok/a.pdf', name: 'a.pdf' }, { path: 'tok/b.pdf', name: 'b.pdf' }];
   const both = { passwords: {}, stillLocked: ['a.pdf', 'b.pdf'], unlock: null };
   const grade = { pdf_unlocked_at: '2026-12-22T01:00:00Z', pdf_opened: ['tok/a.pdf'] };
   // The re-grade right after the password, and any later one without it.
   for (const typed of [{ 'a.pdf': 'pw' }, undefined]) assertEquals(lockedPdfState(both, typed, openedBefore(grade, files, both.stillLocked)).locked, true);
   // Opened, and nothing else is locked: not asked again.
   assertEquals(lockedPdfState({ ...both, stillLocked: ['a.pdf'] }, undefined, openedBefore(grade, files, ['a.pdf'])).locked, false);
   // Before the files were remembered: one locked file is the one that was opened; with two nobody can tell, so it is locked.
   const old = { pdf_unlocked_at: '2026-12-01T01:00:00Z' };
   assertEquals([openedBefore(old, files, ['a.pdf']), openedBefore(old, files, ['a.pdf', 'b.pdf']), openedBefore(null, files, ['a.pdf'])], [['a.pdf'], [], []]);
});

const OPENED_READ = {
   readable: true,
   problem: null,
   doc_type: 'gcash_history' as const,
   holder_name: null,
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-10-31',
   period_end: '2026-11-28',
   months_covered: 0.95,
   transactions: 120,
   monthly_in: 30000,
   monthly_income_usd: 500,
   net_pay: null,
   warnings: []
};

Deno.test('carriedPdfRead: only a readable read that the typed password got', () => {
   const income = { files: 1, read: OPENED_READ, score: null, note: '' };
   const base = { overall: 80, verdict: 'good' as const, summary: '', unheard: 0, answers: [] };
   assertEquals(carriedPdfRead({ ...base, income, pdf_unlocked_at: '2026-11-30T13:15:15Z' } as never)?.monthly_in, 30000);
   assertEquals(carriedPdfRead({ ...base, income } as never), null);
   assertEquals(carriedPdfRead({ ...base, income: { ...income, read: { ...OPENED_READ, readable: false } }, pdf_unlocked_at: 'x' } as never), null);
   assertEquals(carriedPdfRead(null), null);
});

Deno.test('lockedPdfFacts: what Gemini is told is the read only', () => {
   const facts = lockedPdfFacts(OPENED_READ as never);
   assertEquals(Object.keys(facts).includes('problem'), false);
   assertEquals([facts.doc_type, facts.monthly_in], ['gcash_history', 30000]);
});

Deno.test('pre-screening: borrower line on a decided card', () => {
   assertEquals(borrowerLine(true, 1, 1), '👤 Already a borrower — 1 loan, repaid · can borrow');
   assertEquals(borrowerLine(true, 3, 2), '👤 Already a borrower — 3 loans, 2 repaid · can borrow');
   assertEquals(borrowerLine(false, 2, 2), '👤 Already a borrower — 2 loans, all repaid');
   assertEquals(borrowerLine(true, 0, 0), '🔓 Already approved to borrow (no loan yet)');
   assertEquals(borrowerLine(false, 0, 0), null);
});

Deno.test('three reads that say the same warning say it once, and a different one is not pushed off', () => {
   const turnover = (n: string) => `money doesn't fit them: ${n}`;
   assertEquals(
      flagsOnce([
         [turnover('₱490k turnover'), 'only part of the month shown — ask for the whole month'],
         [turnover('nearly ₱500k in'), 'said ₱40,000, shows ₱15,000', turnover('2 BingoPlus lines')],
         [turnover('money passing through'), 'only part of the month shown (2026-12-01 to 2026-12-02), ask for the whole month', 'photo shows a screen']
      ]),
      [turnover('₱490k turnover'), 'only part of the month shown — ask for the whole month', 'said ₱40,000, shows ₱15,000', turnover('2 BingoPlus lines'), 'photo shows a screen']
   );
   // One read naming two different pairs of names keeps both.
   assertEquals(flagsOnce([['different names: A vs B', 'different names: A vs C'], ['different names: B vs A']]).length, 2);
   assertEquals(combineReads([{ flags: ['x', ' x '] }, { flags: ['x', 'y'] }])?.flags, ['x', 'y']);
});
