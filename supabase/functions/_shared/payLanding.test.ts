import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import type { Extracted } from './incomeDocs.ts';
import payCoverCases from './payCoverCases.json' with { type: 'json' };
import {
   bankOf,
   coversPayday,
   historiesOf,
   isOtherBank,
   landedDay,
   paidToOf,
   payDateOf,
   payLandingBackfill,
   payLandingOf,
   payslipsOf,
   refreshPayLanding,
   refreshPayLandingAfterRead,
   type StoredRead
} from './payLanding.ts';

// Made-up documents and people only.
const base: Extracted = {
   readable: true,
   unreadable_reason: null,
   doc_type: 'payslip',
   holder_name: 'Test Person',
   institution: null,
   currency: 'PHP',
   period_start: null,
   period_end: null,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: [],
   visual_anomalies: []
};
const slip = (start: string, end: string, net: number): Extracted => ({
   ...base,
   period_start: start,
   period_end: end,
   payslip: { employer: 'Sample Co', gross_pay: net + 1000, total_deductions: 1000, net_pay: net }
});
const tx = (date: string, amount: number, time?: string) => ({
   date,
   description: 'Received',
   amount,
   balance: null,
   page: 1,
   source_text: time ? `${time} Received` : ''
});
const hist = (start: string, end: string, rows: Array<[string, number]>, institution = 'GCash'): Extracted => ({
   ...base,
   doc_type: 'gcash_history',
   institution,
   period_start: start,
   period_end: end,
   transactions: rows.map(([d, a]) => tx(d, a))
});
const doc = (e: Extracted, id: string = crypto.randomUUID()): StoredRead => ({ source: 'doc', group: id, extracted: e });
const page = (e: Extracted, group = 'ps1|-'): StoredRead => ({ source: 'scan:statement', group, extracted: e });

Deno.test('landed: the payslip net is in the history around payday', () => {
   const r = payLandingOf(
      payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]),
      historiesOf([doc(hist('2026-11-01', '2026-12-10', [['2026-12-01', 9000]]))])
   );
   assertEquals([r.status, r.payslip_net, r.payday, r.landed_on, r.landed_in], ['landed', 9000, '2026-11-30', '2026-12-01', 'GCash']);
});

Deno.test('not landed: a history covers the payday and the pay is not there; worded kindly', () => {
   const r = payLandingOf(
      payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]),
      historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]]))])
   );
   assertEquals(r.status, 'not_landed');
   assert(/cash or into another account/.test(r.detail));
   assert(!/fake|isn.t theirs|not theirs/i.test(r.detail), r.detail);
});

Deno.test('unclear: the history stops before payday; no history / no payslip', () => {
   const s = payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]);
   assertEquals(payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-11-20', [['2026-11-05', 300]]))])).status, 'unclear');
   assertEquals(payLandingOf(s, []).status, 'no_history');
   assertEquals(payLandingOf([], historiesOf([doc(hist('2026-11-01', '2026-12-12', []))])).status, 'no_payslip');
});

Deno.test('every payslip against every history: one landing anywhere is enough', () => {
   const slips = payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000)), doc(slip('2026-11-01', '2026-11-15', 8800))]);
   const hs = historiesOf([
      doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 1]]), 'a'),
      doc(hist('2026-11-01', '2026-11-25', [['2026-11-15', 8800]], 'BPI'), 'b')
   ]);
   const r = payLandingOf(slips, hs);
   assertEquals([r.status, r.payday, r.landed_in], ['landed', '2026-11-15', 'BPI']);
});

Deno.test('one file with several payslips is split, one per pay period (slips)', () => {
   const two: Extracted = {
      ...slip('2026-11-16', '2026-11-30', 9000),
      slips: [
         { period_start: '2026-11-01', period_end: '2026-11-15', gross_pay: 9500, net_pay: 8500, employer: 'Sample Co', frequency: null },
         { period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 9500, net_pay: 9000, employer: 'Sample Co', frequency: null }
      ]
   };
   const slips = payslipsOf([doc(two)]);
   assertEquals(
      slips.map((s) => [s.period_end, s.payslip?.net_pay]),
      [
         ['2026-11-30', 9000],
         ['2026-11-15', 8500]
      ]
   );
   // Only the first half is in a history that stops on the 20th: landed, by its own payday.
   assertEquals(payLandingOf(slips, historiesOf([doc(hist('2026-11-01', '2026-11-20', [['2026-11-15', 8500]]))])).payday, '2026-11-15');
   // The same payslip sent twice counts once; pre-screening slips are added.
   assertEquals(
      payslipsOf(
         [doc(two), doc(two)],
         [{ period_start: '2026-10-16', period_end: '2026-10-31', gross_pay: 1, net_pay: 7000, employer: null, frequency: null }]
      ).length,
      3
   );
});

