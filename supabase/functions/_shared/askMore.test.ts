import { assert, assertEquals } from 'jsr:@std/assert@1';

import { aboutHelp, askOnRequest, askRounds, type AskQuestion, followUps, freshQuestions, mayAsk, nextRound, openForQuestions, requestAskLines, requestQuestions, requestQuestionsOn, roundOf, sameAsk, shownDocs, toAskBorrower } from './askMore.ts';
import type { Doubts } from './notAddingUp.ts';

// Invented people and papers only.
const q = (en: string, over: Partial<AskQuestion> = {}): AskQuestion => ({ id: 'q1', team: en, en, local: null, kind: 'text', ...over });
const loan = q('How much is left on the salary loan on your payslip?');
const sender = q('Who sent you the 5,000 on November 14?');

Deno.test('switches: no row = 3 rounds and on; never more than 4', () => {
   assertEquals([undefined, '', '2', '9', 'off', 'x', '0'].map(askRounds), [3, 3, 2, 4, 1, 3, 3]);
   assertEquals([undefined, 'on', 'OFF'].map(requestQuestionsOn), [true, true, false]);
});

Deno.test('after the first answers what is still open is asked again, with new ids, and the paper opens again', () => {
   const next = nextRound([loan], [sender], 3)!;
   assertEquals([next.round, next.answers_reviewed_at, next.questions.map((x) => x.id)], [2, null, ['q1', 'r2_q1']]);
   const third = nextRound(next.questions, [q('Can you send the payslip for the first half of November?', { kind: 'file' })], 3)!;
   assertEquals([third.round, third.added[0].id], [3, 'r3_q1']);
   assertEquals(roundOf(third.questions), 3);
   // The last round is the last: a person decides.
   assertEquals(nextRound(third.questions, [q('Which bank does your employer pay into?')], 3), null);
   // Off = as before.
   assertEquals(nextRound([loan], [sender], 1), null);
});

Deno.test('the same question in other words is not a new round', () => {
   assert(sameAsk(loan.en, 'How much is still left on your payslip salary loan?'));
   assert(!sameAsk(loan.en, sender.en));
   assertEquals(nextRound([loan], [q('Please tell us how much is left on the salary loan on your payslip')], 3), null);
   assertEquals(freshQuestions([sender, q('Who sent you 5,000 on November 14?', { id: 'q2' })], []).length, 1);
});

Deno.test('never put to a borrower: what only the team can check, and words that accuse', () => {
   for (const en of ['Did you gamble with this money?', 'Is this payslip fake?', 'Whose face is in the video?', 'Why do you have another account?', 'Send your GCash MPIN', 'Why was this file edited?']) {
      assert(!mayAsk(q(en)), en);
   }
   for (const en of [loan.en, sender.en, 'Which company pays you?', 'When is your next payday?', 'What is your score for paying rent on time?'.replace('score', 'date')]) assert(mayAsk(q(en)), en);
   assertEquals(toAskBorrower([{ en: 'How much is left on your loan?', local: 'Magkano pa ang natitira?', kind: 'text' }, { en: 'Is this fraud?' }, 'x', { en: 7 }]).map((x) => x.en), ['How much is left on your loan?']);
   assertEquals(toAskBorrower(null), []);
});

const doubts = (over: Partial<Doubts['lines'][number]> = {}): Doubts => ({
   lines: [{ key: 'debts_payslip', topic: 'debts', label: 'Debts', text: 'They say they owe nobody, but the payslip takes ₱2,000 for “Demo Salary Loan”.', ask: 'Ask how many months are left.', borrower: { en: loan.en, local: 'Magkano pa ang natitira?' }, file: null, ...over }],
   clear: [],
   unread: []
});

Deno.test('at a loan request: our own findings first, then the AI, never twice and never more than 3', () => {
   const asks = requestQuestions(doubts(), [q('How much is left on the payslip salary loan?'), sender], []);
   assertEquals(asks.map((x) => x.id), ['d_debts_payslip', 'l_q2']);
   // The line for the team is not what they read.
   assertEquals(asks[0].en, loan.en);
   assertEquals(requestQuestions(doubts({ borrower: undefined }), [], []), []);
   // Asked on an earlier paper: not again.
   assertEquals(requestQuestions(doubts(), [], [{ id: 'd_debts_payslip', en: 'x' }]), []);
});

