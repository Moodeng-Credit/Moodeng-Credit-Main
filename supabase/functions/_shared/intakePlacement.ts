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
import { BANDS, type IntakeAnswers, type IntakeRead, type IntakeReads, OPTIONS, payHistoryRead, readFor, withPayExplained } from './intakeCards.ts';
import type { GroupId } from './intakeCards.ts';
import { evaluateIntake, HOLD_LABEL, type HoldCode, type IntakeMismatch, type IntakeResult, TIER1_AI_BAR } from './intakeEvaluate.ts';
import { intakeMonthlyPhp } from './intakeRead.ts';
import { type GapAsked, payAnswerOn, payAnswerWait, withPayWait } from './payAnswer.ts';
import { payOnDays } from './paydayPay.ts';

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
export const intakeProfile = (all: IntakeAnswers, result: IntakeResult): Record<string, string | number | null> => {
   if (result.outcome === 'not_yet' || !result.tier) return {};
   const a = all;
   const out: Record<string, string | number | null> = { monthly_income: BANDS[result.tier].slug };
   if (a.work === 'job') out.income_type = a.worktime?.type === 'full' ? 'full-time' : 'part-time';
   else if (a.work === 'sell') out.income_type = 'freelance';
   else if (a.work === 'family') out.income_type = 'none';
   if (a.payday === 'end') Object.assign(out, { payday_type: 'end-of-month', payday_start: 25, payday_end: 30 });
   else if (a.payday === 'changes') Object.assign(out, { payday_type: 'irregular', payday_start: null, payday_end: null });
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
   return out;
};

type IntakeRow = {
   id: string;
   intake_flow?: boolean | null;
   intake?: IntakeAnswers | null;
   intake_reads?: IntakeReads | null;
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
   grade: IncomeProofRead | null | undefined
): IntakeReads => {
   const reads: IntakeReads = { ...(saved ?? {}) };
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
         .select('id, intake_flow, intake, draft_intake, intake_reads')
         .eq('token', token)
         .eq('user_id', userId)
         .maybeSingle();
      const row = data as (IntakeRow & { draft_intake?: IntakeAnswers | null }) | null;
      if (error || !row?.intake_flow) return { ok: false, error: 'not_found' };
      const answers = row.intake ?? row.draft_intake ?? {};
      return { ok: true, ...intakeEndViewOf(evaluateIntake(answers, serverReads(answers, row.intake_reads, null))) };
   } catch (err) {
      console.error('intake end view failed', err instanceof Error ? err.message : err);
      return { ok: false, error: 'failed' };
   }
}

/**
 * THEY EXPLAINED THEIR PAYDAYS (2026-12-24): the pay a month on the paydays they told us in the income interview, found
 * again in their own papers now (never the figure kept with the interview). Null = they told us none, or it is not there.
 */
const payTheyExplained = async (
   svc: SupabaseClient,
   id: string,
   answers: IntakeAnswers,
   reads: IntakeReads
): Promise<{ php: number; days: number[] } | null> => {
   const h = payHistoryRead(answers, reads);
   if (!h) return null;
   const { data } = await svc.from('intake_interviews').select('days:state->story->payDays').eq('pre_screening_id', id).maybeSingle();
   const days = (data as { days?: unknown } | null)?.days;
   if (!Array.isArray(days)) return null;
   const on = days.filter((d): d is number => Number.isInteger(d));
   const found = payOnDays(h.read, on);
   return found ? { php: found.php, days: on } : null;
};

/** Did the interview put the two numbers to them, and what did they say? Null = no interview. */
const gapAsked = async (svc: SupabaseClient, id: string): Promise<GapAsked | null> => {
   const { data } = await svc.from('intake_interviews').select('gap:state->contras->said_vs_shown').eq('pre_screening_id', id).maybeSingle();
   if (!data) return null;
   const gap = (data as { gap?: { answer?: unknown } | null }).gap;
   return { asked: Boolean(gap), answer: typeof gap?.answer === 'string' ? gap.answer : null };
};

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
      const reads = serverReads(answers, row.intake_reads, gradeRead);
      const explained = withPayExplained(answers, reads, await payTheyExplained(svc, row.id, answers, reads));
      const placed = evaluateIntake(answers, explained);
      // Her answer about a history that shows far less than she said (payAnswer.ts; switch off = `placed`, untouched).
      const wait = (await payAnswerOn(svc)) ? payAnswerWait(answers, explained, placed, await gapAsked(svc, row.id)) : null;
      const result = withPayWait(placed, wait);
      const all: Record<string, string | number | null> = intakeProfile(answers, placed);
      // No tier from the low figure: the income on the profile, which the ladder reads, is not written from it.
      if (!result.tier) delete all.monthly_income;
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
   other_account: '"It is in another account"',
   not_right: '"That is not right, let me explain"'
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
 * document, never an open question, never an accusation. Null when there is no such gap, and when they say we read it
 * wrong (the interview hears their explanation; "send your other account" would be the wrong thing to ask). Pure.
 */
export const proofAskQuestion = (r: IntakeResult | null): { team: string; en: string; local: string } | null => {
   const m = r?.mismatch;
   // Her answer already put the paper on her list, or a person looks: never a second ask for it on Messenger.
   if (r?.pay_wait) return null;
   if (!m || m.shownPhp == null || m.answer === 'proof_right' || m.answer === 'not_right') return null;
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
   return `🧮 Left over: ${s.net ? 'net pay' : 'income'} ${peso(s.payPhp)} − rent ${peso(s.rentPhp)} − bills ${peso(s.billsPhp)} − debts ${peso(s.debtsPhp)} = ${peso(r.leftOverPhp as number)}`;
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
