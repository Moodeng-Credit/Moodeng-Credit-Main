// Income questions on the server, after the pre-screening is sent (gradePreScreening): work out the end
// again from the SAVED answers and the server's own AI reads (never the phone's result), save it, and write
// the answers through to the profile so the bio screen doesn't ask twice. The ladder (app_private.
// limit_ceiling) then reads the tier from users.monthly_income (what they said, already lowered to what the
// proof shows) together with the proven figure saved here (app_private.limit_intake_evidence): the lower
// of said and shown, at most tier 4, and tier 2 at most when nothing was read. Holds / "Not yet" are acted
// on in preScreeningAsk.autoDecideOrAsk; the start amount ($10 for tier 2 and a tier 1 pass) and the "tier
// 1 pass" tag are written by a database trigger at approval (migration 20261129200000).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { walletAsk, walletCheck, type WalletCheck, walletLines, walletNotable, type WalletRead } from './businessWallet.ts';
import type { IncomeProofRead } from './incomeDocs.ts';
import { BANDS, type IntakeAnswers, type IntakeRead, type IntakeReads, jobkindGuess, OPTIONS, PAY_CHECK_WHY, payCheckFlag, type PayrollCheck, readFor, TYPED_JOB_SELLER } from './intakeCards.ts';
import { accountName, payPhrase } from './intakePayroll.ts';
import type { CompanyPair, GroupId } from './intakeCards.ts';
import { companyPairsFor } from './intakeCompanyPairs.ts';
import { evaluateIntake, HOLD_LABEL, type HoldCode, type IntakeMismatch, type IntakeResult, TIER1_AI_BAR } from './intakeEvaluate.ts';
import { intakeMonthlyPhp } from './intakeRead.ts';
import { loadPayPrivate, withPayPrivate } from './payPrivate.ts';

/**
 * The team's names for the tiers, for the team card only. Never sent to the borrower, and not in the file
 * that also runs on the applicant's phone (intakeEvaluate.ts).
 */
