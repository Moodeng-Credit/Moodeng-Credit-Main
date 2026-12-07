import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { type BandId, type IntakeAnswers, type IntakeReads, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';

// The phone's copy (src/lib/intake) and the server's copy (supabase/functions/_shared/intake*.ts) must give
// the same cards and the same end for the same answers — the server never trusts the phone, so a drift
// would mean the phone shows one route and the team gets another. Same idea as the client/server ladder
// check in creditLeveling.test.ts.
const withoutImports = (text: string) => text.replace(/^import[\s\S]*?from '[^']+';\n/gm, '');

const BANDS: BandId[] = ['u10', 'b10', 'b14', 'b20', 'b25'];
const PHP: Record<BandId, number> = { u10: 8_000, b10: 12_000, b14: 17_000, b20: 22_000, b25: 30_000 };
const f = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });

/** A deterministic table of states: every work type × band × proof read, with answers switched on and off. */
const table = (): Array<{ name: string; a: IntakeAnswers; r: IntakeReads }> => {
   const out: Array<{ name: string; a: IntakeAnswers; r: IntakeReads }> = [];
   let n = 0;
   for (const work of ['job', 'sell', 'family'] as const) {
      for (const band of BANDS) {
         for (const shownBand of [band, 'u10', null] as Array<BandId | null>) {
            n += 1;
            const odd = n % 2 === 0;
            const a: IntakeAnswers = {
               work,
               ...(work === 'family' ? { famwho: odd ? 'children' : 'partner', famoften: odd ? 'month' : 'changes', famwhen: 'end' } : {}),
               ...(work === 'job' ? { payday: odd ? 'd1530' : 'week', worktime: { type: odd ? 'full' : 'part', days: odd ? 6 : 3 } } : {}),
               band,
               ...(work === 'sell' ? { sales: 40_000 } : {}),
               // Spec 3.8: every answer on the "help us understand" card, and the second card.
               mismatch: (
                  [
                     { v: 'proof_right' },
                     { v: 'sales', kept: 9_000 + n * 500 },
                     { v: 'cash' },
                     { v: 'other_account', files: [{ path: 't/intake-extra-1.jpg', name: 'e.jpg', mime: 'image/jpeg', size: 1 }] }
                  ] satisfies Array<NonNullable<IntakeAnswers['mismatch']>>
               )[n % 4],
               mismatch2: n % 3 === 0 ? { v: 'cash' } : { v: 'sales', kept: 8_000 },
               side: odd ? { has: 'yes', from: ['sell'], amount: 1500 } : { has: 'no', from: [], amount: null },
               proof: f('proof'),
               rent: odd ? { mode: 'share', amount: 2000 } : { mode: 'none', amount: null },
               bills: n % 3 === 0 ? { none: true, amount: null } : { none: false, amount: 1200 },
               billsby: { who: n % 3 === 0 ? 'other' : 'family', other: 'Neighbour' },
               late: n % 5 === 0 ? { v: 'more2', amount: 3000 } : { v: 'no', amount: null },
               debts: odd
                  ? { has: 'yes', who: ['app', 'family'], monthly: 1000 * (n % 4), late: n % 4 === 0 ? 'yes' : 'no' }
                  : { has: 'no', who: [], monthly: null, late: null },
               appdebt: { total: 5000, why: n % 3 === 0 ? 'late' : n % 5 === 1 ? 'options' : 'limit' },
               bill: f('bill'),
               gcash: f('gcash'),
               g1: n % 3 === 0 ? 'high' : 'low',
               g2: n % 4 === 0 ? 'often' : 'no',
               people: 'few',
               purpose: n % 7 === 0 ? { v: 'health', forWho: 'family' } : n % 6 === 0 ? { v: 'loan' } : { v: 'food' },
               payback: n % 9 === 0 ? 'unsure' : odd && work !== 'family' ? 'side' : 'payday',
               backup: n % 5 === 0 ? 'app' : 'wait'
            };
            const r: IntakeReads = shownBand
               ? {
                    proof: {
                       path: 't/intake-proof-1.jpg',
                       status: 'read',
                       readable: true,
                       doc_type: work === 'job' ? 'payslip' : 'remittance',
                       monthly_php: PHP[shownBand] - (odd ? 500 : 0),
                       period_days: odd ? 15 : 30,
                       currency: 'PHP',
                       warnings: n % 8 === 0 ? ['looks edited: mixed fonts'] : [],
                       regular: odd,
                       betting: work === 'family' && odd ? { total_php: 2500, count: 4 } : null
                    },
                    gcash: {
                       path: 't/intake-gcash-1.jpg',
                       status: 'read',
                       readable: true,
                       doc_type: 'gcash_history',
                       monthly_php: 6000,
                       period_days: 30,
                       currency: 'PHP',
                       warnings: [],
                       betting: odd ? { total_php: 800, count: 3 } : null
                    },
                    bill: {
                       path: 't/intake-bill-1.jpg',
                       status: 'read',
                       readable: true,
                       doc_type: 'other',
                       monthly_php: null,
                       period_days: null,
                       currency: 'PHP',
                       warnings: [],
                       months_late: n % 4
                    },
                    extra: {
                       path: 't/intake-extra-1.jpg',
                       status: n % 5 === 0 ? 'unreadable' : 'read',
                       readable: n % 5 !== 0,
                       doc_type: 'gcash_history',
                       monthly_php: n % 2 ? 2_000 : 9_000,
                       period_days: 30,
                       currency: 'PHP',
                       warnings: []
                    }
                 }
               : {};
            out.push({ name: `${n}: ${work} said ${band} shown ${shownBand ?? 'none'}`, a, r });
         }
      }
   }
   for (const a of [
      { work: 'student' },
      { work: 'none' },
      { work: 'family', famwho: 'parents' },
      { work: 'family', famwho: 'relatives', famoften: 'changes' },
      {},
      { work: 'job' }
   ] as IntakeAnswers[]) {
      out.push({ name: `stop: ${JSON.stringify(a)}`, a, r: {} });
   }
   return out;
};