Deno.test('statement pages that touch are one history; a gap is never bridged into "covered"', () => {
   const p1 = hist('2026-11-01', '2026-11-20', [['2026-11-03', 100]]);
   const p2 = hist('2026-11-21', '2026-12-12', [['2026-12-05', 100]]);
   const merged = historiesOf([page(p1), page(p2)]);
   assertEquals(merged.length, 1);
   assertEquals([merged[0].period_start, merged[0].period_end, merged[0].transactions.length], ['2026-11-01', '2026-12-12', 2]);
   const s = payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]);
   assertEquals(payLandingOf(s, merged).status, 'not_landed');
   // Pages with a gap (Nov 1-20, then Dec 5-12): the payday (Nov 30) is not covered by either: unclear, not "not landed".
   const gap = historiesOf([page(p1), page(hist('2026-12-05', '2026-12-12', [['2026-12-06', 100]]))]);
   assertEquals(gap.length, 2);
   assertEquals(payLandingOf(s, gap).status, 'unclear');
   // Another pre-screening's pages, or another app, are never merged.
   assertEquals(historiesOf([page(p1), page(p2, 'ps2|-')]).length, 2);
   assertEquals(historiesOf([page(p1), page({ ...p2, institution: 'Maya' })]).length, 2);
   // Overlapping screenshots: the same row counted once.
   const a = hist('2026-11-01', '2026-11-20', []);
   a.transactions = [tx('2026-11-10', 500, '2:45 PM')];
   const b = hist('2026-11-10', '2026-11-30', []);
   b.transactions = [{ ...tx('2026-11-10', 500, '2:45 PM'), description: 'Cash in' }];
   assertEquals(historiesOf([page(a), page(b)])[0].transactions.length, 1);
});

Deno.test('unreadable and non-history reads are left out; undated pages never cover', () => {
   assertEquals(
      historiesOf([
         doc({ ...hist('2026-11-01', '2026-12-12', []), readable: false }),
         doc({ ...hist('2026-11-01', '2026-12-12', []), doc_type: 'remittance' })
      ]).length,
      0
   );
   const undated = historiesOf([doc(hist('', '', []))]);
   assertEquals(undated[0].period_end, null);
   assertEquals(payLandingOf(payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]), undated).status, 'unclear');
});

Deno.test('landedDay reads the date out of salaryCheck', () => {
   assertEquals(landedDay('Payslip net pay 9000 landed on 2026-12-01 in GCash ✅'), '2026-12-01');
   assertEquals(landedDay('nothing'), null);
});

// ---- The run: reads, and writes ONLY pay_landings ----------------------------------------------------------------
const NOW = Date.parse('2026-12-15T00:00:00Z');
const people = () => ({
   income_documents: [
      {
         id: 'd1',
         user_id: 'u1',
         status: 'done',
         doc_type: 'payslip',
         created_at: '2026-12-01T00:00:00Z',
         decision: null,
         extracted: slip('2026-11-16', '2026-11-30', 9000)
      },
      {
         id: 'd2',
         user_id: 'u1',
         status: 'done',
         doc_type: 'gcash_history',
         created_at: '2026-12-10T00:00:00Z',
         decision: null,
         extracted: hist('2026-11-01', '2026-12-12', [['2026-12-01', 9000]])
      },
      {
         id: 'd3',
         user_id: 'u2',
         status: 'done',
         doc_type: 'payslip',
         created_at: '2026-12-01T00:00:00Z',
         decision: 'declined',
         extracted: slip('2026-11-16', '2026-11-30', 9000)
      }
   ],
   document_scans: [
      {
         id: 's1',
         user_id: 'u2',
         origin: 'statement',
         pre_screening_id: 'p2',
         slot: null,
         doc_type: 'gcash_history',
         created_at: '2026-12-10T00:00:00Z',
         extracted: hist('2026-11-01', '2026-12-12', [['2026-12-02', 50]])
      }
   ],
   pre_screenings: [
      {
         user_id: 'u2',
         created_at: '2026-12-01T00:00:00Z',
         payslip_month: {
            agreed: true,
            slips: [
               { period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 9000, net_pay: 8000, employer: null, frequency: null }
            ]
         }
      }
   ],
   pay_landings: [] as Array<Record<string, unknown>>
});
const noOutside = () => {
   const real = globalThis.fetch;
   let calls = 0;
   globalThis.fetch = (() => {
      calls += 1;
      return Promise.reject(new Error('no network in this test'));
   }) as typeof fetch;
   return { calls: () => calls, restore: () => (globalThis.fetch = real) };
};

