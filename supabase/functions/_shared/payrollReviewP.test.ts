// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/payrollReviewP.test.ts
// SIGN-UP PAYROLL PATH, review round P: the payday rule (P1, P2) pinned END TO END (the real pay check → the real card
// walk → the real evaluateIntake holds), the sender rules (P3, P4, P8). Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { evaluateIntake } from './intakeEvaluate.ts';
import { cardById, firstOpenCard, payCheckState } from './intakeCards.ts';
import { intakePayrollCheck } from './intakePayrollCheck.ts';
import type { PayRoute } from './intakePayroll.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const DAY = 86_400_000;
const T = 'a'.repeat(32);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The pay lands on the payday, or on the Friday before when the payday is a Saturday or a Sunday. */
const landsOn = (d: string) => (weekday(d) === 6 ? plus(d, -1) : weekday(d) === 0 ? plus(d, -2) : d);
const file = (n: string) => ({ files: [{ path: `${T}/${n}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: description });
const hist = (start: string, end: string, rows: Any[]): Any => {
   const f: Any[] = [];
   for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 3 * DAY) f.push(tx(new Date(t).toISOString().slice(0, 10), 120, 'Cash in'));
   // Round Q2: the days a history shows are its lines' days; a line on its last day keeps the crop where it is.
   if (f[f.length - 1]?.date !== end) f.push(tx(end, 120, 'Cash in'));
   return { readable: true, doc_type: 'bank_statement', institution: 'BPI', holder_name: 'RIZA MAKABAYAN', currency: 'PHP', period_start: start, period_end: end, transactions: [...f, ...rows] };
};
const PAY = 'PAYROLL NORTHWIND CONTACT';
const COMPANY = 'Northwind Contact Co.';
const slip = { path: `${T}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 22000, net_monthly_php: 18000, period_days: 30, pay_halves: { got: ['1–15', '16–30'], full: true }, employer: 'NORTHWIND CONTACT CO INC', currency: 'PHP', warnings: [] };
const POOL: Any = {
   work: 'job', jobstart: 'gt12', payer: 'here', side: { has: 'no', from: [], amount: null }, proof: file('intake-proof-1.jpg'), mismatch: { v: 'proof_right' },
   gcash: file('intake-gcash-1.jpg'), paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` }, bill: file('intake-bill-1.jpg'), rent: { mode: 'pay', amount: 4000 },
   bills: { none: false, amount: 2500 }, late: { v: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null }, apphist: { used: 'no', why: null, gscore: null },
   famsend: { has: 'no', amount: null }, g1: 'none', g2: 'no', purpose: { v: 'food' }, payback: 'payday', backup: 'wait'
};
/** The whole sign-up walked with the real cards, the real pay check of this history, the real end: its holds. */
const endToEnd = (route: PayRoute, doc: Any, sent: string, company = COMPANY) => {
   const c = intakePayrollCheck(route, doc, { today: sent, sentAt: `${sent}T03:00:00Z`, idName: 'RIZA MAKABAYAN' });
   const reads: Any = { rules: { payroll: true }, proof: slip, gcash: { path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 32, currency: 'PHP', warnings: [], payroll_check: c } };
   const pool = { ...POOL, jobkind: { v: 'bpo', company }, payroute: route };
   const a: Any = {};
   for (let i = 0; i < 40; i++) {
      const o = firstOpenCard(a, reads);
      if (!o) break;
      // Never stuck: every card the walk reaches has an answer (the borrower always goes on).
      assert(pool[o.id] !== undefined, `stuck at ${o.id}`);
      a[o.id] = pool[o.id];
   }
   assert(cardById('payroute')!.valid(route, a, reads));
   const r = evaluateIntake(a, reads);
   assert(r.outcome !== 'rejected', `rejected: ${r.holds.join(',')}`);
   return { c, holds: r.holds, why: payCheckState(a, reads)?.why ?? null };
};

type Scenario = { name: string; route: PayRoute; payday: string; paydays: string[]; start?: string };
const twice: PayRoute = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9000, who: 'employer', from: COMPANY };
const once = (day: number): PayRoute => ({ ...twice, when: 'once', days: [day], amount: 18000 });
const SCENARIOS: Scenario[] = [
   { name: 'semi-monthly 15 / last day', route: twice, payday: '2026-12-15', paydays: ['2026-10-15', '2026-10-31', '2026-11-15', '2026-11-30', '2026-12-15', '2026-12-31', '2027-01-15'] },
   { name: 'monthly on the 5th (Dec 5 is a Saturday: paid Friday Dec 4)', route: once(5), payday: '2026-12-05', paydays: ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05', '2027-01-05'] },
   { name: 'monthly on the last day', route: once(31), payday: '2026-12-31', paydays: ['2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'] },
   { name: 'monthly on the last day, Feb 28 (a Sunday: paid Friday Feb 26)', route: once(31), payday: '2027-02-28', paydays: ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31'] },
   { name: 'monthly on the last day, Feb 29 (leap year)', route: once(31), payday: '2028-02-29', paydays: ['2027-11-30', '2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31'] },
   { name: 'semi-monthly, weekend payday (May 15 is a Saturday: paid Friday May 14)', route: twice, payday: '2027-05-15', paydays: ['2027-03-15', '2027-03-31', '2027-04-15', '2027-04-30', '2027-05-15', '2027-05-31', '2027-06-15'] }
];
const OFFSETS = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7];
const SENT_AFTER = [0, 1, 3, 6, 10];
const amountOf = (r: PayRoute) => r.amount;
const docFor = (s: Scenario, end: string, paidUpTo: string | null) => {
   const start = s.start ?? plus(s.payday, -75);
   const rows = s.paydays.filter((q) => paidUpTo !== null && q <= paidUpTo && landsOn(q) <= end && landsOn(q) >= start).map((q) => tx(landsOn(q), amountOf(s.route), PAY));
   return hist(start, end, rows);
};
const before = (s: Scenario, d: string) => s.paydays.filter((q) => q < d).pop()!;

Deno.test('P1 grid: pay stopped one cycle ago is never the ✅ once its payday is before the sending day (crop −3…+7 × sent +0/+1/+3/+6/+10)', () => {
   let cells = 0;
   for (const s of SCENARIOS)
      for (const off of OFFSETS)
         for (const late of SENT_AFTER) {
            const end = plus(s.payday, off);
            const sent = plus(end, late);
            const { holds, why } = endToEnd(s.route, docFor(s, end, before(s, s.payday)), sent);
            const due = s.payday < sent;
            const cell = `${s.name}: history to ${end}, sent ${sent}`;
            if (due) assert(holds.includes('paycheck') || holds.includes('paymatch'), `${cell} → ✅ (${why})`);
            // Sent on or before the payday: that pay can still come; the payday before decides (paid → the ✅).
            else assertEquals(holds, [], `${cell} (${why})`);
            cells += 1;
         }
   assertEquals(cells, SCENARIOS.length * OFFSETS.length * SENT_AFTER.length);
});

Deno.test('P1 grid: pay stopped two cycles ago is held in every cell (the older empty payday is shown whole: paymatch)', () => {
   for (const s of SCENARIOS)
      for (const off of OFFSETS)
         for (const late of SENT_AFTER) {
            const end = plus(s.payday, off);
            const sent = plus(end, late);
            const { holds, why } = endToEnd(s.route, docFor(s, end, before(s, before(s, s.payday))), sent);
            assert(holds.includes('paymatch'), `${s.name}: history to ${end}, sent ${sent} → ${holds.join(',')} (${why})`);
         }
});

/**
 * Honest borrowers (paid on every payday, on the Friday before a weekend one): held exactly when a payday before the
 * sending day has its pay after the history's last day (the history does not show it). The count is in the report.
 */
const honestHeld: Record<string, string[]> = {};
Deno.test('P1 grid: honest borrowers are held exactly when a payday before the sending day is not shown with its pay', () => {
   for (const s of SCENARIOS) {
      honestHeld[s.name] = [];
      for (const off of OFFSETS)
         for (const late of SENT_AFTER) {
            const end = plus(s.payday, off);
            const sent = plus(end, late);
            const { holds, why } = endToEnd(s.route, docFor(s, end, '9999-12-31'), sent);
            const unseen = s.paydays.filter((q) => q < sent && landsOn(q) > end);
            const cell = `${s.name}: history to ${end}, sent ${sent}`;
            if (unseen.length) {
               assert(holds.includes('paycheck') && !holds.includes('paymatch'), `${cell} → ${holds.join(',')} (${why})`);
               assert(why === 'not_yet' || why === 'ends_early', `${cell}: ${why}`);
               honestHeld[s.name].push(`${off >= 0 ? '+' : ''}${off}/${late}`);
            } else assertEquals(holds, [], `${cell} (${why})`);
         }
   }
   const total = Object.values(honestHeld).reduce((n, l) => n + l.length, 0);
   console.log(`honest cells held: ${total} of ${SCENARIOS.length * OFFSETS.length * SENT_AFTER.length}`);
   for (const [k, v] of Object.entries(honestHeld)) console.log(`  ${k}: ${v.length} (${v.join(' ')})`);
});

Deno.test('P1: a new job whose first pay is the newest payday', () => {
   const s = SCENARIOS[0];
   // The history starts after the payday before's landing window: nothing older to answer, the first pay decides.
   const fresh = (end: string, rows: Any[]) => hist('2026-12-06', end, rows);
   assertEquals(endToEnd(twice, fresh('2026-12-20', [tx('2026-12-15', 9000, PAY)]), '2026-12-20').holds, []);
   // The same history sent Jan 2, Dec 31 not shown: held (a person looks), never the ✅.
   assertEquals(endToEnd(twice, fresh('2026-12-20', [tx('2026-12-15', 9000, PAY)]), '2027-01-02').why, 'ends_early');
   // A longer history with the payday before the job started empty: held paymatch ("nothing seen on Nov 30"), a person
   // looks (the borrower goes on). Not built for: the team reads the job start (review P1 note).
   const long = endToEnd(twice, hist('2026-11-20', '2026-12-20', [tx('2026-12-15', 9000, PAY)]), '2026-12-20');
   assertEquals([long.why, long.holds.includes('paymatch')], ['missed', true]);
   assert(s.paydays.includes('2026-11-30'));
});

Deno.test('P1: the team line names the payday not seen yet and where the history ends', async () => {
   const { payrollCardFacts } = await import('./intakePlacement.ts');
   const route = twice;
   const c = intakePayrollCheck(route, hist('2026-11-10', '2026-12-17', [tx('2026-11-13', 9000, PAY), tx('2026-11-30', 9000, PAY)]), { today: '2026-12-27', sentAt: '2026-12-27T03:00:00Z' });
   assertEquals(c.not_yet, { payday: '2026-12-15', ends: '2026-12-17' });
   const a: Any = { work: 'job', jobkind: { v: 'bpo', company: COMPANY }, jobstart: 'gt12', payroute: route, gcash: file('intake-gcash-1.jpg') };
   const reads: Any = { rules: { payroll: true }, gcash: { path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', currency: 'PHP', warnings: [], payroll_check: c } };
   const res = evaluateIntake(a, reads);
   assert(res.holds.includes('paycheck'));
   const line = payrollCardFacts(res)[1].value;
   assert(line.includes('Pay for Dec 15 not seen yet (history ends Dec 17) ❌'), line);
});

// ── P2: weekly pay under the same rule ──────────────────────────────────────────────────────────────────────────────
const weekly: PayRoute = { where: 'bank', account: 'BPI', when: 'weekly', days: [], amount: 4000, who: 'employer', from: COMPANY };
const fridays = (from: string, to: string) => {
   const out: string[] = [];
   for (let d = from; d <= to; d = plus(d, 7)) out.push(d);
   return out;
};
Deno.test('P2: weekly pay, every Friday: stopped pay held, honest pay through, no rhythm held (paycheck)', () => {
   assertEquals(weekday('2026-11-06'), 5);
   const all = fridays('2026-11-06', '2027-01-29');
   const run = (end: string, sent: string, paid: string[]) => endToEnd(weekly, hist('2026-11-02', end, paid.filter((d) => d <= end).map((d) => tx(d, 4000, PAY))), sent);
   // Honest, sent the day after a payday with the history to that day: through.
   assertEquals(run('2026-12-19', '2026-12-19', all).holds, []);
   // Stopped after Dec 4: Dec 11 and Dec 18 shown whole with nothing → paymatch (not found).
   const stop = run('2026-12-20', '2026-12-20', all.filter((d) => d <= '2026-12-04'));
   assertEquals([stop.why, stop.holds.includes('paymatch')], ['not_found', true]);
   // Stopped after Dec 11, history cropped to Dec 18 (the payday itself), sent Dec 22: not seen yet (paycheck).
   const crop = run('2026-12-18', '2026-12-22', all.filter((d) => d <= '2026-12-11'));
   assertEquals([crop.why, crop.c.not_yet], ['not_yet', { payday: '2026-12-18', ends: '2026-12-18' }]);
   // Cropped to Dec 16 (before the Friday), sent Dec 22: ends early.
   assertEquals(run('2026-12-16', '2026-12-22', all.filter((d) => d <= '2026-12-11')).why, 'ends_early');
   // One week skipped in the middle (Nov 27), the rest paid: missed (paymatch).
   const skip = run('2026-12-19', '2026-12-19', all.filter((d) => d !== '2026-11-27'));
   assertEquals(skip.why, 'missed');
   // One pay line only (no rhythm): paycheck "weekly pay: could not check the last paydays".
   const one = endToEnd(weekly, hist('2026-12-10', '2026-12-19', [tx('2026-12-18', 4000, PAY)]), '2026-12-19');
   assertEquals([one.why, one.c.weekly_unchecked, one.c.every_days], ['weekly_unchecked', true, null]);
   assert(one.holds.includes('paycheck') && !one.holds.includes('paymatch'));
});

Deno.test('P2: pay every two weeks answered as weekly: the rhythm comes from the lines (14 days)', () => {
   // ₱8,000 every other Friday from the company (twice the weekly amount: the company's bigger pay counts, up to 3×).
   const days = fridays('2026-11-06', '2026-12-31').filter((_, i) => i % 2 === 0);
   const doc = (end: string, paid: string[]) => hist('2026-11-02', end, paid.filter((d) => d <= end).map((d) => tx(d, 8000, PAY)));
   const ok = endToEnd(weekly, doc('2026-12-19', days), '2026-12-19');
   assertEquals([ok.c.every_days, ok.holds], [14, []]);
   // Stopped after Dec 4: Dec 18 shown whole (to Dec 23) with nothing → not found.
   const stop = endToEnd(weekly, doc('2026-12-23', days.filter((d) => d <= '2026-12-04')), '2026-12-23');
   assertEquals([stop.c.every_days, stop.why], [14, 'not_found']);
});

// ── P3 / P4 / P8: who a pay line came from ──────────────────────────────────────────────────────────────────────────
Deno.test('P3: the company\'s name on a line never hides a person, a masked name or a number on it (end to end: no ✅)', async () => {
   const { senderKind, senderToken } = await import('./payLines.ts');
   const cases: Array<[string, string, string, string]> = [
      ['BPI', 'Instapay from BPI - MARIA SANTOS', 'person', 'MA*** SA***'],
      ['BDO', 'Fund transfer from BDO account of J*** D.', 'masked', 'J*** D***'],
      ['GCash Inc', 'Received GCash from 09171234567', 'phone', 'a phone number'],
      ['Santos', 'Received from MA*A SANTOS', 'masked', 'MA*** SA***'],
      ['J&T', 'Received from J&T SANTOS', 'person', 'SA***'],
      ['Alpha', 'Instapay from ALPHA REYES', 'person', 'RE***']
   ];
   for (const [company, line, kind, shown] of cases) {
      const k = senderKind({ description: line, source_text: null }, company, 'RIZA MAKABAYAN');
      assertEquals([k.kind, k.shown], [kind, shown], `${company} + ${line}`);
      assert(senderToken(k) !== '[the company they named]');
      const route: PayRoute = { ...twice, from: company };
      const doc = hist('2026-11-10', '2026-12-20', ['2026-11-13', '2026-11-30', '2026-12-15'].map((d) => tx(d, 9000, line)));
      const c = intakePayrollCheck(route, doc, { today: '2026-12-20', sentAt: '2026-12-20T03:00:00Z', idName: 'RIZA MAKABAYAN' });
      assert(c.sender_ok !== true, `${company}: sender_ok`);
      // The team line shows the sender in its masked printed form, never the company's name nor the whole name.
      assertEquals(c.rows[0]?.sender, shown, `${company} team line`);
      const a: Any = { work: 'job', jobkind: { v: 'bpo', company }, jobstart: 'gt12', payroute: route, gcash: file('intake-gcash-1.jpg') };
      const reads: Any = { rules: { payroll: true }, proof: { ...slip, employer: company.toUpperCase() }, gcash: { path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', currency: 'PHP', warnings: [], payroll_check: c } };
      const st = payCheckState(a, reads);
      assert(st?.hold !== null, `${company}: ${st?.why}`);
      assert(evaluateIntake(a, reads).holds.some((h) => h === 'paycheck' || h === 'paymatch'), company);
   }
});

Deno.test('P3: honest payroll lines stay the company (legal forms, the country, descriptive words, their own name, the amount)', async () => {
   const { senderKind } = await import('./payLines.ts');
   const own = 'RIZA MAKABAYAN';
   for (const [company, line] of [
      [COMPANY, 'PAYROLL NORTHWIND CONTACT'],
      [COMPANY, 'PAYROLL NORTHWIND PHILS. CORPORATION'],
      [COMPANY, 'Fund transfer from NORTHWIND CONTACT CENTER INC'],
      [COMPANY, 'SALARY CREDIT NORTHWIND CONTACT CO 9000'],
      [COMPANY, 'Payroll credit - NORTHWIND CONTACT CO - RIZA MAKABAYAN'],
      [COMPANY, 'PAYROLL NORTHWIND CONTACT Remarks: DEC 1-15 SALARY'],
      ['Alpha', 'Instapay from ALPHA BPO SOLUTIONS INC'],
      ['J&T', 'Received from J&T EXPRESS INC']
   ])
      assertEquals(senderKind({ description: line, source_text: null, amount: 9000 }, company, own).kind, 'company', `${company} + ${line}`);
});

Deno.test('P4: a note that names someone makes the line a person\'s ("[note names a person]"); a note with no name is cut', async () => {
   const { senderKind, senderToken, typeWords } = await import('./payLines.ts');
   for (const line of ['Details: Instapay from JUAN DELA CRUZ', 'Description: Fund transfer from JUAN DELA CRUZ', 'Fund transfer Remarks: JUAN DELA CRUZ', 'Instapay transfer Message: from Juan', 'PAYROLL NORTHWIND CONTACT Ref: PEDRO REYES', 'PAYROLL NORTHWIND CONTACT Note: from Ana']) {
      const k = senderKind({ description: line, source_text: null }, COMPANY, 'RIZA MAKABAYAN');
      assertEquals([k.kind, senderToken(k)], ['person', '[note names a person]'], line);
   }
   // No name in the note: cut, never read (its words are not the bank's).
   const cut = senderKind({ description: 'Instapay transfer Note: salary po thanks', source_text: null }, COMPANY, 'RIZA MAKABAYAN');
   assertEquals(cut.kind, 'none');
   assertEquals(typeWords({ description: 'Received from JUAN note: SALARY', source_text: null }), []);
   // Their own name in a note is not someone else.
   assertEquals(senderKind({ description: 'PAYROLL NORTHWIND CONTACT Remarks: RIZA MAKABAYAN', source_text: null }, COMPANY, 'RIZA MAKABAYAN').kind, 'company');
});

Deno.test('P8: "from MAYA" / "from ING" alone is a person; the wallet only inside a phrase the banks print', async () => {
   const { senderKind } = await import('./payLines.ts');
   for (const line of ['Received from MAYA', 'Instapay from MAYA', 'Received from ING', 'Fund transfer from Ing'])
      assertEquals(senderKind({ description: line, source_text: null }, COMPANY, 'RIZA MAKABAYAN').kind, 'person', line);
   for (const line of ['Cash in via Maya', 'Received from Maya Wallet', 'Transfer from GCash to Maya', 'Received Maya', 'Received from BPI'])
      assertEquals(senderKind({ description: line, source_text: null }, COMPANY, 'RIZA MAKABAYAN').kind, 'none', line);
});

Deno.test('P5: sameCompany only when the words left are the same, or one side adds descriptive words only', async () => {
   const { sameCompany, DESCRIPTIVE_WORDS } = await import('./intakePayroll.ts');
   for (const [a, b] of [
      ['S&R', 'S-R Trading'],
      ['P&G', 'P-G Foods'],
      ['A&W', 'A-W Trading Inc'],
      ['E&E Corp', 'E-E Construction'],
      ['7-Eleven', 'Eleven Trading'],
      ['7-Eleven', 'Eleven'],
      ['HP', 'HP Lending'],
      ['Northwind Contact', 'Northwind Lending Corp'],
      ['Alpha', 'Alpha Pawnshop'],
      ['Alpha', 'Alpha Remittance Center'],
      ['Customer Care Inc', 'Customer Care Asia'],
      ['S&R', 'S-R']
   ])
      assert(!sameCompany(a, b) && !sameCompany(b, a), `${a} ≠ ${b}`);
   for (const [a, b] of [
      ['J&T', 'J & T'],
      ['J&T', 'J&T EXPRESS INC'],
      ['Alpha', 'ALPHA BPO SOLUTIONS INC'],
      ['Northwind Contact Co.', 'NORTHWIND PHILS. CORPORATION'],
      ['Northwind Contact Co.', 'Northwind Contact Center, Inc.'],
      ['Northwind Contact Co.', 'Northwind Contact Philippines Corp'],
      ['7-Eleven', '7-ELEVEN INC']
   ])
      assert(sameCompany(a, b) && sameCompany(b, a), `${a} = ${b}`);
   for (const w of ['lending', 'loans', 'financing', 'credit', 'pawnshop', 'trading', 'remittance', 'foods', 'construction']) assert(!DESCRIPTIVE_WORDS.includes(w), w);
});

Deno.test('P9: characters that show nothing are taken out before anything else', async () => {
   const { companyReadable, sameCompany, plainChars } = await import('./intakePayroll.ts');
   assertEquals(plainChars('J\ufeff&\u200bT\u200e'), 'J&T');
   assertEquals(plainChars('J\u0085&T\tX'), 'J &T X');
   assert(sameCompany('J\ufeff&T', 'J&T') && sameCompany('J\u200d&\u200cT Express', 'J&T EXPRESS INC'));
   assert(companyReadable('J\u202e&T'));
   // Control characters too; the joiner with spaces around it is the joiner ("J &T" = "J&T", "S - R" = "S-R" ≠ "S&R").
   assertEquals(plainChars('J\u0001&\u001fT\u007f\u009f'), 'J&T');
   assert(sameCompany('J &T', 'J&T') && sameCompany('J& T Express', 'J&T EXPRESS INC') && sameCompany('S - R', 'S-R Inc'));
   assert(!sameCompany('S - R', 'S&R') && !sameCompany('S & R', 'S-R'));
   assert(companyReadable('J &T') && companyReadable('P &G'));
});

Deno.test('P7: the phone drops the history on exactly the cases the database drops it (shared cases, payrollRouteKey)', async () => {
   const { payrollRouteKey } = await import('./intakeCards.ts');
   const f = JSON.parse(await Deno.readTextFile(new URL('../../tests/fixtures/route_change_cases.json', import.meta.url)));
   assert(f.cases.length >= 10);
   for (const c of f.cases) {
      // IntakeFlow.tsx: a job card's company becomes the pay card's sender (trimmed); then the keys are compared.
      const next = c.card === 'jobkind' ? { ...f.base, from: String(c.value.company).trim() } : { ...f.base, ...c.value };
      assertEquals(payrollRouteKey(f.base) !== payrollRouteKey(next), c.drops, c.why);
   }
   assertEquals(payrollRouteKey(f.base), 'bank|BPI|twice|15+31|9000|northwind contact co.');
});

Deno.test('P6: a client abroad\'s history lines never stay on a read the phone or the start functions get', async () => {
   const { publicRead, withPayPrivate } = await import('./payPrivate.ts');
   const check = { route: 'R', near: true, rows: [] };
   const r = { path: 'p/intake-gcash-1.jpg', status: 'read', readable: true, abroad_key: 'K1', abroad_check: check } as never;
   assertEquals('abroad_check' in publicRead(r), false);
   assertEquals((publicRead(r) as { abroad_key?: string }).abroad_key, 'K1');
   const back = withPayPrivate({ gcash: publicRead(r) } as never, { gcash: { path: 'p/intake-gcash-1.jpg', files_key: 'K1', abroad: check } });
   assertEquals((back.gcash as { abroad_check?: unknown }).abroad_check, check);
   // Another read (other files, or another first file): not put back.
   assertEquals('abroad_check' in (withPayPrivate({ gcash: { ...(publicRead(r) as object), abroad_key: 'K2' } } as never, { gcash: { path: 'p/intake-gcash-1.jpg', files_key: 'K1', abroad: check } }).gcash as object), false);
   assertEquals('abroad_check' in (withPayPrivate({ gcash: { ...(publicRead(r) as object), path: 'p/other.jpg' } } as never, { gcash: { path: 'p/intake-gcash-1.jpg', files_key: 'K1', abroad: check } }).gcash as object), false);
});

Deno.test('P6: the end view the borrower gets carries none of the result\'s private parts', async () => {
   const { intakeEndViewOf } = await import('./intakePlacement.ts');
   const r = { outcome: 'held', holds: ['paycheck'], flags: ['SENTINEL-FLAG'], payroll: { why: 'abroad', abroadLines: ['SENTINEL-JOB', 'SENTINEL-HISTORY'], check: { lines: [{ sender: 'SENTINEL-LINE' }] } } } as never;
   const v = intakeEndViewOf(r);
   assertEquals(v, { outcome: 'held', start: null, notYetReason: null });
   assert(!JSON.stringify(intakeEndViewOf({ ...(r as object), outcome: 'not_yet', notYetReason: 'gaps' } as never)).includes('SENTINEL'));
});