export const TIER_NAME: Record<GroupId, string> = {
   g1: 'Tier 1 · NO LOAN',
   g2: 'Tier 2 · STARTER',
   g3: 'Tier 3 · CORE',
   g4: 'Tier 4 · GROWTH',
   // "(income)": Moodeng's Pandesal look is also called Prime; the same label as the admin pages (LadderRow tierLabel).
   g5: 'Tier 5 · PRIME (income)'
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const PER_USD_PHP = 57;

/**
 * Profile columns the answers fill (users.*, same values the bio screen saves). Anything without a clean
 * fit is left out: payday "15th and 30th" / weekly / daily (the bio has windows, not twice a month), the job
 * title (asked by the job question), gap reasons. Pure.
 */
export const intakeProfile = (all: IntakeAnswers, result: IntakeResult): Record<string, string | number | null | object> => {
   if (result.outcome === 'not_yet' || !result.tier) return {};
   const a = all;
   const out: Record<string, string | number | null | object> = { monthly_income: BANDS[result.tier].slug };
   // SIGN-UP PAYROLL PATH: the hours card is never shown, so full or part time is not known (left as it is); the payday
   // comes from the pay card, where "once a month before the 25th" is a fixed day, never "irregular" (left as it is).
   const payroll = Boolean(result.payroll);
   if (a.work === 'job') {
      if (!payroll) out.income_type = a.worktime?.type === 'full' ? 'full-time' : 'part-time';
   } else if (a.work === 'sell') out.income_type = 'freelance';
   else if (a.work === 'family') out.income_type = 'none';
   if (a.payday === 'end') Object.assign(out, { payday_type: 'end-of-month', payday_start: 25, payday_end: 30 });
   else if (a.payday === 'changes' && !payroll) Object.assign(out, { payday_type: 'irregular', payday_start: null, payday_end: null });
   if (a.side?.has === 'yes' && a.side.amount) {
      const from = a.side.from.map((f) => OPTIONS.sidefrom.find((o) => o.id === f)?.label.en ?? f).join(', ');
      out.other_income = `${from}, about ${peso(a.side.amount)} a month`.slice(0, 200);
   }
   if (a.rent && a.bills) {
      const costs =
         (a.rent.mode === 'none' ? 0 : (a.rent.amount ?? 0)) +
         (a.bills.none ? 0 : (a.bills.amount ?? 0)) +
         (a.debts?.has === 'yes' ? (a.debts.monthly ?? 0) : 0);
      const usd = costs / PER_USD_PHP;
      out.monthly_expenses = usd < 50 ? 'under_50' : usd < 150 ? '50_150' : usd < 300 ? '150_300' : '300_plus';
   }
   // SIGN-UP PAYROLL PATH (result.payroll only there): "How do you get paid?" and the kind of job, for the profile. The
   // database (intake_place, migration 20261220180000) writes each only on a payroll row and only when the person has none
   // yet. The profession is ONLY the kind ("Call center / BPO", "Virtual assistant"): users.profession reaches lenders
   // (public_user_profiles, the loan request's bio), the company never does. "Another job" writes nothing.
   if (result.payroll) {
      // A client abroad: never users.pay_route (the loan form asks its own pay card later, as today).
      if (a.payroute && a.payer !== 'abroad' && !result.payroll.abroadLines) {
         const { was: _was, ...route } = a.payroute;
         out.pay_route = route;
      }
      const kind = result.payroll.kind;
      if (kind === 'bpo' || kind === 'va') out.profession = JOB_KIND[kind];
   }
   return out;
};
/** PAYROLL PATH: the job card's kinds, as the profile and the team read them. */
export const JOB_KIND: Record<'bpo' | 'va' | 'other', string> = { bpo: 'Call center / BPO', va: 'Virtual assistant', other: 'Job' };

type IntakeRow = {
   id: string;
   intake_flow?: boolean | null;
   intake?: IntakeAnswers | null;
   intake_reads?: IntakeReads | null;
   /** SIGN-UP PAYROLL PATH (review R5): the pay check and the paper check, kept apart (payPrivate.ts). */
   intake_pay?: unknown;
   /** The pre-screening's own questions (the job question carries what they typed: prescreenV2.ts insertPlan). */
   questions?: unknown;
   /** When it was Sent (round Q3: the paydays since the history was read are checked against Manila's day of it). */
   sent_at?: string | null;
};
/** Round Q3: Manila's day a pre-screening was Sent (today while it is still open). Pure apart from the clock. */
export const sendDayOf = (sentAt: string | null | undefined, now = Date.now()): string => {
   const t = sentAt ? Date.parse(sentAt) : NaN;
   return new Date((Number.isFinite(t) ? t : now) + 8 * 3_600_000).toISOString().slice(0, 10);
};

/**
 * SIGN-UP PAYROLL PATH: the kind of job they typed at "What is your job?", from the row's own job question (written by
 * the server, prescreenV2.ts insertPlan): bpo / va / other, or null. The same guess the job card asks back. Pure.
 */
export const jobTypedOf = (questions: unknown): IntakeReads['job_typed'] => {
   const job = (Array.isArray(questions) ? questions : []).find(
      (q) => q && typeof q === 'object' && (q as { kind?: unknown }).kind === 'job'
   ) as { typed_job?: unknown; category?: unknown } | undefined;
   if (!job) return null;
   return jobkindGuess(typeof job.typed_job === 'string' ? job.typed_job : null, typeof job.category === 'string' ? job.category : null).v;
};

/** The grader's own read of the proof files, as a proof read, when the live read never arrived. Pure. */
export const readFromGrade = (a: IntakeAnswers, grade: IncomeProofRead | null | undefined): IntakeRead | null => {
   const path = a.proof?.files?.[0]?.path;
   if (!path || !grade) return null;
   return {
      path,
      status: grade.readable ? 'read' : 'unreadable',
      readable: grade.readable,
      doc_type: grade.doc_type,
      monthly_php: grade.readable ? intakeMonthlyPhp(grade, null) : null,
      period_days: null,
      currency: grade.currency,
      warnings: grade.warnings ?? []
   };
};

/** The reads the server trusts: its saved live reads, the grader's proof read filling a gap. Pure. */
export const serverReads = (
   a: IntakeAnswers,
   saved: IntakeReads | null | undefined,
   grade: IncomeProofRead | null | undefined,
   questions?: unknown,
   /** The team's "Same company" pairs (companyPairsFor: never the row's own). */
   pairs?: CompanyPair[],
   /** Round Q3: Manila's day it was Sent (sendDayOf); never taken from the saved reads. */
   sendDay?: string | null
): IntakeReads => {
   const reads: IntakeReads = { ...(saved ?? {}) };
   // SIGN-UP PAYROLL PATH: what they typed for the job, from the row's own questions only (never a saved value), and
   // the team's company pairs from the server only (never a saved value either).
   delete reads.job_typed;
   delete reads.company_pairs;
   delete reads.send_day;
   if (reads.rules?.payroll === true) {
      const typed = jobTypedOf(questions);
      if (typed) reads.job_typed = typed;
      if (pairs?.length) reads.company_pairs = pairs;
      if (sendDay) reads.send_day = sendDay;
   }
   const live = readFor(a, reads, 'proof');
   if (!live || live.status !== 'read' || !live.readable) {
      const fromGrade = readFromGrade(a, grade);
      if (fromGrade?.readable && fromGrade.monthly_php) reads.proof = fromGrade;
   }
   return reads;
};

/**
 * What the applicant's end screen shows (review 2026-11-30, S9: the end is worked out HERE, never on the
 * phone, so no band → tier map, no start amount by tier and no team wording ship in the borrower bundle).
 * Only the three outcomes, the first limit for "result" (the real start: $10 tier 2, $15 tiers 3 to 5) and the
 * "Not yet" reason. Pure.
 */
export type IntakeEndView = {
   outcome: 'result' | 'held' | 'not_yet';
   start: number | null;
   notYetReason: string | null;
};
export const intakeEndViewOf = (r: IntakeResult): IntakeEndView => ({
   outcome: r.outcome === 'result' && r.group && r.start ? 'result' : r.outcome === 'not_yet' ? 'not_yet' : 'held',
   start: r.outcome === 'result' && r.group && r.start ? r.start : null,
   notYetReason: r.outcome === 'not_yet' ? r.notYetReason : null
});
/**
 * check-loan-input kind prescreen_intake_end: the caller's OWN pre-screening with the income questions (token +
 * user), open or sent; from the saved answers and the server's own reads. Never throws.
 */
export async function intakeEndView(
   svc: SupabaseClient,
   userId: string,
   token: unknown
): Promise<({ ok: true } & IntakeEndView) | { ok: false; error: string }> {
   if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) return { ok: false, error: 'bad_request' };
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select('id, status, intake_flow, intake, draft_intake, intake_reads, intake_result, questions, sent_at')
         .eq('token', token)
         .eq('user_id', userId)
         .maybeSingle();
      const row = data as (IntakeRow & { draft_intake?: IntakeAnswers | null; status?: string | null; intake_result?: IntakeResult | null }) | null;
      if (error || !row?.intake_flow) return { ok: false, error: 'not_found' };
      // SIGN-UP PAYROLL PATH (review A1): once sent, the end shows the result saved when it was placed, never a fresh
      // evaluation (pairs or reads that came later never change what this person was told). Other rows: as before.
      if (row.intake_reads?.rules?.payroll === true && row.status && row.status !== 'open' && row.intake_result?.outcome) {
         return { ok: true, ...intakeEndViewOf(row.intake_result) };
      }
      const answers = row.intake ?? row.draft_intake ?? {};
      const pairs = row.intake_reads?.rules?.payroll === true ? await companyPairsFor(svc, row.id) : [];
      const pay = await loadPayPrivate(svc, row.id, row.intake_reads);
      return { ok: true, ...intakeEndViewOf(evaluateIntake(answers, serverReads(answers, withPayPrivate(row.intake_reads, pay), null, row.questions, pairs, sendDayOf(row.sent_at)))) };
   } catch (err) {
      console.error('intake end view failed', err instanceof Error ? err.message : err);
      return { ok: false, error: 'failed' };
   }
}

