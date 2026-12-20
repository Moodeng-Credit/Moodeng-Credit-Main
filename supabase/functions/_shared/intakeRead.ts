// Income questions: the AI read of ONE upload while they are still answering (check-loan-input kind
// prescreen_intake_read). The phone waits up to 20 seconds; the read is saved on the row either way
// (public.intake_save_read), so the server's result at grading has it even when the phone gave up.
// Uses the same reader as pre-screening and /documents (incomeDocs.readIncomeDoc: DeepSeek Flash, thinking
// off, prompt wrapped with today's date). Betting, senders and "regular" are worked out in code from the
// rows it read; a bill gets one extra note in the prompt (incomeDocs BILL_NOTE).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { APPS_MODEL, readAppsWithGemini, readVideoWithGemini } from './appsGemini.ts';
import { APPS_IMAGE_TYPES, APPS_MAX_SHOTS, APPS_MAX_VIDEO_BYTES, APPS_VIDEO_TYPES, type AppsCard, appsEvidenceValue, appsIntakeRead, appsPendingValue, type AppsRead, isAppsCard, normalizeApps, reclassifyApps } from './appsRead.ts';
import { BIZ_IMAGE_TYPES, BIZ_MAX_FILES, BIZ_MAX_VIDEO_BYTES, BIZ_VIDEO_SYSTEM, BIZ_VIDEO_TYPES, bizEvidenceValue, bizIntakeRead, type BizRead, bizSystem, type BizVideoAi, bizVideoOk, bizWarnings, normalizeBiz, normalizeBizVideo } from './bizRead.ts';
import { DOCUMENT_SCANS_KEY, keepDocumentScan, loadHolderName, scansOnValue } from './documentScans.ts';
import { evidenceSignupOn, GSCORE_IMAGE_TYPES, GSCORE_MAX_FILES, GSCORE_SYSTEM, gscoreEvidenceValue, gscoreIntakeRead, normalizeGscore } from './gscoreRead.ts';
import { INCOME_DEFINITIONS_KEY, incomeDefinitionsFromRows } from './incomeDefinitions.ts';
import { type AskCard, asksOf, withAsks, withoutAsks } from './intakeFollowups.ts';
import { fileMarkers, imageInfo, isAiSize } from './fileForensics.ts';
import { walletNotable } from './businessWallet.ts';
import { type ChatPart, computeMetrics, deepseekJson, type Extracted, type IncomeProofRead, type Metrics, PAYSLIP_LIST_NOTE, READER_MODEL, readIncomeDoc, slipsOf } from './incomeDocs.ts';
import { BIZ_SLOT, bizPhotoFor, type BizSlotCard, isBizPhotoCard } from './intakeBusiness.ts';
import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import { filesKey, type IntakeAnswers, type IntakeRead, type IntakeReads, type PayAiVerdict, payrollPath, type PayslipFacts, type PayView, payViewOf } from './intakeCards.ts';
import { abroadRouteOf, intakeAbroadCheck } from './intakeAbroadCheck.ts';
import { companyPairsFor } from './intakeCompanyPairs.ts';
import { askPayAi, finishLatePayAi, payAiOn, refreshUnnamed, regradeLate, slipCheckOf, withAsked, withPayslipPay } from './payslipPay.ts';
import { loadPayPrivate, payPrivateOf, publicRead, savePayPart, type PayPrivate, withPayPrivate } from './payPrivate.ts';
import { checkDocOf, familySenderOf, payrollRouteOf, signupPayCheck } from './intakePayrollCheck.ts';
import { payMonth } from './payslipMonth.ts';
import { paydayPayAll } from './paydayPay.ts';
import { photoGaps, unseenDays } from './photoGaps.ts';
import { hireDateOf, scanFacts } from './scanFacts.ts';
import { bankInOf, cutoffLabel, day, longestGapOf, manilaToday, otherCutoff } from './proofGaps.ts';
import { ageMonths, DEFAULT_LISTS, HISTORY_CHUNK_FILES, HISTORY_MAX_FILES, historyFacts, type Lists, mergeTransactions, toList } from './intakeHistory.ts'; // INTERVIEW hook
import { GAMBLING_SEED, LENDER_SEED } from './intakeInterviewSignals.ts'; // INTERVIEW hook

const BUCKET = 'pre-screenings';
// extra = the other account sent on the "help us understand" card (spec 3.8), read like proof.
// gscore = EVIDENCE (switch evidence_signup): the GScore screenshot, read by its own small reader (readGscoreUpload).
// biz0..biz3, bizp, bizc = EVIDENCE business branch (switch evidence_business): one business photo each (readBusinessUpload).
// apps, appsshots = EVIDENCE apps recording (switch evidence_apps_recording): the screen recording of the apps on their
// phone, or screenshots of every page of apps (readAppsUpload).
const CARDS = new Set(['proof', 'bill', 'gcash', 'extra', 'gscore', 'biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc', 'apps', 'appsshots']);

// Betting and gaming payees seen in GCash / Maya histories in the Philippines. Rows going OUT only.
const BETTING =
   /\b(e-?sabong|sabong|bingo ?plus|bingoplus|arena ?plus|arenaplus|okbet|ok bet|bet88|betso88|bet ?ph|playtime|game ?zone|gamezone|perya|pcso|lotto|e-?lotto|jili|casino|okada|solaire|lucky ?cola|luckycola|sportsbook|1xbet|bet365|phwin|peso88|milyon88|fb777|jackpot|tongits ?go|pusoy|color game)\b/i;

/** Money that went to betting or gaming in the rows read, per month. Pure. */
export const bettingOf = (doc: Pick<Extracted, 'transactions'>, months: number): { total_php: number; count: number } | null => {
   const rows = doc.transactions.filter((t) => t.amount < 0 && BETTING.test(`${t.description} ${t.source_text}`));
   if (!rows.length) return null;
   const total = rows.reduce((s, t) => s - t.amount, 0);
   return { total_php: Math.round(total / Math.max(1, months)), count: rows.length };
};

const senderLabel = (description: string) =>
   description
      .replace(/^(received|receive money|transfer|fund transfer|instapay|pesonet|cash in|remittance)\s*(from|-|:)?\s*/i, '')
      .replace(/\b(ref(erence)?\.?\s*(no\.?)?\s*[\w-]+)$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40) || 'unknown';

/** Who sends money in, and in how many different months. "regular" = one sender in 2+ months. Pure. */
export const sendersOf = (doc: Pick<Extracted, 'transactions'>) => {
   const by = new Map<string, Set<string>>();
   for (const t of doc.transactions) {
      if (t.amount <= 0 || t.amount < 100) continue;
      const month = /^\d{4}-\d{2}/.test(t.date) ? t.date.slice(0, 7) : null;
      if (!month) continue;
      const label = senderLabel(t.description).toLowerCase();
      const set = by.get(label) ?? new Set<string>();
      set.add(month);
      by.set(label, set);
   }
   const senders = [...by.entries()]
      .map(([label, m]) => ({ label, months: m.size }))
      .sort((a, b) => b.months - a.months)
      .slice(0, 5);
   const covered = new Set(doc.transactions.map((t) => t.date.slice(0, 7))).size;
   return { senders, regular: senders.length ? senders[0].months >= Math.min(2, Math.max(covered, 1)) && covered >= 2 : null };
};

