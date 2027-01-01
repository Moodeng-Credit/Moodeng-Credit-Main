// Everyone and every number here is made up.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type AiDirection, type Extracted, statementNumber } from './incomeDocs.ts';
import { asksForMorePay, heldForPaper, holdLend, holdNote, missingPaperFlag, missingPaperName, missingPaperQuestion, moreAsksOn, otherAccountMissing, restOfPayMissing, restate, saidBefore } from './moreAsks.ts';
import { type BorrowerPapers, loadBorrowerPapers, missingFor, restateSends, type SentPaper } from './borrowerPapers.ts';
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
   assertEquals(m, { key: 'other_account', last4: '0002', moneyIn: 3400, moneyOut: 110, unsure: false });
   const q = missingPaperQuestion(m!, 'Philippines', '2026-12-31');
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
Deno.test('a history with no number, sent after our ask, goes to a person; one from before changes nothing', () => {
   const asked = { ...wallet([...base, into(3400, OTHER)]), asked: true };
   const noNumber = wallet([t(50, 'Cash In'), t(-20, 'Payment')]);
   const m = find([noNumber, asked])!;
   assert(m.unsure && heldForPaper([missingPaperFlag(m)]) && missingPaperFlag(m).detail.includes('prints no number'));
   assertEquals(find([asked, noNumber])?.unsure, false);
});

const deel = (from: string, to: string) => ({ doc_type: 'freelance_earnings' as const, period_start: from, period_end: to, transactions: [t(400, 'Payment')] });
Deno.test('half a month of Deel pay: the other payments are asked for; a whole month is not', () => {
   const m = restOfPayMissing(deel('2026-11-17', '2026-12-01'), []);
   assertEquals(m?.days, 15);
   const q = missingPaperQuestion(m!, 'Philippines', '2026-12-31');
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
   const p6 = missingPaperQuestion(m, 'Philippines', '2026-12-31');
   const q1 = { ...p6, id: 'q1' };
   const row = { flags: [flag, { code: 'other', severity: 'info', detail: '' }], ai_note: note, questions: [p6, q1], answers: [] as unknown[] };
   // Still missing: nothing to change. The paper came in: flag, "wait" and the open ask go; the other question stays.
   assertEquals(restate(row, [m]), null);
   const after = restate(row, [])!;
   assertEquals([heldForPaper(after.flags), after.flags.length, after.questions], [false, 1, [q1]]);
   assert(after.ai_note!.includes('came in a later send') && !after.ai_note!.includes('Wait for'));
   assertEquals(restate({ ...row, answers: [{ id: 'p6', a: 'x' }] }, [])!.questions!.length, 2);
   // An earlier "lend" hears about it too.
   const late = restate({ flags: [], ai_note: 'LEAN LEND (lend, maybe, lend): Steady pay.' }, [m])!;
   assert(late.ai_note!.startsWith('MAYBE (lend, maybe, lend): Wait for the rest') && heldForPaper(late.flags));
   assertEquals(holdNote('DECLINE (decline): No.', ['x']), 'DECLINE (decline): No.');
});
Deno.test('our ask replaces the AI’s ask for more pay, not its other file asks', () => {
   const q = (en: string, kind: 'file' | 'text' = 'file') => ({ team: '', en, kind });
   assertEquals([q('Can you add a longer Deel statement?'), q('Please add your business permit'), q('Which months did you work?', 'text')].map(asksForMorePay), [true, false, false]);
});

