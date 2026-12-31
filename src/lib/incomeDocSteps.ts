// Proof-of-income steps that follow the credit ladder: the more someone asks for, the more we need.
// The steps come from telegram_bot_settings.income_doc_tiers (via get_income_doc_requirement), so
// the team can change them without a deploy. The same rules run in the AI checks
// (supabase/functions/_shared/incomeDocs.ts).

export type IncomeDocStep = {
   /** Applies from this many USD up to the next step. */
   min: number;
   /** Months of history the document must cover (0 = any recent one). */
   months: number;
   /** A new document for each loan: sent after their last funded loan, within FRESH_DAYS. */
   fresh: boolean;
   /** Approved automatically when every check passes. */
   autoApprove: boolean;
   /** Repayment as a share of monthly income above which it's flagged (null = not checked). */
   maxShare: number | null;
   /** Average balance must cover the repayment. */
   balance: boolean;
   /** The team asks them to show GCash live on the call. */
   liveCall: boolean;
};

export type IncomeDocFacts = {
   steps: IncomeDocStep[];
   /**
    * Their latest USEFUL send (last 90 days): team-approved, or read by the AI with a score at the threshold
    * and no fake signs (get_income_doc_requirement, switch income_doc_min_score). Older servers: any send
    * not declined and not sent back to fix.
    */
   doc: { createdAt: number; months: number | null; read: boolean; approved: boolean } | null;
   lastFundedAt: number | null;
   /**
    * Their newest send of any kind (2026-12-01), so the form can say "the one you sent doesn't show enough"
    * instead of "send proof". Missing on older servers.
    */
   latest?: { id: string; createdAt: number; read: boolean; failed?: boolean; waiting?: boolean; useful: boolean } | null;
   /**
    * The server keeps a request off the board until its paper is read and passes this same check (app_private.income_gate,
    * migration 20261231235500, switch request_read_wait), so a paper of theirs that WE have not read stops nothing here.
    * Missing on older servers, and off for anybody whose requests are never held: the form stops as before.
    */
   holdUnread?: boolean;
};

export type IncomeDocGate =
   /** held: it may go out, and the server keeps it off the board until we have read their paper. */
   | { ok: true; step: IncomeDocStep | null; held?: true }
   | {
        ok: false;
        step: IncomeDocStep;
        missing: 'doc' | 'months' | 'fresh' | 'weak' | 'reading' | 'waiting' | 'unread';
        haveMonths?: number;
     };

export const FRESH_DAYS = 14;

/** A send younger than this that the AI hasn't read yet is "still reading", not "missing". */
export const READING_MS = 10 * 60_000;

/**
 * The gate said no and their newest send is newer than the doc it judged: say why that one didn't count —
 * the AI read failed on our side = 'unread'; read but not useful = 'weak'; just sent and not read yet =
 * 'reading'; our AI was down and will read it by itself = 'waiting', for as long as it takes. Pure.
 */