/** Works out, saves and writes through the income questions' end. Null for rows without them. Never throws. */
export async function placeIntake(
   svc: SupabaseClient,
   row: IntakeRow,
   gradeRead: IncomeProofRead | null | undefined,
   /** Only these profile fields are written (not given = all the answers fill). */
   only?: readonly string[]
): Promise<IntakeResult | null> {
   if (!row.intake_flow) return null;
   try {
      // Sent with nothing saved (should not happen): evaluates as unfinished, so a person decides.
      const answers = row.intake ?? {};
      // The team's "Same company" pairs, for a stamped row only (never the pair made from this row).
      const pairs = row.intake_reads?.rules?.payroll === true ? await companyPairsFor(svc, row.id) : [];
      // The private part as the caller loaded it, else its own query (stamped rows only).
      const pay = row.intake_pay !== undefined ? row.intake_pay : await loadPayPrivate(svc, row.id, row.intake_reads);
      const result = evaluateIntake(answers, serverReads(answers, withPayPrivate(row.intake_reads, pay), gradeRead, row.questions, pairs, sendDayOf(row.sent_at)));
      const all = intakeProfile(answers, result);
      const profile = only ? Object.fromEntries(Object.entries(all).filter(([k]) => only.includes(k))) : all;
      const { data, error } = await svc.rpc('intake_place', { p_id: row.id, p_result: result, p_profile: profile });
      if (error) console.error('intake placement failed', error.message);
      const skipped = (data as { skipped?: string[] } | null)?.skipped;
      if (skipped?.length) console.warn('intake placement skipped', skipped.join(', '));
      return result;
   } catch (err) {
      console.error('intake placement failed', err instanceof Error ? err.message : err);
      return null;
   }
}

const NOT_YET_LABEL: Record<string, string> = {
   student: 'student, no income of their own',
   nothing: 'nothing coming in right now',
   allowance: 'an allowance from parents',
   relatives_irregular: 'occasional help from relatives'
};
export const notYetLabel = (reason: string | null | undefined) => NOT_YET_LABEL[reason ?? ''] ?? 'no income yet';

