// Invented people, shops and amounts only.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import { paperSeen } from './betFind.ts';
import {
   flagsForOpinion,
   GAMBLING_MAYBE_FLAG,
   gamblingHeld,
   isBackupFind,
   isSaidBet,
   keepBackupFinds,
   withWebPayNote
} from './incomeDocPhotos.ts';
import { computeMetrics, type Extracted, riskOf, runChecks, scoreOf, verdictOf } from './incomeDocs.ts';
import { historyFacts } from './intakeHistory.ts';
import { type DoubtInput, notAddingUp } from './notAddingUp.ts';
import { loadDoubtInput } from './notAddingUpLoad.ts';
import { linesToAsk, payslipLoanQuestions } from './payslipLoanAsk.ts';
import { preScreenCard } from './preScreenCard.ts';
import { scanFacts } from './scanFacts.ts';
import { statementCardText } from './statementCard.ts';
import { isWebPay, isWebPayFind, mostWebRuns, savedWebRuns, webMaybeDetail, webRuns, webRunsWords } from './webPays.ts';

const WEB = 'Online Payment - Web Pay';
const row = (date: string, time: string, amount: number, description = WEB) => ({
   date,
   amount,
   description,
   source_text: `${description} ${time} ${amount.toFixed(2)}`
});
/** The evening this was made for: five small payments within 90 minutes, a cash-in in between. */
const evening = (date = '2026-11-17') => [
   row(date, '8:02 PM', -100),
   row(date, '8:15 PM', -100),
   row(date, '8:31 PM', -100),
   row(date, '8:40 PM', 300, 'Cash In from Sample Bank'),
   row(date, '8:52 PM', -100),
   row(date, '9:20 PM', -50)
];
const RUN = [{ d: '2026-11-17', n: 5, php: 450 }];

Deno.test('five small ones on one evening, a cash-in in between: one run', () => {
   assertEquals(webRuns(evening()), RUN);
   assertEquals(webRuns([...evening('2026-11-20').slice(0, 3), ...evening()]), [...RUN, { d: '2026-11-20', n: 3, php: 300 }]);
});

