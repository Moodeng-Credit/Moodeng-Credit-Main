// Everyone and every number here is made up.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type AiDirection, type Extracted, statementNumber } from './incomeDocs.ts';
import { heldForPaper, holdLend, missingPaperFlag, missingPaperName, missingPaperQuestion, moreAsksOn, otherAccountMissing, restOfPayMissing, saidBefore, settled } from './moreAsks.ts';
import { answerUrl, nudgeText, tellAboutQuestions } from './questionsNudge.ts';

const OWN = '09170000001';
const OTHER = '09180000002';
const FRIEND = '09190000003';
const t = (amount: number, description: string) => ({ date: '2026-12-03', amount, description, balance: null }) as unknown as Extracted['transactions'][number];
const into = (amount: number, from: string, own = OWN) => t(amount, `Transfer from ${from} to ${own}`);
const out = (amount: number, to: string, own = OWN) => t(-amount, `Transfer from ${own} to ${to}`);
const wallet = (tx: Extracted['transactions'], more: Record<string, unknown> = {}) => ({ doc_type: 'gcash_history' as const, period_start: '2026-11-17', period_end: '2026-12-16', transactions: tx, ...more });
const base = [into(100, FRIEND), out(200, FRIEND), out(50, FRIEND)];
const find = (docs: Parameters<typeof otherAccountMissing>[0], phones = ['+63 917 000 0001', '639180000002']) => otherAccountMissing(docs, phones, statementNumber);

Deno.test('their other wallet is seen in a transfer, and asked for by its last 4 digits', () => {
   const m = find([wallet([...base, into(3400, OTHER), out(110, OTHER)])]);
   assertEquals(m, { key: 'other_account', last4: '0002', moneyIn: 3400, moneyOut: 110 });
   const q = missingPaperQuestion(m!, 'Philippines');
   assertEquals([q.id, q.kind], ['p7', 'file']);
   assert(q.en.includes('0002') && q.local!.includes('0002'));
   assert(!q.en.includes(OTHER) && !q.local!.includes(OTHER));
   assert(missingPaperName(m!).includes('0002'));
});
Deno.test('not a second wallet: load bought for it, small change, a friend, or this history’s own number', () => {
   assertEquals(find([wallet([...base, t(-600, `Buy Load Transaction for ${OTHER}`)])]), null);
   assertEquals(find([wallet([...base, into(200, OTHER)])]), null);
   assertEquals(find([wallet([...base, into(9000, FRIEND)])]), null);
   assertEquals(find([wallet([...base, into(9000, FRIEND)])], [OWN]), null);
   // Too few transfers to tell which number is theirs.
   assertEquals(find([wallet([into(9000, OTHER)])]), null);
});
Deno.test('once the other wallet’s history is in, nothing is missing, whichever came first', () => {
   const first = wallet([...base, into(3400, OTHER)]);
   const second = wallet([into(90, FRIEND, OTHER), out(80, FRIEND, OTHER), out(3400, OWN, OTHER)]);
   assertEquals(find([second, first]), null);
   assertEquals(find([first, second]), null);
});
Deno.test('the sign counts from an earlier send too (a Deel screen sent after it)', () => {
   const deel = { doc_type: 'freelance_earnings' as const, period_start: '2026-12-01', period_end: '2026-12-16', transactions: [t(400, 'Payment')] };
   assertEquals(find([deel, wallet([...base, into(3400, OTHER)])])?.last4, '0002');
});
Deno.test('a history with no number, sent after our ask, is taken as that wallet; one from before is not', () => {
   const asked = { ...wallet([...base, into(3400, OTHER)]), asked: true };
   const noNumber = wallet([t(50, 'Cash In'), t(-20, 'Payment')]);
   assertEquals(find([noNumber, asked]), null);
   assertEquals(find([asked, noNumber])?.last4, '0002');
});

const deel = (from: string, to: string) => ({ doc_type: 'freelance_earnings' as const, period_start: from, period_end: to, transactions: [t(400, 'Payment')] });
Deno.test('half a month of Deel pay: the other payments are asked for; a whole month is not', () => {
   const m = restOfPayMissing(deel('2026-11-17', '2026-12-01'), []);
   assertEquals(m?.days, 15);
   const q = missingPaperQuestion(m!, 'Philippines');
   assertEquals([q.id, q.kind], ['p6', 'file']);
   assert(q.en.includes('Nov 17 to Dec 1') && q.en.includes('2 months'));
   assertEquals(restOfPayMissing(deel('2026-11-17', '2026-12-16'), []), null);
   // The other half came in another send; the same days twice are not two halves.
   assertEquals(restOfPayMissing(deel('2026-12-02', '2026-12-16'), [deel('2026-11-17', '2026-12-01')]), null);
   assertEquals(restOfPayMissing(deel('2026-11-17', '2026-12-01'), [deel('2026-11-17', '2026-12-01')])?.days, 15);
   assertEquals(restOfPayMissing({ ...deel('2026-11-17', '2026-12-01'), doc_type: 'payslip' }, []), null);
   assertEquals(restOfPayMissing({ ...deel('2026-11-17', '2026-12-01'), period_start: null }, []), null);
});