const ANSWER_LABEL: Record<string, string> = {
   proof_right: '"The proof is right"',
   sales: '"That was sales, not what I keep"',
   cash: '"I get the rest in cash"',
   other_account: '"It is in another account"'
};
/** Spec 3.8, one line: what they said, what is proven, their answer on the card(s). Pure. */
export const mismatchLine = (m: IntakeMismatch) =>
   `💬 Said ${peso(m.saidPhp)}+ · proof ${m.shownPhp != null ? peso(m.shownPhp) : 'no figure'} · answer ${ANSWER_LABEL[m.answer ?? ''] ?? '—'}${
      m.again ? `, then ${ANSWER_LABEL[m.again]}` : ''
   }${m.keptPhp ? ` (keeps ${peso(m.keptPhp)})` : ''}`;

/** The proof ask goes out at most once: an earlier question that starts like this counts. */
export const PROOF_ASK_START = 'You told us ₱';
/**
 * Spec 3.8: the ONE Messenger request when what they said is well above what the proof shows — a specific
 * document, never an open question, never an accusation. Null when there is no such gap. Pure.
 */
export const proofAskQuestion = (r: IntakeResult | null): { team: string; en: string; local: string } | null => {
   const m = r?.mismatch;
   if (!m || m.shownPhp == null || m.answer === 'proof_right') return null;
   const claim = m.keptPhp ?? m.saidPhp;
   if (claim <= 1.5 * m.shownPhp) return null;
   const said = peso(claim);
   const shown = peso(m.shownPhp);
   return {
      team: `Said ${said}, proof shows ${shown}: asked for the other account or app.`,
      en: `You told us ${said} but your proof shows ${shown}. Please send screenshots of the other account or app where the rest arrives, for the whole last month (scroll down and send every screen, not just 1 or 2).`,
      local: `Sinabi mo na ${said}, pero ${shown} ang nasa proof mo. Paki-send ang screenshots ng ibang account o app kung saan pumapasok ang iba, para sa buong nakaraang buwan (i-scroll pababa at i-send lahat ng screen, hindi lang 1 o 2).`
   };
};

/**
 * Tier 1 (proven income under ₱10,000): the harsh check in one team line, with the AI pass bar (85, not the
 * usual one). It is only ever a recommendation: a person confirms every pass and decides every "not now".
 * Null for everyone else. `score` = the pre-screening AI score (null when not known yet). Pure.
 */
export const tier1Line = (r: IntakeResult | null, score: number | null | undefined, bar: number = TIER1_AI_BAR): string | null => {
   if (!r?.tier1) return null;
   const reasons = [...r.tier1.reasons];
   if (score != null && score < bar) reasons.unshift(`AI score ${score}/100 is under the tier 1 bar of ${bar}`);
   if (reasons.length) return `🧪 Tier 1 harsh check: NOT NOW — ${reasons.slice(0, 5).join('; ')}`.slice(0, 600);
   return score == null
      ? `🧪 Tier 1 harsh check: every proof read, no flags. Needs an AI score of ${bar}+ and a person to confirm (never automatic). If approved: treated as tier 2, tagged "tier 1 pass".`
      : `🧪 Tier 1 harsh check: PASS (every proof read, no flags, AI score ${score}/100, needs ${bar}). A person confirms. If approved: treated as tier 2, tagged "tier 1 pass".`;
};

/**
 * BUSINESS WALLET (2026-12-13, businessWallet.ts): the wallet's picture from their history (the 30-day statement,
 * else a history sent as proof, else the grader's own read), what they said against it, and the one question when
 * the money in is far above what they said. All null when the wallet is an ordinary one. Pure.
 */
export const intakeWallet = (
   a: IntakeAnswers | null | undefined,
   reads: IntakeReads | null | undefined,
   gradeRead?: Pick<IncomeProofRead, 'wallet'> | null
): { wallet: WalletRead | null; check: WalletCheck | null; ask: ReturnType<typeof walletAsk>; cleanPhp: number | null } => {
   const from = [reads?.gcash, reads?.proof].find((r) => walletNotable(r?.wallet));
   const wallet = from?.wallet ?? (walletNotable(gradeRead?.wallet) ? gradeRead.wallet : null);
   // What is left of the money in after cleaning, on any history (also an ordinary wallet's).
   const cleanPhp = from?.clean_php ?? reads?.gcash?.clean_php ?? reads?.proof?.clean_php ?? null;
   if (!wallet) return { wallet: null, check: null, ask: null, cleanPhp };
   const band = a?.band ? BANDS[a.band] : null;
   const check = walletCheck(
      wallet,
      {
         salesPhp: a?.work === 'sell' && a.sales ? a.sales : null,
         keepLoPhp: band && band.lo > 0 ? band.lo : null,
         keepHiPhp: band?.hi ?? null
      },
      cleanPhp
   );
   return { wallet, check, ask: walletAsk(wallet, check), cleanPhp };
};
/**
 * The team card's lines for it: the wallet's picture and what they said against it. Pure.
 */