Deno.test('one person: worked out from what we hold, saved to pay_landings and spending_seen only', async () => {
   const net = noOutside();
   const rpcs: string[] = [];
   const svc = fakeSvc(people());
   svc.rpc = (fn) => (rpcs.push(fn), Promise.resolve({ data: null, error: null }));
   const r = await refreshPayLanding(svc as never, 'u1', { now: NOW });
   net.restore();
   assertEquals(r?.status, 'landed');
   assertEquals(
      svc.writes.map((w) => [w.table, w.op]),
      [
         ['spending_seen', 'update'],
         ['spending_seen', 'upsert'],
         ['pay_landings', 'update'],
         ['pay_landings', 'upsert']
      ]
   );
   assertEquals(
      svc.rows.pay_landings.map((r) => [r.user_id, r.status]),
      [['u1', 'landed']]
   );
   assertEquals([rpcs.length, net.calls()], [0, 0]);
});

Deno.test('a declined payslip is not compared; pre-screening payslips are', async () => {
   const svc = fakeSvc(people());
   const r = await refreshPayLanding(svc as never, 'u2', { now: NOW, dry: true });
   assertEquals([r?.status, r?.payslip_net], ['not_landed', 8000]);
   assertEquals(svc.writes.length, 0);
});

Deno.test('backfill: dry (the default) writes nothing, calls nothing, messages nobody', async () => {
   const net = noOutside();
   const rpcs: string[] = [];
   const svc = fakeSvc(people());
   svc.rpc = (fn) => (rpcs.push(fn), Promise.resolve({ data: null, error: null }));
   const r = await payLandingBackfill(svc as never, { now: NOW });
   net.restore();
   assertEquals([r.dry, r.people, r.counts.landed, r.counts.not_landed], [true, 2, 1, 1]);
   assertEquals([svc.writes.length, rpcs.length, net.calls()], [0, 0, 0]);
   assert(
      svc.reads.every((t) => ['income_documents', 'document_scans', 'pre_screenings', 'users', 'kyc_identities'].includes(t)),
      svc.reads.join(',')
   );
});

Deno.test('backfill: dry false writes pay_landings, spending_seen and nothing else', async () => {
   const net = noOutside();
   const rpcs: string[] = [];
   const svc = fakeSvc(people());
   svc.rpc = (fn) => (rpcs.push(fn), Promise.resolve({ data: null, error: null }));
   const r = await payLandingBackfill(svc as never, { now: NOW, dry: false });
   net.restore();
   assertEquals(r.done, 2);
   assertEquals([...new Set(svc.writes.map((w) => `${w.table}:${w.op}`))], ['spending_seen:update', 'spending_seen:upsert', 'pay_landings:update', 'pay_landings:upsert']);
   assertEquals([svc.rows.pay_landings.length, rpcs.length, net.calls()], [2, 0, 0]);
});

Deno.test('a source that fails to load never throws', async () => {
   const svc = fakeSvc(people());
   const from = svc.from;
   svc.from = (t: string) => {
      if (t === 'document_scans') throw new Error('boom');
      return from(t);
   };
   assertEquals(await refreshPayLanding(svc as never, 'u1', { now: NOW, dry: true }), null);
});

Deno.test('after a read: finds whose it is, saves their row; an unknown id does nothing', async () => {
   const rows = { ...people(), borrower_statements: [{ id: 'st1', user_id: 'u1' }] };
   const svc = fakeSvc(rows);
   assertEquals(((await refreshPayLandingAfterRead(svc as never, 'borrower_statements', 'st1')) as { status: string }).status, 'landed');
   assertEquals([...new Set(svc.writes.map((w) => w.table))], ['spending_seen', 'pay_landings']);
   const none = fakeSvc(people());
   assertEquals(await refreshPayLandingAfterRead(none as never, 'pre_screenings', 'nope'), null);
   assertEquals(none.writes.length, 0);
});