const ai = (direction: AiDirection['direction']): AiDirection => ({ direction, votes: ['lend', 'lend', 'lend'], note: 'Pay looks steady.', ask: [], repayChance: 80, reasons: [], mismatches: [] });
Deno.test('no "lend" while a paper is missing; a decline stays a decline', () => {
   const held = holdLend(ai('LEND'), ['the history of their other wallet (…0002)'])!;
   assertEquals(held.direction, 'MAYBE');
   assert(held.note.startsWith('Wait for the history of their other wallet'));
   assertEquals(holdLend(ai('DECLINE'), ['x'])!.direction, 'DECLINE');
   assertEquals(holdLend(ai('LEND'), [])!.direction, 'LEND');
   assertEquals(holdLend(null, ['x']), null);
});
Deno.test('typed words never lift the hold: the flag stays, with what they said; the paper does', () => {
   const m = restOfPayMissing(deel('2026-11-17', '2026-12-01'), [])!;
   const said = saidBefore('rest_of_pay', [{ answers: [{ id: 'p6', a: 'I am paid twice' }] }]);
   const flag = missingPaperFlag(m, said);
   assert(flag.detail.includes('I am paid twice'));
   assert(heldForPaper([flag]));
   assertEquals(saidBefore('other_account', [{ answers: [{ id: 'p6', a: 'x' }] }, {}]), null);
   const note = `MAYBE (lend, lend, lend): ${holdLend(ai('LEND'), [missingPaperName(m)])!.note}`;
   const after = settled({ flags: [flag, { code: 'other', severity: 'info', detail: '' }], ai_note: note }, ['rest_of_pay'])!;
   assert(!heldForPaper(after.flags));
   assertEquals(after.flags.length, 1);
   assert(after.ai_note!.includes('came in a later send') && !after.ai_note!.includes('Wait for'));
   assertEquals(settled({ flags: [flag], ai_note: note }, ['other_account']), null);
   // The ask goes with it, unless they answered it; the other questions stay.
   const p6 = missingPaperQuestion(m, 'Philippines');
   const q1 = { ...p6, id: 'q1' };
   assertEquals(settled({ flags: [flag], ai_note: null, questions: [p6, q1], answers: [] }, ['rest_of_pay'])!.questions, [q1]);
   assertEquals(settled({ flags: [flag], ai_note: null, questions: [p6] }, ['rest_of_pay'])!.questions, null);
   assertEquals(settled({ flags: [flag], ai_note: null, questions: [p6], answers: [{ id: 'p6', a: 'x' }] }, ['rest_of_pay'])!.questions, undefined);
});
Deno.test('switch: on unless it says off', () => assertEquals([moreAsksOn(null), moreAsksOn('on'), moreAsksOn(' OFF ')], [true, true, false]));

// ---- the one Messenger message
const item = { doc: 'd1', user_id: 'u1', psid: '1', locale: 'fil', market: 'PH', question: 'Paki-send ang history mo.', count: 2, token: 'a'.repeat(24) };
const svc = (log: string[], claimed = true) => ({
   rpc: () => Promise.resolve({ data: { on: true, items: [item] }, error: null }),
   from: () => {
      const q = { update: () => (log.push('marked'), q), eq: () => q, is: () => q, select: () => q, maybeSingle: () => Promise.resolve({ data: claimed ? { id: 'd1' } : null }) };
      return q;
   }
});
Deno.test('the message: what we need, and the website; marked before it is sent', async () => {
   const log: string[] = [];
   const out = { teamStepIn: () => Promise.resolve(false), send: (_: unknown, c: { text?: string }) => (log.push(c.text!), Promise.resolve({ ok: true as const })) };
   assertEquals(await tellAboutQuestions(svc(log), {}, out), { on: true, sent: 1 });
   assertEquals(log[0], 'marked');
   assert(log[1].includes(item.question) && log[1].includes(`https://moodeng.app/send/${item.token}`));
});
Deno.test('nothing while the team is in the chat, on a dry run, or when already told', async () => {
   const log: string[] = [];
   const out = { teamStepIn: () => Promise.resolve(true), send: () => (log.push('sent'), Promise.resolve({ ok: true as const })) };
   await tellAboutQuestions(svc(log), {}, out);
   await tellAboutQuestions(svc(log), { dry: true }, { ...out, teamStepIn: () => Promise.resolve(false) });
   assertEquals(log, []);
   await tellAboutQuestions(svc(log, false), {}, { ...out, teamStepIn: () => Promise.resolve(false) });
   assertEquals(log, ['marked']);
});
Deno.test('the link: their own send link for files only, else Moodeng', () => {
   assertEquals(answerUrl(null), 'https://moodeng.app/dashboard');
   assertEquals(answerUrl('x'), 'https://moodeng.app/dashboard');
   for (const l of ['en', 'fil', 'id'] as const) assert(!/limit|loan|reject/i.test(nudgeText('Q?', 1, l, 'https://moodeng.app/dashboard')));
});