const explainLatest = (gate: Extract<IncomeDocGate, { ok: false }>, facts: IncomeDocFacts, now: number): IncomeDocGate => {
   const latest = facts.latest;
   if (!latest || latest.useful || (facts.doc && latest.createdAt <= facts.doc.createdAt)) return gate;
   if (latest.waiting) return { ok: false, step: gate.step, missing: 'waiting' };
   if (latest.failed) return { ok: false, step: gate.step, missing: 'unread' };
   if (!latest.read) return now - latest.createdAt < READING_MS ? { ok: false, step: gate.step, missing: 'reading' } : gate;
   return { ok: false, step: gate.step, missing: 'weak' };
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Clean up the steps from the setting; anything malformed is dropped. Pure. */
export const parseSteps = (raw: unknown): IncomeDocStep[] =>
   (Array.isArray(raw) ? raw : [])
      .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object' && num((s as Record<string, unknown>).min, 0) > 0)
      .map((s) => ({
         min: num(s.min, 0),
         months: num(s.months, 0),
         fresh: s.fresh === true,
         autoApprove: s.autoApprove === true,
         maxShare: typeof s.maxShare === 'number' ? s.maxShare : null,
         balance: s.balance === true,
         liveCall: s.liveCall === true
      }))
      .sort((a, b) => a.min - b.min);

/** The step for an amount: the highest one whose `min` it reaches, or null below the first. Pure. */
export const stepFor = (amount: number, steps: IncomeDocStep[]) =>
   Number.isFinite(amount) ? ([...steps].reverse().find((s) => amount >= s.min) ?? null) : null;

/**
 * May the request go out with the proof of income they have, and if not, what's missing? The only thing missing is that
 * we have not read it yet, and the server holds the request meanwhile: it may (held). Pure.
 */
export const incomeDocGate = (amount: number, facts: IncomeDocFacts, now = Date.now()): IncomeDocGate => {
   const gate = proofGate(amount, facts, now);
   return !gate.ok && facts.holdUnread && (gate.missing === 'waiting' || gate.missing === 'reading')
      ? { ok: true, step: gate.step, held: true }
      : gate;
};

/** Is their proof of income enough for this amount? app_private.income_gate says the same (supabase/tests/income_gate_cases.json). Pure. */
const proofGate = (amount: number, facts: IncomeDocFacts, now: number): IncomeDocGate => {
   const step = stepFor(amount, facts.steps);
   if (!step) return { ok: true, step: null };
   const doc = facts.doc;
   if (!doc) return explainLatest({ ok: false, step, missing: 'doc' }, facts, now);
   if (
      step.fresh &&
      ((facts.lastFundedAt != null && doc.createdAt <= facts.lastFundedAt) || now - doc.createdAt > FRESH_DAYS * 86_400_000)
   ) {
      return explainLatest({ ok: false, step, missing: 'fresh' }, facts, now);
   }
   // Not read yet (older servers only; newer ones count a send once it's read): let the request through.
   if (step.months > 0 && doc.read && doc.months != null && doc.months < step.months - 0.25) {
      return explainLatest({ ok: false, step, missing: 'months', haveMonths: doc.months }, facts, now);
   }
   return { ok: true, step };
};

/**
 * They sent a paper and nobody has read it yet, so the loan form stops at its last check: our turn, and nothing on the
 * page may tell them to send the request now. Pure.
 */
export const incomeDocUnread = (amount: number, facts: IncomeDocFacts, now = Date.now()): boolean => {
   const gate = incomeDocGate(amount, facts, now);
   return !gate.ok && (gate.missing === 'waiting' || gate.missing === 'reading');
};

/**
 * Their newest paper is in our waiting line and the form's last check would stop on it ("We have your paper"): nothing on
 * the way there may offer a send that cannot go out. Not the first minutes of a read ('reading'). Pure.
 */
export const incomeDocWaits = (amount: number, facts: IncomeDocFacts, now = Date.now()): boolean => {
   const gate = incomeDocGate(amount, facts, now);
   return !gate.ok && gate.missing === 'waiting';
};

/**
 * From 21:00 to 05:00 in Manila a paper is not read before the morning: the batches run every 2 hours from 7:00 to 23:00
 * there (BATCH_HOURS in src/app/admin/claudeReads/ReaderStrip.tsx), and their answers are picked up from 07:00 to 22:00
 * (`awake` in supabase/functions/_shared/paperRetry.ts). Change these two hours when that schedule changes.
 */
const NIGHT_FROM_HOUR = 21;
const NIGHT_UNTIL_HOUR = 5;
const manilaHour = (now: number): number => new Date(now + 8 * 60 * 60_000).getUTCHours();

/** A paper sent now is not read before the morning. Pure. */
export const readsInTheMorning = (now = Date.now()): boolean => {
   const hour = manilaHour(now);
   return hour >= NIGHT_FROM_HOUR || hour < NIGHT_UNTIL_HOUR;
};

/** What the form says while their paper waits to be read: how long, that we will write, and not to send it again. Pure. */
export const paperWaitWords = (now = Date.now()): string => {
   return readsInTheMorning(now)
      ? 'We read papers sent at night in the morning. We will message you when you can finish your request. Please don’t send it again.'
      : 'We are reading it. This can take an hour or two. We will message you when you can finish your request. Please don’t send it again.';
};

/** What to send for a step, in the borrower's words. Pure. */
export const stepAsk = (step: IncomeDocStep) =>
   step.months > 0
      ? `your last ${step.months}${step.months >= 2 ? '–3' : ''} months of GCash, Maya or bank history (screenshots are fine), or your latest payslips`
      : 'one recent GCash or Maya screenshot, bank statement or payslip';

/** The card's headline reason. Pure. */
export const gateMessage = (gate: Extract<IncomeDocGate, { ok: false }>, now = Date.now()) => {
   // A step from $1 covers every loan: say so, not "Loans of $1 or more".
   const every = gate.step.min <= 1;
   const loans = every ? 'Every loan needs' : `Loans of $${gate.step.min} or more need`;
   if (gate.missing === 'reading') return 'We’re still reading the document you sent. Please try again in a minute.';
   if (gate.missing === 'waiting') return paperWaitWords(now);
   if (gate.missing === 'unread')
      return `Sorry, we couldn’t read the document you sent — the problem was on our side. Please send it again: ${stepAsk(gate.step)}.`;
   if (gate.missing === 'weak')
      return `The document you sent doesn’t show your income clearly enough${every ? '' : ` for loans of $${gate.step.min} or more`}. Please send ${stepAsk(gate.step)}.`;
   if (gate.missing === 'fresh')
      return `${loans} a new proof of income${every ? '' : ' for each loan'}. Please send ${stepAsk(gate.step)}.`;
   if (gate.missing === 'months') {
      const weeks = gate.haveMonths != null ? Math.max(1, Math.round(gate.haveMonths * 4.3)) : null;
      const have = weeks != null ? ` Your last one shows about ${weeks} week${weeks === 1 ? '' : 's'}.` : '';
      // "two", not "2": the page translator takes one sentence for any number only when no number is in it twice.
      const months = gate.step.months === 2 ? 'two' : gate.step.months;
      return `${loans} at least ${months} months of history.${have} Please send ${stepAsk(gate.step)}.`;
   }
   return `${loans} proof of income. Please send ${stepAsk(gate.step)}.`;
};