Deno.test('a source that answers with an error: nothing saved, the old row kept', async () => {
   const svc = fakeSvc(people());
   const from = svc.from;
   svc.from = (t: string) => {
      const b = from(t) as Record<string, unknown>;
      if (t !== 'document_scans') return b;
      const then = b.then as (res: (v: unknown) => unknown) => unknown;
      b.then = (res: (v: unknown) => unknown) => then((v: unknown) => res({ ...(v as object), data: null, error: { message: 'timeout' } }));
      return b;
   };
   assertEquals(await refreshPayLanding(svc as never, 'u1', { now: NOW }), null);
   assertEquals(svc.writes.length, 0);
});

Deno.test('more sends than we read: "not landed" becomes unclear (never asked on half the papers)', async () => {
   const rows = people();
   for (let i = 0; i < 80; i += 1) {
      rows.document_scans.push({
         id: `x${i}`,
         user_id: 'u2',
         origin: 'intake_card',
         pre_screening_id: 'p9',
         slot: 'other',
         doc_type: 'payslip',
         created_at: '2026-11-01T00:00:00Z',
         extracted: { ...base, readable: false }
      });
   }
   const r = await refreshPayLanding(fakeSvc(rows) as never, 'u2', { now: NOW, dry: true });
   assertEquals(r?.status, 'unclear');
   assert(r!.detail.includes('not sure'));
});

Deno.test('backfill: pages past 1000 rows, runs in batches with a cursor, a list error is said', async () => {
   const rows = people();
   for (let i = 0; i < 1500; i += 1) {
      rows.document_scans.push({
         id: `p${String(i).padStart(4, '0')}`,
         user_id: `v${String(i % 1200).padStart(4, '0')}`,
         origin: 'statement',
         pre_screening_id: null,
         slot: null,
         doc_type: 'gcash_history',
         created_at: '2026-12-10T00:00:00Z',
         extracted: null
      });
   }
   const first = await payLandingBackfill(fakeSvc(rows) as never, { now: NOW, limit: 700 });
   assertEquals([first.ok, first.people, first.done, first.more], [true, 1202, 700, true]);
   const second = await payLandingBackfill(fakeSvc(rows) as never, { now: NOW, limit: 700, after: first.next! });
   assertEquals([second.done, second.more, second.next], [502, false, null]);
   const broken = fakeSvc(people());
   const from = broken.from;
   broken.from = (t: string) => {
      const b = from(t) as Record<string, unknown>;
      if (t !== 'income_documents') return b;
      b.then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: null, error: { message: 'denied' } }));
      return b;
   };
   const r = await payLandingBackfill(broken as never, { now: NOW });
   assertEquals([r.ok, broken.writes.length], [false, 0]);
   assert(String(r.error).includes('denied'));
});

Deno.test('a net pay that does not fit its own payslip (a misread) never says "not landed" (salaryFlags rule)', () => {
   const misread: Extracted = {
      ...slip('2026-11-16', '2026-11-30', 18000),
      payslip: { employer: 'Sample Co', gross_pay: 10000, total_deductions: 1000, net_pay: 18000 }
   };
   const hs = historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 9000]]))]);
   assertEquals(payLandingOf(payslipsOf([doc(misread)]), hs).status, 'unclear');
   const fits: Extracted = { ...misread, payslip: { employer: 'Sample Co', gross_pay: 10000, total_deductions: 1000, net_pay: 9000 } };
   assertEquals(payLandingOf(payslipsOf([doc(fits)]), hs).status, 'landed');
});

// 2026-12-15 (papers rule gap 3c): the printed pay date and the bank the payslip names.
const field = (key: string, label: string, value: string) => ({ key, label, value, page: 1, source_text: `${label}: ${value}` });
const printed = (e: Extracted, payDate: string | null, bank: string | null): Extracted => ({
   ...e,
   fields: [...(payDate ? [field('pay_date', 'Pay Date', payDate)] : []), ...(bank ? [field('bank_account', 'Bank Account', bank)] : [])]
});

