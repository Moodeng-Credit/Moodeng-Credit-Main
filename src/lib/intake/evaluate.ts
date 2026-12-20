// Income questions: the one pure function that decides the end (spec 3.2–3.4). Holds are only decided
// here, at the END, and never shown to the borrower with a reason. The server runs its own copy
// (supabase/functions/_shared/intakeEvaluate.ts) on the saved answers and its own AI reads; nothing worked
// out on the phone is trusted. src/test/intakeSync.test.ts keeps the two copies the same.
import {
   abroadAsRoute,
   type AbroadCheck,
   abroadCheckOf,
   abroadHistoryLine,
   abroadJobLine,
   type AbroadRoute,
   type BandId,
   BANDS,
   bettingRead,
   debtLate,
   evidenceOnly,
   extraRead,
   fullList,
   type GroupId,
   halfMonthPay,
   hasApp,
   history30,
   HOLD_RATIO,
   type IntakeAnswers,
   type IntakeReads,
   isAbroad,
   isAnswered,
   lowerBand,
   isFamily,
   keptPhp,
   netPayPhp,
   notYetReason,
   type NotYetReason,
   familyCheckOf,
   famnameOk,
   onMoneyIn,
   onMoneyPath,
   onPayroll,
   payCheckState,
   paydaySinceRead,
   PAYSLIP_EMPLOYER_OFF,
   payCheckFlag,
   payslipEmployerOff,
   TYPED_JOB_SELLER,
   typedJobThenSeller,
   type PayCheckWhy,
   type PayrollCheck,
   payrollCheckOf,
   proofRead,
   readFor,
   richAppCard,
   routeBand,
   sameCompanyFor,
   saidLowPhp,
   shownBand,
   sideNamed,
   statementIncomeRead,
   statementOff,
   statementThin,
   tierOf,
   usable,
   validAbroad,
   visibleAnswers,
   visibleCards
} from '@/lib/intake/cards';
import { accountName, payPhrase, sameCompany } from '@/lib/intake/payroll';

export { sameCompany };

/** Whether money from children or a partner, regular and shown, is placed without a person (spec 3.4). */
export const REMITTANCE_AUTO = false;

export type HoldCode =
   | 'health'
   | 'unsure'
   | 'remit'
   | 'famirreg'
   | 'relatives'
   | 'loanloan'
   | 'late'
   | 'debtlate'
   | 'costs'
   | 'bet'
   | 'betmiss'
   | 'no_read'
   | 'incomplete'
   | 'unproven'
   | 'no_history'
   | 'tier1_pass'
   | 'tier1_not_now'
   | 'paymatch'
   | 'paycheck';

/** Team-only wording for each hold (never shown to the borrower). */
export const HOLD_LABEL: Record<HoldCode, string> = {
   health: 'Loan for a family member’s health',
   unsure: 'Not sure how they will pay it back',
   remit: 'Money from family — a person approves these for now',
   famirreg: 'Family money is not regular',
   relatives: 'Money from other relatives — a person checks',
   loanloan: 'Loan to pay a lending app they are late with',
   late: 'A bill is more than 2 months late',
   debtlate: 'A bill is more than 2 months late and a debt payment is late',
   costs: 'Nothing left after rent, bills and debts',
   bet: 'Betting above a fifth of their income',
   betmiss: 'Betting often made them miss a bill',
   no_read: 'Proof could not be read',
   incomplete: 'Some answers are missing for the income the proof shows',
   unproven: 'Said at least twice what the proof shows',
   no_history: 'No 30-day bank / e-wallet history (the statement rule is on): a person decides',
   tier1_pass: 'Tier 1 (under ₱10,000 proven): the harsh check found nothing against them — a person confirms every pass',
   tier1_not_now: 'Tier 1 (under ₱10,000 proven): the harsh check says not now',
   paymatch: 'Pay seen in their history, but not as they said',
   paycheck: 'Pay not checked against their history'
};

/**
 * Holds that are only about the proof (unreadable, missing, less than they said, no 30-day history, the strict
 * under-₱10,000 check). At 80+ these no longer wait for a person (George 2026-12-02: "always auto approve over
 * 80"); risk holds (health, late bills or lenders, betting, no money left, unsure, family money) still do.
 */
export const PROOF_ONLY_HOLDS: ReadonlySet<HoldCode> = new Set<HoldCode>(['no_read', 'incomplete', 'unproven', 'no_history', 'tier1_pass', 'tier1_not_now']);
/** Every hold is a proof-only one (no holds = true). Pure. */
export const onlyProofHolds = (holds: readonly string[] | null | undefined) => (holds ?? []).every((h) => PROOF_ONLY_HOLDS.has(h as HoldCode));

