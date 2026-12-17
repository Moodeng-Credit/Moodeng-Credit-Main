// Invented answers (no real borrower) that walk the income questions so that, between them, every card in
// CARDS is the open card once. Used by intakePictures.test.ts (switch off = identical markup, switch on = the
// card's own picture) and by the browser harness that takes the screenshots.
import { CARD_IDS, type CardId, firstOpenCard, type IntakeAnswers, type IntakeRead, type IntakeReads } from '@/lib/intake/cards';

export const PATH_TOKEN = 'a'.repeat(32);
const file = (name: string) => ({ files: [{ path: `${PATH_TOKEN}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (path: string, monthly: number, extra: Partial<IntakeRead> = {}): IntakeRead => ({
   path: `${PATH_TOKEN}/${path}`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: monthly,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...extra
});

/** The proof shows less than they said (mismatch), the other account still not enough (mismatch2), betting in the GCash history. */
export const PATH_READS: IntakeReads = {
   proof: read('intake-proof-1.jpg', 5_000),
   extra: read('intake-extra-1.jpg', 1_000),
   gcash: read('intake-gcash-1.jpg', 6_000, { doc_type: 'gcash_history', betting: { total_php: 800, count: 3 } })
};

type Step = [CardId, unknown];
/** A job, said ₱10–14k, proof shows less: the longest set of cards. */
const JOB: Step[] = [
   ['work', 'job'],
   ['payday', 'd1530'],
   ['worktime', { type: 'full', days: 6 }],
   ['band', 'b10'],
   ['side', { has: 'no', from: [], amount: null }],
   ['proof', file('intake-proof-1.jpg')],
   ['mismatch', { v: 'other_account', files: file('intake-extra-1.jpg').files }],
   ['mismatch2', { v: 'proof_right' }],
   ['rent', { mode: 'pay', amount: 1_500 }],
   ['bills', { none: true, amount: null }],
   ['billsby', { who: 'family' }],
   ['late', { v: 'no', amount: null }],
   ['debts', { has: 'yes', who: ['app'], monthly: 1_000, late: 'no' }],
   ['appdebt', { total: 3_000, why: 'limit' }],
   ['bill', file('intake-bill-1.jpg')],
   ['gcash', file('intake-gcash-1.jpg')],
   ['g1', 'low'],
   ['g2', 'no'],
   ['people', 'few'],
   ['purpose', { v: 'food' }],
   ['payback', 'payday'],
   ['backup', 'wait']
];
/** Money from family: the three family cards. */
const FAMILY: Step[] = [
   ['work', 'family'],
   ['famwho', 'children'],
   ['famoften', 'month'],
   ['famwhen', 'start'],
   ['band', 'u10']
];
/** Sells: the sales card. */
const SELL: Step[] = [
   ['work', 'sell'],
   ['sales', 8_000],
   ['band', 'u10']
];

/** FULL LIST (rules.full_list): no lending app owed now, so "Have you borrowed from a lending app before?". */
const FULL: Step[] = [
   ['work', 'job'],
   ['payday', 'd1530'],
   ['worktime', { type: 'full', days: 6, hours: 8 }],
   ['jobstart', 'gt12'],
   ['band', 'b20'],
   ['side', { has: 'no', from: [], amount: null }],
   ['proof', file('intake-proof-1.jpg')],
   ['rent', { mode: 'none', amount: null }],
   ['bills', { none: false, amount: 1_000 }],
   ['debts', { has: 'no', who: [], monthly: null, late: null }],
   ['apphist', { used: 'no', why: null, gscore: null }]
];
const FULL_READS: IntakeReads = { proof: read('intake-proof-1.jpg', 22_000), rules: { full_list: true } };

export type PathStop = { card: CardId; answers: IntakeAnswers; reads: IntakeReads };

/** Every open card along the three walks, in the order a borrower meets them; each card once. */
export function pathStops(): PathStop[] {
   const out: PathStop[] = [];
   const seen = new Set<CardId>();
   for (const [walk, reads] of [
      [JOB, PATH_READS],
      [FAMILY, PATH_READS],
      [SELL, PATH_READS],
      [FULL, FULL_READS]
   ] as const) {
      const answers: IntakeAnswers = {};
      for (const [id, value] of walk) {
         const open = firstOpenCard(answers, reads)?.id ?? null;
         if (open && !seen.has(open) && Object.keys(answers).length > 0) {
            seen.add(open);
            out.push({ card: open, answers: { ...answers }, reads });
         }
         (answers as Record<string, unknown>)[id] = value;
      }
   }
   return out;
}

/** Cards the walks never open (should be none). */
export const unreachedCards = () => {
   const got = new Set(pathStops().map((s) => s.card));
   got.add('work'); // the first card: reached by tapping Start (answers are empty there)
   return CARD_IDS.filter((c) => !got.has(c));
};
