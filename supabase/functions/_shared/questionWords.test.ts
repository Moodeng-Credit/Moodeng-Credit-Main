// deno test --no-check -A supabase/functions/_shared/questionWords.test.ts
// The words of the fixed questions on a paper, in every language we write them in: one thing asked, nothing a button already says. And the
// list a question about several loans carries. Made-up names and amounts.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { ASK_ITEMS_MAX, askItems, nextRound, requestQuestions } from './askMore.ts';
import { asksForPaper } from './paperAskWords.ts';
import { unnamedAsk } from './unnamedPays.ts';
import { whoseBusinessQuestion, whosePaperQuestion } from './whosePaper.ts';

Deno.test('whose paper, whose business, who was paid: one question, every language', () => {
   const [ph, id] = [whosePaperQuestion('Juan Cruz', 'Philippines'), whosePaperQuestion('Juan Cruz', 'Indonesia')];
   assertEquals([ph.en, ph.local, id.local], [
      'This paper has the name Juan Cruz, not the name on your ID. Whose name is it?',
      'Juan Cruz ang pangalan sa papel na ito, hindi ang pangalan sa ID mo. Kaninong pangalan ito?',
      'Di dokumen ini tertulis nama Juan Cruz, bukan nama di KTP-mu. Itu nama siapa?'
   ]);
   const [biz, bizId] = [whoseBusinessQuestion('Sample Store', 'Philippines'), whoseBusinessQuestion('Sample Store', 'Indonesia')];
   assertEquals([biz.en, biz.local, bizId.local], [
      'This permit has the name Sample Store. Whose business is it?',
      'Sample Store ang pangalan sa permit na ito. Kaninong negosyo ito?',
      'Izin ini atas nama Sample Store. Ini usaha siapa?'
   ]);
   const paid = unnamedAsk([{ n: 4, php: 2000, d: '2026-11-03' } as never]);
   for (const text of [paid.en, paid.local]) assertEquals(text.split('?').length, 2, text);
   for (const q of [ph, id, biz, bizId]) for (const text of [q.en, q.local]) assertEquals([text.split('?').length, asksForPaper({ en: text })], [2, 'no'], text);
});

// notAddingUp.ts words them where it finds the thing, so they are held here as they stand in that file.
const TABLE: Array<[string, string]> = [
   ['How much is left to pay?', 'Magkano pa ang natitira?'],
   ['How much is left on each?', 'Magkano pa ang natitira sa bawat isa?'],
   ['What is it for?', 'Para saan ito?'],
   ['What is each one for?', 'Para saan ang bawat isa?'],
   ['How much of your pay arrives each payday, after everything is taken off?', 'Magkano ang dumarating na sahod mo kada payday, pagkatapos ng lahat ng kaltas?'],
   ['Which bank or app does your employer send it to first?', 'Saang bangko o app ito unang pinapadala ng employer mo?'],
   ['About how much do they earn, and how often?', 'Mga magkano ang kinikita nila, at gaano kadalas?'],
   ['Are they OK with helping you pay this loan?', 'OK lang ba sa kanila na tumulong sa pagbabayad ng loan na ito?'],
   ['Which GCash, Maya or bank does it come into?', 'Saang GCash, Maya o bangko ito pumapasok?'],
   ['What is it, and about how much a month?', 'Ano ito, at mga magkano kada buwan?'],
   ['Tell us where it comes from and about how much a month.', 'Sabihin kung saan galing at mga magkano kada buwan.']
];
Deno.test('the table of the words in notAddingUp.ts: both languages, and none of the old second halves', async () => {
   const source = await Deno.readTextFile(new URL('./notAddingUp.ts', import.meta.url));
   for (const [en, fil] of TABLE) for (const words of [en, fil]) assert(source.includes(words), words);
   for (const old of ['when is the last payment', 'kailan ang huling bayad', 'daily, weekly or monthly', 'lingguhan o buwanan', 'only me”.', 'ako lang”.', 'when did it last come in', 'huling pumasok', 'or is it paid off', 'lowest and the highest'])
      assert(!source.includes(old), old);
});

Deno.test('the list a question carries: all of them or none, short names, whole pesos', () => {
   const line = (label: string, php = 905.4) => ({ label, php });
   assertEquals(askItems([line('SSS Loan'), line('y'.repeat(60), 462)], 'left'), {
      items: [{ label: 'SSS Loan', amount: 905, want: 'left' }, { label: `${'y'.repeat(35)}…`, amount: 462, want: 'left' }]
   });
   for (const none of [[], [line(' ')], [line('A', 0)], Array(ASK_ITEMS_MAX + 1).fill(line('A'))]) assertEquals(askItems(none, 'what'), {});
});

Deno.test('it stays on the question at a request and in a later round', () => {
   const { items } = askItems([{ label: 'SSS Loan', php: 905 }], 'left');
   const doubts = { lines: [{ key: 'debts_payslip', text: 't', ask: 'a', borrower: { en: 'How much is left to pay?', local: 'Magkano pa?', items } }] } as never;
   const [q] = requestQuestions(doubts, [], []);
   assertEquals([q.id, q.items], ['d_debts_payslip', items]);
   assert(nextRound([{ ...q, id: 'q1', en: 'Who is Ana?', team: 'x' }], [q], 3)?.added[0].items);
});