/** Spec 3.8: what they said, what is proven, and their answer on the "help us understand" card(s). */
export type IntakeMismatch = {
   saidPhp: number;
   shownPhp: number | null;
   answer: 'proof_right' | 'sales' | 'cash' | 'other_account' | null;
   again: 'proof_right' | 'sales' | 'cash' | null;
   keptPhp: number | null;
};
/** Their final word on the card: the second card when it was shown. */
const lastAnswer = (a: IntakeAnswers) => a.mismatch2?.v ?? a.mismatch?.v ?? null;
/**
 * What they still claim after the card, in pesos: the proven figure when they agreed with the proof, the
 * kept amount when it was sales, else the bottom of their band.
 */
export const saidAfterPhp = (a: IntakeAnswers, shown: number | null): number | null => {
   const last = lastAnswer(a);
   if (last === 'proof_right') return shown;
   if (last === 'sales') return keptPhp(a);
   return saidLowPhp(a);
};

export type IntakeResult = {
   /** What they said, what the proof shows, and the lower of the two. */
   said: BandId | null;
   shown: BandId | null;
   shownPhp: number | null;
   tier: BandId | null;
   /** The tier the result places them in, as its id g1..g5 (null for "Not yet"). g1 = tier 1, no loan. */
   group: GroupId | null;
   /** Their first limit (null for tier 1 without a pass, and for "Not yet"). */
   start: number | null;
   mode: 'budget' | 'step' | null;
   /**
    * Tier 1 only (proven income under ₱10,000; spec 1d addendum): the harsh check. pass = every proof was read
    * (income, one bill, e-wallet history) and there is no hold and no flag. Never an automatic yes: a person
    * confirms a pass, and decides a fail too ("not now" is the recommendation). Team-only.
    */
   tier1: { pass: boolean; reasons: string[] } | null;
   holds: HoldCode[];
   flags: string[];
   /** Income (proof, else the middle of their band) − rent − bills − monthly debt payments; null when not asked. */
   leftOverPhp: number | null;
   /**
    * FULL LIST only (absent without it): the sum behind leftOverPhp for the team, so the card can name it. net = the pay
    * is the take-home pay a payslip shows (netPayPhp), else the income figure as before.
    */
   leftOverSum?: {
      payPhp: number;
      net: boolean;
      rentPhp: number;
      billsPhp: number;
      debtsPhp: number;
      /** PAYROLL PATH only (absent otherwise): sent to family a month, and betting a month (payrollBetPhp). */
      famPhp?: number;
      betPhp?: number;
   };
   /**
    * PAYROLL PATH only (absent otherwise), for the team: the job they named and what their history showed against "How do
    * you get paid?". check null = no history was checked yet (or the AI was down).
    */
   payroll?: {
      kind: 'bpo' | 'va' | 'other' | null;
      company: string | null;
      employer: string | null;
      route: IntakeAnswers['payroute'] | null;
      check: PayrollCheck | null;
      netPhp: number | null;
      /** Where the pay check stands (cards.ts payCheckState): only 'matched' lets the automatic ✅ through. */
      why: PayCheckWhy | null;
      /** A CLIENT ABROAD only: their answer (null when not whole) and the history lines near their days (null = none made). */
      abroad?: AbroadRoute | null;
      abroadCheck?: AbroadCheck | null;
      /** The team's two lines: "Job + pay: …" and "Pay in history: …" (Telegram card and the admin page). */
      abroadLines?: [string, string];
      /** Round Q3: a payday they said between the day the history was read and the day they Sent (server only). */
      since?: string | null;
   };
   /**
    * SIGN-UP PAYROLL PATH for sellers and family money (absent otherwise), for the team: where the money comes in, the
    * sender's name (family money) and what their history showed (family money only; null = not checked yet).
    */
   moneyIn?: {
      group: 'sell' | 'family';
      lands: IntakeAnswers['lands'] | null;
      name: string | null;
      check: PayrollCheck | null;
   };
   callLines: string[];
   outcome: 'result' | 'held' | 'not_yet';
   notYetReason: NotYetReason | null;
   /** Spec 3.8 "help us understand" (null when the card was not shown). */
   mismatch: IntakeMismatch | null;
   /** Which lending-app card was asked (spec 3.7): 'rich' = "Other lending apps / Why add Moodeng?". */
   appCard: 'rich' | 'standard' | null;
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/**
 * The tier (as its id) for a band of proven income. Over ₱25,000 alone stays at tier 4: the cap above $60
 * needs a person (spec 0). Under ₱10,000 is tier 1 (no loan by default; the harsh check, spec 1d addendum).
 */
export const GROUP_FOR_TIER: Record<BandId, GroupId> = { u10: 'g1', b10: 'g2', b14: 'g3', b20: 'g4', b25: 'g4' };
/** Tier 2 (and a tier 1 pass) starts at $10, tiers 3 to 5 at $15 (spec "1d start amounts"). */
const START: Record<GroupId, number | null> = { g1: null, g2: 10, g3: 15, g4: 15, g5: 15 };
// The team's names for the tiers and the caps are NOT here: this file also runs on the applicant's phone, and
// they are team-only (review 2026-11-30, S9). Names: supabase/functions/_shared/intakePlacement.ts (the team
// card). The whole table: src/app/admin/ladderTiers.ts and supabase/functions/_shared/creditAndPoints.ts.
/** The AI pass bar of the harsh check (the pre-screening score; the database's copy: ladder_rules tier1_ai_bar). */
export const TIER1_AI_BAR = 85;

/** What the income proof is called for this person (team wording). */
export const proofNoun = (a: IntakeAnswers) => (a.work === 'job' ? 'payslip' : a.work === 'family' ? 'history' : 'proof');
// A CLIENT ABROAD on the payroll path (review B5): their paper is a contract or an invoice, never "the payslip".
const showedLabel = (a: IntakeAnswers, reads: IntakeReads) =>
   fromStatement(a, reads) ? 'Statement showed' : a.work === 'job' ? (onPayroll(a, reads) && isAbroad(a) ? 'Paper showed' : 'Payslip showed') : a.work === 'family' ? 'History showed' : 'Proof showed';
/** The shown figure came from the 30-day statement, not a payslip (2026-12-03: "payslip showed ₱1,170" was a bank statement). */
const fromStatement = (a: IntakeAnswers, reads: IntakeReads) => !usable(readFor(a, reads, 'proof')) && Boolean(statementIncomeRead(a, reads));

/** Income used for "left over": the proof's figure, else the middle of the band they said. */
export const incomeFor = (a: IntakeAnswers, reads: IntakeReads): number | null => {
   const r = proofRead(a, reads);
   if (r) return r.monthly_php as number;
   return a.band ? BANDS[a.band].mid : null;
};
const debtMonthly = (a: IntakeAnswers) => (a.debts?.has === 'yes' && a.debts.monthly ? a.debts.monthly : 0);
const rentAmount = (a: IntakeAnswers) => (a.rent?.mode === 'none' ? 0 : (a.rent?.amount ?? 0));
const billsAmount = (a: IntakeAnswers) => (a.bills?.none ? 0 : (a.bills?.amount ?? 0));
/** PAYROLL PATH: sent to family a month. */
const famAmount = (a: IntakeAnswers) => (a.famsend?.has === 'yes' ? (a.famsend.amount ?? 0) : 0);
/** The middle of each "About how much a month?" betting answer (the top one: its floor, ₱2,000). */
export const G1_MONTH_PHP: Record<NonNullable<IntakeAnswers['g1']>, number> = { low: 250, mid: 1250, high: 2000 };
/**
 * PAYROLL PATH: betting a month, for "left over": the history read's own monthly figure (betting.total_php, worked out
 * per month by the reader), else the middle of their "About how much a month?" answer, else what the history's lines
 * add up to. 0 when no betting was read. Pure.
 */
export const payrollBetPhp = (a: IntakeAnswers, reads: IntakeReads): number => {
   const bet = bettingRead(a, reads);
   if (!bet) return 0;
   const r = readFor(a, reads, 'gcash');
   const seen = usable(r) && r?.betting && r.betting.total_php > 0 ? r.betting.total_php : bet.total_php;
   // The larger of what the history shows and the middle of what they said: neither one hides the other.
   return Math.max(seen, a.g1 ? G1_MONTH_PHP[a.g1] : 0);
};
/**
 * What the costs come off: with the full list the take-home pay a payslip shows, else incomeFor (as before). Null while
 * only half a month's payslip is in (halfMonthPay).
 */
export const costsPayOf = (a: IntakeAnswers, reads: IntakeReads): number | null =>
   halfMonthPay(a, reads) ? null : (netPayPhp(a, reads) ?? incomeFor(a, reads));
export const leftOverOf = (a: IntakeAnswers, reads: IntakeReads): number | null => {
   if (!a.rent || !a.bills) return null;
   const income = costsPayOf(a, reads);
   if (income == null) return null;
   const left = income - rentAmount(a) - billsAmount(a) - debtMonthly(a);
   // PAYROLL PATH (a job, selling, family money): money sent to family and betting come off too.
   return onMoneyPath(a, reads) ? left - famAmount(a) - payrollBetPhp(a, reads) : left;
};
/** FULL LIST: the parts of leftOverOf, for the team's card (null when it is not worked out). */
const leftOverSumOf = (a: IntakeAnswers, reads: IntakeReads): IntakeResult['leftOverSum'] | null => {
   const pay = a.rent && a.bills ? costsPayOf(a, reads) : null;
   if (!fullList(reads) || pay == null) return null;
   return {
      payPhp: pay,
      net: netPayPhp(a, reads) != null,
      rentPhp: rentAmount(a),
      billsPhp: billsAmount(a),
      debtsPhp: debtMonthly(a),
      ...(onMoneyPath(a, reads) ? { famPhp: famAmount(a), betPhp: payrollBetPhp(a, reads) } : {})
   };
};
/** SELLERS AND FAMILY MONEY on the path: the team's facts (null for anyone else). Pure. */
const moneyInOf = (a: IntakeAnswers, reads: IntakeReads): IntakeResult['moneyIn'] | null =>
   onMoneyIn(a, reads) && (a.work === 'sell' || a.work === 'family')
      ? { group: a.work, lands: a.lands ?? null, name: a.work === 'family' && famnameOk(a.famname) ? a.famname.trim() : null, check: familyCheckOf(a, reads) }
      : null;
/** PAYROLL PATH: the team's facts about the job and the pay check (null off the path). Pure. */
const payrollOf = (a: IntakeAnswers, reads: IntakeReads): IntakeResult['payroll'] | null => {
   if (!onPayroll(a, reads)) return null;
   const proof = readFor(a, reads, 'proof');
   return {
      kind: a.jobkind?.v ?? null,
      company: a.jobkind?.company?.trim() || null,
      employer: (usable(proof) && proof?.employer?.trim()) || null,
      route: isAbroad(a) ? null : (a.payroute ?? null),
      check: payrollCheckOf(a, reads),
      // A CLIENT ABROAD (absent otherwise): their answer and the money in near their days, for the person deciding.
      ...(isAbroad(a)
         ? {
              abroad: validAbroad(a.abroad) ? a.abroad : null,
              abroadCheck: abroadCheckOf(a, reads),
              abroadLines: [
                 abroadJobLine(a.jobkind?.v, a.abroad) ?? 'Job + pay: a client abroad (no whole answer)',
                 abroadHistoryLine(a, reads)
              ]
           }
         : {}),
      netPhp: netPayPhp(a, reads),
      why: payCheckState(a, reads)?.why ?? null,
      since: (() => {
         const c = payrollCheckOf(a, reads);
         return c ? paydaySinceRead(a.payroute, c, reads.send_day) : null;
      })()
   };
};
const famRegular = (a: IntakeAnswers, reads: IntakeReads) => {
   const r = readFor(a, reads, 'proof');
   return (a.famoften === 'month' || a.famoften === 'weeks') && r?.regular !== false;
};

const holdsOf = (a: IntakeAnswers, reads: IntakeReads, open: boolean): HoldCode[] => {
   const out: HoldCode[] = [];
   if (open) out.push('incomplete');
   const proven = (proofRead(a, reads)?.monthly_php as number | undefined) ?? null;
   if (!proven) out.push('no_read');
   // Spec 3.8: still claiming at least twice what is proven after the card → a person decides.
   const still = saidAfterPhp(a, proven);
   if (proven && still != null && still >= HOLD_RATIO * proven) out.push('unproven');
   if (a.purpose?.v === 'health' && a.purpose.forWho === 'family') out.push('health');
   if (a.payback === 'unsure') out.push('unsure');
   // Spec "3.11 update" (statement rule on): the 30-day history card skipped ("I don't have one") is not a way
   // round the requirement: a person decides (the alternatives table). Rule off: unchanged.
   if (history30(reads) && a.gcash?.skipped === true && visibleCards(a, reads).some((c) => c.id === 'gcash')) out.push('no_history');
   if (isFamily(a)) {
      const close = a.famwho === 'children' || a.famwho === 'partner';
      if (close && famRegular(a, reads)) {
         if (!REMITTANCE_AUTO) out.push('remit');
      } else if (close) out.push('famirreg');
      else if (a.famwho === 'relatives') out.push('relatives');
   }
   if (a.purpose?.v === 'loan' && hasApp(a) && debtLate(a)) out.push('loanloan');
   const route = routeBand(a, reads);
   if (route === 'u10' || route === 'b10') {
      const bill = readFor(a, reads, 'bill');
      const billLate = Boolean(bill?.readable && typeof bill.months_late === 'number' && bill.months_late > 2);
      if (a.late?.v === 'more2' || billLate) out.push(debtLate(a) ? 'debtlate' : 'late');
      const left = leftOverOf(a, reads);
      if (left != null && left <= 0) out.push('costs');
      const bet = bettingRead(a, reads);
      const income = incomeFor(a, reads);
      if (bet && (a.g1 === 'high' || (income != null && bet.total_php > income / 5))) out.push('bet');
      if (bet && a.g2 === 'often') out.push('betmiss');
   }
   // FULL LIST: nothing left after rent, bills and debts (off the take-home pay) is a hold in every band.
   if (fullList(reads)) {
      const left = leftOverOf(a, reads);
      if (left != null && left <= 0) out.push('costs');
   }
   // PAYROLL PATH (a job): the automatic ✅ only when this pay answer's check found the pay as they said. Pay seen but not
   // as they said (or under their own name): paymatch. Not checked (cash, no history, the wrong account or too short,
   // unreadable, or the pay answer changed after the read): paycheck. Never a reject: a person decides.
   const pay = payCheckState(a, reads);
   if (pay?.hold) out.push(pay.hold);
   // A payslip from another employer than the company they typed: a person looks, even when the history matched.
   if (payslipEmployerOff(a, reads) && !out.includes('paycheck')) out.push('paycheck');
   // Typed a call center or assistant job, then answered as a seller (no pay card): a person looks.
   if (typedJobThenSeller(a, reads) && !out.includes('paycheck')) out.push('paycheck');
   return [...new Set(out)];
};

const flagsOf = (a: IntakeAnswers, reads: IntakeReads, holds: HoldCode[]): string[] => {
   const out: string[] = [];
   const proof = readFor(a, reads, 'proof');
   const shown = proofRead(a, reads);
   // DOESN'T ADD UP (2026-12-04): the statement's figure was set aside; say why instead of "could not be read".
   const off = statementOff(a, reads);
   const thin = statementThin(a, reads);
   if (off) out.push(`Statement figure doesn't add up: ${peso(off.shownPhp)} a month, but ${peso(off.inPhp)} came in — not used, check it`);
   else if (!shown && thin)
      out.push(
         thin.why === 'short'
            ? `Statement covers only ${thin.days} day${thin.days === 1 ? '' : 's'} (${peso(thin.inPhp)} came in): not a month, not counted as income proof`
            : `Statement ends ${thin.days} days before it was sent: too old, not counted as income proof`
      );
   else if (!shown) out.push('Proof could not be read');
   if (a.debts?.has === 'yes' && hasApp(a) && a.debts.late === 'no' && a.appdebt?.why === 'late')
      out.push('Answers disagree: said no payment is late, then said late with the lending app');
   if (debtLate(a) && !holds.includes('debtlate') && !holds.includes('loanloan')) out.push('A debt payment is late');
   // "The proof is right" on the card: they agree with the proof, so no said-vs-shown flag (spec 3.8).
   if (a.band && shown && shownBand(a, reads) !== a.band && lastAnswer(a) !== 'proof_right')
      out.push(`Said ${BANDS[a.band].short}, ${showedLabel(a, reads).toLowerCase()} ${peso(shown.monthly_php as number)}`);
   if (lastAnswer(a) === 'cash') out.push('Says the rest comes in cash (unproven, not counted)');
   if (a.mismatch?.v === 'other_account') {
      const extra = extraRead(a, reads);
      out.push(
         extra?.readable && extra.monthly_php
            ? `Sent another account: it showed ${peso(extra.monthly_php)} a month`
            : 'Says the rest is in another account (could not be read)'
      );
   }
   if (lastAnswer(a) === 'sales' && keptPhp(a)) out.push(`Said the first figure was sales; keeps about ${peso(keptPhp(a) as number)}`);
   if (shown && shown.doc_type === 'payslip' && typeof shown.period_days === 'number' && shown.period_days >= 13 && shown.period_days <= 16)
      out.push('Half-month payslip (doubled)');
   if (a.band === 'b25' && shown && (shown.monthly_php as number) > 25_000)
      out.push('Shows more than ₱25,000 — a person can move them to tier 5');
   if (isFamily(a) && proof?.readable && a.famoften) {
      if (a.famoften === 'changes' && proof.regular === true) out.push('Said it changes, history showed it regular');
      else if (a.famoften !== 'changes' && proof.regular === false) out.push('Said it comes regularly, history showed it irregular');
   }
   const bet = bettingRead(a, reads);
   if (bet && a.g1 === 'low' && bet.total_php > 500) out.push(`Said betting under ₱500 a month, history showed ${peso(bet.total_php)}`);
   if (bet && a.g1 === 'mid' && bet.total_php > 2000) out.push(`Said betting ₱500–2,000 a month, history showed ${peso(bet.total_php)}`);
   const bill = readFor(a, reads, 'bill');
   if (bill?.readable && typeof bill.months_late === 'number' && bill.months_late > 0 && a.late?.v === 'no')
      out.push(`Said no bill is late, bill showed ${bill.months_late} month${bill.months_late === 1 ? '' : 's'} unpaid`);
   if (bill?.readable && typeof bill.months_late === 'number' && bill.months_late > 2 && a.late?.v === 'little')
      out.push(`Said a bill is under 2 months late, bill showed ${bill.months_late} months`);
   // PAYROLL PATH: the pay check that could not be done, and the company that is not on their papers.
   const payroll = payrollOf(a, reads);
   if (typedJobThenSeller(a, reads)) out.push(TYPED_JOB_SELLER);
   if (payroll) {
      if (payroll.why && payroll.why !== 'matched' && payroll.why !== 'by_payslip') out.push(payCheckFlag(payroll.why));
      if (payslipEmployerOff(a, reads)) out.push(PAYSLIP_EMPLOYER_OFF);
      const sender = payroll.check?.rows[0]?.sender ?? null;
      if (
         payroll.company &&
         (payroll.employer || sender) &&
         !sameCompanyFor(payroll.company, payroll.employer, reads) &&
         !sameCompanyFor(payroll.company, sender, reads)
      )
         out.push(`Company said: ${payroll.company} · payslip: ${payroll.employer ?? '—'} · bank sender: ${sender ?? '—'}`);
   }
   // FAMILY MONEY on the path: no money from the name they typed in their history. A flag only, never a hold.
   const fam = moneyInOf(a, reads);
   if (fam?.group === 'family' && fam.name && fam.check?.status === 'not_found') out.push(`No money from ${fam.name} seen in the history`);
   if (a.purpose?.v === 'loan') out.push('Loan to pay a loan');
   if (a.backup === 'app') out.push('Would borrow from another app');
   if (a.payback === 'side' && !sideNamed(a, reads)) out.push('Says side income will repay but named none');
   for (const w of shown?.warnings ?? proof?.warnings ?? []) out.push(`${showedLabel(a, reads).replace(' showed', '')}: ${w}`);
   return [...new Set(out)].slice(0, 12);
};

const LOW_OWE: Record<string, string> = {
   app: 'a lending app',
   bank: 'a bank or motorcycle loan',
   p56: 'a 5-6 or private lender',
   family: 'family or friends',
   store: 'a store or employer'
};
const joinWords = (w: string[]) => (w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}` : (w[0] ?? ''));

/** "For the call · say this back": disagreements first, then debts, rent and bills, payday, the rest. */
const callLinesOf = (a: IntakeAnswers, reads: IntakeReads): string[] => {
   const out: string[] = [];
   const shown = proofRead(a, reads);
   const noun = fromStatement(a, reads) ? 'statement' : proofNoun(a);
   const mismatch = Boolean(a.band && shown && shownBand(a, reads) !== a.band);
   if (mismatch && a.band)
      out.push(`Your ${noun} shows about ${peso(shown!.monthly_php as number)} a month, not ${BANDS[a.band].short} — right?`);
   // UNNAMED NIGHT PAYMENTS (2026-12-13): a question only (never a flag or a hold): the lines carry no name.
   const night = readFor(a, reads, 'gcash')?.history?.night_pays ?? readFor(a, reads, 'proof')?.history?.night_pays;
   if (night) out.push(`Your history shows ${night.count} payments between midnight and 6 AM (${peso(night.total)}) — what are they for?`);
   if (a.debts?.has === 'yes' && hasApp(a) && a.debts.late === 'no' && a.appdebt?.why === 'late')
      out.push('You said no payment is late, but you’re late with the lending app — right?');
   if (isFamily(a) && a.famwho && a.famwhen) {
      const who = {
         children: 'your children send',
         partner: 'your partner sends',
         relatives: 'your relatives send',
         parents: 'your parents send'
      }[a.famwho];
      const when = {
         start: 'at the start of the month',
         d15: 'around the 15th',
         end: 'at the end of the month',
         changes: 'at different times'
      }[a.famwhen];
      const income = incomeFor(a, reads);
      out.push(`${shown ? 'Your history shows' : 'You said'} ${who} about ${income != null ? peso(income) : 'money'} ${when} — right?`);
   }
   if (a.debts?.has === 'yes') {
      const w = (a.debts.who ?? []).map((k) => LOW_OWE[k] ?? k);
      out.push(
         `You owe ${joinWords(w)} about ${peso(a.debts.monthly ?? 0)} a month, and ${debtLate(a) ? 'a payment is late' : w.length > 1 ? 'they’re on time' : 'it’s on time'} — right?`
      );
      if (hasApp(a) && a.appdebt?.total) out.push(`You still owe a lending app about ${peso(a.appdebt.total)} in total — right?`);
      if (hasApp(a) && richAppCard(a) && (a.appdebt?.why === 'options' || a.appdebt?.why === 'lower'))
         out.push(
            `You use other lending apps and want Moodeng ${a.appdebt.why === 'lower' ? 'for the lower interest' : 'to have options'} — right?`
         );
   }
   if (a.debts?.has === 'no') out.push('You don’t owe money to anyone right now — right?');
   if (a.rent && a.bills) {
      const r =
         a.rent.mode === 'none'
            ? 'no rent'
            : a.rent.mode === 'share'
              ? `about ${peso(a.rent.amount ?? 0)} as your part of the rent`
              : `about ${peso(a.rent.amount ?? 0)} rent`;
      const by = {
         family: 'your parents or family pay the bills',
         partner: 'your partner pays the bills',
         rent: 'the bills are included in your rent',
         employer: 'your employer pays the bills',
         other: `${(a.billsby?.other ?? '').trim() || 'someone else'} pays the bills`
      }[a.billsby?.who ?? 'other'];
      out.push(
         a.bills.none
            ? `You pay ${r}${a.rent.mode === 'none' ? '' : ' a month'}, and ${by} — right?`
            : `You pay ${r} and ${a.rent.mode === 'none' ? 'about ' : ''}${peso(a.bills.amount ?? 0)} bills a month — right?`
      );
   }
   if (onPayroll(a, reads) && isAbroad(a)) {
      // A CLIENT ABROAD: their own words on the client-abroad card.
      const r = abroadAsRoute(a.abroad);
      if (r && validAbroad(a.abroad))
         out.push(`${a.abroad.client.trim()} pays you ${payPhrase(r)} from abroad, taken out to ${accountName(r) ?? 'cash'} — right?`);
   } else if (onPayroll(a, reads) && a.payroute) {
      // PAYROLL PATH: their own words on the pay card, not the payday option worked out from it.
      const r = a.payroute;
      const into = r.where === 'gcash' ? 'GCash' : r.where === 'maya' ? 'Maya' : r.where === 'bank' ? (r.account ?? 'your bank') : 'cash';
      out.push(`${r.from ?? 'Your employer'} pays you ${payPhrase(r)}, into ${into} — right?`);
   } else if (a.payday) {
      out.push(
         `${{ d1530: 'Payday is the 15th and 30th', end: 'Payday is at the end of the month', week: 'You’re paid every week', day: 'You’re paid every day', changes: 'Your payday changes' }[a.payday]} — right?`
      );
   }
   if (a.purpose && a.payback) {
      const p: Record<string, string> = {
         bills: 'bills',
         food: 'food',
         transport: 'transport or work costs',
         school: 'school',
         stock: 'stock for selling',
         health: a.purpose.forWho === 'family' ? 'a family member’s health' : 'your health',
         loan: 'paying another loan',
         other: (a.purpose.other ?? '').trim() || 'something else'
      };
      const b: Record<string, string> = {
         payday:
            a.work === 'family'
               ? 'paid back when your family sends money'
               : a.work === 'sell'
                 ? 'paid back from your sales'
                 : 'paid back from your next payday',
         side: 'paid back from your side income',
         family: 'and family will help pay it back',
         unsure: 'and you’re not sure yet how to pay it back'
      };
      out.push(`This loan is for ${p[a.purpose.v] ?? 'something else'}, ${b[a.payback]} — right?`);
   }
   if (shown && !mismatch) out.push(`Your ${noun} shows about ${peso(shown.monthly_php as number)} a month — right?`);
   return out;
};

/**
 * The end of the income questions. `reads` are the AI reads of the uploads (each tied to its file).
 * Pure: same answers + reads → same result, on the phone and on the server.
 */
export const evaluateIntake = (all: IntakeAnswers, reads: IntakeReads = {}): IntakeResult => {
   const a = visibleAnswers(all, reads);
   const said = a.band ?? null;
   const shown = shownBand(a, reads);
   const shownPhp = (proofRead(a, reads)?.monthly_php as number | undefined) ?? null;
   const why = notYetReason(a);
   if (why) {
      return {
         said,
         shown,
         shownPhp,
         tier: null,
         group: null,
         start: null,
         mode: null,
         holds: [],
         flags: [],
         leftOverPhp: null,
         callLines: [],
         outcome: 'not_yet',
         notYetReason: why,
         appCard: null,
         mismatch: null,
         tier1: null
      };
   }
   // EVIDENCE cards (switch evidence_signup) never count: an unanswered one is not "incomplete" (record only).
   // FULL LIST: "How long in this job?" is a saved answer and counts (evidenceOnly).
   // PAYROLL PATH: "Your pay" is the history's result, never a missing answer (a history read after Send opens it with
   // nobody there to tap; the pay hold already says where the check stands).
   const open = visibleCards(a, reads).some((c) => !evidenceOnly(c.id, reads) && c.id !== 'paymatch' && !isAnswered(c, a, reads));
   const routed = isFamily(a) ? (said ? 'u10' : null) : tierOf(a, reads);
   // No proof, nobody above the second band (spec 1d: unproven income never lifts a tier).
   const tier: BandId | null = routed && !shownPhp ? lowerBand(routed, 'b10') : routed;
   const baseHolds = holdsOf(a, reads, open);
   const flags = flagsOf(a, reads, baseHolds);
   const tier1 = tier === 'u10' ? tier1Check(a, reads, baseHolds, flags) : null;
   const holds: HoldCode[] = tier1 ? [...baseHolds, tier1.pass ? 'tier1_pass' : 'tier1_not_now'] : baseHolds;
   // A tier 1 pass is treated as tier 2 (start $10) once a person confirms it; a fail stays tier 1 (no loan).
   const group = tier ? (tier1 ? (tier1.pass ? 'g2' : 'g1') : GROUP_FOR_TIER[tier]) : null;
   const sum = leftOverSumOf(a, reads);
   const payroll = payrollOf(a, reads);
   const moneyIn = moneyInOf(a, reads);
   return {
      said,
      shown,
      shownPhp,
      tier,
      group,
      start: group ? START[group] : null,
      mode: group && group !== 'g1' ? 'budget' : null,
      holds,
      flags,
      leftOverPhp: leftOverOf(a, reads),
      ...(sum ? { leftOverSum: sum } : {}),
      ...(payroll ? { payroll } : {}),
      ...(moneyIn ? { moneyIn } : {}),
      callLines: callLinesOf(a, reads),
      outcome: holds.length ? 'held' : 'result',
      notYetReason: null,
      appCard: a.appdebt ? (richAppCard(a) ? 'rich' : 'standard') : null,
      mismatch: a.mismatch
         ? { saidPhp: saidLowPhp(a) ?? 0, shownPhp, answer: a.mismatch.v, again: a.mismatch2?.v ?? null, keptPhp: keptPhp(a) }
         : null,
      tier1
   };
};

/**
 * The harsh check for tier 1 (proven income under ₱10,000; spec 1d addendum): every proof must have been
 * READ (income proof, one bill, e-wallet history: the GCash screenshot, or the money-in history itself for
 * family money), and any hold or flag means "not now". "Money from family, a person approves" is not counted
 * against them (it is the route, not a finding). The AI pass bar (TIER1_AI_BAR) is checked where the
 * pre-screening score is known (preScreeningAsk). Pure.
 */
export const tier1Check = (a: IntakeAnswers, reads: IntakeReads, holds: HoldCode[], flags: string[]): { pass: boolean; reasons: string[] } => {
   const reasons: string[] = [];
   if (!proofRead(a, reads)) reasons.push('No income proof was read');
   // FULL LIST: the bill is asked only for a loan for bills or school; it counts only when it was asked.
   const billAsked = !fullList(reads) || visibleCards(a, reads).some((c) => c.id === 'bill');
   if (billAsked && !usable(readFor(a, reads, 'bill'))) reasons.push('No bill was read');
   if (!usable(readFor(a, reads, isFamily(a) ? 'proof' : 'gcash'))) reasons.push('No e-wallet history was read');
   for (const h of holds) if (h !== 'remit' && h !== 'no_read') reasons.push(HOLD_LABEL[h]);
   for (const f of flags) if (f !== 'Proof could not be read') reasons.push(`Flag: ${f}`);
   return { pass: reasons.length === 0, reasons: [...new Set(reasons)].slice(0, 12) };
};

/**
 * The one line under the first loan on the result screen. The SAME words for everyone: no amounts, nothing
 * that could differ between people (a borrower is never told that others get different numbers).
 */
const RESULT_WORDS = {
   en: 'Pay it back on time and it can grow, little by little.',
   fil: 'Bayaran ito on time at puwede itong lumaki, paunti-unti.'
};
export const RESULT_LINE: Record<GroupId, { en: string; fil: string }> = {
   g1: RESULT_WORDS,
   g2: RESULT_WORDS,
   g3: RESULT_WORDS,
   g4: RESULT_WORDS,
   g5: RESULT_WORDS
};