const days = (start: string | null, end: string | null) => {
   if (!start || !end) return null;
   const span = (Date.parse(end) - Date.parse(start)) / 86_400_000;
   return Number.isFinite(span) && span >= 0 ? Math.round(span) + 1 : null;
};
const fieldNum = (doc: Extracted, key: string) => {
   const f = doc.fields.find((x) => x.key === key);
   const n = f ? Number(String(f.value).replace(/[₱,\s]/g, '')) : NaN;
   return Number.isFinite(n) ? n : null;
};
const fieldDate = (doc: Extracted, key: string) => {
   const v = doc.fields.find((x) => x.key === key)?.value ?? '';
   return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};

/**
 * The monthly peso figure for the income questions. A payslip is its counted pay (gross, less heavy deductions),
 * as it shows: one half-month payslip is half a month, never doubled (George 2026-12-03: "the issue is it's only
 * half"); the card asks for the other half and adds both up (payslipCard). Anything else: the same rule as the
 * income ceiling (docMonthlyPhp). Non-peso documents give no figure. Pure.
 */
export const intakeMonthlyPhp = (read: IncomeProofRead, regular: Array<{ amount: number }> | null, pay?: { monthly?: number | null } | null): number | null => {
   if ((read.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const counted = read.doc_type === 'payslip' ? countedPay(read.gross_pay, read.net_pay) : null;
   if (counted != null) return Math.round(counted);
   return docMonthlyPhp({
      currency: read.currency,
      doc_type: read.doc_type,
      net_pay: read.net_pay,
      gross_pay: read.gross_pay,
      months_covered: read.months_covered,
      regular_deposits: regular,
      pay,
      monthly_in: read.monthly_in
   });
};

/**
 * SIGN-UP FULL LIST (2026-12-15): a payslip's take-home (net) pay, on the same footing as intakeMonthlyPhp (one
 * half-month payslip is half a month, never doubled). Only "left over after rent, bills, debts" reads it; the tier
 * stays on monthly_php. Null when it is not a peso payslip or no net pay is printed. Pure.
 */
export const intakeNetMonthlyPhp = (read: Pick<IncomeProofRead, 'currency' | 'doc_type' | 'net_pay'>): number | null =>
   (read.currency ?? 'PHP').toUpperCase() === 'PHP' && read.doc_type === 'payslip' && Number(read.net_pay ?? 0) > 0 ? Math.round(Number(read.net_pay)) : null;

/**
 * TURNOVER IS NOT INCOME at sign-up (2026-12-13): the share of the money in that still counts. Out: their own
 * accounts, loans, reversals, and money going back and forth with the same wallet numbers (incomeDocs.notIncomeRows).
 * "In and out again within a day" stays IN here: pay received on GCash and cashed out the same day is common.
 * 1 = nothing taken out. The cleaned figure (clean_php) is for the team card and the question only: the tier and
 * the holds still stand on monthly_php, as before (one case is not enough to lower anyone on). Pure.
 */
export const incomeShare = (metrics: Pick<Metrics, 'total_in' | 'not_income'>): number => {
   if (!(metrics.total_in > 0)) return 1;
   const out = (metrics.not_income ?? []).filter((x) => x.kind !== 'in_and_out').reduce((s, x) => s + x.total, 0);
   return Math.round(Math.min(1, Math.max(0, 1 - out / metrics.total_in)) * 1000) / 1000;
};

/** One read, in the shape the cards use. Pure. */
export const toIntakeRead = (
   card: 'proof' | 'bill' | 'gcash' | 'extra',
   path: string,
   read: IncomeProofRead,
   doc: Extracted | null,
   // INTERVIEW hook: the team's lists and today's date, for the history facts worked out in code.
   ctx: { lists?: Lists; today?: string } = {}
): IntakeRead => {
   const today = ctx.today ?? new Date().toISOString().slice(0, 10);
   const base: IntakeRead = {
      path,
      status: read.readable ? 'read' : 'unreadable',
      readable: read.readable,
      doc_type: read.doc_type,
      monthly_php: null,
      period_days: days(read.period_start, read.period_end),
      currency: read.currency,
      warnings: read.warnings.slice(0, 6),
      // INTERVIEW hook: whose name is on it, and how old it is.
      holder_name: read.holder_name ? read.holder_name.slice(0, 80) : null,
      age_months: ageMonths(read.period_end, today),
      // WHAT'S MISSING (proofGaps.ts): the document's own dates (a payslip's cut-off).
      period_start: read.period_start,
      period_end: read.period_end
   };
   if (!read.readable || !doc) return base;
   if (card === 'bill') {
      return {
         ...base,
         amount_due: fieldNum(doc, 'amount_due'),
         due_date: fieldDate(doc, 'due_date'),
         months_late: fieldNum(doc, 'months_late')
      };
   }
   const metrics = computeMetrics(doc);
   const history = read.doc_type !== 'payslip';
   const { senders, regular } = sendersOf(doc);
   const monthly = intakeMonthlyPhp(read, metrics.regular_deposits, metrics.pay);
   // Only when the figure IS the money in (no pay line): what is left of it after cleaning.
   const share = history && !(metrics.pay && (metrics.pay.monthly ?? 0) > 0) ? incomeShare(metrics) : 1;
   const net = intakeNetMonthlyPhp(read);
   const facts = history && doc.transactions.length ? historyFacts(doc, ctx.lists ?? DEFAULT_LISTS, card === 'gcash' ? null : monthly, today) : null;
   // Days between two photos that no photo shows are not days of history (photoGaps.ts).
   const from = [base.period_start, facts?.from].filter((d): d is string => Boolean(d)).sort()[0];
   const to = [base.period_end, facts?.to].filter((d): d is string => Boolean(d)).sort().pop();
   const unseen = history && from && to ? unseenDays(doc.unseen, from, to) : 0;
   return {
      ...base,
      ...(unseen > 0 ? { shown_days: Math.max(0, (days(from as string, to as string) ?? 0) - unseen) } : {}),
      monthly_php: monthly,
      // SIGN-UP FULL LIST: the payslip's take-home pay, for "left over" only.
      ...(net != null ? { net_monthly_php: net } : {}),
      ...(share < 1 && monthly != null && monthly > 0 ? { clean_php: Math.round(monthly * share) } : {}),
      ...(history && walletNotable(metrics.wallet) ? { wallet: { ...metrics.wallet, interview: true } } : {}),
      // INTERVIEW hook: largest transfers in, dates covered, betting and lender repayments, all worked out in code.
      ...(facts ? { history: facts } : {}),
      // WHAT'S MISSING (proofGaps.ts): which bank accounts the money came from, and the longest silent stretch.
      ...(history && doc.transactions.length
         ? {
              bank_in: bankInOf(doc.transactions.map((x) => ({ amount: x.amount, description: `${x.description ?? ''} ${x.source_text ?? ''}` }))).slice(0, 3),
              history_hole: longestGapOf(doc.transactions.map((x) => String(x.date ?? '').slice(0, 10)))
           }
         : {}),
      ...(history
         ? { monthly_in: read.monthly_in, betting: bettingOf(doc, Math.max(1, Math.round(metrics.months_covered || 1))), senders, regular }
         : {}),
      // PAYDAY PAY (2026-12-04, paydayPay.ts): the deposits on the 15th/30th or the month's end, for whichever payday
      // they answered; pay_source says whether monthly_php is a pay line found in the rows or just the money in.
      ...(history && doc.transactions.length
         ? {
              payday_php: paydayPayAll(
                 doc.transactions.map((x) => ({ date: String(x.date ?? ''), amount: Number(x.amount) })),
                 read.period_start,
                 read.period_end
              ),
              pay_source: metrics.pay && (metrics.pay.monthly ?? 0) > 0 ? ('pay_line' as const) : ('money_in' as const)
           }
         : {})
   };
};

const failed = (path: string, status: IntakeRead['status']): IntakeRead => ({
   path,
   status,
   readable: false,
   doc_type: null,
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: []
});

/**
 * Read the file(s) just uploaded on one intake card (the pages of one payslip, 2–3 history screenshots) for
 * the caller's own open pre-screening (token + user) and save the read, tied to the first file. Never
 * throws: anything wrong comes back as a read with status 'failed' / 'unreadable'.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Payslip dates as the card shows them: "Nov 1–15", or "Nov 15" when only the pay date is printed. Pure. */
const slipLabel = (s: { period_start: string | null; period_end: string | null }) =>
   s.period_start && s.period_end && ISO_DAY.test(s.period_start) && ISO_DAY.test(s.period_end)
      ? cutoffLabel(s.period_start, s.period_end)
      : s.period_end && ISO_DAY.test(s.period_end)
        ? day(s.period_end)
        : null;
/**
 * A payslip on the proof card (George 2026-12-03: "the card says we got one half, where's the other half"). The AI
 * lists every payslip on the pages with its own dates (PAYSLIP_LIST_NOTE); from that list:
 * - pay_halves.got: the payslips received, by their dates, oldest first.
 * - pay_halves.full: together they cover a month (payslipMonth.ts) → the month's pay counts: gross and net added
 *   up over the payslips, then countedPay on the totals (deductions over 20% of gross come off once, for the month).
 * - pay_halves.need: otherwise the other cut-off of the newest payslip, by its dates (proofGaps.otherCutoff); '' when
 *   it's one cut-off but the dates aren't printed (asked without dates). Absent = nothing to ask (a monthly payslip,
 *   or older than 45 days: the "latest month" ask is elsewhere).
 * One half alone counts as it shows (intakeMonthlyPhp), never doubled. Pure.
 */
export const payslipCard = (read: IntakeRead, doc: Pick<Extracted, 'doc_type' | 'period_start' | 'period_end' | 'payslip' | 'slips'> | null, today = manilaToday()): IntakeRead => {
   if (!doc || !read.readable || read.doc_type !== 'payslip') return read;
   const slips = slipsOf(doc).filter((x) => (x.gross_pay ?? 0) > 0 || (x.net_pay ?? 0) > 0);
   if (!slips.length) return read;
   const byEnd = [...slips].sort((x, y) => String(x.period_end ?? '').localeCompare(String(y.period_end ?? '')));
   const got = [...new Set(byEnd.map(slipLabel).filter((l): l is string => !!l))];
   const month = payMonth(slips);
   if (month.status === 'full') {
      const counted = countedPay(month.gross, month.net);
      const starts = byEnd.map((x) => x.period_start).filter((d): d is string => !!d && ISO_DAY.test(d)).sort();
      const start = starts[0] ?? null;
      const end = byEnd[byEnd.length - 1].period_end;
      return {
         ...read,
         monthly_php: counted != null ? Math.round(counted / (month.months || 1)) : read.monthly_php,
         // SIGN-UP FULL LIST: the month's take-home pay, added up the same way; null when a payslip shows no net (one
         // half's net is not the month's, so "left over" then goes back to monthly_php).
         net_monthly_php: month.net != null && month.net > 0 ? Math.round(month.net / (month.months || 1)) : null,
         period_start: start,
         period_end: end,
         period_days: days(start, end),
         pay_halves: { got, full: true }
      };
   }
   const newest = byEnd[byEnd.length - 1];
   const s = newest.period_start;
   const e = newest.period_end;
   const dated = !!s && !!e && ISO_DAY.test(s) && ISO_DAY.test(e);
   const len = dated ? (days(s, e) ?? 99) : null;
   const old = !!e && ISO_DAY.test(e) && Date.parse(today) - Date.parse(e) > 45 * 86_400_000;
   const oneCut = dated ? (len as number) <= 17 : newest.frequency === 'semi_monthly' || newest.frequency === 'biweekly';
   if (old || !oneCut) return { ...read, pay_halves: { got, full: false } };
   const other = dated ? otherCutoff(s as string, e as string, today) : null;
   return { ...read, pay_halves: { got, full: false, need: other ? cutoffLabel(other.from, other.to) : '' } };
};

type PapersRow = { status: string; team_decision: string | null };
/**
 * Still taking papers? Not sent yet, or sent and not decided: the interview and its help rounds ask for papers after
 * Send too (the same rule as app_private.pre_screening_takes_papers, which checks the upload and the save). Pure.
 */
export const takesPapers = (r: PapersRow): boolean =>
   r.status === 'open' || ((r.status === 'sent' || r.status === 'graded') && !r.team_decision);
/**
 * SIGN-UP PAYROLL PATH (rules.payroll stamped): the payslip's employer on EVERY payslip read of the row, also one sent
 * before the pay card is answered (the employer check and the team's "company said" line need it whatever the order).
 * Any other row, card or read: unchanged. Pure.
 */
export const withPayslipEmployer = (card: string, read: IntakeRead, doc: Extracted | null | undefined, intakeReads: unknown): IntakeRead => {
   if (card !== 'proof' || !doc || !read.readable || !payrollPath(intakeReads as IntakeReads | null)) return read;
   const employer = (doc.payslip?.employer ?? (doc.doc_type === 'payslip' ? doc.institution : null))?.trim().slice(0, 80);
   const slip = payslipFactsOf(doc);
   return { ...read, ...(employer ? { employer } : {}), ...(slip ? { slip } : {}) };
};
/**
 * UNNAMED PAY (payslipPay.ts): the newest payslip on a read, as printed: its take-home pay for that period (never made
 * monthly), gross, all deductions, the period and the pay date (only when printed; never the period end). Peso payslips
 * only; null otherwise. Pure.
 */
export const payslipFactsOf = (doc: Pick<Extracted, 'doc_type' | 'currency' | 'period_start' | 'period_end' | 'payslip' | 'slips'>): PayslipFacts | null => {
   if (doc.doc_type !== 'payslip' || (doc.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const slips = slipsOf(doc);
   if (!slips.length) return null;
   const newest = [...slips].sort((x, y) => String(x.period_end ?? '').localeCompare(String(y.period_end ?? ''))).pop() as (typeof slips)[number];
   const p = doc.payslip;
   // The single payslip's own fields belong to the newest one only when it is that payslip.
   const same = slips.length === 1 || (p?.net_pay != null && p.net_pay === newest.net_pay);
   const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null);
   const day = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
   return {
      net: num(newest.net_pay),
      gross: num(newest.gross_pay),
      deductions: same ? num(p?.total_deductions) : null,
      start: day(newest.period_start),
      end: day(newest.period_end),
      pay_date: same ? day(p?.pay_date) : null
   };
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
/** Work that may finish after the answer: kept alive on the edge runtime. */
const defer = (p: Promise<unknown>) => {
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(p);
};

/** What the interview can ask for after Send. */
const LATE_CARDS = new Set(['proof', 'bill', 'gcash', 'extra']);

export async function readIntakeUpload(
   svc: SupabaseClient,
   userId: string,
   token: string,
   card: unknown,
   paths: unknown,
   apiKey: string | undefined
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   // INTERVIEW hook: a history may be up to 6 files (scrolling screenshots), read 3 at a time.
   const list = (Array.isArray(paths) ? paths : [paths])
      .filter((p): p is string => typeof p === 'string')
      .slice(
         0,
         card === 'gcash'
            ? HISTORY_MAX_FILES
            : card === 'gscore'
              ? GSCORE_MAX_FILES
              : isBizPhotoCard(card)
                ? BIZ_MAX_FILES
                : card === 'appsshots'
                  ? APPS_MAX_SHOTS
                  : card === 'apps'
                    ? 1
                    : 3
      );
   if (!/^[0-9a-f]{32}$/.test(token) || typeof card !== 'string' || !CARDS.has(card) || !list.length)
      return { ok: false, error: 'bad_request' };
   if (list.some((p) => !p.startsWith(`${token}/intake-${card}-`) || p.includes('..'))) return { ok: false, error: 'bad_path' };
   const path = list[0];
   const { data } = await svc
      .from('pre_screenings')
      // PAYROLL PATH: the answers and rules too, from the same row (no extra query).
      .select('id, intake_flow, status, team_decision, draft_intake, intake_reads')
      .eq('token', token)
      .eq('user_id', userId)
      .maybeSingle();
   const row = data as ({ id: string; intake_flow: boolean; draft_intake?: unknown; intake_reads?: unknown } & PapersRow) | null;
   if (!row?.intake_flow || !takesPapers(row) || (row.status !== 'open' && !LATE_CARDS.has(card))) return { ok: false, error: 'not_found' };
   if (card === 'gscore') return readGscoreUpload(svc, userId, row.id, path, apiKey);
   if (isBizPhotoCard(card)) return readBusinessUpload(svc, userId, row.id, card, path, apiKey);
   if (isAppsCard(card)) return readAppsUpload(svc, userId, row.id, card, list);
   let read: IntakeRead;
   // SIGN-UP PAYROLL PATH: the AI's answer still coming for the history's unnamed pay (saved after this read's save).
   let late: { p: Promise<{ verdict: PayAiVerdict; why: string | null }>; key: string } | null = null;
   // Review R5: the pay check and the payslip's paper check, kept apart from the read (pre_screenings.intake_pay).
   let privateG: PayPrivate['gcash'] | null = null;
   let privateP: PayPrivate['proof'] | null = null;
   let gView: PayView | null = null;
   // The row's reads with the private parts put back (the server's own view), and the answers with THESE files on the card.
   // Its own query, only on a stamped row (rows off the path: exactly the queries of before).
   const intakePay = await loadPayPrivate(svc, row.id, row.intake_reads);
   const rowReads = withPayPrivate(row.intake_reads as IntakeReads | null, intakePay);
   const answers0 = (row.draft_intake ?? {}) as IntakeAnswers;
   const onCard = { ...answers0, [card]: { ...((answers0 as Record<string, unknown>)[card] ?? {}), files: list.map((p) => ({ path: p, name: p.split('/').pop() ?? 'file', mime: 'image/jpeg', size: 1 })) } } as IntakeAnswers;
   // EVIDENCE (switch evidence_signup): a start date printed on the paper, written to the record once the read is saved.
   let paper: { date: string; doc_type: string | null } | null = null;
   if (!apiKey) read = failed(path, 'failed');
   else {
      // The team's lists, the document_scans setting and the evidence_signup switch, in one query, started next to the downloads.
      const settings = loadIntakeSettings(svc);
      // EVIDENCE: the switch is on for this person and they are not on the Indonesia track. The market is asked only
      // when the switch is on, so with it off the queries are exactly today's.
      const record = settings.then((s) => evidenceSignupOn(s.evidenceSignup.value, s.evidenceSignup.testIds, userId));
      // signup_paper_questions: the questions alone, without the rest of evidence_signup.
      const evidence = settings.then((s) => (paperQuestionsOn(s, userId) ? notIndonesia(svc, userId) : false));
      // Setting on only: the borrower's real name for the copy (own cash-ins), waited for by the background save alone.
      // EVIDENCE: also when the switch is on (their own money in is not asked about as someone else's).
      // SIGN-UP PAYROLL PATH (review P2): always when this read makes a pay check (their own money is never their pay,
      // and their name never reaches the AI) or is a payslip on a stamped row (its paper checks).
      const willCheck =
         (card === 'gcash' && Boolean(payrollRouteOf(row.draft_intake, row.intake_reads) || familySenderOf(row.draft_intake, row.intake_reads) || abroadRouteOf(row.draft_intake, row.intake_reads))) ||
         (card === 'proof' && Boolean(payrollRouteOf(row.draft_intake, row.intake_reads)));
      const holder = willCheck ? loadHolderName(svc, userId, row.id) : settings.then(async (s) => (s.scans || (await evidence) ? loadHolderName(svc, userId, row.id) : null));
      const files = await Promise.all(
         list.map(async (p) => {
            const file = await svc.storage.from(BUCKET).download(p);
            if (file.error || !file.data) return null;
            const mime = file.data.type || (p.endsWith('.pdf') ? 'application/pdf' : p.endsWith('.png') ? 'image/png' : 'image/jpeg');
            return { name: p.split('/').pop() ?? 'file', mime, bytes: new Uint8Array(await file.data.arrayBuffer()) };
         })
      );
      if (files.some((f) => !f)) read = failed(path, 'failed');
      else {
         // INTERVIEW hook: chunks of 3 files (hard cap 6), the rows merged; the team's betting / lender lists from settings.
         const all = files as Array<{ name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }>;
         const chunks: Array<typeof all> = [];
         for (let i = 0; i < all.length; i += HISTORY_CHUNK_FILES) chunks.push(all.slice(i, i + HISTORY_CHUNK_FILES));
         const { lists, scans, definitions } = await settings;
         const outs = (
            await Promise.all(
               chunks.map(async (c, n) => {
                  const o = await readIncomeDoc(apiKey, c, { bill: card === 'bill', ...(card === 'proof' ? { note: PAYSLIP_LIST_NOTE } : {}), ...(scans ? { scan: true } : {}), ...(definitions ? { definitions: true } : {}) }).catch(() => null);
                  // document_scans on: keep the reader's full output for this read (background, never fails the read).
                  if (scans && o?.doc) {
                     const from = n * HISTORY_CHUNK_FILES;
                     keepDocumentScan(svc, { userId, preScreeningId: row.id, origin: 'intake_card', slot: card, paths: list.slice(from, from + c.length), doc: o.doc, holderName: holder, bytes: c.map((f) => f.bytes) });
                  }
                  return o;
               })
            )
         ).filter((o): o is NonNullable<typeof o> => Boolean(o));
         const out = outs.find((o) => o.read.readable) ?? outs[0] ?? null;
         const docs = outs.flatMap((o) => (o.doc ? [o.doc] : []));
         // Each chunk counts its pages from 1: the stretches no photo shows are looked for across all of them. Not next
         // to a PDF, whose own dates are not known apart here.
         const gaps = docs.length > 1 && !all.some((x) => x.mime === 'application/pdf') ? photoGaps(docs.flatMap((d, i) => d.transactions.map((t) => ({ ...t, page: i * 100 + t.page })))) : [];
         const doc = out?.doc && outs.length > 1 ? { ...out.doc, unseen: gaps, transactions: mergeTransactions(docs) } : (out?.doc ?? null);
         read = out ? toIntakeRead(card as 'proof' | 'bill' | 'gcash' | 'extra', path, out.read, doc, { lists }) : failed(path, 'failed');
         // A payslip: which cut-offs came, which one is still needed, and the month's pay once both are in.
         if (card === 'proof' && out) read = payslipCard(read, doc);
         // SIGN-UP PAYROLL PATH: the payslip's employer on every payslip read of a stamped row (withPayslipEmployer).
         read = withPayslipEmployer(card, read, doc, row.intake_reads);
         // The history against the pay card (a job) or the sender's name (family money); nothing for anyone else.
         // Their own name is only waited for when this row has a check to make (switch off: no wait, nothing changes).
         const checks = card === 'gcash' && doc && read.readable && read.doc_type !== 'payslip' && (payrollRouteOf(row.draft_intake, row.intake_reads) || familySenderOf(row.draft_intake, row.intake_reads));
         // Round Q2: the days the check judges are the days the merged rows show; a printed period only when every chunk has one.
         const checked0 = checks && doc ? signupPayCheck(row.draft_intake, row.intake_reads, checkDocOf(doc, docs), { today: manilaToday(), sentAt: new Date().toISOString(), idName: await holder }) : null;
         // Which files this read is (review P5), and "asked once" from the row (P12 / R10) or the history before it.
         const fileKey = filesKey(list);
         let pay = checked0
            ? payrollRouteOf(row.draft_intake, row.intake_reads)
               ? withAsked({ ...checked0, files_key: fileKey }, rowReads.gcash?.payroll_check, payPrivateOf(intakePay).asked === true)
               : { ...checked0, files_key: fileKey }
            : null;
         // UNNAMED PAY on a job's history (payslipPay.ts): against the payslip, then the AI's sense check (6 s at most;
         // a later answer is saved AFTER this read's own save, below: P6). Anyone else, and named pay: nothing more.
         // The pairs the team marked "Same company" count here too (only pairs made before this sign-up row): for the
         // unnamed step and for the view the phone gets (review B3: the phone never has pairs, it shows the server's).
         const pairReads: IntakeReads = pay && payrollRouteOf(row.draft_intake, row.intake_reads) ? { ...rowReads, company_pairs: await companyPairsFor(svc, row.id) } : rowReads;
         if (pay && doc && payrollRouteOf(row.draft_intake, row.intake_reads)) {
            pay = await withPayslipPay(pay, {
               answers: onCard,
               reads: pairReads,
               today: manilaToday(),
               aiOn: () => payAiOn(svc),
               ai: (facts) => askPayAi(apiKey, facts),
               onLate: (p, key) => (late = { p, key })
            });
         }
         // Review R5: the check goes to intake_pay; the read keeps only which files it is and what the phone shows.
         if (pay) {
            privateG = { path, files_key: fileKey, check: pay };
            gView = payViewOf(onCard, { ...pairReads, gcash: { ...read, pay_key: fileKey, payroll_check: pay } });
            read = { ...read, pay_key: fileKey, ...(gView ? { pay_view: gView } : {}) };
         }
         // SIGN-UP PAYROLL PATH (review P3): a payslip on a stamped row gets the paper checks for fake or edited papers
         // now (the file's own tags, its math, what the reader saw, the name, its age), for unnamed pay to lean on.
         if (card === 'proof' && doc && read.readable && read.doc_type === 'payslip' && payrollRouteOf(row.draft_intake, row.intake_reads)) {
            // Kept apart from the read (review R5): the phone gets the reads back (this reply, and the link's own reads
            // when it opens), and whether a paper check failed must never reach it. The team sees the reasons.
            const chk = slipCheckOf(doc, all.map((f) => f.bytes), await holder, Date.now());
            privateP = { path, slip_check: { ok: chk.ok, why: chk.why } };
         }
         // A CLIENT ABROAD: the money in near the days they said, for the person deciding (never a rule, never a hold
         // of its own: this route always waits for a person). Anyone else: nothing.
         const abroad =
            card === 'gcash' && doc && read.readable && read.doc_type !== 'payslip'
               ? abroadRouteOf(row.draft_intake, row.intake_reads)
               : null;
         // Review P6: kept with the pay check (intake_pay), never on the read the phone and the start functions get; the
         // read keeps only which files it is (abroad_key).
         if (abroad && doc) {
            privateG = { ...(privateG ?? { path, files_key: fileKey }), abroad: intakeAbroadCheck(abroad, doc, { idName: await holder }) };
            read = { ...read, abroad_key: fileKey };
         }
         // EVIDENCE (read-then-ask): the lines this read cannot explain, worked out in code from this read's own rows
         // (scanFacts, never the document_scans table), kept trimmed on the saved read for the borrower's tap
         // questions (intakeFollowups.ts). And a start date printed on it, for the record. Switch off: nothing.
         if (card !== 'bill' && doc && read.readable && (read.currency ?? 'PHP').toUpperCase() === 'PHP' && (await evidence)) {
            const facts = scanFacts(doc, { holderName: await holder });
            const lines = Array.isArray(doc.payslip?.deduction_lines) && doc.payslip.deduction_lines.length > 0;
            read = withAsks(read, asksOf(card as AskCard, facts, { lines }));
            const hired = hireDateOf(doc);
            if (hired && (await record)) paper = { date: hired, doc_type: read.doc_type };
         }
      }
   }
   // Never the pay check or the paper check in intake_reads (review R5).
   read = publicRead(read);
   let { error } = await svc.rpc('intake_save_read', { p_id: row.id, p_card: card, p_read: read });
   // EVIDENCE: the asks never fail a save: refused with them, the read is saved again without them.
   if (error && 'asks' in read) {
      read = withoutAsks(read);
      ({ error } = await svc.rpc('intake_save_read', { p_id: row.id, p_card: card, p_read: read }));
   }
   if (error) console.warn('intake read: save failed', error.message);
   else if (paper) await keepPaperDate(svc, userId, row.id, card, path, paper);
   // Review R5: the private parts, after the read (only while the card still holds it). Not saved: no check, a person looks.
   if (!error && privateG) await savePayPart(svc, row.id, 'gcash', path, privateG, gView?.view === 'ask_period');
   if (!error && privateP) await savePayPart(svc, row.id, 'proof', path, privateP);
   // Review P6: the AI's late answer is saved only after this read's own save (never overwritten by it).
   const l = late as { p: Promise<{ verdict: PayAiVerdict; why: string | null }>; key: string } | null;
   if (!error && l) defer(l.p.then((v) => finishLatePayAi(svc, row.id, l.key, v, regradeLate)));
   // Review P4: a payslip read after the history: the unnamed-pay step again on the history's check, with this payslip;
   // the reply carries the history card's view with it (R5: the phone never works it out itself).
   let gcashView: PayView | null = null;
   if (!error && card === 'proof' && read.readable && apiKey && payrollRouteOf(row.draft_intake, row.intake_reads)) {
      const pay = payPrivateOf(intakePay);
      const r = await refreshUnnamed(svc, row.id, {
         answers: onCard,
         reads: withPayPrivate({ ...((row.intake_reads ?? {}) as IntakeReads), proof: read, company_pairs: await companyPairsFor(svc, row.id) }, { ...pay, ...(privateP ? { proof: privateP } : {}) }),
         today: manilaToday(),
         aiOn: () => payAiOn(svc),
         ai: (facts) => askPayAi(apiKey, facts),
         regrade: regradeLate,
         defer
      });
      gcashView = r.view;
   }
   return { ok: true, read: phoneRead(read, gcashView) };
}

/**
 * What the phone gets back of a read (review R5): never the pay check or the paper check (publicRead), and after a
 * payslip the history card's view with it. Pure.
 */
export const phoneRead = (read: IntakeRead, gcashView: PayView | null = null): IntakeRead => ({ ...publicRead(read), ...(gcashView ? { gcash_view: gcashView } : {}) });

/** EVIDENCE: not on the Indonesia track (users.market). Unreadable = no (nothing new for them). Never throws. */
async function notIndonesia(svc: SupabaseClient, userId: string): Promise<boolean> {
   try {
      const { data, error } = await svc.from('users').select('market').eq('id', userId).maybeSingle();
      return !error && (data as { market?: string | null } | null)?.market !== 'ID';
   } catch {
      return false;
   }
}

/** Whole months from a YYYY-MM-DD date to today (YYYY-MM-DD); null when it is in the future. Pure. */
export const monthsSince = (date: string, today: string): number | null => {
   const [y1, m1, d1] = date.split('-').map(Number);
   const [y2, m2, d2] = today.split('-').map(Number);
   const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
   return Number.isFinite(months) && months >= 0 ? months : null;
};

/**
 * EVIDENCE (switch evidence_signup): the job start date printed on a read paper (a payslip's date hired, a certificate's
 * start date), written by the server with the service role as job_start:paper, so a borrower can never type one in
 * (public.evidence_signup_save refuses the key). Record only: no hold, no reject, no score. Re-reading the same card
 * clears it first (public.intake_save_read). Never throws.
 */
async function keepPaperDate(
   svc: SupabaseClient,
   userId: string,
   preScreeningId: string,
   card: string,
   path: string,
   paper: { date: string; doc_type: string | null }
): Promise<void> {
   try {
      const value = { date: paper.date, months: monthsSince(paper.date, manilaToday()), card, path, doc_type: paper.doc_type };
      const { error } = await svc
         .from('borrower_evidence')
         .upsert(
            { user_id: userId, pre_screening_id: preScreeningId, claim: 'job_start', key: 'job_start:paper', value, source: 'system', updated_at: new Date().toISOString() },
            { onConflict: 'user_id,key' }
         );
      if (error) console.warn('intake read: paper date not kept', error.message);
   } catch (err) {
      console.warn('intake read: paper date not kept', err instanceof Error ? err.message : String(err));
   }
}

/**
 * EVIDENCE (switch evidence_signup): the GScore screenshot on the GCash branch of the sign-up questions. Only for a
 * person the switch is on for, and never on the Indonesia track. Its own small prompt (gscoreRead.ts), not the
 * income reader, and no document scan. The read is kept with the other card reads (intake_save_read 'gscore'); a
 * real GScore screen is written to the evidence record HERE (never by the phone, so the number can't be typed in).
 * Never shown to the borrower. Never throws.
 */
async function readGscoreUpload(
   svc: SupabaseClient,
   userId: string,
   preScreeningId: string,
   path: string,
   apiKey: string | undefined
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   try {
      const [{ data: sw }, { data: me }] = await Promise.all([
         svc.from('telegram_bot_settings').select('key, value').in('key', ['evidence_signup', 'evidence_signup_test_user_ids']),
         svc.from('users').select('market').eq('id', userId).maybeSingle()
      ]);
      const rows = (sw as Array<{ key: string; value: string | null }> | null) ?? [];
      const value = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
      if (!evidenceSignupOn(value('evidence_signup'), value('evidence_signup_test_user_ids'), userId)) return { ok: false, error: 'off' };
      if ((me as { market?: string | null } | null)?.market === 'ID') return { ok: false, error: 'off' };
   } catch {
      return { ok: false, error: 'off' };
   }
   let read = gscoreIntakeRead(path, null, 'failed');
   if (apiKey) {
      const file = await svc.storage.from(BUCKET).download(path);
      const mime = file.data?.type || (path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      if (!file.error && file.data && GSCORE_IMAGE_TYPES.has(mime)) {
         const bytes = new Uint8Array(await file.data.arrayBuffer());
         let binary = '';
         for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
         const content: ChatPart[] = [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${btoa(binary)}`, detail: 'high' } },
            { type: 'text', text: 'Is this the GCash GScore screen? Reply in json.' }
         ];
         const raw = await deepseekJson<unknown>(apiKey, GSCORE_SYSTEM, content, 400, { feature: 'gscore_read', timeoutMs: 18_000 }).catch((err) => {
            console.warn('gscore read failed', err instanceof Error ? err.message : err);
            return null;
         });
         if (raw) read = gscoreIntakeRead(path, normalizeGscore(raw));
      } else if (!file.error && file.data) read = gscoreIntakeRead(path, normalizeGscore(null));
   }
   const { error } = await svc.rpc('intake_save_read', { p_id: preScreeningId, p_card: 'gscore', p_read: read });
   if (error) console.warn('gscore read: save failed', error.message);
   const evidence = gscoreEvidenceValue(read.gscore);
   if (evidence) {
      const { error: evError } = await svc.from('borrower_evidence').upsert(
         { user_id: userId, pre_screening_id: preScreeningId, claim: 'debts', key: 'debts:gscore', value: evidence, source: 'signup', updated_at: new Date().toISOString() },
         { onConflict: 'user_id,key' }
      );
      if (evError) console.warn('gscore read: evidence save failed', evError.message);
   }
   return { ok: true, read: read as IntakeRead };
}

/**
 * EVIDENCE business branch (switches evidence_signup AND evidence_business): one business photo at sign-up. Only for a
 * person both switches are on for, never on the Indonesia track, and only after they picked a kind of business (the
 * kind comes from their own business:type row, not from the phone). Its own small prompt built from the one table
 * (bizRead.ts + intakeBusiness.ts), not the income reader, and no document scan. The "Something else" video gets no AI
 * read (a person looks). The read is saved first (intake_save_read clears that photo's old rows), then the server writes
 * business:photo:<slot> itself (source system), so a borrower can never type in what a photo shows. Never throws.
 */
/**
 * EVIDENCE business branch: the "Something else" video's small read (Gemini, BIZ_VIDEO_SYSTEM). Null = no key (no read
 * tried: the row and the card as before). A failure (an API error, too big, a bad reply) = 'failed': the upload stands.
 * `before` runs once the key is there and before the Gemini call (the team row marked ai_read 'pending', so a read that
 * dies after the phone stopped waiting still leaves a row).
 */
async function readBusinessVideo(
   svc: SupabaseClient,
   mime: string,
   bytes: Uint8Array,
   before?: () => Promise<boolean>
): Promise<BizVideoAi | null> {
   const { data: key } = await Promise.resolve(svc.rpc('gemini_api_key')).catch(() => ({ data: null }));
   if (typeof key !== 'string' || !key) return null;
   if (before) await before();
   try {
      const read = normalizeBizVideo(await readVideoWithGemini(key, { mime, bytes }, BIZ_VIDEO_SYSTEM, 'business_video_read'));
      return { status: bizVideoOk(read) ? 'read' : 'not_ok', read, model: APPS_MODEL };
   } catch (err) {
      console.warn('business video read failed', err instanceof Error ? err.message : err);
      return { status: 'failed', read: null, model: APPS_MODEL };
   }
}

async function readBusinessUpload(
   svc: SupabaseClient,
   userId: string,
   preScreeningId: string,
   card: BizSlotCard,
   path: string,
   apiKey: string | undefined
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   let type: string | null = null;
   try {
      const [{ data: sw }, { data: me }, { data: kind }] = await Promise.all([
         svc
            .from('telegram_bot_settings')
            .select('key, value')
            .in('key', ['evidence_signup', 'evidence_signup_test_user_ids', 'evidence_business', 'evidence_business_test_user_ids']),
         svc.from('users').select('market').eq('id', userId).maybeSingle(),
         svc.from('borrower_evidence').select('value').eq('user_id', userId).eq('key', 'business:type').maybeSingle()
      ]);
      const rows = (sw as Array<{ key: string; value: string | null }> | null) ?? [];
      const value = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
      if (!evidenceSignupOn(value('evidence_signup'), value('evidence_signup_test_user_ids'), userId)) return { ok: false, error: 'off' };
      if (!evidenceSignupOn(value('evidence_business'), value('evidence_business_test_user_ids'), userId)) return { ok: false, error: 'off' };
      if ((me as { market?: string | null } | null)?.market === 'ID') return { ok: false, error: 'off' };
      const t = (kind as { value?: { type?: unknown } } | null)?.value?.type;
      type = typeof t === 'string' ? t : null;
   } catch {
      return { ok: false, error: 'off' };
   }
   const photo = bizPhotoFor(card, type);
   if (!type || !photo) return { ok: false, error: 'bad_request' };
   const video = photo.how === 'video';
   const readOn = manilaToday();
   let biz: BizRead | null = null;
   let failedRead = true;
   let warnings: string[] = [];
   let sha256: string | null = null;
   let videoAi: BizVideoAi | null = null;
   // The team row for this photo (business:photo:<slot>, source system). Never throws.
   const keepRow = async (value: Record<string, unknown>): Promise<boolean> => {
      try {
         const { error } = await svc.from('borrower_evidence').upsert(
            {
               user_id: userId,
               pre_screening_id: preScreeningId,
               claim: 'business',
               key: `business:photo:${BIZ_SLOT[card]}`,
               value,
               source: 'system',
               updated_at: new Date().toISOString()
            },
            { onConflict: 'user_id,key' }
         );
         if (error) console.warn('business read: evidence save failed', error.message);
         return !error;
      } catch (err) {
         console.warn('business read: evidence save failed', err instanceof Error ? err.message : String(err));
         return false;
      }
   };
   // A video read marked pending on the team row before the Gemini call (it can outlast the phone's wait).
   let pendingKept = false;
   const file = await svc.storage.from(BUCKET).download(path);
   if (!file.error && file.data) {
      const bytes = new Uint8Array(await file.data.arrayBuffer());
      const stored = (file.data.type || '').split(';')[0].trim();
      const mime = stored && stored !== 'application/octet-stream' ? stored : path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : path.endsWith('.mp4') ? 'video/mp4' : path.endsWith('.webm') ? 'video/webm' : path.endsWith('.mov') ? 'video/quicktime' : 'image/jpeg';
      sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) => x.toString(16).padStart(2, '0')).join('');
      if (video) {
         failedRead = !(BIZ_VIDEO_TYPES.has(mime) && bytes.length <= BIZ_MAX_VIDEO_BYTES);
         // The video's own AI read, in addition to a person (owner 2026-12-07). No Gemini key = no read: as before.
         if (!failedRead)
            videoAi = await readBusinessVideo(svc, mime, bytes, async () => {
               const startedAt = new Date().toISOString();
               pendingKept = await keepRow(
                  bizEvidenceValue({
                     type: type as string,
                     photo: photo.id,
                     path,
                     read: null,
                     video: true,
                     warnings: [],
                     readOn,
                     sha256,
                     model: READER_MODEL,
                     videoAi: { status: 'pending', read: null, model: APPS_MODEL, started_at: startedAt }
                  })
               );
               return pendingKept;
            });
      }
      else if (BIZ_IMAGE_TYPES.has(mime) && apiKey) {
         let binary = '';
         for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
         const content: ChatPart[] = [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${btoa(binary)}`, detail: 'high' } },
            { type: 'text', text: 'Does this picture show what it should? Reply in json.' }
         ];
         const [raw, same] = await Promise.all([
            deepseekJson<unknown>(apiKey, bizSystem(photo), content, 300, { feature: 'business_photo_read', timeoutMs: 18_000 }).catch((err) => {
               console.warn('business read failed', err instanceof Error ? err.message : err);
               return null;
            }),
            // The same file already sent by someone else (a reused photo). Team-only.
            svc
               .from('borrower_evidence')
               .select('user_id')
               .eq('claim', 'business')
               .filter('value->>sha256', 'eq', sha256)
               .neq('user_id', userId)
               .limit(1)
               .then(({ data }) => Boolean((data as unknown[] | null)?.length), () => false)
         ]);
         const markers = fileMarkers(bytes);
         const info = imageInfo(bytes);
         warnings = bizWarnings({ ...markers, aiSize: isAiSize(info) && info ? { width: info.width, height: info.height } : null, sameFileElsewhere: same });
         if (raw) {
            biz = normalizeBiz(raw, photo);
            failedRead = false;
         }
      } else if (!BIZ_IMAGE_TYPES.has(mime)) failedRead = false; // not a picture: read as "not what the card asked for"
   }
   // The fake-photo lines stay on the team's evidence row only: the saved read carries none, so nothing that reads
   // the saved reads' warnings (today or later) can be moved by a business photo.
   const read = bizIntakeRead(path, photo.id, biz, { failed: failedRead, video: video && !failedRead, videoNotOk: videoAi?.status === 'not_ok' });
   // intake_save_read clears this photo's old rows (the pending one too), then the finished row is written right after.
   const { error } = await svc.rpc('intake_save_read', { p_id: preScreeningId, p_card: card, p_read: read });
   if (error) console.warn('business read: save failed', error.message);
   // A pending row is always settled, even when the save failed (else it would stay pending, then show as failed).
   if (!error || pendingKept)
      await keepRow(bizEvidenceValue({ type, photo: photo.id, path, read: biz, video: video && !failedRead, failed: failedRead, warnings, readOn, sha256, model: READER_MODEL, videoAi }));
   return { ok: true, read: read as IntakeRead };
}

/**
 * EVIDENCE apps recording (switches evidence_signup AND evidence_apps_recording): the screen recording of the apps on
 * their phone (card apps), or screenshots of every page of apps (card appsshots). Only for a person both switches are
 * on for, never on the Indonesia track. Read by Gemini (appsGemini.ts, the pre-screening video model; its key from the
 * vault, not the DeepSeek key) with its own small prompt (appsRead.ts), then the grouping is checked again with the
 * team's betting and lender lists and the known games (games are never betting). Once the file is stored, the server
 * writes apps:recording as pending (so a read that dies still leaves a row); after the read, the read is saved
 * (intake_save_read clears the old apps:recording and apps:call rows), then the server writes apps:recording itself
 * (source system): the groups, counts, quality and file. The saved read and the reply carry only status, readable and
 * quality. No rule, score, limit, meter or decision reads any of it. Never throws.
 */
async function readAppsUpload(
   svc: SupabaseClient,
   userId: string,
   preScreeningId: string,
   card: AppsCard,
   paths: string[]
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   let lists = DEFAULT_LISTS;
   let key: string | null = null;
   try {
      const [{ data: sw }, { data: me }, { data: gk }] = await Promise.all([
         svc
            .from('telegram_bot_settings')
            .select('key, value')
            .in('key', [
               'evidence_signup',
               'evidence_signup_test_user_ids',
               'evidence_apps_recording',
               'evidence_apps_recording_test_user_ids',
               'gambling_merchants',
               'lender_names'
            ]),
         svc.from('users').select('market').eq('id', userId).maybeSingle(),
         svc.rpc('gemini_api_key')
      ]);
      const rows = (sw as Array<{ key: string; value: string | null }> | null) ?? [];
      const value = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
      if (!evidenceSignupOn(value('evidence_signup'), value('evidence_signup_test_user_ids'), userId)) return { ok: false, error: 'off' };
      if (!evidenceSignupOn(value('evidence_apps_recording'), value('evidence_apps_recording_test_user_ids'), userId))
         return { ok: false, error: 'off' };
      if ((me as { market?: string | null } | null)?.market === 'ID') return { ok: false, error: 'off' };
      const parse = (k: string) => {
         try {
            return JSON.parse(value(k) ?? 'null');
         } catch {
            return null;
         }
      };
      lists = { merchants: toList(parse('gambling_merchants'), GAMBLING_SEED), lenders: toList(parse('lender_names'), LENDER_SEED) };
      key = typeof gk === 'string' && gk.trim() ? gk.trim() : null;
   } catch {
      return { ok: false, error: 'off' };
   }
   const via = card === 'apps' ? ('recording' as const) : ('screenshots' as const);
   const readOn = manilaToday();
   let apps: AppsRead | null = null;
   let moved: ReturnType<typeof reclassifyApps>['moved'] = [];
   let bytes: number | null = null;
   let filesStored = 0;
   const files: Array<{ mime: string; bytes: Uint8Array }> = [];
   for (const p of paths) {
      const file = await svc.storage.from(BUCKET).download(p);
      if (file.error || !file.data) continue;
      filesStored += 1;
      const b = new Uint8Array(await file.data.arrayBuffer());
      const stored = (file.data.type || '').split(';')[0].trim().toLowerCase();
      const ext = p.split('.').pop()?.toLowerCase();
      const byExt: Record<string, string> = {
         mp4: 'video/mp4',
         webm: 'video/webm',
         mov: 'video/quicktime',
         png: 'image/png',
         webp: 'image/webp',
         jpg: 'image/jpeg'
      };
      const mime = stored && stored !== 'application/octet-stream' ? stored : (byExt[ext ?? ''] ?? '');
      const fits = via === 'recording' ? APPS_VIDEO_TYPES.has(mime) && b.length <= APPS_MAX_VIDEO_BYTES : APPS_IMAGE_TYPES.has(mime);
      if (via === 'recording') bytes = b.length;
      if (fits) files.push({ mime, bytes: b });
   }
   // The team row FIRST (apps:recording, source system), once the file is stored and the switches are on: the phone stops
   // waiting after 75 seconds, and a read that dies after that (time limit, an API error) must still leave a row the team
   // sees. The finished read replaces it below.
   const keepRow = async (value: Record<string, unknown>): Promise<boolean> => {
      try {
         const { error } = await svc
            .from('borrower_evidence')
            .upsert(
               {
                  user_id: userId,
                  pre_screening_id: preScreeningId,
                  claim: 'apps',
                  key: 'apps:recording',
                  value,
                  source: 'system',
                  updated_at: new Date().toISOString()
               },
               { onConflict: 'user_id,key' }
            );
         if (error) console.warn('apps read: evidence save failed', error.message);
         return !error;
      } catch (err) {
         console.warn('apps read: evidence save failed', err instanceof Error ? err.message : String(err));
         return false;
      }
   };
   const pendingKept = filesStored > 0 ? await keepRow(appsPendingValue({ via, paths, bytes, startedAt: new Date().toISOString() })) : false;
   if (key && files.length) {
      const raw = await readAppsWithGemini(key, files).catch((err) => {
         console.warn('apps read failed', err instanceof Error ? err.message : err);
         return null;
      });
      if (raw) ({ read: apps, moved } = reclassifyApps(normalizeApps(raw), lists));
   }
   const read = appsIntakeRead(paths[0], apps, { failed: !apps });
   // intake_save_read clears the old apps:recording and apps:call rows (the pending one too); the finished row is written
   // right after it.
   const { error } = await svc.rpc('intake_save_read', { p_id: preScreeningId, p_card: card, p_read: read });
   if (error) console.warn('apps read: save failed', error.message);
   // A pending row is always settled, even when the save failed (else it would stay pending, then show as failed).
   if (!error || pendingKept)
      await keepRow(appsEvidenceValue({ via, read: apps, moved, failed: !apps, paths, readOn, model: apps ? APPS_MODEL : null, bytes }));
   return { ok: true, read: read as IntakeRead };
}

/** INTERVIEW hook: the team's maintained lists (telegram_bot_settings.gambling_merchants / lender_names), else the seeds. */
export async function loadLists(svc: SupabaseClient): Promise<Lists> {
   return (await loadIntakeSettings(svc)).lists;
}

type Switch = { value: string | null; testIds: string | null };
export type IntakeSettings = { lists: Lists; scans: boolean; definitions: boolean; evidenceSignup: Switch; paperQuestions: Switch };
/** Are lines on their papers asked about: evidence_signup (with its other cards) or signup_paper_questions alone. Pure. */
export const paperQuestionsOn = (s: Pick<IntakeSettings, 'evidenceSignup' | 'paperQuestions'>, userId: string | null | undefined): boolean =>
   evidenceSignupOn(s.evidenceSignup.value, s.evidenceSignup.testIds, userId) || evidenceSignupOn(s.paperQuestions.value, s.paperQuestions.testIds, userId);

/**
 * The lists above plus the document_scans and income_definitions settings (documentScans.ts, incomeDefinitions.ts) and
 * the evidence_signup switch, in one query. Never throws: anything unreadable = the seeds, scans off and definitions off.
 */
export async function loadIntakeSettings(
   svc: SupabaseClient
): Promise<IntakeSettings> {
   try {
      const { data } = await svc
         .from('telegram_bot_settings')
         .select('key, value')
         .in('key', ['gambling_merchants', 'lender_names', DOCUMENT_SCANS_KEY, INCOME_DEFINITIONS_KEY, 'evidence_signup', 'evidence_signup_test_user_ids', 'signup_paper_questions', 'signup_paper_questions_test_user_ids']);
      const rows = (data as Array<{ key: string; value: string | null }> | null) ?? [];
      const parse = (key: string) => {
         try {
            return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null');
         } catch {
            return null;
         }
      };
      return {
         lists: { merchants: toList(parse('gambling_merchants'), GAMBLING_SEED), lenders: toList(parse('lender_names'), LENDER_SEED) },
         scans: scansOnValue(rows.find((r) => r.key === DOCUMENT_SCANS_KEY)?.value),
         definitions: incomeDefinitionsFromRows(rows),
         // EVIDENCE: the evidence_signup switch (off | test | on) and its test user ids; decided per person by the caller.
         evidenceSignup: {
            value: rows.find((r) => r.key === 'evidence_signup')?.value ?? null,
            testIds: rows.find((r) => r.key === 'evidence_signup_test_user_ids')?.value ?? null
         },
         paperQuestions: {
            value: rows.find((r) => r.key === 'signup_paper_questions')?.value ?? null,
            testIds: rows.find((r) => r.key === 'signup_paper_questions_test_user_ids')?.value ?? null
         }
      };
   } catch {
      return { lists: DEFAULT_LISTS, scans: false, definitions: false, evidenceSignup: { value: null, testIds: null }, paperQuestions: { value: null, testIds: null } };
   }
}