Deno.test('one or two every day: a run over at most 7 days, only when no day has three', () => {
   const daily = (...dates: string[]) => dates.map((d) => row(d, '8:02 PM', -100));
   assertEquals(webRuns(daily('2026-11-17', '2026-11-18', '2026-11-19')), [{ d: '2026-11-17', to: '2026-11-19', n: 3, php: 300 }]);
   assertEquals(webRuns(daily('2026-11-17', '2026-11-20', '2026-11-23')), [{ d: '2026-11-17', to: '2026-11-23', n: 3, php: 300 }]);
   assertEquals(webRuns(daily('2026-11-17', '2026-11-20', '2026-11-24')), []);
   // The fullest week, not the first one.
   assertEquals(webRuns(daily('2026-11-01', '2026-11-02', '2026-11-03', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23')), [
      { d: '2026-11-20', to: '2026-11-23', n: 4, php: 400 }
   ]);
   assertEquals(webRuns([...evening(), ...daily('2026-11-18', '2026-11-19')]), RUN);
   const week = { d: '2026-11-17', to: '2026-11-19', n: 3, php: 300 };
   assertEquals(webRunsWords([week]), '3 from 17 Nov to 19 Nov (₱300)');
   assertEquals(savedWebRuns([week, { ...week, to: 'x' }]), [week, { d: '2026-11-17', n: 3, php: 300 }]);
   assertEquals(mostWebRuns([[week], [{ ...week, n: 5, php: 500 }]]), [{ ...week, n: 5, php: 500 }]);
   assertEquals(mostWebRuns([[week], RUN]), RUN);
});

Deno.test('two on one day, or money in: nothing', () => {
   assertEquals(webRuns(evening().slice(0, 2)), []);
   assertEquals(webRuns(evening().map((r) => ({ ...r, amount: Math.abs(r.amount) }))), []);
   assertEquals(webRuns(null), []);
   assertEquals(webRuns([null, 'x', { date: 'soon', amount: '5' }] as never), []);
});

Deno.test('only a line that names nobody', () => {
   for (const d of [WEB, 'WebPay', 'GCash Online Payment - Web Pay'])
      assert(isWebPay({ description: d, source_text: `17 Nov 8:02 PM ${d} Ref No. 1234567890123 -100.00` }), d);
   for (const d of [`${WEB} Lazada`, 'Web Pay to SAMPLE BAKERY', 'Online Payment', 'Webpayer', ''])
      assertEquals(isWebPay({ description: d, source_text: d }), false, d);
   // The name only in the printed line, or the label only there.
   assertEquals(isWebPay({ description: WEB, source_text: `${WEB} SAMPLE BAKERY 100.00` }), false);
   assert(isWebPay({ description: 'Online Payment', source_text: `${WEB} 100.00` }));
   assertEquals(webRuns(evening().map((r) => ({ ...r, description: r.amount < 0 ? `${WEB} Lazada` : r.description }))), []);
});

Deno.test('the same lines on two screenshots count once; one that came back is taken off', () => {
   assertEquals(webRuns([...evening(), ...evening()]), RUN);
   const three = evening().slice(0, 3);
   assertEquals(webRuns([...three, ...three]), [{ d: '2026-11-17', n: 3, php: 300 }]);
   assertEquals(webRuns([...evening(), row('2026-11-18', '7:00 AM', 100, 'Refund')]), [{ d: '2026-11-17', n: 4, php: 350 }]);
   assertEquals(webRuns([...three, row('2026-11-17', '9:00 PM', 100, 'Reversal Transaction')]), []);
});

Deno.test('several papers over the same day: the one that shows most; saved runs: odd data dropped', () => {
   const less = [{ d: '2026-11-17', n: 3, php: 300 }];
   assertEquals(mostWebRuns([less, RUN, less, [{ d: '2026-11-16', n: 3, php: 90 }]]), [...RUN, { d: '2026-11-16', n: 3, php: 90 }]);
   assertEquals(
      savedWebRuns([...RUN, { d: 'x', n: 5, php: 1 }, { d: '2026-11-17', n: 2, php: 200 }, { d: '2026-11-17', n: 3 }, null, 'x']),
      RUN
   );
   assertEquals(savedWebRuns('no'), []);
});

Deno.test('words for one, two and many days', () => {
   const r = (day: number, n: number, php: number) => ({ d: `2026-12-${day}`, n, php });
   assertEquals(webRunsWords([r(17, 5, 450)]), '5 on 17 Dec (₱450)');
   assertEquals(webRunsWords([r(17, 5, 450), r(20, 3, 300)]), '5 on 17 Dec (₱450) and 3 on 20 Dec (₱300)');
   assertEquals(
      webRunsWords([r(17, 5, 450), r(20, 3, 300), r(21, 3, 200), r(22, 3, 100)]),
      '5 on 17 Dec (₱450), 3 on 20 Dec (₱300) and 2 more'
   );
});

const doc = (over: Partial<Extracted> = {}): Extracted =>
   ({
      readable: true,
      unreadable_reason: null,
      doc_type: 'gcash_history',
      holder_name: 'ANDRES D REYES',
      institution: 'GCash',
      currency: 'PHP',
      period_start: '2026-10-01',
      period_end: '2026-11-19',
      opening_balance: null,
      closing_balance: null,
      payslip: null,
      fields: [],
      visual_anomalies: [],
      transactions: evening().map((t) => ({ ...t, balance: null, page: 1 })),
      ...over
   }) as Extracted;
const flagsOf = (d: Extracted) =>
   runChecks(d, computeMetrics(d), {
      pdfs: [],
      duplicateOf: [],
      kycName: 'Andres Demo Reyes',
      statedMonthlyIncome: null,
      loan: null,
      now: Date.parse('2026-11-20')
   });

Deno.test('a paper: an orange mark for a person, no points off, never red; none on another currency', () => {
   const flags = flagsOf(doc());
   const mark = flags.filter((f) => f.code === GAMBLING_MAYBE_FLAG);
   assertEquals(mark, [{ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: webMaybeDetail(RUN) }]);
   assert(!isBackupFind(mark[0]) && !isSaidBet(mark[0]));
   assert(gamblingHeld(flags));
   const without = flags.filter((f) => f !== mark[0]);
   assertEquals(scoreOf(doc(), computeMetrics(doc()), flags), scoreOf(doc(), computeMetrics(doc()), without));
   assertEquals([riskOf(mark), verdictOf(mark, 'gcash_history')], ['orange', { verdict: 'needs_review', reason: null }]);
   assertEquals(
      flagsOf(doc({ currency: 'IDR' })).filter((f) => f.code === GAMBLING_MAYBE_FLAG),
      []
   );
});

Deno.test('the loan request post: said as "may be", without what the team is asked to do', () => {
   const seen = paperSeen({ flags: [{ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: webMaybeDetail(RUN) }] });
   assertEquals([seen?.big, seen?.unsure], [false, true]);
   assertEquals(
      seen?.text,
      'May be betting: “Web Pay” payments with no name, again and again: 5 on 17 Nov (₱450). Online betting sites are often paid this way, in the proof of income they sent'
   );
});

Deno.test('scan facts and the sign-up history: under their own key, never as QR payments', () => {
   const facts = (over: Partial<Extracted> = {}) => scanFacts(doc(over) as never, { holderName: 'Andres Demo Reyes' });
   assertEquals([facts().web_pays, facts().unnamed_pays], [RUN, undefined]);
   assertEquals(
      [facts({ currency: 'IDR' }).web_pays, facts({ holder_name: 'LORNA S CRUZ' }).web_pays, 'web_pays' in facts({ transactions: [] })],
      [undefined, undefined, false]
   );
   const history = historyFacts(doc());
   assertEquals([history.web_pays, history.unnamed_pays, history.bet.total], [RUN, undefined, 0]);
   assertEquals('web_pays' in historyFacts(doc({ transactions: [] })), false);
});

Deno.test('the statement card: a line for the team and no clean "Betting ₱0"', () => {
   const s = {
      id: 's',
      user_id: 'u',
      context: 'loan_request',
      status: 'complete',
      files: [{ mime: 'application/pdf' }],
      income_in_php: 20000,
      bet_total_php: 0,
      days_covered: 30,
      date_from: '2026-11-01',
      date_to: '2026-11-30'
   } as never;
   const text = statementCardText(s, { web: RUN });
   assert(text.includes('🎰 May be betting, please look: “Web Pay” payments with no name, 5 on 17 Nov (₱450)'), text);
   assert(text.includes('⚪ Betting: no name seen') && !text.includes('✅ Betting') && text.includes('🟡 Look at: maybe betting'), text);
   assert(!text.includes('QR payments'), text);
});

Deno.test('the sign-up card: one line to look at, never a red card; not on another person’s paper', () => {
   const card = (over: Record<string, unknown> = {}) =>
      preScreenCard({
         row: {
            name: 'Andres Reyes',
            intake_reads: {
               gcash: {
                  readable: true,
                  doc_type: 'gcash_history',
                  currency: 'PHP',
                  history: { lines: 40, span_days: 30, money_in: 15000, largest_in: [], bet: { count: 0, lenders: [] }, web_pays: RUN },
                  ...over
               }
            }
         },
         url: '',
         account: null,
         buttons: []
      } as never);
   const line = '🎰 May be betting: “Web Pay” payments with no name, 5 on 17 Nov (₱450)';
   assertEquals([card().checks.includes(line), card().tone], [true, 'check']);
   for (const over of [{ currency: 'IDR' }, { holder_name: 'Lorna Cruz' }]) assertEquals(card(over).checks.includes(line), false);
});

const input = (over: Partial<DoubtInput> = {}): DoubtInput => ({
   now: Date.parse('2026-12-01T09:00:00+08:00'),
   idName: 'Andres Demo Reyes',
   evidence: [],
   docs: [],
   scans: [],
   loanForm: undefined,
   signUp: undefined,
   calls: [],
   video: undefined,
   ...over
});
const paper = (transactions: unknown[] = evening(), over: Record<string, unknown> = {}) => ({
   doc_type: 'gcash_history',
   created_at: '2026-11-20T02:00:00Z',
   files: [{ path: 'u/history.jpg' }],
   extracted: { doc_type: 'gcash_history', currency: 'PHP', holder_name: 'ANDRES D REYES', transactions, ...over }
});
const lines = (i: DoubtInput) => notAddingUp(i).lines.filter((l) => l.topic === 'unnamed');

Deno.test('what doesn’t add up: a line for the team, and nothing to ask the borrower', () => {
   const [l, ...more] = lines(input({ docs: [paper()] }));
   assertEquals([l.key, l.label, l.file?.path, more.length], ['web_pays', 'Payments with no name', 'u/history.jpg', 0]);
   assertEquals(
      l.text,
      '“Web Pay” payments with no name, again and again: 5 on 17 Nov (₱450). Online betting sites are often paid this way.'
   );
   assertEquals(l.ask, 'Ask for their GCash history as a PDF: it names who got each payment.');
   assertEquals('borrower' in l, false);
   assertEquals(
      [
         linesToAsk(paper()).size,
         payslipLoanQuestions(input(), paper()).length,
         payslipLoanQuestions(input({ docs: [paper()] }), null).length
      ],
      [0, 0, 0]
   );
   // Kept only as facts, and the same day on both counts once.
   const scan = {
      doc_type: 'gcash_history',
      created_at: '2026-11-20T02:00:00Z',
      origin: 'statement',
      paths: ['u/s.pdf'],
      facts: { web_pays: RUN }
   };
   assertEquals(lines(input({ scans: [scan] }))[0].file?.path, 'u/s.pdf');
   assertEquals(
      lines(input({ docs: [paper()], scans: [scan] })).map((x) => x.text),
      [l.text]
   );
   for (const d of [paper(evening(), { currency: 'IDR' }), paper(evening(), { holder_name: 'LORNA S CRUZ' }), paper(evening('2026-07-01'))])
      assertEquals(lines(input({ docs: [d] })), []);
});

Deno.test('next to QR payments: two lines, and an answer about those is not one about these', () => {
   const qr = ['1:00 PM', '1:10 PM', '1:20 PM'].map((t) => row('2026-11-18', t, -2000, 'Pay via Scanned QR'));
   const answered = {
      ...paper([...evening(), ...qr]),
      questions: [{ id: 'd_unnamed_pays', en: 'Who did you pay?' }],
      answers: [{ id: 'd_unnamed_pays', a: 'My rice supplier' }]
   };
   const [first, second] = lines(input({ docs: [answered] }));
   assertEquals([first.key, second.key], ['unnamed_pays', 'web_pays']);
   assert(first.text.includes('My rice supplier') && !second.text.includes('My rice supplier'));
});

Deno.test('the team’s lines also load a history that only has these', async () => {
   const filters: string[] = [];
   const query: unknown = new Proxy(
      {},
      {
         get: (_t, key) =>
            key === 'then'
               ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok)
               : (...args: unknown[]) => {
                    if (key === 'or') filters.push(String(args[0]));
                    return query;
                 }
      }
   );
   await loadDoubtInput({ from: () => query, rpc: () => query }, 'u');
   assertEquals(
      filters.filter((f) => f.includes('payslip')),
      ['doc_type.eq.payslip,facts->unnamed_pays.not.is.null,facts->web_pays.not.is.null']
   );
});

