// Made-up sign-up states for the "full list" switch tests (switch signup_full_list, src/test/signupFullListOff.test.ts).
// Nobody here is real. The table is built the same way as intakeSync.test.ts's (every work type × band × proof read,
// answers switched on and off), plus the evidence fixtures' borrowers, each with and without the statement rule. The
// baseline (fixtures/signup-full-list-off.json) was captured from these on origin/staging 9f7e544ef, before any of the
// full-list code existed: with the rule off, the cards, the end and the interview must stay exactly that.
import type { BandId, IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import { BORROWERS } from '@/test/evidenceSignupFixtures';

export type State = { name: string; a: IntakeAnswers; r: IntakeReads };

const BANDS: BandId[] = ['u10', 'b10', 'b14', 'b20', 'b25'];
const PHP: Record<BandId, number> = { u10: 8_000, b10: 12_000, b14: 17_000, b20: 22_000, b25: 30_000 };
const f = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });

const table = (): State[] => {
   const out: State[] = [];
   let n = 0;
   for (const work of ['job', 'sell', 'family'] as const) {
      for (const band of BANDS) {
         for (const shownBand of [band, 'u10', null] as Array<BandId | null>) {
            for (const purpose of ['food', 'bills', 'school', 'loan', 'health'] as const) {
               n += 1;
               const odd = n % 2 === 0;
               const a: IntakeAnswers = {
                  work,
                  ...(work === 'family'
                     ? { famwho: odd ? 'children' : 'partner', famoften: odd ? 'month' : 'changes', famwhen: 'end' }
                     : {}),
                  ...(work === 'job'
                     ? { payday: odd ? 'd1530' : 'week', worktime: { type: odd ? 'full' : 'part', days: odd ? 6 : 3 } }
                     : {}),
                  band,
                  ...(work === 'sell' ? { sales: 40_000 } : {}),
                  ...(n % 4 === 0
                     ? { mismatch: { v: 'proof_right' } }
                     : n % 4 === 1
                       ? { mismatch: { v: 'sales', kept: 9_000 + n * 50 } }
                       : {}),
                  side: odd ? { has: 'yes', from: ['sell'], amount: 1500 } : { has: 'no', from: [], amount: null },
                  proof: f('proof'),
                  ...(n % 6 === 5 ? {} : { rent: odd ? { mode: 'share', amount: 2000 + n * 100 } : { mode: 'none', amount: null } }),
                  ...(n % 6 === 4
                     ? {}
                     : { bills: n % 3 === 0 ? { none: true, amount: null } : { none: false, amount: 1200 + (n % 7) * 900 } }),
                  billsby: { who: n % 3 === 0 ? 'other' : 'family', other: 'Neighbour' },
                  late: n % 5 === 0 ? { v: 'more2', amount: 3000 } : { v: 'no', amount: null },
                  debts: odd
                     ? { has: 'yes', who: n % 3 ? ['app', 'family'] : ['bank'], monthly: 1000 * (n % 9), late: n % 4 === 0 ? 'yes' : 'no' }
                     : { has: 'no', who: [], monthly: null, late: null },
                  appdebt: { total: 5000, why: n % 3 === 0 ? 'late' : n % 5 === 1 ? 'options' : 'limit' },
                  ...(n % 4 === 3 ? {} : { bill: f('bill') }),
                  gcash: f('gcash'),
                  g1: n % 3 === 0 ? 'high' : 'low',
                  g2: n % 4 === 0 ? 'often' : 'no',
                  people: 'few',
                  purpose: purpose === 'health' ? { v: 'health', forWho: odd ? 'family' : 'me' } : { v: purpose },
                  payback: n % 9 === 0 ? 'unsure' : odd && work !== 'family' ? 'side' : 'payday',
                  ...(n % 7 === 6 ? {} : { backup: n % 5 === 0 ? 'app' : 'wait' })
               };
               const payslip = work === 'job' && n % 3 !== 0;
               const r: IntakeReads = shownBand
                  ? {
                       proof: {
                          path: 't/intake-proof-1.jpg',
                          status: 'read',
                          readable: true,
                          doc_type: payslip ? 'payslip' : 'remittance',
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
                          betting: odd ? { total_php: 800 + n * 10, count: 3 } : null
                       },
                       ...(n % 4 === 3
                          ? {}
                          : {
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
                               }
                            })
                    }
                  : {};
               out.push({ name: `${n}: ${work} said ${band} shown ${shownBand ?? 'none'} for ${purpose}`, a, r });
            }
         }
      }
   }
   // Half way: the route as it opens, card by card.
   for (const a of [
      { work: 'student' },
      { work: 'none' },
      { work: 'family', famwho: 'parents' },
      { work: 'family', famwho: 'relatives', famoften: 'changes' },
      {},
      { work: 'job' },
      { work: 'job', payday: 'd1530' },
      { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 5 } },
      { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 5 }, band: 'b25' },
      { work: 'sell', sales: 20_000 },
      { work: 'sell', sales: 20_000, band: 'b14' },
      {
         work: 'job',
         payday: 'end',
         worktime: { type: 'call', days: 2 },
         band: 'b20',
         debts: { has: 'no', who: [], monthly: null, late: null }
      },
      {
         work: 'job',
         payday: 'end',
         worktime: { type: 'call', days: 2 },
         band: 'b20',
         debts: { has: 'yes', who: ['app'], monthly: 900, late: 'no' }
      },
      { work: 'family', famwho: 'children', famoften: 'month', famwhen: 'end', band: 'b10', purpose: { v: 'bills' } }
   ] as IntakeAnswers[]) {
      out.push({ name: `half way: ${JSON.stringify(a)}`, a, r: {} });
   }
   return out;
};

const read = (card: string, extra: Partial<NonNullable<IntakeReads['proof']>>) => ({
   path: `t/intake-${card}-1.jpg`,
   status: 'read' as const,
   readable: true,
   doc_type: 'other',
   monthly_php: null,
   period_days: null,
   currency: 'PHP',
   warnings: [],
   ...extra
});
/** Tier 1 with nothing against them (the harsh check passes), and the same with a payslip that shows its net. */
const clean = (): State[] => {
   const a: IntakeAnswers = {
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 6 },
      band: 'u10',
      side: { has: 'no', from: [], amount: null },
      proof: f('proof'),
      rent: { mode: 'share', amount: 1500 },
      bills: { none: false, amount: 1000 },
      late: { v: 'no', amount: null },
      debts: { has: 'no', who: [], monthly: null, late: null },
      bill: f('bill'),
      gcash: f('gcash'),
      people: 'few',
      purpose: { v: 'food' },
      payback: 'payday',
      backup: 'wait'
   };
   const r: IntakeReads = {
      proof: read('proof', { doc_type: 'payslip', monthly_php: 8_000, period_days: 30 }),
      gcash: read('gcash', { doc_type: 'gcash_history', monthly_php: 7_000, period_days: 30 }),
      bill: read('bill', { months_late: 0 })
   };
   return [
      { name: 'tier 1 clean', a, r },
      {
         name: 'tier 1 clean, rent and bills take it all',
         a: { ...a, rent: { mode: 'pay', amount: 6_000 }, bills: { none: false, amount: 2_500 } },
         r
      }
   ];
};

/** Every state twice: as read, and with the statement rule stamped (history30). */
export const STATES: State[] = [...table(), ...clean(), ...BORROWERS.map((b) => ({ name: `borrower: ${b.name}`, a: b.a, r: b.r }))].flatMap(
   (s) => [s, { name: `${s.name} [history30]`, a: s.a, r: { ...s.r, rules: { ...(s.r.rules ?? {}), history30: true } } }]
);
