import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type MoreFacts, moreNow, moreQuestions, plainQuestion } from './moreQuestions.ts';
import { quietAtBottom } from './stuckList.ts';

const keys = (grade: string[], check: string[] = []) => moreQuestions(grade, check, 'PH').map((m) => m.key);

Deno.test('what our checks left open becomes a question, once', () => {
   assertEquals(
      keys(["doesn't need a small loan: ask why they are here"], ['doesn’t need a small loan (big income / just testing us) (₱70,000)']),
      ['why_here']
   );
   assertEquals(keys(['pays other lending apps now'], ['borrowing to repay other loans (a deduction on the payslip)']), ['debts']);
   assertEquals(keys(["money doesn't fit them: about ₱131,337 a month comes in, ask where it is from"]), ['odd_money']);
   assertEquals(keys([], ['possible mule / gambling account (money doesn’t fit them) (many transfers from strangers)']), ['odd_money']);
   assertEquals(
      keys(['only part of the month shown', '📸 job photo 1: doesn’t show what was asked', 'The proof of income is weak: no name']),
      []
   );
   assertEquals(moreQuestions(null, 'x', null), []);
});

Deno.test('money that is about betting belongs to the betting questions', () => {
   assertEquals(keys(["money doesn't fit them: frequent gambling transactions over ₱1,000"]), []);
   assertEquals(keys([], ['possible mule / gambling account (money doesn’t fit them) (Over ₱1,000 spent on casino)']), []);
});

Deno.test('the judge’s question goes out only when it is plain and says nothing we suspect', () => {
   assertEquals(plainQuestion(['x', 'not clear yet, ask: Did you change your job this month?']), 'Did you change your job this month?');
   for (const q of [
      'Is this payslip edited?',
      'Do you bet on sabong?',
      'How is your illness now, still paying?',
      'Tell us about your job.',
      'Why?',
      'See https://x.example ok?'
   ])
      assertEquals(plainQuestion([`not clear yet, ask: ${q}`]), null);
});

const NOW = Date.UTC(2026, 11, 20, 4);
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const facts = (over: Partial<MoreFacts> = {}): MoreFacts => ({
   graded_at: ago(5),
   grade: { flags: ['pays other lending apps now'] },
   auto_check: null,
   asks: null,
   followup_sent_at: null,
   market: 'PH',
   ...over
});
const o = { since: NOW - 48 * 3_600_000, now: NOW, teamAsks: false, papersFrom: null };

Deno.test('who is asked, and who goes first', () => {
   assertEquals(moreNow(facts(), o).do, 'ask');
   assertEquals(moreNow(facts(), { ...o, since: null }).do, 'none');
   assertEquals(moreNow(facts({ graded_at: ago(49) }), o).do, 'none');
   assertEquals(moreNow(facts({ graded_at: ago(8 * 24) }), { ...o, since: 0 }).do, 'none');
   assertEquals(moreNow(facts(), { ...o, teamAsks: true }).do, 'none');
   assertEquals(moreNow(facts(), { ...o, papersFrom: NOW - 3_600_000 }), { do: 'later', why: 'the papers go first' });
   assertEquals(moreNow(facts(), { ...o, papersFrom: NOW - 13 * 3_600_000 }).do, 'ask');
   const held = { stage: 'grade', result: 'held', runs: 1, flags: ['doesn’t need a small loan (big income / just testing us)'] };
   assertEquals(moreNow(facts({ auto_check: held, graded_at: ago(1) }), o), { do: 'later', why: 'the follow-up asks first' });
   assertEquals(moreNow(facts({ auto_check: held }), o).do, 'ask');
   assertEquals(moreNow(facts({ auto_check: held, graded_at: ago(1), followup_sent_at: ago(1) }), o).do, 'ask');
});

Deno.test('off the ranking: before the interview is sent, checked in a day ago, nothing from them since', () => {
   const p = { stage: 'interview_open', whose: 'them', check_in_at: ago(25) };
   assertEquals(quietAtBottom(p, NOW), true);
   assertEquals(quietAtBottom({ ...p, check_in_at: ago(23) }, NOW), false);
   assertEquals(quietAtBottom({ ...p, check_in_at: null }, NOW), false);
   assertEquals(quietAtBottom({ stage: 'interview_open', whose: 'them' }, NOW), false);
   for (const stage of ['asked', 'decision', 'book_call', 'form', 'papers']) assertEquals(quietAtBottom({ ...p, stage }, NOW), false);
   assertEquals(quietAtBottom({ ...p, whose: 'us' }, NOW), false);
});