// ── what keeps it away from the borrower, and in front of the team ─────────────────────────────
const WEB_FLAG = { code: GAMBLING_MAYBE_FLAG, severity: 'orange' as const, detail: webMaybeDetail(RUN) };
const NAMED_FLAG = {
   code: GAMBLING_MAYBE_FLAG,
   severity: 'orange' as const,
   detail: '🎰 May be betting, not on our list: TestPlay. Please look at the photos.'
};
const OTHER_FLAG = {
   code: 'income_below_stated',
   severity: 'orange' as const,
   detail: 'Said 30000/month in their bio; this document shows about 9000.'
};

Deno.test('the AI that writes questions for the borrower never gets it; the other flags pass as before', () => {
   assert(isWebPayFind(WEB_FLAG));
   assert(!isWebPayFind(NAMED_FLAG) && !isWebPayFind(OTHER_FLAG) && !isWebPayFind({ code: 'gambling', detail: WEB_FLAG.detail }));
   assertEquals(flagsForOpinion([OTHER_FLAG, WEB_FLAG, NAMED_FLAG]), [OTHER_FLAG, NAMED_FLAG]);
});

Deno.test('the same photos checked again: it stays, once; betting found for certain decides', () => {
   assertEquals(keepBackupFinds({ red: null, hold: [] }, [WEB_FLAG, NAMED_FLAG]).hold, [WEB_FLAG]);
   assertEquals(keepBackupFinds({ red: null, hold: [WEB_FLAG] }, [WEB_FLAG]).hold, [WEB_FLAG]);
   const red = { red: { code: 'gambling', severity: 'red' as const, detail: '🎰 Gambling in the history: 3 lines.' }, hold: [] };
   assertEquals(keepBackupFinds(red, [WEB_FLAG]), red);
});