Deno.test('only on a paper whose questions the app shows', () => {
   const now = Date.parse('2026-12-24T08:00:00Z');
   const doc = { id: 'a', created_at: '2026-12-20T08:00:00Z', status: 'done', verdict: 'ok', decision: null, decided_by: null, questions: null, answers: null };
   assert(openForQuestions(doc, now));
   assert(openForQuestions({ ...doc, decision: 'approved', decided_by: 'auto (AI lend)' }, now));
   assert(!openForQuestions({ ...doc, decision: 'approved', decided_by: 'Emma' }, now));
   assert(!openForQuestions({ ...doc, verdict: 'resend' }, now));
   assert(!openForQuestions({ ...doc, created_at: '2026-08-01T08:00:00Z' }, now));
   assertEquals(shownDocs([{ id: 'new' }, { id: 'old' }, { id: 'other' }], [{ doc_id: 'new', paper: 'payslip' }, { doc_id: 'old', paper: 'payslip' }]).map((d) => d.id), ['new', 'other']);
});

/** Just enough of the client: what is asked of each table, and what was written. */
const svc = (docs: unknown[], over: { sw?: string; fail?: boolean; decided?: boolean } = {}) => {
   const writes: unknown[] = [];
   const from = (table: string) => {
      let writing = false;
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit']) b[m] = () => b;
      b.update = (row: unknown) => ((writing = true), writes.push(row), b);
      b.maybeSingle = () => Promise.resolve({ data: writing ? (over.decided ? null : { id: 'a' }) : over.sw ? { value: over.sw } : null, error: null });
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(over.fail ? { data: null, error: { message: 'down' } } : { data: table === 'income_documents' ? docs : [], error: null }).then(ok);
      return b;
   };
   return { client: { from }, writes };
};
const now = Date.parse('2026-12-24T08:00:00Z');
const open = { id: 'a', created_at: '2026-12-23T08:00:00Z', status: 'done', verdict: 'ok', decision: null, decided_by: null, questions: [sender], answers: [] };

Deno.test('asked on their paper: kept next to the old questions, and their answers are read again', async () => {
   const s = svc([open]);
   const r = await askOnRequest(s.client, { userId: 'u', doubts: doubts(), ai: [], now });
   assertEquals(r.why, 'asked');
   const [w] = s.writes as Array<{ questions: AskQuestion[]; answers_reviewed_at: null }>;
   assertEquals([w.questions.map((x) => x.id), w.answers_reviewed_at], [['q1', 'd_debts_payslip'], null]);
   assert(requestAskLines(r)[0].startsWith('💬 Asked them in the app'));
});

Deno.test('nobody is told it was asked when it was not', async () => {
   const cases: Array<[Parameters<typeof svc>, string]> = [
      [[[{ ...open, decision: 'approved', decided_by: 'Emma' }]], 'no_open_paper'],
      [[[open], { decided: true }], 'no_open_paper'],
      [[[]], 'no_open_paper'],
      [[[open], { sw: 'off' }], 'off'],
      [[[open], { fail: true }], 'failed']
   ];
   for (const [args, why] of cases) {
      const r = await askOnRequest(svc(...args).client, { userId: 'u', doubts: doubts(), ai: [], now });
      assertEquals(r.why, why);
      assert(!requestAskLines(r).some((l) => l.includes('Asked them in the app')), why);
   }
   const dry = svc([open]);
   assertEquals((await askOnRequest(dry.client, { userId: 'u', doubts: doubts(), ai: [], dry: true, now })).asked.length, 1);
   assertEquals(dry.writes, []);
});

Deno.test('about help with paying: the next question only on a paper that asked one, and it keeps its name', () => {
   const line = (key: string, en: string) => doubts({ key, topic: 'help', text: key, borrower: { en, local: 'x' } }).lines[0];
   const agree = line('help_agree', 'Do they know about this loan, and are they OK with helping?');
   const found: Doubts = { lines: [line('help_any', 'Any other money?'), agree, ...doubts().lines], clear: [], unread: [] };
   const partner = q('About how much do they earn, and how often are they paid?', { id: 'd_help_partner' });
   assertEquals(followUps(found, [partner]).map((l) => l.key), ['help_agree']);
   assertEquals([followUps(found, [loan]), followUps(null, [partner])], [[], []]);
   const next = nextRound([partner], requestQuestions({ ...found, lines: [agree] }, [], []), 3)!;
   assertEquals(next.added.map((x) => x.id), ['r2_d_help_agree']);
   assertEquals([roundOf(next.questions), nextRound(next.questions, next.added, 3)], [2, null]);
   assertEquals(['d_help_side', 'r3_d_help_agree', 'd_debts_more', 'q1', 'r2_q1'].map((id) => aboutHelp({ id })), [true, true, false, false, false]);
});