Deno.test('the printed pay date and bank are read from the fields; the account number is left out', () => {
   const e = printed(slip('2026-11-16', '2026-11-30', 9000), 'Dec 5, 2026', 'BDO Savings Account ****1234');
   assertEquals([payDateOf(e), paidToOf(e)], ['2026-12-05', 'BDO']);
   assertEquals(payDateOf(printed(e, '12/05/2026', null)), '2026-12-05');
   assertEquals(payDateOf(printed(e, '5 December 2026', null)), '2026-12-05');
   // "Payday: 15th & 30th" is not a date: no pay date, the next field is tried
   const both: Extracted = { ...e, fields: [field('payday', 'Payday', '15th & 30th'), field('pay_date', 'Pay date', '2026-12-05')] };
   assertEquals(payDateOf(both), '2026-12-05');
   assertEquals([payDateOf(slip('2026-11-16', '2026-11-30', 9000)), paidToOf(slip('2026-11-16', '2026-11-30', 9000))], [null, null]);
});

Deno.test('not landed only when a history covers the PRINTED payday through payday + 7', () => {
   // Period ends 30 Nov, paid 10 Dec. A history to 12 Dec covers the period end + 7, not the pay date + 7.
   const s = payslipsOf([doc(printed(slip('2026-11-16', '2026-11-30', 9000), '2026-12-10', null))]);
   const short = payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]]))]));
   assertEquals([short.status, short.payday], ['unclear', '2026-12-10']);
   const long = payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-12-18', [['2026-12-01', 500]]))]));
   assertEquals([long.status, long.payday], ['not_landed', '2026-12-10']);
   assert(long.detail.includes('payday 2026-12-10'), long.detail);
});

Deno.test('a payslip paid to bank A with only a bank B history: unclear, never not landed', () => {
   const s = payslipsOf([doc(printed(slip('2026-11-16', '2026-11-30', 9000), null, 'BDO Payroll Account 001234'))]);
   const gcash = historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]], 'GCash'))]);
   const r = payLandingOf(s, gcash);
   assertEquals(r.status, 'unclear');
   assert(/paid to BDO/.test(r.detail) && /GCash/.test(r.detail), r.detail);
   // app_private.pay_lands_from reads these words to ask for the BDO history: keep them
   assert(r.detail.startsWith('The payslip says it is paid to '), r.detail);
   // a BDO history that covers payday and does not hold it: not landed
   const bdo = historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]], 'BDO Unibank'), 'b')]);
   assertEquals(payLandingOf(s, bdo).status, 'not_landed');
   // the pay in the GCash history all the same: landed (landing is never harder)
   const inGcash = historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 9000]], 'GCash'))]);
   assertEquals(payLandingOf(s, inGcash).status, 'landed');
});

Deno.test('landed is never harder: the 2% match on the period end still counts with a printed pay date', () => {
   // Printed pay date 20 Dec (a misread or a late payout); the pay landed 1 Dec, 1% short (a fee).
   const s = payslipsOf([doc(printed(slip('2026-11-16', '2026-11-30', 9000), '2026-12-20', null))]);
   const r = payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-12-30', [['2026-12-01', 8910]]))]));
   assertEquals([r.status, r.landed_on, r.payday], ['landed', '2026-12-01', '2026-12-20']);
   // and the pay date alone finds a pay the period end would miss (paid 20 days after the period)
   const late = payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-12-30', [['2026-12-21', 8910]]))]));
   assertEquals([late.status, late.landed_on], ['landed', '2026-12-21']);
});

Deno.test('a landed pay never shows a period end after the landing as its payday', () => {
   // A whole-month payslip (1–31 Dec) paid inside the period, on 10 Dec, to the peso.
   const s = payslipsOf([doc(slip('2026-12-01', '2026-12-31', 9000))]);
   const r = payLandingOf(s, historiesOf([doc(hist('2026-12-01', '2026-12-14', [['2026-12-10', 9000]]))]));
   assertEquals([r.status, r.landed_on, r.payday], ['landed', '2026-12-10', null]);
   assert(!r.detail.includes('2026-12-31'), r.detail);
   // with a printed pay date, that date is shown
   const p = payslipsOf([doc(printed(slip('2026-12-01', '2026-12-31', 9000), '2026-12-10', null))]);
   const withDate = payLandingOf(p, historiesOf([doc(hist('2026-12-01', '2026-12-14', [['2026-12-10', 9000]]))]));
   assertEquals([withDate.status, withDate.payday], ['landed', '2026-12-10']);
});