export const intakeWalletLines = (w: ReturnType<typeof intakeWallet>): string[] => [
   ...walletLines(w.wallet),
   ...(w.check ? [w.check.line] : [])
];

/**
 * "Left over" for the team. With the sign-up full list (leftOverSum present) the line names the sum, so the team sees
 * what came off what: "net pay ₱18,000 − rent ₱4,000 − bills ₱2,500 − debts ₱1,000 = ₱10,500". Without it, as before.
 */
const leftOverLine = (r: IntakeResult): string => {
   const s = r.leftOverSum;
   if (!s) return `🧮 Left over after rent, bills, debts: ${peso(r.leftOverPhp as number)}`;
   // PAYROLL PATH: money sent to family and betting come off too (absent elsewhere: the line as before).
   const more = s.famPhp != null || s.betPhp != null ? ` − family ${peso(s.famPhp ?? 0)} − betting ${peso(s.betPhp ?? 0)}` : '';
   // Sellers and family money on the path: "money in" in place of "pay".
   const from = r.moneyIn ? 'money in' : s.net ? 'net pay' : 'income';
   return `🧮 Left over: ${from} ${peso(s.payPhp)} − rent ${peso(s.rentPhp)} − bills ${peso(s.billsPhp)} − debts ${peso(s.debtsPhp)}${more} = ${peso(r.leftOverPhp as number)}`;
};
const WHEN_SAID: Record<string, string> = { once: 'once a month', twice: 'twice a month', weekly: 'every week', changes: 'on days that change' };
/**
 * A name they typed, printed so the team's Telegram post does not turn it into a link (review P9): Telegram links a
 * bare "OnlineJobs.ph" or "Booking.com" in plain text; a zero-width space after each dot that a letter follows keeps
 * the name as it reads and breaks the link ("J.CO" too). Real links never get this far (hasLinkText refuses them). Pure.
 */