// ---- over the person, not one send
const send = (id: string, at: string, extracted: unknown, more: Partial<SentPaper> = {}): SentPaper => ({
   id, created_at: at, status: 'done', verdict: 'needs_review', decision: null, extracted: { readable: true, ...(extracted as object) } as Extracted, flags: [], ai_note: 'LEND (lend, lend, lend): Fine.', questions: null, answers: [], ...more
});
const db = (rows: SentPaper[]) => {
   const saved: Record<string, Record<string, unknown>> = {};
   const from = (table: string) => {
      let patch: Record<string, unknown> | null = null;
      let id = '';
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy({}, {
         get: (_, k) => {
            if (k === 'update') return (p: Record<string, unknown>) => ((patch = p), q);
            if (k === 'eq') return (c: string, v: string) => ((id = c === 'id' ? v : id), q);
            if (k === 'then') return (ok: (v: unknown) => void) => {
               if (patch) { saved[id] = patch; Object.assign(rows.find((r) => r.id === id)!, patch); return ok({ error: null }); }
               return ok({ error: null, data: table === 'users' ? { whatsapp_number: OWN, viber_number: OTHER } : table === 'income_documents' ? rows : table === 'document_scans' ? [] : null });
            };
            return () => q;
         }
      });
      return q;
   };
   return { svc: { from }, saved };
};
const T1 = '2026-12-14T03:24:39Z';
const T2 = '2026-12-14T03:24:40Z';
Deno.test('two halves of the pay saved in the same second: both are put right, neither keeps the ask', async () => {
   const m = restOfPayMissing(deel('2026-11-16', '2026-12-06'), [])!;
   const held = { flags: [missingPaperFlag(m)], questions: [missingPaperQuestion(m, 'Philippines', '2026-12-31')] };
   const { svc: s, saved } = db([send('b', T2, deel('2026-11-16', '2026-12-06'), held), send('a', T1, deel('2026-10-26', '2026-11-15'), held)]);
   await restateSends(s, 'u');
   for (const id of ['a', 'b']) assertEquals([saved[id].questions, (saved[id].flags as unknown[]).length], [null, 0]);
});
Deno.test('the Deel "lend" saved before the GCash that shows a second wallet: it waits too', async () => {
   const rows = [send('gcash', T2, wallet([...base, into(3400, OTHER)])), send('deel', T1, deel('2026-11-01', '2026-12-10')), send('old', T1, deel('2026-11-01', '2026-12-10'), { decision: 'approved' })];
   const { svc: s, saved } = db(rows);
   await restateSends(s, 'u');
   assert(String(saved.deel.ai_note).startsWith('MAYBE') && String(saved.gcash.ai_note).startsWith('MAYBE'));
   assertEquals(saved.old, undefined);
   // Run again: nothing more to write.
   delete saved.deel; delete saved.gcash;
   await restateSends(s, 'u');
   assertEquals(saved, {});
});
Deno.test('a send they must do again is not the paper; still being read is known', async () => {
   const second = wallet([into(90, FRIEND, OTHER), out(80, FRIEND, OTHER), out(3400, OWN, OTHER)]);
   const first = send('first', T1, wallet([...base, into(3400, OTHER)]));
   const b = (rows: SentPaper[]): BorrowerPapers => ({ on: true, phones: [OWN, OTHER], sends: rows, signUp: [], reading: [] });
   assertEquals(missingFor(b([send('s', T2, second, { verdict: 'resend' }), first]), 'first').length, 1);
   assertEquals(missingFor(b([send('s', T2, second), first]), 'first'), []);
   // Sent at sign-up counts as sent.
   assertEquals(missingFor({ ...b([first]), signUp: [{ readable: true, ...second } as unknown as Extracted] }, 'first'), []);
   assertEquals(missingFor({ ...b([first]), on: false }, 'first'), []);
   const { svc: s } = db([first, send('x', new Date().toISOString(), null, { status: 'processing' }), send('y', T1, null, { status: 'processing' })]);
   assertEquals((await loadBorrowerPapers(s, 'u'))!.reading, ['x']);
});
Deno.test('switch: on unless it says off', () => assertEquals([moreAsksOn(null), moreAsksOn('on'), moreAsksOn(' OFF ')], [true, true, false]));

// ---- the one Messenger message
const item = { doc: 'd1', user_id: 'u1', psid: '1', locale: 'fil', market: 'PH', question: 'Paki-send ang history mo.', count: 2, token: 'a'.repeat(24) };
const svc = (log: string[], claimed = true) => ({
   rpc: () => Promise.resolve({ data: { on: true, items: [item] }, error: null }),
   from: () => {
      const q = { update: () => (log.push('marked'), q), eq: () => q, is: () => q, or: () => q, select: () => q, maybeSingle: () => Promise.resolve({ data: claimed ? { id: 'd1' } : null }) };
      return q;
   }
});
Deno.test('the message: what we need, and the website; the try is saved first, told only when it went out', async () => {
   const log: string[] = [];
   const out = { takes: () => Promise.resolve(true), settled: () => Promise.resolve([]), teamStepIn: () => Promise.resolve(false), send: (_: unknown, c: { text?: string }) => (log.push(c.text!), Promise.resolve({ ok: true as const })) };
   assertEquals(await tellAboutQuestions(svc(log), {}, out), { on: true, sent: 1, settled: 0 });
   assertEquals([log[0], log.length, log[2]], ['marked', 3, 'marked']);
   const refused: string[] = [];
   await tellAboutQuestions(svc(refused), {}, { ...out, send: () => Promise.resolve({ ok: false as const, reason: 'send_failed' as const }) });
   assertEquals(refused, ['marked']);
   assert(log[1].includes(item.question) && log[1].includes(`https://moodeng.app/send/${item.token}`));
});
Deno.test('nothing while the team is in the chat, on a dry run, or when already told', async () => {
   const log: string[] = [];
   const out = { takes: () => Promise.resolve(true), settled: () => Promise.resolve([]), teamStepIn: () => Promise.resolve(true), send: () => (log.push('sent'), Promise.resolve({ ok: true as const })) };
   await tellAboutQuestions(svc(log), {}, out);
   await tellAboutQuestions(svc(log), { dry: true }, { ...out, teamStepIn: () => Promise.resolve(false) });
   assertEquals(log, []);
   await tellAboutQuestions(svc(log, false), {}, { ...out, teamStepIn: () => Promise.resolve(false) });
   assertEquals(log, ['marked']);
});
Deno.test('the link: their own send link for files only, else Moodeng', () => {
   assertEquals(answerUrl(null), 'https://moodeng.app/dashboard');
   assertEquals(answerUrl('x'), 'https://moodeng.app/dashboard');
   assert(nudgeText('Q?', 1, 'en', 'u').includes('go back to the Moodeng app and send it there') && nudgeText('Q?', 1, 'en', 'u', false).includes('go back to the Moodeng app and answer there'));
   // Not complete: said first, about the request when one waits on it.
   assert(nudgeText('Q?', 1, 'en', 'u').startsWith('Your papers aren’t complete yet.') && nudgeText('Q?', 2, 'en', 'u', false, true).startsWith('Your request isn’t complete yet. We still need 2 things'));
   assert(nudgeText('Q?', 1, 'fil', 'u', false, true).startsWith('Hindi pa kumpleto ang request mo.'));
   for (const l of ['en', 'fil', 'id'] as const) for (const r of [true, false]) assert(!/limit|loan|reject/i.test(nudgeText('Q?', 1, l, 'https://moodeng.app/dashboard', true, r)));
});