// 2026-12-15 (papers review items 8): one bank alias table; unknown or "None" is never another bank; the same days as SQL.
Deno.test('banks by name: the alias table', () => {
   const cases: Array<[string, string | null]> = [
      ['BPI', 'BPI'],
      ['Bank of the Philippine Islands', 'BPI'],
      ['BPI Family Savings', 'BPI'],
      ['BDO', 'BDO'],
      ['BDO Unibank Inc', 'BDO'],
      ['Banco de Oro', 'BDO'],
      ['Metrobank', 'Metrobank'],
      ['Metropolitan Bank and Trust Co', 'Metrobank'],
      ['PNB', 'PNB'],
      ['Philippine National Bank', 'PNB'],
      ['RCBC', 'RCBC'],
      ['Rizal Commercial Banking Corp', 'RCBC'],
      ['Landbank', 'Landbank'],
      ['Land Bank of the Philippines', 'Landbank'],
      ['LBP', 'Landbank'],
      ['UnionBank', 'UnionBank'],
      ['Union Bank of the Philippines', 'UnionBank'],
      ['Security Bank', 'Security Bank'],
      ['Security Bank Corporation', 'Security Bank'],
      ['EastWest', 'EastWest'],
      ['East West Bank', 'EastWest'],
      ['Chinabank', 'Chinabank'],
      ['China Banking Corporation', 'Chinabank'],
      ['China Bank Savings', 'Chinabank'],
      ['GCash', 'GCash'],
      ['GXI', 'GCash'],
      ['G-Xchange Inc', 'GCash'],
      ['Maya', 'Maya'],
      ['PayMaya', 'Maya'],
      ['Maya Bank Inc', 'Maya'],
      ['None', null],
      ['N/A', null],
      ['Cash', null],
      ['', null],
      ['Sample Rural Bank', null]
   ];
   for (const [name, bank] of cases) assertEquals(bankOf(name), bank, name);
   assert(isOtherBank('BDO', 'GCash'));
   assert(!isOtherBank('BDO', 'BDO Unibank'));
   assert(!isOtherBank('Banco de Oro', 'BDO'));
   assert(!isOtherBank('None', 'GCash'), 'an unknown payslip bank is never another bank');
   assert(!isOtherBank('BDO', null), 'a history with no bank name is not another bank');
   assert(!isOtherBank('Sample Rural Bank', 'GCash'), 'a bank we do not know: not sure, so not another bank');
});

Deno.test('the account holder is a person, never a bank: "Payroll account name: Maya Santos"', () => {
   const e: Extracted = {
      ...slip('2026-11-16', '2026-11-30', 9000),
      fields: [field('payroll_account_name', 'Payroll Account Name', 'Maya Santos')]
   };
   assertEquals(paidToOf(e), null);
   assertEquals(paidToOf({ ...e, fields: [...e.fields, field('bank', 'Bank', 'BPI')] }), 'BPI');
});

Deno.test('"None" printed as the bank: no account named, and the GCash history around payday counts', () => {
   const e = printed(slip('2026-11-16', '2026-11-30', 9000), null, 'None');
   assertEquals(paidToOf(e), null);
   const s = payslipsOf([doc(e)]);
   const r = payLandingOf(s, historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]], 'GCash'))]), '2026-12-15');
   assertEquals(r.status, 'not_landed');
   // "Paid to BDO" with a history whose bank is unknown: that history counts, never "another bank"
   const bdo = payslipsOf([doc(printed(slip('2026-11-16', '2026-11-30', 9000), null, 'BDO Payroll'))]);
   assertEquals(
      payLandingOf(bdo, historiesOf([doc(hist('2026-11-01', '2026-12-12', [['2026-12-01', 500]], ''))]), '2026-12-15').status,
      'not_landed'
   );
});

Deno.test('the days a history must cover: the same cases as app_private.pay_history_covers (papers_before_send.test.sql)', () => {
   for (const c of payCoverCases) assertEquals(coversPayday({ start: c.start, end: c.end }, c.payday, c.sent), c.covers, c.case);
});