Deno.test('the “No gambling” check next to it: its line, and never a ✅', () => {
   const check = { key: 'gambling', label: 'No gambling', status: 'pass' as const, notes: [] as string[] };
   assertEquals(withWebPayNote(check, [OTHER_FLAG, WEB_FLAG]), { ...check, status: 'warn', notes: [WEB_FLAG.detail] });
   assertEquals(withWebPayNote(check, [OTHER_FLAG, NAMED_FLAG]), check);
   const failed = { ...check, status: 'fail' as const, notes: ['🎰 Gambling in the history: 3 lines.'] };
   assertEquals(withWebPayNote(failed, [WEB_FLAG]), { ...failed, notes: [...failed.notes, WEB_FLAG.detail] });
   const said = { ...check, status: 'warn' as const, notes: [WEB_FLAG.detail] };
   assertEquals(withWebPayNote(said, [WEB_FLAG]), said);
});

Deno.test('the loan request post: a name the AI calls betting is said before “Web Pay”', () => {
   assert(paperSeen({ flags: [WEB_FLAG, NAMED_FLAG] })?.text.includes('TestPlay'));
   assert(paperSeen({ flags: [NAMED_FLAG, WEB_FLAG] })?.text.includes('TestPlay'));
   assert(paperSeen({ flags: [WEB_FLAG] })?.text.includes('“Web Pay” payments'));
});
