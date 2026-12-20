// cd supabase/functions && deno test --no-check --allow-env --allow-read _shared/payrollReviewQ.test.ts
// SIGN-UP PAYROLL PATH, review round Q (the fifth review): the pay check FAILS CLOSED. Q1 no ✅ without a payday before
// the sending day that the history shows paid; Q2 the days a history shows are its rows' days (the statement step and
// the GCash card's own read, end to end); Q3 a payday between the read and Send; Q4 one pay line answers one payday;
// Q5 their own name on a payroll line is their pay. Made-up people, companies and amounts only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { cardById, firstOpenCard, payCheckState, payMatchView, paydaySinceRead } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { checkDocOf, historySpan, intakePayrollCheck } from './intakePayrollCheck.ts';
import type { PayRoute } from './intakePayroll.ts';
import { payrollCardFacts, placeIntake, sendDayOf, serverReads } from './intakePlacement.ts';
import { readIntakeUpload } from './intakeRead.ts';
import { senderKind } from './payLines.ts';
import { withPayPrivate } from './payPrivate.ts';
import { readStatementFiles } from './statementRead.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const DAY = 86_400_000;
const T = 'a'.repeat(32);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: description });
const PAY = 'PAYROLL NORTHWIND CONTACT';
const COMPANY = 'Northwind Contact Co.';
const filler = (a: string, b: string, step = 3) => {
   const o: Any[] = [];
   for (let t = Date.parse(`${a}T00:00:00Z`); t <= Date.parse(`${b}T00:00:00Z`); t += step * DAY) o.push(tx(new Date(t).toISOString().slice(0, 10), 150, 'Cash in'));
   return o;
};
const doc = (o: Any): Any => ({
   readable: true, unreadable_reason: null, doc_type: 'bank_statement', holder_name: 'RIZA MAKABAYAN', institution: 'BPI', currency: 'PHP',
   period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: null, fields: [], transactions: [], visual_anomalies: [], ...o
});
const twice: PayRoute = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9000, who: 'employer', from: COMPANY };
const once: PayRoute = { ...twice, when: 'once', days: [31], amount: 18000 };
const weekly: PayRoute = { ...twice, when: 'weekly', days: [], amount: 4000 };
const changes: PayRoute = { ...twice, when: 'changes', days: [], amount: 18000 };
const file = (n: string) => ({ files: [{ path: `${T}/${n}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const slip = { path: `${T}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 22000, net_monthly_php: 18000, period_days: 30, pay_halves: { got: ['1–15', '16–30'], full: true }, employer: 'NORTHWIND CONTACT CO INC', currency: 'PHP', warnings: [] };
const POOL: Any = {
   work: 'job', jobstart: 'gt12', payer: 'here', side: { has: 'no', from: [], amount: null }, proof: file('intake-proof-1.jpg'), mismatch: { v: 'proof_right' },
   gcash: file('intake-gcash-1.jpg'), paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` }, bill: file('intake-bill-1.jpg'), rent: { mode: 'pay', amount: 4000 },
   bills: { none: false, amount: 2500 }, late: { v: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null }, apphist: { used: 'no', why: null, gscore: null },
   famsend: { has: 'no', amount: null }, g1: 'none', g2: 'no', purpose: { v: 'food' }, payback: 'payday', backup: 'wait'
};
const gcashRead = (c: Any) => ({ path: `${T}/intake-gcash-1.jpg`, status: 'read', readable: true, doc_type: 'bank_statement', monthly_php: 18000, period_days: 32, currency: 'PHP', warnings: [], payroll_check: c });
/** The whole sign-up walked with the real cards and the real end, for one check: its holds (never stuck, never rejected). */
const walk = (route: PayRoute, c: Any, sendDay: string | null = null) => {
   const saved: Any = { rules: { payroll: true }, proof: slip, gcash: gcashRead(c) };
   const pool = { ...POOL, jobkind: { v: 'bpo', company: route.from }, payroute: route };
   const a: Any = {};
   for (let i = 0; i < 40; i++) {
      const o = firstOpenCard(a, saved);
      if (!o) break;
      assert(pool[o.id] !== undefined, `stuck at ${o.id}`);
      a[o.id] = pool[o.id];
   }
   assert(cardById('payroute')!.valid(route, a, saved));
   const reads = sendDay ? serverReads(a, saved, null, null, undefined, sendDay) : saved;
   const r = evaluateIntake(a, reads);
   // Never refused: every rule here only holds the ✅ (the outcome type has no 'rejected' for this path).
   assert((r.outcome as string) !== 'rejected');
   return { a, reads, r, holds: r.holds, why: payCheckState(a, reads)?.why ?? null };
};
const check = (route: PayRoute, d: Any, today: string, idName: string | null = 'RIZA MAKABAYAN') => intakePayrollCheck(route, d, { today, sentAt: `${today}T03:00:00Z`, idName });

// ── Q1: fail closed ────────────────────────────────────────────────────────────────────────────────────────────────
/** The paydays a route says, from `from` up to (not including) `to`. */
const saidPaydays = (r: PayRoute, from: string, to: string): string[] => {
   const out: string[] = [];
   for (let m = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 2, 1); ; ) {
      const d0 = new Date(m);
      const [y, mo] = [d0.getUTCFullYear(), d0.getUTCMonth()];
      if (new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10) >= to) break;
      const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      for (const day of r.days) out.push(new Date(Date.UTC(y, mo, Math.min(day, last))).toISOString().slice(0, 10));
      m = Date.UTC(y, mo + 1, 1);
   }
   return out.filter((d) => d >= from && d < to).sort();
};
/**
 * The invariant every pass must meet: the check names the payday it judged (before the day it was read), the history
 * has a pay line in that payday's window, and every payday they said between it and the day it was read is answered by
 * a pay line in its own window (no line used twice). Weekly: the judged payday and its line only (the rhythm is the
 * lines' own). Returns the failure, or null.
 */
const passBroken = (route: PayRoute, d: Any, today: string, c: Any): string | null => {
   if (!c.judged) return 'no judged payday';
   if (!(c.judged < today)) return `judged ${c.judged} is not before ${today}`;
   const pays = (d.transactions as Any[]).filter((t) => t.amount >= route.amount * 0.75 && /PAYROLL|NORTHWIND/.test(t.description));
   const lineIn = (p: string, used: Set<Any>) => pays.find((t) => !used.has(t) && t.date >= plus(p, -4) && t.date <= plus(p, 5));
   const used = new Set<Any>();
   if (!lineIn(c.judged, used)) return `no pay line near ${c.judged}`;
   if (route.when === 'once' || route.when === 'twice')
      for (const p of saidPaydays(route, plus(c.judged, 1), today).reverse()) {
         const t = lineIn(p, used);
         if (!t) return `payday ${p} after the judged one is not answered`;
         used.add(t);
      }
   return null;
};
type Shape = { name: string; rel: 'empty' | 'non-empty'; doc: (r: PayRoute) => Any; today: string };
const payLines = (r: PayRoute, days: string[], desc = PAY) => days.map((d) => tx(d, r.amount, desc));
const SHAPES: Shape[] = [
   { name: 'paid on every payday', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, r.when === 'weekly' ? ['2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18'] : ['2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30', '2026-12-15'])] }) },
   { name: 'pay stopped after Nov 30', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, r.when === 'weekly' ? ['2026-11-13', '2026-11-20', '2026-11-27'] : ['2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30'])] }) },
   { name: 'every payday partial (a 4-day history), pay older', rel: 'empty', today: '2026-12-20', doc: (r) => doc({ period_start: '2026-12-16', period_end: '2026-12-19', transactions: [...filler('2026-12-16', '2026-12-19', 1), ...payLines(r, ['2026-11-30'])] }) },
   { name: 'only a not-due payday paid (early pay, sent before the payday)', rel: 'empty', today: '2026-12-29', doc: (r) => doc({ transactions: [...filler('2026-12-20', '2026-12-29', 1), ...payLines(r, ['2026-12-28'])] }) },
   { name: 'no dated lines', rel: 'empty', today: '2026-12-20', doc: (r) => doc({ period_start: '2026-11-01', period_end: '2026-12-20', transactions: payLines(r, ['2026-11-30', '2026-12-15']).map((t) => ({ ...t, date: 'Dec ??' })) }) },
   { name: 'a person sends the pay on the payday', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, ['2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30', '2026-12-15'], 'Received from JUAN DELA CRUZ')] }) },
   { name: 'their own money on the payday', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, ['2026-11-13', '2026-11-30', '2026-12-15'], 'Cash in from RIZA MAKABAYAN')] }) },
   { name: 'another bank printed than the pay account', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ institution: 'Metrobank', transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, ['2026-11-13', '2026-11-30', '2026-12-15'])] }) },
   { name: 'printed period wider than the rows (35-day cut)', rel: 'non-empty', today: '2026-12-20', doc: (r) => doc({ period_start: '2026-09-21', period_end: '2026-12-20', transactions: [...filler('2026-11-16', '2026-12-20'), ...payLines(r, ['2026-11-30', '2026-12-15'])] }) },
   { name: 'no pay at all', rel: 'non-empty', today: '2026-12-20', doc: () => doc({ transactions: filler('2026-10-10', '2026-12-20') }) }
];
const ROUTES: Array<[string, PayRoute]> = [['twice', twice], ['once', once], ['weekly', weekly], ['changes', changes]];
/** Filled by the table test, printed for the report: every pass, the payday it judged. */
const passTable: string[] = [];

Deno.test('Q1 table: every (shape × twice / once / weekly / changes) cell: no ✅ without a judged paid payday before the sending day', () => {
   let cells = 0;
   for (const [rn, route] of ROUTES)
      for (const s of SHAPES) {
         const d = s.doc(route);
         const c: Any = check(route, d, s.today);
         const { holds, why } = walk(route, c);
         cells += 1;
         const label = `${rn} × ${s.name} (rel ${s.rel})`;
         if (!holds.includes('paycheck') && !holds.includes('paymatch')) {
            assertEquals(passBroken(route, d, s.today, c), null, label);
            assertEquals([c.status, why], ['matched', 'matched'], label);
            passTable.push(`PASS ${label}: judged ${c.judged}`);
         } else {
            // Held: never "matched" without a judged payday; "nothing judged" says why.
            if (c.status === 'matched') assert(c.judged, `${label}: matched without a judged payday`);
            if (c.unchecked) assertEquals([c.status, why], ['no_history', 'unchecked'], label);
            passTable.push(`held ${label}: ${why}${c.unchecked ? ` ("${c.unchecked}")` : ''}`);
         }
         // "It changes" is never judged: never the ✅.
         if (route.when === 'changes') assert(holds.includes('paycheck') || holds.includes('paymatch'), label);
         // rel empty (nothing before the sending day the history shows): never the ✅.
         if (s.rel === 'empty') assert(holds.includes('paycheck') || holds.includes('paymatch'), `${label}: ${why}`);
      }
   assertEquals(cells, ROUTES.length * SHAPES.length);
   console.log(passTable.join('\n'));
});

Deno.test('Q1: payCheckState fails closed on any "matched" check that does not name its judged payday (a read from before)', () => {
   const c = { ...check(twice, SHAPES[0].doc(twice), '2026-12-20') };
   assert(c.judged);
   assertEquals(walk(twice, c).holds, []);
   const old: Any = { ...c };
   delete old.judged;
   const w = walk(twice, old);
   assertEquals([w.holds, w.why], [['paycheck'], 'unchecked']);
   // The borrower is told nothing is wrong (never "found").
   assertEquals(payMatchView(w.a, w.reads), 'neutral');
   // The team line says it plainly.
   const facts = payrollCardFacts(w.r);
   assert(/Paydays not checked/.test(facts[1].value), facts[1].value);
});

Deno.test('Q1: "it changes" is never the ✅: honest pay held with the reason, stopped pay held too', () => {
   const d = doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(changes, ['2026-10-30', '2026-11-30'])] });
   const c: Any = check(changes, d, '2026-12-20');
   assertEquals([c.status, c.unchecked], ['no_history', 'they said the payday changes']);
   const w = walk(changes, c);
   assertEquals([w.holds, w.why], [['paycheck'], 'unchecked']);
   assert(payrollCardFacts(w.r)[1].value.includes('Paydays not checked: they said the payday changes ❌'), payrollCardFacts(w.r)[1].value);
   assertEquals(payMatchView(w.a, w.reads), 'neutral');
   // Pay last seen Oct 31 (the reviewer's B2): held as well.
   const old: Any = check(changes, doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(changes, ['2026-10-30'])] }), '2026-12-20');
   assert(old.status !== 'matched');
   assert(walk(changes, old).holds.length > 0);
});

Deno.test('Q1: a history that shows no payday before the sending day whole (every one partial): held, never the route-only "matched"', () => {
   // Dec 14..20, sent Dec 20: Dec 15's window starts Dec 11, before the history; pay on Nov 30 is not in it.
   const d = doc({ period_start: '2026-12-14', period_end: '2026-12-20', transactions: filler('2026-12-14', '2026-12-20', 1) });
   const c: Any = check(twice, d, '2026-12-20');
   assert(c.status !== 'matched' && !c.judged, JSON.stringify(c));
   assert(walk(twice, c).holds.length > 0);
   // The same with a stray old pay line merged in (the reviewer's a4 shape): held "Paydays not checked".
   const d2 = doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: [...filler('2026-12-16', '2026-12-20', 1), ...payLines(twice, ['2026-11-30'])] });
   const c2: Any = check(twice, checkDocOf(d2, [d2]), '2026-12-20');
   assert(!c2.judged && c2.status !== 'matched', JSON.stringify([c2.status, c2.unchecked]));
   assert(walk(twice, c2).holds.includes('paycheck'));
});

Deno.test('Q1 property: 4,000 random histories, no pass breaks the invariant', () => {
   let seed = 7;
   const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
   const pick = <X>(l: X[]) => l[Math.floor(rnd() * l.length)];
   let passes = 0;
   for (let i = 0; i < 4000; i++) {
      const route = pick([twice, once, weekly, changes]);
      const today = plus('2026-12-01', Math.floor(rnd() * 40));
      const start = plus(today, -(3 + Math.floor(rnd() * 80)));
      const end = plus(today, -Math.floor(rnd() * 6));
      const rows: Any[] = rnd() < 0.8 ? filler(start, end, 1 + Math.floor(rnd() * 5)) : [];
      const paydays = route.when === 'weekly' ? Array.from({ length: 20 }, (_, k) => plus('2026-09-04', 7 * k)) : saidPaydays({ ...twice, days: route.when === 'once' ? [31] : [15, 31] }, '2026-09-01', '2027-02-01');
      const stopAt = pick([null, plus(today, -Math.floor(rnd() * 60))]);
      for (const p of paydays) {
         const landed = plus(p, Math.floor(rnd() * 5) - 2);
         if (landed < start || landed > end || (stopAt && p > stopAt) || rnd() < 0.08) continue;
         rows.push(tx(landed, route.amount * (rnd() < 0.9 ? 1 : 0.5), rnd() < 0.85 ? PAY : 'INSTAPAY TRANSFER'));
      }
      const d = doc({ ...(rnd() < 0.5 ? { period_start: start, period_end: rnd() < 0.5 ? end : today } : {}), transactions: rows });
      const c: Any = check(route, d, today);
      if (c.status === 'matched' && !c.from_self) {
         const s = payCheckState({ work: 'job', jobkind: { v: 'bpo', company: COMPANY }, payroute: route, gcash: POOL.gcash } as Any, { rules: { payroll: true }, proof: slip, gcash: gcashRead(c) } as Any);
         if (s?.hold === null) {
            passes += 1;
            assertEquals(passBroken(route, d, today, c), null, JSON.stringify({ route: route.when, today, start, end, c: { judged: c.judged, payday: c.payday } }));
         }
      }
      if (route.when === 'changes') assert(c.status !== 'matched');
   }
   console.log(`random histories passing: ${passes} of 4000, every one on a judged paid payday`);
   assert(passes > 100);
});

// ── Q2: the days a history shows are its rows' days ─────────────────────────────────────────────────────────────
Deno.test('Q2: historySpan is never wider than the rows; a printed period only narrows it', () => {
   const rows = [...filler('2026-11-16', '2026-12-19')];
   assertEquals(historySpan(doc({ period_start: '2026-09-21', period_end: '2026-12-20', transactions: rows }), '2026-12-20'), { from: '2026-11-16', to: '2026-12-19' });
   assertEquals(historySpan(doc({ period_start: '2026-12-01', period_end: '2026-12-20', transactions: rows }), '2026-12-20'), { from: '2026-12-01', to: '2026-12-19' });
   assertEquals(historySpan(doc({ period_start: '2026-11-01', period_end: '2026-12-20', transactions: [] }), '2026-12-20'), null);
   // Several files: a printed period only when every file has one.
   const pdf = doc({ period_start: '2026-12-16', period_end: '2026-12-20' });
   const shots = doc({});
   assertEquals([checkDocOf(pdf, [pdf, shots]).period_start, checkDocOf(pdf, [pdf, shots]).period_end], [null, null]);
   const pdf2 = doc({ period_start: '2026-11-01', period_end: '2026-11-30' });
   assertEquals([checkDocOf(pdf, [pdf, pdf2]).period_start, checkDocOf(pdf, [pdf, pdf2]).period_end], ['2026-11-01', '2026-12-20']);
   assertEquals(checkDocOf(pdf, [pdf, pdf2], true).period_start, null);
});

const UID = '00000000-0000-4000-8000-000000000041';
const SID = '10000000-0000-4000-8000-000000000041';
/** The statement step for real (readStatementFiles), one call per object; then the saved read through the real end. */
const statementStep = async (today: string, calls: Array<Record<string, Any>>) => {
   const state: Any = { row: { id: SID, user_id: UID, status: 'open', context: 'registration', pre_screening_id: 'ps-1', source_app: null, files: [] }, draft: [], intake: [], pay: [] };
   const answers: Any = { work: 'job', jobkind: { v: 'bpo', company: COMPANY }, payroute: twice };
   const reads0: Any = { rules: { payroll: true }, proof: slip };
   const all: Record<string, Any> = Object.assign({}, ...calls);
   const readOf = (d: Any) => ({ read: { readable: true, problem: null, doc_type: d.doc_type, holder_name: d.holder_name, institution: d.institution, currency: d.currency, period_start: d.period_start, period_end: d.period_end, months_covered: 1, transactions: d.transactions.length, monthly_in: null, monthly_income_usd: null, net_pay: null, warnings: [] }, doc: d });
   const deps: Any = {
      today: () => today,
      loadStatement: async (id: string) => (id === state.row.id ? state.row : null),
      openPreScreening: async () => ({ id: 'ps-1', token: T }),
      download: async (_b: string, path: string) => (all[path] ? { mime: 'image/png', bytes: new TextEncoder().encode(`PNG ${path}`) } : null),
      openPdf: async () => ({ ok: false }),
      read: async (f: Any) => readOf(all[new TextDecoder().decode(f.bytes).slice(4)]),
      account: async () => ({ names: ['Riza Makabayan'], phones: [], birthdate: null }),
      lists: async () => ({ merchants: ['BingoPlus'], lenders: ['Tala'] }),
      minDays: async () => 28,
      loadDraft: async () => state.draft,
      saveDraft: async (_: string, rows: Any) => {
         state.draft = rows;
      },
      saveRead: async (_: string, files: Any) => {
         state.row = { ...state.row, files: [...state.row.files, ...files] };
         return true;
      },
      saveIntakeRead: async (id: string, read: Any) => {
         state.intake.push({ id, read });
         return true;
      },
      payCheckRow: async () => ({ answers, reads: { ...reads0, ...(state.intake.length ? { gcash: state.intake[state.intake.length - 1].read } : {}) } }),
      savePay: async (id: string, path: string, value: Any, asked: boolean) => {
         state.pay.push({ id, path, value, asked });
         return true;
      }
   };
   const paths: string[] = [];
   for (const c of calls) {
      paths.push(...Object.keys(c));
      const r: Any = await readStatementFiles(deps, UID, { statement_id: SID, paths: Object.keys(c), payroll: true });
      assert(r.ok, JSON.stringify(r));
   }
   const pay = state.pay[state.pay.length - 1]?.value;
   const reads: Any = withPayPrivate({ ...reads0, gcash: state.intake[state.intake.length - 1]?.read }, pay ? { gcash: { path: pay.path, files_key: pay.files_key, check: pay.check } } : null);
   const pool = { ...POOL, jobkind: answers.jobkind, payroute: twice, gcash: { files: paths.slice(0, 6).map((p) => ({ path: p, name: 'x', mime: 'image/jpeg', size: 1 })) }, paymatch: { v: 'ok', path: paths[0] } };
   const a: Any = {};
   for (let i = 0; i < 40; i++) {
      const o = firstOpenCard(a, reads);
      if (!o) break;
      assert(pool[o.id] !== undefined, `stuck at ${o.id}`);
      a[o.id] = pool[o.id];
   }
   const r = evaluateIntake(a, reads);
   return { holds: r.holds, c: reads.gcash?.payroll_check, why: payCheckState(a, reads)?.why };
};
const G = (n: number) => `${T}/intake-gcash-${n}.png`;
const stopped = ['2026-11-13', '2026-11-30'].map((d) => tx(d, 9000, PAY));
const honest = ['2026-09-30', '2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30', '2026-12-15'].map((d) => tx(d, 9000, PAY));

Deno.test('Q2 statement step (the reviewer\'s B1): a short printed PDF first + screenshots Nov 1..Dec 15, nothing on Dec 15, sent Dec 20 → held', async () => {
   const one = await statementStep('2026-12-20', [
      { [G(1)]: doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: filler('2026-12-16', '2026-12-20') }), [G(2)]: doc({ transactions: [...filler('2026-11-01', '2026-12-15'), ...stopped] }) }
   ]);
   assert(one.holds.includes('paycheck') || one.holds.includes('paymatch'), JSON.stringify(one));
   assert(one.c.span.from < '2026-12-11', JSON.stringify(one.c.span));
   // Two calls: older screenshots first, then the short printed history: held too.
   const two = await statementStep('2026-12-20', [{ [G(1)]: doc({ transactions: [...filler('2026-11-01', '2026-12-14'), ...stopped] }) }, { [G(2)]: doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: filler('2026-12-16', '2026-12-20') }) }]);
   assert(two.holds.includes('paycheck') || two.holds.includes('paymatch'), JSON.stringify(two));
   // The same with the Dec 15 pay there: through.
   const ok = await statementStep('2026-12-20', [
      { [G(1)]: doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: filler('2026-12-16', '2026-12-20') }), [G(2)]: doc({ transactions: [...filler('2026-11-01', '2026-12-15'), ...honest.filter((t) => t.date >= '2026-11-01')] }) }
   ]);
   assertEquals([ok.holds, ok.c.judged], [[], '2026-12-15']);
});

Deno.test('Q2 statement step (S3): an honest 3-month statement with every pay is not held for "missed" paydays', async () => {
   const r = await statementStep('2026-12-20', [{ [G(1)]: doc({ period_start: '2026-09-21', period_end: '2026-12-20', transactions: [...filler('2026-09-21', '2026-12-20'), ...honest] }) }]);
   assertEquals([r.holds, r.c.missed, r.c.judged], [[], undefined, '2026-12-15']);
   // Monthly on the last day, 3 months: the same.
   const m = await statementStep('2026-12-20', [{ [G(1)]: doc({ period_start: '2026-09-21', period_end: '2026-12-20', transactions: [...filler('2026-09-21', '2026-12-20'), ...honest] }) }]);
   assertEquals(m.holds, []);
});

// The GCash card's own read (readIntakeUpload): files in chunks of 3, the first readable chunk's doc + every chunk's rows.
const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};
const cardRead = async (docs: { three: Any; one: Any }) => {
   const paths = [1, 2, 3, 4].map((n) => `${T}/intake-gcash-${n}.png`);
   const answers = { work: 'job', jobkind: { v: 'bpo', company: COMPANY }, payroute: twice, gcash: { files: paths.map((path) => ({ path, name: 'h.png', mime: 'image/png', size: 1 })) } };
   const row: Any = { id: 'ps-2', status: 'open', intake_flow: true, name: 'Riza Makabayan', draft_intake: answers, intake_reads: { rules: { payroll: true }, proof: { ...slip, path: `${T}/intake-proof-1.png` } }, intake_pay: null };
   const rpcs: Array<{ fn: string; args: Any }> = [];
   const svc = {
      from: (table: string) => {
         if (table === 'pre_screenings') return chain({ data: row, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: [], error: null });
         if (table === 'kyc_identities') return chain({ data: { full_name: 'Riza Makabayan' }, error: null });
         if (table === 'users') return chain({ data: { market: 'PH' }, error: null });
         throw new Error(`unexpected table ${table}`);
      },
      storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }), error: null }) }) },
      rpc: (fn: string, args: Any) => {
         rpcs.push({ fn, args });
         return Promise.resolve({ data: true, error: null });
      }
   };
   const real = globalThis.fetch;
   globalThis.fetch = (async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (String(body.messages[0].content).includes('You check one line of money'))
         return new Response(JSON.stringify({ choices: [{ message: { content: '{"verdict":"salary","why":"Payroll."}' }, finish_reason: 'stop' }] }), { status: 200 });
      const images = JSON.stringify(body.messages).split('"image_url"').length - 1;
      const d = images >= 3 ? docs.three : docs.one;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(d) }, finish_reason: 'stop' }] }), { status: 200 });
   }) as typeof fetch;
   try {
      const reply = await readIntakeUpload(svc as never, UID, T, 'gcash', paths, 'test-key');
      assert(reply.ok);
   } finally {
      globalThis.fetch = real;
   }
   const put = rpcs.find((r) => r.fn === 'intake_pay_put')?.args;
   const c = put?.p_value?.check;
   assert(c, 'no check made');
   const saved = rpcs.find((r) => r.fn === 'intake_save_read')?.args.p_read;
   const w = walk(twice, c);
   return { c, w, saved };
};

Deno.test('Q2 GCash card read (the reviewer\'s B1 on the card): a short printed PDF chunk first + older screenshots, nothing on Dec 15 → held', async () => {
   const { c, w } = await cardRead({
      three: doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: filler('2026-12-16', '2026-12-20', 1) }),
      one: doc({ transactions: [...filler('2026-11-01', '2026-12-15'), ...stopped] })
   });
   assert(w.holds.includes('paycheck') || w.holds.includes('paymatch'), JSON.stringify({ holds: w.holds, why: w.why, span: c.span }));
   assertEquals(c.span.from < '2026-11-10', true);
   // Honest: the Dec 15 pay is there → through, judged on Dec 15.
   const ok = await cardRead({
      three: doc({ period_start: '2026-12-16', period_end: '2026-12-20', transactions: filler('2026-12-16', '2026-12-20', 1) }),
      one: doc({ transactions: [...filler('2026-11-01', '2026-12-15'), ...honest.filter((t) => t.date >= '2026-11-01')] })
   });
   assertEquals([ok.w.holds, ok.c.judged], [[], '2026-12-15']);
   assertEquals(ok.c.read_day <= '9999', true);
});

// ── Q3: a payday between the read and Send ───────────────────────────────────────────────────────────────────────
Deno.test('Q3: read Dec 14, Sent Dec 20 with the 15th in between → held ("history is from Dec 14, payday Dec 15 since then")', () => {
   const d = doc({ transactions: [...filler('2026-10-10', '2026-12-14'), ...payLines(twice, ['2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30'])] });
   const c: Any = check(twice, d, '2026-12-14');
   assertEquals([c.status, c.judged, c.read_day], ['matched', '2026-11-30', '2026-12-14']);
   // On the phone (no Send day): through, as before.
   assertEquals(walk(twice, c).holds, []);
   // Sent the same day, or before the next payday: through.
   assertEquals(walk(twice, c, '2026-12-14').holds, []);
   assertEquals(walk(twice, c, '2026-12-15').holds, []);
   // Sent after the 15th: held, and the team line says it.
   const w = walk(twice, c, '2026-12-20');
   assertEquals([w.holds, w.why], [['paycheck'], 'since_read']);
   assertEquals(w.r.payroll?.since, '2026-12-15');
   assert(payrollCardFacts(w.r)[1].value.includes('History is from Dec 14, payday Dec 15 since then ❌'), payrollCardFacts(w.r)[1].value);
   // Read on the payday itself (not due then), Sent the next day: that payday is between → held.
   const c2: Any = check(twice, d, '2026-12-15');
   assertEquals(walk(twice, c2, '2026-12-16').why, 'since_read');
   // Monthly on the last day; weekly from the rhythm the check found.
   assertEquals(paydaySinceRead(once, { read_day: '2027-02-20' }, '2027-03-02'), '2027-02-28');
   assertEquals(paydaySinceRead(weekly, { read_day: '2026-12-19', every_days: 7, judged: '2026-12-11' }, '2026-12-27'), '2026-12-25');
   assertEquals(paydaySinceRead(weekly, { read_day: '2026-12-19', every_days: 7, judged: '2026-12-11' }, '2026-12-25'), null);
   // A saved send_day is never trusted: serverReads sets it from the row only.
   assertEquals(serverReads({}, { rules: { payroll: true }, send_day: '2099-01-01' } as Any, null, null).send_day, undefined);
   assertEquals(sendDayOf('2026-12-20T17:30:00Z'), '2026-12-21');
});

Deno.test('Q3 through the real placeIntake: history read Dec 14, sent_at Dec 20 → the saved result holds since_read; sent Dec 14 → no hold', async () => {
   const d = doc({ transactions: [...filler('2026-10-10', '2026-12-14'), ...payLines(twice, ['2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30'])] });
   const c: Any = check(twice, d, '2026-12-14');
   const { a } = walk(twice, c);
   const saved: Any = { rules: { payroll: true }, proof: slip, gcash: gcashRead(c) };
   const place = async (sentAt: string) => {
      const rpcs: Array<{ fn: string; args: Any }> = [];
      const svc: Any = { rpc: (fn: string, args: Any) => (rpcs.push({ fn, args }), Promise.resolve({ data: {}, error: null })) };
      const res: Any = await placeIntake(svc, { id: 'ps-q3', intake_flow: true, intake: a, intake_reads: saved, intake_pay: null, questions: null, sent_at: sentAt } as Any, null);
      assertEquals(rpcs.map((r) => r.fn), ['intake_place']);
      assertEquals(rpcs[0].args.p_result, res);
      return res;
   };
   const late = await place('2026-12-20T03:00:00Z');
   assertEquals([late.payroll.why, late.payroll.since, late.holds.includes('paycheck')], ['since_read', '2026-12-15', true]);
   const same = await place('2026-12-14T09:00:00Z');
   assertEquals([same.payroll.why, same.payroll.since, same.holds], ['matched', null, []]);
});

// ── Q4: one pay line answers one payday ──────────────────────────────────────────────────────────────────────────
Deno.test('Q4: "twice, the 15th and 16th" with one line a month: one payday paid, the other not → held; the pay is never doubled', () => {
   const r: PayRoute = { ...twice, days: [15, 16], amount: 9000 };
   const d = doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, ['2026-10-15', '2026-11-15', '2026-12-15'])] });
   const c: Any = check(r, d, '2026-12-20');
   const w = walk(r, c);
   assert(w.holds.includes('paymatch') || w.holds.includes('paycheck'), JSON.stringify({ c: [c.status, c.payday, c.missed], why: w.why }));
   // Two lines a month (one each day): through.
   const d2 = doc({ transactions: [...filler('2026-10-10', '2026-12-20'), ...payLines(r, ['2026-10-15', '2026-10-16', '2026-11-15', '2026-11-16', '2026-12-15', '2026-12-16'])] });
   assertEquals(walk(r, check(r, d2, '2026-12-20')).holds, []);
   // Pay in two parts on one day still counts once for one payday.
   const d3 = doc({ transactions: [...filler('2026-11-10', '2026-12-20'), tx('2026-11-13', 4500, PAY), tx('2026-11-13', 4500, PAY), ...payLines(twice, ['2026-11-30', '2026-12-15'])] });
   assertEquals(walk(twice, check(twice, d3, '2026-12-20')).holds, []);
});

// ── Q5: their own name on a payroll line ─────────────────────────────────────────────────────────────────────────
Deno.test('Q5: the payroll line with their own name and middle initial is their pay; a real self-transfer is still their own money', () => {
   const own = 'Riza Makabayan';
   const k = (l: string, co = 'Startek') => senderKind({ description: l, source_text: l, amount: 9000 }, co, own).kind;
   assertEquals(k('PAYROLL STARTEK MAKABAYAN RIZA M'), 'company');
   assertEquals(k('Payroll credit - NORTHWIND CONTACT CO - RIZA M MAKABAYAN', COMPANY), 'company');
   assertEquals(k('Payroll credit - NORTHWIND CONTACT CO - MAKABAYAN, RIZA M.', COMPANY), 'company');
   // Never their own money when the company or a payroll word is on it (a middle name left: a person looks).
   assert(k('NORTHWIND CONTACT CO PAYROLL RIZA DELA PAZ MAKABAYAN', COMPANY) !== 'own');
   // Self-transfers stay their own money.
   assertEquals(k('Cash in from RIZA MAKABAYAN'), 'own');
   assertEquals(k('Instapay transfer from RIZA M MAKABAYAN'), 'own');
   assertEquals(k('Fund transfer RIZA MAKABAYAN BPI'), 'own');
   // A friend's initials next to a name that is not theirs still count (J T SANTOS).
   assertEquals(k('Instapay from J T SANTOS', COMPANY), 'person');
   // End to end: an honest history whose payroll lines carry their name and middle initial is not "We can't see your pay".
   const lines = ['2026-11-13', '2026-11-30', '2026-12-15'].map((d) => tx(d, 9000, 'PAYROLL NORTHWIND CONTACT MAKABAYAN RIZA M'));
   const c: Any = check(twice, doc({ transactions: [...filler('2026-11-01', '2026-12-20'), ...lines] }), '2026-12-20', own);
   const w = walk(twice, c);
   assertEquals([c.status, w.holds, payMatchView(w.a, w.reads)], ['matched', [], 'found']);
});