Deno.test('a history ending a few days before it was sent covers the payday, today and every day after', () => {
   const s = payslipsOf([doc(slip('2026-11-16', '2026-11-30', 9000))]);
   const sent = (e: Extracted, at: string): StoredRead => ({ ...doc(e), created_at: at });
   const ask = 'No history they sent covers a payday on their payslips.';
   // Sent 5 December with a last transaction on the 3rd: enough that day, and still enough ten days later.
   const h = historiesOf([sent(hist('2026-11-01', '2026-12-03', [['2026-12-01', 500]]), '2026-12-05T02:00:00Z')]);
   for (const today of ['2026-12-05', '2026-12-06', '2026-12-15']) {
      const r = payLandingOf(s, h, today);
      assertEquals(r.status, 'unclear');
      // app_private.pay_lands_from reads these words: keep them
      assert(r.detail.startsWith('A history covers payday 2026-11-30 '), r.detail);
   }
   // The same file sent on the 15th: 12 quiet days say nothing about the payday.
   assertEquals(
      payLandingOf(s, historiesOf([sent(hist('2026-11-01', '2026-12-03', []), '2026-12-15T02:00:00Z')]), '2026-12-15').detail,
      ask
   );
   // 5 December 00:30 in Manila is still the 4th in UTC: the Manila day counts.
   assertEquals(historiesOf([sent(hist('2026-11-01', '2026-12-03', []), '2026-12-04T16:30:00Z')])[0].sent, '2026-12-05');
   // Pages merged into one history: the newest page's day.
   const two = historiesOf([
      { ...page(hist('2026-11-01', '2026-11-20', [])), created_at: '2026-12-04T02:00:00Z' },
      { ...page(hist('2026-11-21', '2026-12-03', [])), created_at: '2026-12-05T02:00:00Z' }
   ]);
   assertEquals([two.length, two[0].sent], [1, '2026-12-05']);
});

Deno.test('two reads at once: the one that started first never saves over the one that started later', async () => {
   const rows = people();
   const history = rows.income_documents.splice(1, 1)[0];
   const svc = fakeSvc(rows);
   const from = svc.from;
   let release = () => {};
   const wait = new Promise<void>((res) => (release = res));
   // The first run loads the payslip only, then is slow.
   const slow = {
      from: (t: string) => {
         const b = from(t) as Record<string, unknown>;
         if (t !== 'document_scans') return b;
         const then = b.then as (res: (v: unknown) => unknown) => Promise<unknown>;
         b.then = (res: (v: unknown) => unknown) => then((v) => v).then((v) => wait.then(() => res(v)));
         return b;
      }
   };
   const first = refreshPayLanding(slow as never, 'u1', { now: NOW });
   await new Promise((res) => setTimeout(res, 5));
   rows.income_documents.push(history);
   const second = await refreshPayLanding(svc as never, 'u1', { now: NOW + 1000 });
   release();
   assertEquals([(await first)?.status, second?.status], ['no_history', 'landed']);
   assertEquals(
      rows.pay_landings.map((r) => [r.status, r.checked_at]),
      [['landed', new Date(NOW + 1000).toISOString()]]
   );
   // A later run does change it.
   rows.income_documents.pop();
   await refreshPayLanding(svc as never, 'u1', { now: NOW + 2000 });
   assertEquals(
      rows.pay_landings.map((r) => r.status),
      ['no_history']
   );
});

Deno.test('a payslip in yen: the landing keeps the currency and never says pesos', () => {
   const yen = { ...slip('2026-10-01', '2026-10-31', 200000), currency: 'JPY' };
   const found = payLandingOf(payslipsOf([{ source: 'doc', group: 'a', extracted: yen, created_at: null, send: 'a' }]), historiesOf([{ source: 'doc', group: 'b', extracted: { ...hist('2026-10-25', '2026-11-20', [['2026-10-31', 200000]], 'JP Bank'), doc_type: 'bank_statement', currency: 'JPY' }, created_at: null, send: 'b' }]));
   assertEquals([found.status, found.payslip_net, found.currency], ['landed', 200000, 'JPY']);
   assert(found.detail.startsWith('Payslip net JPY 200,000 '), found.detail);
   const none = payLandingOf(payslipsOf([{ source: 'doc', group: 'a', extracted: yen, created_at: null, send: 'a' }]), []);
   assert(none.detail.includes('JPY 200,000') && !none.detail.includes('₱'), none.detail);
   const pesos = payLandingOf(payslipsOf([{ source: 'doc', group: 'a', extracted: slip('2026-10-01', '2026-10-31', 20000), created_at: null, send: 'a' }]), []);
   assertEquals([pesos.currency, pesos.detail.includes('₱20,000')], ['PHP', true]);
});