export const noAutoLink = (name: string): string =>
   // Review R12: "x.com", and @handle, /command, #tag and $tag, which Telegram also turns into live links.
   name.replace(/\.(?=\p{L})/gu, '.\u200b').replace(/([@/#$])(?=[\p{L}\p{N}_])/gu, '$1\u200b');

/**
 * PAYROLL PATH: the job and the pay check for the team, facts only: "👔 Call center / BPO at Northwind Contact Co. ·
 * said ₱9,000 twice a month (15, 31) into BPI · payslip net ₱18,000 a month · history: ₱9,000 on 2026-12-15 from
 * NORTHWIND ✅". Null off the path. Pure.
 */
export const payrollLine = (r: IntakeResult | null): string | null => {
   const p = r?.payroll;
   if (!p) return null;
   // A CLIENT ABROAD: its own two lines; always a person looks.
   // Typed names and printed senders go out with noAutoLink (Telegram links a bare "Brightline.io").
   if (p.abroadLines) return noAutoLink(`👔 ${p.abroadLines[0].replace(/^Job \+ pay: /, '')} · ${p.abroadLines[1]} ⏳`).slice(0, 500);
   const job = `👔 ${JOB_KIND[p.kind ?? 'other']}${p.company ? ` at ${noAutoLink(p.company)}` : ''}`;
   const route = p.route;
   const said = route
      ? ` · said ${peso(route.amount)} ${WHEN_SAID[route.when] ?? route.when}${route.days.length ? ` (${route.days.map((d) => (d === 31 ? 'last day' : String(d))).join(', ')})` : ''} into ${route.where === 'bank' ? (route.account ? noAutoLink(route.account) : 'a bank') : route.where === 'gcash' ? 'GCash' : route.where === 'maya' ? 'Maya' : 'cash'}`
      : '';
   const net = p.netPhp != null ? ` · payslip net ${peso(p.netPhp)} a month` : '';
   const c = p.check;
   const seen = c?.rows[0];
   const unnamed = c ? unnamedPayLine(c, p.why, p.employer) : null;
   const check = unnamed
      ? ` · history: ${unnamed}`
      : !c
      ? ' · history: not checked yet ⏳'
      : c.status === 'cash'
        ? ' · paid in cash: a person checks'
        : c.status === 'no_history' && c.not_yet
          ? ` · history: pay for ${shortDay(c.not_yet.payday)} not seen yet (history ends ${shortDay(c.not_yet.ends)}) ❌`
        : c.weekly_unchecked
          ? ' · history: weekly pay: could not check the last paydays ❌'
        : c.status === 'no_history'
          ? ' · history: not that account, or too short'
          : `${seen ? ` · history: ${peso(seen.amount)} on ${shortDay(seen.date)}${seen.sender ? ` from ${noAutoLink(seen.sender)}` : ''}` : ' · history: no pay like that seen'}${
               c.from_self ? ' (under their own name: not their pay)' : ''
            }${c.status === 'matched' && c.missed?.length ? ` · nothing seen on ${c.missed.map(shortDay).join(', ')}` : ''}${c.status === 'not_found' && c.payday ? ` on ${shortDay(c.payday)}${c.last_seen ? ` (last seen ${shortDay(c.last_seen.date)}, ${peso(c.last_seen.amount)})` : ''}` : ''}${c.day_ok === false ? ' (another day)' : ''}${c.amount_ok === false ? ' (another amount)' : ''}${c.sender_ok === false ? ' (another sender)' : ''}${c.status === 'matched' && c.sender_ok !== true && !c.from_self && !c.person_line ? ' (no sender printed)' : ''}${c.status === 'matched' && c.person_line ? ` (from a person’s account: ${c.person_line.shown})` : ''}${c.status === 'matched' && c.ends_before ? ` · the history stops before ${shortDay(c.ends_before)}` : ''}${c.status === 'matched' && c.not_yet ? ` · pay for ${shortDay(c.not_yet.payday)} not seen yet (history ends ${shortDay(c.not_yet.ends)})` : ''} ${p.why === 'matched' ? '✅' : '❌'}`;
   return `${job}${said}${net}${check}`.slice(0, 500);
};

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-15" → "Dec 15". */
const shortDay = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${MONTH[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : (d ?? '?'));
const periodText = (p: { start: string | null; end: string | null } | null | undefined) =>
   p?.start && p.end && p.start.slice(0, 7) === p.end.slice(0, 7) ? `${shortDay(p.start)}–${Number(p.end.slice(8, 10))}` : p ? `${shortDay(p.start)}–${shortDay(p.end)}` : 'its period';
/**
 * UNNAMED PAY for the team (payslipPay.ts), which kind it was: "Found by payslip: ₱9,000 on Dec 15, no sender printed =
 * payslip net ₱9,000 for Dec 1–15. AI: reads like wages landing." / "Not counted: …; payslip net is ₱11,240." / "AI not
 * sure: …". Null when the line had a sender (or the read is from before). Pure.
 */
/** The pay check's reasons that are about pay with no sender printed (the only ones unnamedPayLine words). */
const UNNAMED_WHY = new Set(['by_payslip', 'ai_no', 'ai_wait', 'no_sender', 'unnamed_off', 'unnamed_newer', 'slip_unchecked', 'slip_flagged']);
export const unnamedPayLine = (c: PayrollCheck, why: string | null, employer: string | null): string | null => {
   const u = c.unnamed;
   // Review R13: a payday missed, a history that stops early, a person's line: their own line names the day (never
   // "Not counted" for the unnamed part, which was never checked).
   if (!u || c.status !== 'matched' || c.sender_ok === true || !UNNAMED_WHY.has(why ?? '')) return null;
   const line = `${peso(u.amount)} on ${shortDay(u.date)}, no sender printed`;
   // Review P4: never "null" in a team line.
   const net = u.net != null ? peso(u.net) : 'not read';
   const ai = u.ai?.why ? ` AI: ${u.ai.why}` : '';
   if (why === 'slip_unchecked') return `${line} = payslip net ${net}; the payslip is not checked for edits yet ⏳`;
   if (why === 'slip_flagged') return `Not counted: ${line}; the payslip failed a paper check. ❌`;
   if (why === 'by_payslip') return `Found by payslip: ${line} = payslip net ${net} for ${periodText(u.period)}.${ai} ✅`;
   if (why === 'ai_no') return `Not counted: ${line}.${ai || ' AI: does not read like wages.'} ❌`;
   if (why === 'ai_wait') return `AI not sure: ${line} = payslip net ${net}.${u.ai?.verdict === 'wait' ? ' AI not checked yet.' : u.ai?.verdict === 'failed' ? ' The AI could not be reached.' : ai} ⏳`;
   if (why === 'no_sender') return `${line}: waits for a person (AI check off) ❌`;
   const off: Record<string, string> = {
      no_payslip: 'no payslip with a take-home pay and a period read',
      company_off: `the payslip's employer is ${employer ? noAutoLink(employer) : 'another company'}, not the company they typed`,
      amount_off: `payslip net is ${net}`,
      day_off: `the payslip's pay${u.pay_date ? ` date is ${shortDay(u.pay_date)}` : ` period ends ${shortDay(u.period?.end)}`}`,
      other_period: `the payslip is for ${periodText(u.period)}, which the history does not show`,
      newer_off: 'pay on a newer payday is not like the line the payslip matched (another sender, other words or another amount)'
   };
   return `Not counted: ${line}; ${off[u.state] ?? 'not the payslip’s pay'}. ❌`;
};

/**
 * PAYROLL PATH, the Telegram pre-screen card: at most two facts, the job and the pay answer, then what the history showed
 * ("₱9,000 on 2026-12-15 from NORTHWIND CONTACT CO", the sender's name as printed), or why it was not checked. Sellers
 * and family money: the one moneyInLine. Empty for anyone else (an unstamped row's card is unchanged). Pure.
 */
export const payrollCardFacts = (r: IntakeResult | null): Array<{ label: string; value: string }> => {
   const p = r?.payroll;
   if (p?.abroadLines)
      return [
         { label: 'Job + pay', value: noAutoLink(p.abroadLines[0].replace(/^Job \+ pay: /, '')).slice(0, 220) },
         { label: 'Pay in history', value: `${noAutoLink(p.abroadLines[1].replace(/^Pay in history: /, '')).slice(0, 215)} ⏳` }
      ];
   if (p) {
      const route = p.route;
      const job = `${JOB_KIND[p.kind ?? 'other']}${p.company ? ` at ${noAutoLink(p.company)}` : ''}`;
      const pay = route ? ` · ${payPhrase(route)} into ${noAutoLink(accountName(route) ?? 'cash')}` : '';
      const rows = p.check && (p.why === 'unchecked' || p.why === 'since_read' || p.why === 'matched' || p.why === 'no_sender' || p.why === 'missed' || p.why === 'from_person' || p.why === 'ends_early' || p.why === 'not_yet') ? p.check.rows.slice(0, 2) : [];
      const seen = rows.map((x) => `${peso(x.amount)} on ${shortDay(x.date)}${x.sender ? ` from ${noAutoLink(x.sender)}` : ''}`).join('; ');
      const unnamed = p.check ? unnamedPayLine(p.check, p.why, p.employer) : null;
      const history = unnamed
         ? unnamed
         : p.why === 'matched'
           ? `Found: ${seen || 'the pay'} ✅`
           : p.why === 'missed' && p.check?.missed?.length
             ? `Found: ${seen || 'the pay'} · nothing seen on ${p.check.missed.map(shortDay).join(', ')} ❌`
             : (p.why === 'from_person' || p.why === 'ends_early') && seen
               ? `${seen}: ${PAY_CHECK_WHY[p.why].charAt(0).toLowerCase()}${PAY_CHECK_WHY[p.why].slice(1)}${p.why === 'ends_early' && p.check?.ends_before ? ` (${shortDay(p.check.ends_before)})` : ''} ❌`
             : p.why === 'not_yet' && p.check?.not_yet
               ? `${seen ? `${seen} · ` : ''}Pay for ${shortDay(p.check.not_yet.payday)} not seen yet (history ends ${shortDay(p.check.not_yet.ends)}) ❌`
             : p.why === 'unchecked'
               ? `${seen ? `${seen} · ` : ''}Paydays not checked: ${p.check?.unchecked ?? 'the check does not say which payday it rests on'} ❌`
             : p.why === 'since_read' && p.since
               ? `${seen ? `${seen} · ` : ''}History is from ${shortDay(p.check?.read_day)}, payday ${shortDay(p.since)} since then ❌`
             : p.why === 'not_found' && p.check?.payday
               ? `No pay on ${shortDay(p.check.payday)}${p.check.last_seen ? ` (last seen ${shortDay(p.check.last_seen.date)}, ${peso(p.check.last_seen.amount)})` : ''} ❌`
           : p.why === 'no_sender' && seen
             ? `${seen}: ${PAY_CHECK_WHY.no_sender.toLowerCase()} ❌`
             : p.why
               ? `${PAY_CHECK_WHY[p.why]} ❌`
               : 'Not checked yet ⏳';
      return [
         { label: 'Job + pay', value: `${job}${pay}`.slice(0, 220) },
         { label: 'Pay in history', value: history.slice(0, 220) }
      ];
   }
   const m = moneyInLine(r ?? null);
   return m ? [{ label: 'Money in', value: m.replace(/^\S+\s/u, '').slice(0, 220) }] : [];
};
/**
 * PAYROLL PATH: the evaluate flags this path adds (the card's checks list shows them; the rest stay where they were).
 * The pay check's own state is already the "Pay in history" line: its flag is left off the card (it stays in the data).
 */
export const payrollCardChecks = (r: IntakeResult | null): string[] => {
   if (!r || !(r.payroll || r.moneyIn || r.flags.includes(TYPED_JOB_SELLER))) return [];
   // A client abroad: the flag stays on the card (its "Pay in history" line only lists what came in).
   const same = r.payroll?.why && r.payroll.why !== 'abroad' ? payCheckFlag(r.payroll.why) : null;
   return r.flags.filter((f) => /^(Pay check: |Company said: |No money from )/.test(f) && f !== same);
};

const LANDS_NAME: Record<string, string> = { gcash: 'GCash', maya: 'Maya', bank: 'a bank', cash: 'cash' };
/**
 * SELLERS AND FAMILY MONEY on the path, for the team, facts only: "🛒 Sells · money in: GCash" or "👪 Family money from
 * Rosa · money in: GCash · history: ₱5,000 on 2026-11-10 from ROSA MAGBANUA ✅". Null for anyone else. Pure.
 */
export const moneyInLine = (r: IntakeResult | null): string | null => {
   const m = r?.moneyIn;
   if (!m) return null;
   const who = m.group === 'sell' ? '🛒 Sells' : `👪 Family money${m.name ? ` from ${noAutoLink(m.name)}` : ''}`;
   const into = ` · money in: ${m.lands ? LANDS_NAME[m.lands] : 'not said'}`;
   if (m.group === 'sell' || m.lands === 'cash') return `${who}${into}${m.lands === 'cash' ? ' (a person checks)' : ''}`;
   const c = m.check;
   const seen = c?.rows[0];
   const check = !c
      ? ' · history: not checked yet ⏳'
      : c.status === 'matched' && seen
        ? ` · history: ${peso(seen.amount)} on ${shortDay(seen.date)}${seen.sender ? ` from ${noAutoLink(seen.sender)}` : ''} ✅`
        : c.status === 'not_found'
          ? ` · history: no money from ${m.name ? noAutoLink(m.name) : 'them'} seen ❌`
          : ' · history: no money in to check';
   return `${who}${into}${check}`.slice(0, 500);
};

/** The team card's compact block (tier, left over, holds / flags, the first call lines). Pure. */
export const intakeCardLines = (r: IntakeResult | null, cleanPhp: number | null = null): string[] => {
   if (!r) return [];
   if (r.outcome === 'not_yet') return [`💰 Income questions: NOT YET — ${notYetLabel(r.notYetReason)}`];
   const said = r.said ? BANDS[r.said].short : '—';
   // cleanPhp (intakeWallet): the proof figure is all the money in; what is left after cleaning is said beside it.
   const cleaned = r.shownPhp != null && cleanPhp != null && cleanPhp < r.shownPhp;
   const shown =
      r.shownPhp != null ? `${peso(r.shownPhp)}${cleaned ? ` came in (${peso(cleanPhp as number)} after cleaning)` : ''}` : 'not read';
   const tier = r.tier ? BANDS[r.tier].short : '—';
   const lines = [
      `💰 Income questions: said ${said} · proof ${shown} · counts as ${tier} → ${r.group ? TIER_NAME[r.group] : '—'}${r.start ? ` (first loan $${r.start})` : ''}`,
      ...(r.tier1 ? [tier1Line(r, null) as string] : []),
      ...(r.mismatch ? [mismatchLine(r.mismatch)] : []),
      ...(r.payroll ? [payrollLine(r) as string] : []),
      ...(r.moneyIn ? [moneyInLine(r) as string] : []),
      ...(r.leftOverPhp != null ? [leftOverLine(r)] : []),
      r.holds.length
         ? `⏸ A person decides: ${r.holds.map((h) => HOLD_LABEL[h as HoldCode] ?? h).join('; ')}`
         : '✅ No holds from the income questions',
      ...(r.flags.length ? [`🚩 ${r.flags.slice(0, 4).join(' · ')}`.slice(0, 400)] : []),
      ...(r.callLines.length ? [`📞 For the call: ${r.callLines.slice(0, 3).join(' / ')}`.slice(0, 500)] : [])
   ];
   return lines;
};

/**
 * The saved end, for the auto-decide step. flow false = no income questions on this pre-screening (or a
 * database without the columns): everything goes on exactly as before. flow true with no saved result
 * (placement failed) fails closed: no automatic ✅.
 */
export async function loadIntakeGate(svc: SupabaseClient, id: string): Promise<{ flow: boolean; result: IntakeResult | null }> {
   const { data, error } = await svc.from('pre_screenings').select('intake_flow, intake_result').eq('id', id).maybeSingle();
   if (error) return { flow: false, result: null };
   const row = data as { intake_flow?: boolean; intake_result?: IntakeResult | null } | null;
   return { flow: row?.intake_flow === true, result: row?.intake_result ?? null };
}
/** Whether the income questions stop an automatic ✅ (held, not yet, or no result saved). Pure. */
export const intakeBlocksAutoGood = (gate: { flow: boolean; result: IntakeResult | null }) =>
   gate.flow && gate.result?.outcome !== 'result';