describe('income questions: phone and server copies agree', () => {
   it('the server copies are the same code apart from the import lines', () => {
      expect(withoutImports(readFileSync('supabase/functions/_shared/intakeCards.ts', 'utf8'))).toBe(
         withoutImports(readFileSync('src/lib/intake/cards.ts', 'utf8'))
      );
      expect(withoutImports(readFileSync('supabase/functions/_shared/intakeEvaluate.ts', 'utf8'))).toBe(
         withoutImports(readFileSync('src/lib/intake/evaluate.ts', 'utf8'))
      );
      // EVIDENCE business branch: the one table, byte for byte (it has no imports).
      expect(readFileSync('supabase/functions/_shared/intakeBusiness.ts', 'utf8')).toBe(readFileSync('src/lib/intake/business.ts', 'utf8'));
      // EVIDENCE read-then-ask: the server picks the lines, the phone asks about them.
      expect(withoutImports(readFileSync('supabase/functions/_shared/intakeFollowups.ts', 'utf8'))).toBe(
         withoutImports(readFileSync('src/lib/intake/followups.ts', 'utf8'))
      );
   });

   it('read-then-ask: the same asks and the same questions from both copies', async () => {
      const server = await import('../../supabase/functions/_shared/intakeFollowups.ts');
      const phone = await import('@/lib/intake/followups');
      const facts = {
         top_in: [
            { php: 9000, date: '2026-11-15', sender: 'ACME Trading' },
            { php: 2500, date: '2026-11-03', sender: 'Rosa Lim' },
            { php: 700, date: '2026-11-04', sender: 'Liza Reyes' }
         ],
         cash_in: [{ php: 4000, date: '2026-11-20' }],
         payslip: {
            employer: 'ACME Trading',
            gross_pay: 12000,
            net_pay: 8000,
            total_deductions: 4000,
            deductions: [{ label: 'SSS Loan', amount: 1200, kind: 'loan_advance' }]
         }
      };
      for (const card of ['proof', 'gcash', 'extra'] as const)
         for (const lines of [true, false]) {
            const a = phone.asksOf(card, facts, { lines });
            expect(server.asksOf(card, facts, { lines })).toEqual(a);
            const read = {
               path: `t/intake-${card}-1.jpg`,
               status: 'read' as const,
               readable: true,
               doc_type: 'payslip',
               monthly_php: 9000,
               period_days: 30,
               currency: 'PHP',
               warnings: [],
               ...(a ? { asks: a } : {})
            };
            const soFar = { 'gcash:s9': { path: 'x', option: 'employer', sender: 'Rosa Lim' } };
            expect(server.followupsFor(card, read, soFar)).toEqual(phone.followupsFor(card, read, soFar));
         }
   });

   it('the same cards and the same result on a table of at least 40 states', async () => {
      const serverCards = await import('../../supabase/functions/_shared/intakeCards.ts');
      const serverEval = await import('../../supabase/functions/_shared/intakeEvaluate.ts');
      const states = table();
      expect(states.length).toBeGreaterThanOrEqual(40);
      const outcomes = new Set<string>();
      for (const { name, a, r } of states) {
         expect(
            serverCards.visibleCards(a, r).map((c) => c.id),
            name
         ).toEqual(visibleCards(a, r).map((c) => c.id));
         const mine = evaluateIntake(a, r);
         expect(serverEval.evaluateIntake(a, r), name).toEqual(mine);
         outcomes.add(mine.outcome);
      }
      // The table really covers every end.
      expect([...outcomes].sort()).toEqual(['held', 'not_yet', 'result']);
   });
});
