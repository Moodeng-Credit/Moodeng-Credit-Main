import type { AdminRiskCheck, AdminRiskChecks } from '@/app/admin/adminSupabase';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { type BillPhoto, billPhotosOf } from '@/app/admin/scorecard/billPhoto';
import { buildHouseholdBudget, type HouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import { buildIncomePicture, HISTORY_TYPES, type IncomePicture, moneyText } from '@/app/admin/scorecard/incomePicture';
import { buildMoneyGoes, type MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { docRef, type PaperRef, pathRef } from '@/app/admin/scorecard/paperRef';
import { pickIncomeDoc, truthFunnel } from '@/app/admin/truthFunnelModel';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { idNameOf, profileBand, profileMonthly, toClaimsInput, withoutPay, withReads } from '@/app/admin/user/evidenceInput';
import { bkkDate, type Dossier, type LoanOutcome, loanOutcome, loanStats } from '@/app/admin/user/userDossierModel';
import {
   buildClaims,
   type Claim,
   type ClaimsEvidenceRow,
   EVIDENCE_KEYS,
   JOB_START_BANDS,
   type JobStartBand,
   MAYBE_BETTING,
   PHOTOS_NOT_CHECKED
} from '@/lib/evidence/claims';
import { incomeParts, type IncomeView, paperFigure, parseScanFacts, payslipAddsUp, typeLabel } from '@/lib/evidence/teamView';

import { findOf, linkBet, receiptBet } from '../../../../supabase/functions/_shared/betFind';
import { savedWhose } from '../../../../supabase/functions/_shared/betWhose';
import { othersPaper, othersScan } from '../../../../supabase/functions/_shared/notAddingUp';
import { monthOfPayslips } from '../../../../supabase/functions/_shared/payLanded';

// The borrower scorecard: every part of a borrower as a number 0-100 with one colour rule, the owner's three musts on
// top (no gambling, job and income held, ambition). The Users tab shows and sorts by the numbers. The call sheet and the
// person page do not draw them: their evidence card (evidenceRows.ts) words the facts behind them instead.
// Team only: never shown to a borrower, and nothing (no rule, limit or decision) reads it. The numbers (not the
// facts) are saved to public.borrower_scorecards by the admin browser so the Users tab can sort by them
// (scorecardStore.ts); these rules stay the only place they are worked out.
//
// Every number comes from data the admin already loads: the dossier (admin_user_dossier), the evidence record
// (evidenceApi.ts → claims.ts / teamView.ts), the income_documents rows and the live risk checks. `null` means
// "not seen yet": never zero, drawn grey. Higher is always better. Pure: no I/O, no clock
// (the caller passes `now`), no React.

/**
 * Which version of these rules made a stored number (public.borrower_scorecards.rules_version). Raise it by one
 * whenever a rule that changes a number changes, so every stored row counts as out of date and is worked out again.
 * 4 (2026-12-14): no number changed; rows now also store the income numbers (borrower_scorecards.income) for Compare.
 * 5 (2026-12-14): no number changed; a save now also stores the "Who is this?" questions (borrower_money_asks).
 * 6 (2026-12-15): no points changed, but which paper is read did, so "job" and "adds_up" can move: an income document
 *   that states the pay beats a sign-up wallet history; pay for part of a month, or not in pesos, is not compared with
 *   what they said; a payslip found in a history is a paper that says the pay, never pay landing. The stored income
 *   numbers can move too: payroll lines in sign-up histories count as pay landing.
 * 7 (2026-12-17): the pay on a paper in somebody else's name is no longer their pay: "job", "adds_up" and the stored
 *   income numbers can move for them.
 * 8 (2026-12-22): betting found in a file sent on a proof link counts in "gambling", as in a statement.
 */
export const SCORECARD_RULES_VERSION = 8;

export type Band = 'good' | 'check' | 'weak' | 'none';

/** One colour rule everywhere: 70 and up good, 50 to 69 check, under 50 weak, null not seen yet. */
export const band = (score: number | null | undefined): Band =>
   score == null ? 'none' : score >= 70 ? 'good' : score >= 50 ? 'check' : 'weak';

/**
 * Gambling is shown as a word, not a number (George 2026-12-13: "shouldn't it just be yes or no"). The stored number
 * stays (sorting uses it): 70 and up = none found in the money history read, 50-69 = they said something about
 * betting or game money but none was found, under 50 = betting found. Pure.
 */
export const gamblingWord = (score: number | null | undefined): string | null =>
   score == null ? null : score >= 70 ? 'None' : score >= 50 ? 'Said' : 'Found';

/** What a number box shows for this cell: the gambling word, else the number. Pure. */
export const boxText = (key: CellKey, score: number): string => (key === 'gambling' ? (gamblingWord(score) ?? '') : String(score));

export type CellKey =
   'gambling' | 'job' | 'ambition' | 'income_proof' | 'adds_up' | 'answers' | 'call' | 'identity' | 'accounts' | 'fraud' | 'repays';
export type CellGroup = 'musts' | 'money' | 'answers' | 'person' | 'record';

export interface ScoreCell {
   key: CellKey;
   label: string;
   group: CellGroup;
   /** 0-100, higher is better; null = not seen yet (never zero). */
   score: number | null;
   /** One short plain line: what produced the number. */
   fact: string;
   /**
    * The number rests on an AI read (public.borrower_ai_reads), not on anything a person tapped, sent or did: ambition
    * with no host tap, or a job whose time in the work came only from the AI. The AI read alone never makes a weak must (see weakWithoutAi).
    */
   ai?: boolean;
   /** On an AI cell: the number was already under 50 before the AI read added to it, so it still fails the must. */
   weakWithoutAi?: boolean;
   /** The paper the line was read from, when it is one paper. Never stored. */
   from?: PaperRef;
}

/**
 * "Job and income held" points. PROPOSED (George has not fixed them yet): every number lives here so a change is
 * one line.
 */
export const JOB_POINTS = {
   /** They said what they earn, no paper yet. */
   statedOnly: 30,
   /** A paper says the pay (payslip, certificate of employment, platform earnings). */
   paperSays: 50,
   /** Pay seen landing in an account (with or without a paper that says it). */
   payLands: 70,
   /** What they said and what the papers show do not add up (claims.ts pay = off). */
   doesNotAddUp: 20,
   /** In this work 12 months or more. */
   held12Plus: 20,
   /** In this work 4 to 12 months. */
   held4To12: 10,
   /** In this work under 4 months: the total is capped here. */
   under4Cap: 40
} as const;

/** The host's 1-5 ambition tap on the call sheet (call_screenings.answers.ambition). */
export const AMBITION_LABEL: Record<number, string> = {
   1: 'No plan',
   2: 'Vague',
   3: 'Has a goal',
   4: 'Working on it',
   5: 'Already building something'
};

/** The host's "How long in this job?" tap on the call sheet (call_screenings.answers.jobTime): the button words. */
export const JOB_TIME_LABEL: Record<JobStartBand, string> = { lt4: 'Under 4 months', '4to12': '4 to 12 months', gt12: 'Over a year' };

/** One of the three time-in-this-job bands, or null for anything else (nothing tapped, or an odd saved value). */
export const jobTimeBand = (v: unknown): JobStartBand | null =>
   (JOB_START_BANDS as readonly unknown[]).includes(v) ? (v as JobStartBand) : null;

/** An income_documents row as the card reads it (the dossier's copy carries no id or flags). */
export interface ScorecardIncomeDoc {
   id?: string;
   created_at: string;
   score: number | null;
   risk: string | null;
   flags?: unknown;
   verdict: string | null;
   decision: string | null;
   decided_by?: string | null;
   doc_type: string | null;
   metrics: Record<string, unknown> | null;
   /** The reader's output, questions and answers: read only by the income picture (incomePicture.ts). */
   extracted?: unknown;
   /** What they uploaded: only opens the paper a "What doesn't add up" line came from (notAddingUpInput.ts). */
   files?: unknown;
   questions?: unknown;
   answers?: unknown;
   /** What the server worked out on the paper itself: the loans a payslip takes (notAddingUp.ts). */
   doc_checks?: unknown;
   /** In somebody else's name (ownPayOnly): the pay on it is left out. */
   other_name?: boolean;
}

/** One proof-of-income row as the shared income_documents read gives it (no `metrics` there). */
export interface ScorecardIncomeRow extends Omit<ScorecardIncomeDoc, 'metrics'> {
   flags: unknown;
}

/**
 * Adds the money numbers to each row from the dossier's copy of the same send. Matched on the instant, not the
 * string: the table read and the dossier RPC can write the same timestamp differently (offset, trailing zeros).
 */
export function withMetrics(
   rows: ScorecardIncomeRow[],
   dossierDocs: Array<{ created_at: string; metrics: unknown }> | null | undefined
): ScorecardIncomeDoc[] {
   const at = (iso: string) => Date.parse(iso);
   const metricsAt = new Map((dossierDocs ?? []).map((d) => [at(d.created_at), (d.metrics ?? null) as Record<string, unknown> | null]));
   return rows.map((r) => ({
      id: r.id,
      created_at: r.created_at,
      score: r.score,
      risk: r.risk,
      flags: r.flags,
      verdict: r.verdict,
      decision: r.decision,
      decided_by: r.decided_by,
      doc_type: r.doc_type,
      metrics: metricsAt.get(at(r.created_at)) ?? null,
      extracted: r.extracted,
      files: r.files,
      questions: r.questions,
      doc_checks: r.doc_checks,
      answers: r.answers
   }));
}

export interface ScorecardInput {
   /** null = could not load (or no such account). */
   dossier: Dossier | null;
   /** The evidence record (evidenceApi.ts loadEvidence); null = could not load. */
   evidence: EvidenceLoad | null;
   /** income_documents rows, newest first; null = could not load (the dossier's copy is used, without flags). */
   incomeDocs: ScorecardIncomeDoc[] | null;
   /** The live risk checks (admin-call-approvals risk_checks); null = could not load. */
   risk: AdminRiskChecks | null;
   /** The call sheet's live Ambition tap: undefined = read the dossier, null = cleared on the sheet. */
   ambitionOverride?: number | null;
   /** The call sheet's live "How long in this job?" tap: undefined = read the dossier, null = cleared on the sheet. */
   jobTimeOverride?: JobStartBand | null;
   /** The AI read of their free text (aiReads.ts); null / undefined = none. Used only where nobody tapped anything. */
   aiRead?: AiRead | null;
   now: number;
}

export type Verdict = 'go' | 'careful' | 'stop';

export interface Scorecard {
   name: string;
   /** Job title · joined … · N loans. */
   line: string;
   /** The AI read's one line about who they are ("Call-centre agent, 2 years, sells silog from home"); null = none. */
   who: string | null;
   /** They have had at least one real loan (not a test, not only asked for): a grey cell then means "not collected". */
   funded: boolean;
   /** The live risk-check verdict (same response the Truth funnel reads); null = risk checks unavailable. */
   verdict: Verdict | null;
   /** Show the verdict chip: never "Go" next to a weak must, nor with nothing known yet (nothingYet). */
   showVerdict: boolean;
   /** The verdict is Go only because nothing is known: no must, money, answers or call number. A grey chip says so. */
   nothingYet: boolean;
   /** The musts scoring under 50, as the chip names them (WEAK_NAME). A cell resting on an AI read never counts. */
   weakMusts: string[];
   musts: ScoreCell[];
   groups: Array<{ key: Exclude<CellGroup, 'musts'>; label: string; cells: ScoreCell[] }>;
   /** All scored cells, musts first. */
   cells: ScoreCell[];
   seen: { n: number; m: number };
   /** Their pay, deductions and what is missing (incomePicture.ts); null = nothing about income could be loaded. */
   income: IncomePicture | null;
   /** Where their money goes, from one money history (moneyGoes.ts); null = no history with enough outgoing lines. */
   goes: MoneyGoes | null;
   /** Whose betting it looks like (_shared/betWhose.ts); null = not looked at. Words only: no number here reads it. */
   whoseBetting?: ReturnType<typeof savedWhose>;
   /** Who lives on their money and what pay leaves after basics (householdBudget.ts); null = nothing to say. */
   household: HouseholdBudget | null;
   /** The bill photos on file, shown on the evidence card whether or not a sum can be made (billPhoto.ts). */
   billPhotos: BillPhoto[];
   /** The last 5 loans, newest last; outcome null = an empty slot. */
   last5: LastLoan[];
}

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────────────
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown): number | null =>
   typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "🎰 Gambling in the history" → "Gambling in the history". */
export const stripEmoji = (s: string): string => s.replace(/^\s*(?:\p{Extended_Pictographic}[️‍]*)+\s*/u, '').trim();
/** "Payslip" → "payslip", but "GCash history" and "SSS record" stay as they are. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const cell = (key: CellKey, label: string, group: CellGroup, score: number | null, fact: string, ai?: boolean): ScoreCell => ({
   key,
   label,
   group,
   score: score == null ? null : clamp(score),
   fact,
   // Only a number can rest on an AI read.
   ...(ai && score != null ? { ai: true } : {})
});

/** "today", "3 days ago", "5 weeks ago", "7 months ago", "2 years ago". Pure. */
export function agoText(iso: string | null | undefined, now: number): string | null {
   const t = iso ? Date.parse(iso) : NaN;
   if (!Number.isFinite(t)) return null;
   const days = Math.floor((now - t) / 86_400_000);
   if (days < 1) return 'today';
   if (days < 14) return `${plural(days, 'day')} ago`;
   if (days < 61) return `${plural(Math.floor(days / 7), 'week')} ago`;
   if (days < 730) return `${plural(Math.floor(days / 30.44), 'month')} ago`;
   return `${plural(Math.floor(days / 365.25), 'year')} ago`;
}

const EMPTY_EVIDENCE: EvidenceLoad = { rows: [], scans: [], prescreen: null, statements: [], proofRequests: [] };

/** The evidence record read the way the Evidence section reads it (claims + the four income parts). Pure. */
function evidenceViews(
   d: Dossier | null,
   evidence: EvidenceLoad | null,
   incomeDocs: ScorecardIncomeDoc[] | null
): { claims: Claim[]; income: IncomeView; rows: ClaimsEvidenceRow[] } {
   const ev = evidence ?? EMPTY_EVIDENCE;
   const part = d ? withReads(d, incomeDocs) : { user: { is_didit: null, is_world_id: false, monthly_income: null }, income_docs: [] };
   const input = toClaimsInput(part, ev);
   const claims = buildClaims({ ...input, now: ev.loadedAt ?? null });
   return { claims, income: incomeViewFrom(part, ev, input), rows: ev.rows };
}

function incomeViewFrom(part: Parameters<typeof toClaimsInput>[0], ev: EvidenceLoad, input: ReturnType<typeof toClaimsInput>): IncomeView {
   return incomeParts({
      answers: input.answers,
      reads: input.reads,
      scans: ev.scans,
      incomeDocs: input.incomeDocs,
      statements: ev.statements,
      profileMonthly: profileMonthly(part),
      profileBand: profileBand(part)
   });
}

/**
 * The four parts of income proof (teamView.ts incomeParts) for one person, read as the scorecard reads them: the
 * dossier plus the evidence record. Used by the account page's "Proof of income" section, which passes `payPapers`
 * so a usable pay paper found in a history send fills "a paper says the pay". The scorecard's own read
 * (evidenceViews) never passes it, so none of its numbers move. Pure.
 */
export function incomeViewOf(d: Dossier | null, evidence: EvidenceLoad | null, opts: { payPapers?: boolean } = {}): IncomeView {
   const ev = evidence ?? EMPTY_EVIDENCE;
   const part = d ?? { user: { is_didit: null, is_world_id: false, monthly_income: null }, income_docs: [] };
   return incomeViewFrom(part, ev, toClaimsInput(part, ev, { payPapers: opts.payPapers === true }));
}

const claimOf = (claims: Claim[], id: Claim['id']) => claims.find((c) => c.id === id);

/** A pre-screening the AI has graded (statuses: open, sent, graded, failed). */
const isGraded = (p: Dossier['prescreens'][number]) => p.status === 'graded';

// ── The three musts ─────────────────────────────────────────────────────────────────────────────────────────
type Source = { score: number; fact: string; from?: PaperRef };

/** Gambling flags on income documents (incomeDocs.ts): red = 0; orange = under ₱1,000 in all, a warning (betSize.ts). */
function docGambling(docs: ScorecardIncomeDoc[] | null): Source | null {
   for (const doc of docs ?? []) {
      const flags = Array.isArray(doc.flags) ? doc.flags : [];
      const hit = flags.map(obj).find((f) => f.code === 'gambling' && (f.severity === 'red' || f.severity === 'orange'));
      if (hit)
         return {
            score: hit.severity === 'red' ? 0 : 50,
            fact: stripEmoji(str(hit.detail) ?? 'Gambling on an income document'),
            from: docRef(doc)
         };
   }
   return null;
}

/** Every betting line of their statements has an amount, and none reaches ₱1,000: a warning, not a no. Pure. */
const littleBetting = (flags: readonly string[]): boolean => {
   const bets = flags.filter((f) => /^Betting (?:in|on) /.test(f));
   return bets.length > 0 && bets.every((f) => Number(f.match(/: ₱([\d,]+)/)?.[1]?.replace(/,/g, '') ?? Number.NaN) < 1000);
};

/** In the gambling line when a file could not be read: none found there is not an all-clear. */
export const GAMBLING_UNREAD = 'the gambling check could not read every file';

/** Betting in a file from a proof link (George, 2026-12-22: the row said "None found" next to one). Pure. */
const linkGambling = (links: EvidenceLoad['proofRequests']): Source[] =>
   links.flatMap((r) => {
      const seen = linkBet(r);
      return seen ? [{ score: seen.big ? 0 : 50, fact: seen.text, from: pathRef(seen.paths) }] : [];
   });

/** Betting on a photo from Messenger that was not proof of income: always one for a person to look at. Pure. */
const receiptGambling = (receipts: EvidenceLoad['receiptBets']): Source[] =>
   (receipts ?? []).flatMap((r) => {
      const seen = receiptBet(r);
      return seen ? [{ score: 50, fact: seen.text, from: pathRef(seen.paths) }] : [];
   });

function gamblingCell(
   d: Dossier | null,
   claims: Claim[],
   docs: ScorecardIncomeDoc[] | null,
   links: EvidenceLoad['proofRequests'],
   receipts: EvidenceLoad['receiptBets']
): ScoreCell {
   const sources: Source[] = [];
   const betting = claimOf(claims, 'betting');
   const flagOf = (code: string) =>
      (docs ?? []).flatMap((x) => (Array.isArray(x.flags) ? x.flags.map(obj) : [])).find((f) => f.code === code && f.severity === 'orange');
   // Photos nobody could check for gambling, in a statement or in proof of income (incomeDocPhotos.ts).
   const open = betting?.flags.find((f) => PHOTOS_NOT_CHECKED.test(f)) ?? str(flagOf('gambling_not_checked')?.detail);
   const maybe = betting?.flags.find((f) => f.startsWith(MAYBE_BETTING)) ?? str(flagOf('gambling_maybe')?.detail);
   if (betting?.status === 'off')
      sources.push({ score: littleBetting(betting.flags) ? 50 : 0, fact: betting.flags[0] ?? 'Betting in their money history' });
   else if (betting?.status === 'checked') sources.push({ score: 100, fact: 'None found in a month or more of money history' });
   // A short history with unchecked photos gives no number: "none found" there would look like a clean one.
   else if (betting?.status === 'shown' && !open) sources.push({ score: 75, fact: 'None found, but under a month of history read' });
   const doc = docGambling(docs);
   if (doc) sources.push(doc);
   sources.push(...linkGambling(links), ...receiptGambling(receipts));
   // Only the AI calls it betting: a question, as for the other 🎰 lines below.
   if (maybe) sources.push({ score: 50, fact: stripEmoji(maybe) });
   // The LOWEST source wins (the first one on a tie).
   let best = sources.reduce<Source | null>((low, s) => (!low || s.score < low.score ? s : low), null);
   // 🎰 lines on the newest graded pre-screening that has any (statementGambling.ts, freetimeGambling.ts):
   //   "Gambling in their statement: …" = betting lines found in the history they sent: 0, like any other finding;
   //   "… couldn't …" (a screenshot the check could not read, a locked PDF) = not a finding: the number stays and
   //   the line says the check was not complete;
   //   any other 🎰 line (their answers: betting or game money) caps the number at 50, never below: gaming is not
   //   gambling.
   const lines =
      (d?.prescreens ?? [])
         .filter(isGraded)
         .map((p) => (p.flags ?? []).filter((f): f is string => typeof f === 'string' && f.trimStart().startsWith('🎰')))
         .find((fs) => fs.length > 0) ?? [];
   let unread: string | null = open || links.some((r) => findOf(r.bet_find)?.unread) ? GAMBLING_UNREAD : null;
   for (const raw of lines) {
      const text = stripEmoji(raw);
      if (/^gambling in their statement/i.test(text)) {
         if (!best || best.score > 0) best = { score: 0, fact: text };
      } else if (/couldn[’']t/i.test(text)) {
         unread = GAMBLING_UNREAD;
      } else if (!best || best.score > 50) {
         best = { score: 50, fact: text };
      }
   }
   // Betting apps seen on the phone: a team flag only (claims.ts), never moves the number.
   const appsFlag = claimOf(claims, 'apps')?.flags.find((f) => f.startsWith('Betting app on phone:'));
   const apps = appsFlag ? `betting app on phone: ${appsFlag.slice('Betting app on phone:'.length).trim()}` : null;
   // A history sent as proof of income has no number here: a clean read leaves no mark, and older ones were read before
   // the gambling check. Never "no money history" when one is on file.
   const held = (docs ?? []).some((x) => !!x.doc_type && HISTORY_TYPES.has(x.doc_type) && !!x.extracted);
   const none = open
      ? stripEmoji(open)
      : held
        ? 'Nothing flagged in the money history they sent, not a full check'
        : 'No money history read yet';
   // Said once: without a number the line is already about the photos.
   const fact = [best?.fact ?? none, open && !best ? null : unread, apps].filter(Boolean).join(' · ');
   // The paper whose own flag the line repeats.
   const flagged = (docs ?? []).find((x) =>
      (Array.isArray(x.flags) ? x.flags.map(obj) : []).some((f) => {
         const said = str(f.detail);
         return /^gambling_(?:maybe|not_checked)$/.test(String(f.code)) && said !== null && fact.includes(stripEmoji(said));
      })
   );
   const from = best?.from ?? (flagged ? docRef(flagged) : undefined);
   return { ...cell('gambling', 'No gambling', 'musts', best?.score ?? null, fact), ...(from ? { from } : {}) };
}

type TimeHeld = { bonus: number; capped: boolean; known: boolean; text: string; ai?: boolean };

/** Shortest first: when two people said different times, the shorter one counts. */
const BAND_ORDER: Record<JobStartBand, number> = { lt4: 0, '4to12': 1, gt12: 2 };
/** The borrower's own tap in sign-up, worded as before. */
const SIGNUP_WORDS: Record<JobStartBand, string> = { lt4: 'under 4 months', '4to12': '4 to 12 months', gt12: 'more than a year' };
const callWords = (b: JobStartBand) => JOB_TIME_LABEL[b].toLowerCase();
const bandPoints = (b: JobStartBand) =>
   b === 'gt12'
      ? { bonus: JOB_POINTS.held12Plus, capped: false }
      : b === '4to12'
        ? { bonus: JOB_POINTS.held4To12, capped: false }
        : { bonus: 0, capped: true };

/**
 * Months in this work. A paper's printed start date wins over everything said. Otherwise what was said: the host's
 * tap on the call and the band the borrower tapped in sign-up; when both are there and differ, the shorter counts.
 * Only when none of those is there: the AI read's band, worth the same points as a said band.
 */
function timeHeld(rows: ClaimsEvidenceRow[], hostTap: JobStartBand | null, aiRead: AiRead | null | undefined): TimeHeld {
   const paper = rows.find((r) => r.key === EVIDENCE_KEYS.jobStartPaper);
   const months = num(obj(paper?.value).months);
   if (months != null) {
      if (months >= 12) return { bonus: JOB_POINTS.held12Plus, capped: false, known: true, text: plural(months, 'month') };
      if (months >= 4) return { bonus: JOB_POINTS.held4To12, capped: false, known: true, text: plural(months, 'month') };
      return { bonus: 0, capped: true, known: true, text: `${plural(Math.max(0, months), 'month')}, under 4 months` };
   }
   const signup = jobTimeBand(str(obj(rows.find((r) => r.key === EVIDENCE_KEYS.jobStart)?.value).band));
   if (hostTap && signup && hostTap !== signup) {
      const hostShorter = BAND_ORDER[hostTap] < BAND_ORDER[signup];
      const text = hostShorter
         ? `${callWords(hostTap)}, said on the call (they tapped ${callWords(signup)} at sign-up)`
         : `${callWords(signup)}, tapped at sign-up (on the call they said ${callWords(hostTap)})`;
      return { ...bandPoints(hostShorter ? hostTap : signup), known: true, text };
   }
   if (hostTap) return { ...bandPoints(hostTap), known: true, text: `${callWords(hostTap)}, said on the call` };
   if (signup) return { ...bandPoints(signup), known: true, text: SIGNUP_WORDS[signup] };
   const aiBand = jobTimeBand(aiRead?.job_time);
   if (aiBand) {
      const from = str(aiRead?.job_time_from);
      return { ...bandPoints(aiBand), known: true, ai: true, text: `${callWords(aiBand)}, AI read${from ? ` from ${from}` : ''}` };
   }
   return { bonus: 0, capped: false, known: false, text: 'time in this work not known' };
}

/**
 * They picked an income band on their profile (users.monthly_income holds the band's code, e.g. "200_400" or
 * "14_20k", not a number, so the evidence record's "stated" part does not see it). For the job number that still
 * counts as "said". Pure.
 */
export const profileIncomeSaid = (d: Dossier | null): boolean => {
   const v = d?.user.monthly_income;
   return v != null && String(v).trim() !== '' && String(v).trim() !== '0';
};

function jobCell(
   claims: Claim[],
   income: IncomeView,
   rows: ClaimsEvidenceRow[],
   hostTap: JobStartBand | null,
   profileSaid: boolean,
   aiRead: AiRead | null | undefined,
   picture: IncomePicture | null
): ScoreCell {
   const part = (k: string) => income.parts.find((p) => p.key === k);
   const stated = Boolean(part('stated')?.ok) || profileSaid;
   const says = Boolean(part('says')?.ok);
   const lands = Boolean(part('lands')?.ok);
   const saysText = income.strength.says.map((t) => lowerFirst(typeLabel(t))).join(' and ');
   // Wording only, from the same deposit the income block shows: a history on file is not yet pay seen landing.
   const landed = picture?.landing?.named || picture?.agree ? 'pay seen landing' : 'money history on file';
   let base: number | null = null;
   let how = '';
   if (claimOf(claims, 'pay')?.status === 'off') {
      base = JOB_POINTS.doesNotAddUp;
      how = 'what they said and the papers do not add up';
   } else if (lands) {
      base = JOB_POINTS.payLands;
      how = says ? `${saysText} says it, ${landed}` : landed;
   } else if (says) {
      base = JOB_POINTS.paperSays;
      how = `${saysText} says it`;
   } else if (stated || income.strength.level !== 'none') {
      // Said it with no paper, or the only paper is family support (a remittance), which is not pay.
      base = JOB_POINTS.statedOnly;
      how = stated ? 'only said, no paper yet' : 'only a remittance (family support, not pay)';
   }
   const t = timeHeld(rows, hostTap, aiRead);
   if (base == null) {
      const fact = t.known ? `No income given yet · ${t.text}` : 'No job or income given yet';
      return cell('job', 'Job and income held', 'musts', null, fact);
   }
   const total = t.capped ? Math.min(base + t.bonus, JOB_POINTS.under4Cap) : base + t.bonus;
   const made = cell('job', 'Job and income held', 'musts', total, `${t.text} · ${how}`, t.ai);
   // An AI-read time may add points, but it must never hide a must that already fails without it.
   return t.ai && base < 50 ? { ...made, weakWithoutAi: true } : made;
}

/** The AI's quote, cut to about 110 characters. Pure. */
export const shortQuote = (q: string, max = 110): string => {
   const s = q.replace(/\s+/g, ' ').trim();
   if (s.length <= max) return s;
   const cut = s.slice(0, max);
   const space = cut.lastIndexOf(' ');
   return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
};

const isTap = (v: number | null): v is number => v != null && Number.isInteger(v) && v >= 1 && v <= 5;

/** The host's 1-5 tap × 20. With no tap: the AI read's 1-5, the same way, labelled with the words it was read from. */
function ambitionCell(d: Dossier | null, override: number | null | undefined, aiRead: AiRead | null | undefined): ScoreCell {
   const raw = override !== undefined ? override : num(obj(d?.call_screenings?.[0]?.answers).ambition);
   if (isTap(raw)) return cell('ambition', 'Ambition', 'musts', raw * 20, `Host tapped ${raw} of 5 · ${AMBITION_LABEL[raw]}`);
   const ai = aiRead?.ambition ?? null;
   if (isTap(ai)) {
      const quote = str(aiRead?.ambition_quote);
      const from = str(aiRead?.ambition_from);
      const said = quote ? ` · “${shortQuote(quote)}”${from ? ` (${from})` : ''}` : from ? ` · from ${from}` : '';
      return cell('ambition', 'Ambition', 'musts', ai * 20, `AI read ${ai} of 5 · ${AMBITION_LABEL[ai]}${said}`, true);
   }
   return cell('ambition', 'Ambition', 'musts', null, 'Host has not rated it yet');
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * A paper's pay in words: "₱22,000/month", "₱9,000 for 15 days" (a payslip under a month, never as a month), or the
 * payslip found inside a history. "All money in" only counts as monthly when the paper shows about a month or more.
 */
function paperPayText(doc: ScorecardIncomeDoc, currency: string): string | null {
   const f = paperFigure(doc.doc_type, doc.metrics);
   const pay = f?.kind === 'pay' ? null : num(obj(obj(doc.metrics).pay).monthly);
   if (pay != null && pay > 0) return `${moneyText(currency, pay)}/month`;
   if (!f) return null;
   if (f.kind === 'slip_inside') return `a payslip in it says ${moneyText(currency, f.amount)}`;
   if (f.span) return f.kind === 'pay' ? `${moneyText(currency, f.amount)} for ${f.span}` : null;
   return f.kind === 'pay' ? `${moneyText(currency, f.amount)}/month` : `${moneyText(currency, f.amount)} a month coming in, not only pay`;
}

function incomeProofCell(d: Dossier | null, docs: ScorecardIncomeDoc[] | null): ScoreCell {
   const label = 'Income proof';
   const all: ScorecardIncomeDoc[] = docs ?? d?.income_docs ?? [];
   if (!all.length) return cell('income_proof', label, 'money', null, 'No income document yet');
   const doc = pickIncomeDoc(all);
   if (!doc) return cell('income_proof', label, 'money', null, `${plural(all.length, 'send')}, all asked to send again`);
   // The paper's own currency; when it was not read, pesos (Indonesia: no amount).
   const currency = str(obj(doc.extracted).currency)?.toUpperCase() ?? (d?.user.market === 'id' ? null : 'PHP');
   const fact = [
      typeLabel(doc.doc_type),
      doc.decision ? `team ${doc.decision}` : null,
      doc.other_name ? 'in another name, its pay is not counted' : currency ? paperPayText(doc, currency) : null,
      doc.score == null ? 'not scored yet' : null
   ]
      .filter(Boolean)
      .join(' · ');
   return cell('income_proof', label, 'money', doc.score, fact);
}

/**
 * The "numbers add up" income part: ok = 100; read and the numbers disagree = 20; not compared yet = null. Told
 * apart with the same inputs incomeParts uses (never its wording): a payslip whose gross minus deductions is not its
 * net, a paper and the money landing more than 25% apart, or amounts that agree from a sender that is not the employer.
 */
function addsUpCell(income: IncomeView, evidence: EvidenceLoad | null): ScoreCell {
   const label = 'Story adds up';
   const part = income.parts.find((p) => p.key === 'adds_up');
   if (!part) return cell('adds_up', label, 'money', null, 'Not compared yet');
   if (part.ok) return cell('adds_up', label, 'money', 100, part.text);
   const badPayslip = (evidence?.scans ?? []).some((s) => payslipAddsUp(parseScanFacts(s.facts).payslip)?.ok === false);
   const high = (types: (t: string) => boolean) =>
      income.docs
         .filter((x) => types(x.type))
         .reduce<number | null>((mx, x) => {
            const n = typeof x.monthly_php === 'number' && x.monthly_php > 0 ? x.monthly_php : null;
            return n != null && (mx == null || n > mx) ? n : mx;
         }, null);
   const { says, lands, level } = income.strength;
   const saidPay = high((t) => says.includes(t));
   const landedPay = high((t) => lands.includes(t) && t !== 'remittance');
   const amountsApart = level === 'says_and_lands' && saidPay != null && landedPay != null;
   const disagree = badPayslip || amountsApart || level === 'agrees';
   return cell('adds_up', label, 'money', disagree ? 20 : null, part.text);
}

// ── Answers and call ───────────────────────────────────────────────────────────────────────────────────────
const VERDICT_WORD: Record<string, string> = { good: 'Good', weak: 'Weak', not_fit: 'Not a fit', ok: 'OK', maybe: 'Maybe' };
const word = (v: string) => VERDICT_WORD[v] ?? (v.charAt(0).toUpperCase() + v.slice(1)).replace(/_/g, ' ');

function answersCell(d: Dossier | null): ScoreCell {
   const label = 'Recorded answers';
   const all = d?.prescreens ?? [];
   const p = all.find(isGraded);
   if (!p) return cell('answers', label, 'answers', null, all.length ? 'Started, not graded yet' : 'No pre-screening yet');
   const call = p.team_decision ?? p.verdict;
   const flags = (p.flags ?? []).length;
   const fact = [call ? word(call) : 'Graded', flags ? plural(flags, 'flag') : 'no flags'].join(' · ');
   return cell('answers', label, 'answers', p.score, p.score == null ? `${fact} · no score` : fact);
}

function callCell(d: Dossier | null, now: number): ScoreCell {
   const label = 'Call';
   if (!d) return cell('call', label, 'answers', null, 'Not held yet');
   const u = d.user;
   const sheet = d.call_screenings?.[0];
   const noShows = d.no_shows ?? [];
   const held = Boolean(sheet) || u.video_call_outcome === 'attended' || noShows.some((n) => n.kind === 'attended');
   if (!held) {
      if (noShows.some((n) => n.active && (n.kind ?? 'no_show') === 'no_show')) return cell('call', label, 'answers', 0, 'No-show');
      const at = u.video_call_starts_at ? Date.parse(u.video_call_starts_at) : NaN;
      return cell(
         'call',
         label,
         'answers',
         null,
         Number.isFinite(at) && at > now ? `Booked ${bkkDate(u.video_call_starts_at)}` : 'Not held yet'
      );
   }
   const risk = d.call_transcripts?.[0]?.risk_level?.toLowerCase() ?? null;
   const ai = risk ? `AI: ${risk} risk` : null;
   const host = sheet?.score;
   if (host == null || host < 1 || host > 5)
      return cell('call', label, 'answers', null, ['Showed up · host has not scored it yet', ai].filter(Boolean).join(' · '));
   let score = (host - 1) * 25;
   if (risk === 'high') score = Math.min(score, 40);
   else if (risk === 'medium') score = Math.min(score, 69);
   return cell('call', label, 'answers', score, [`Host ${host} of 5`, ai].filter(Boolean).join(' · '));
}

// ── Real person ────────────────────────────────────────────────────────────────────────────────────────────
const STEP_SCORE: Record<string, number | null> = { proven: 100, check: 60, flag: 0, none: null, said: null };

function identityCell(d: Dossier | null, risk: AdminRiskChecks | null, now: number): ScoreCell {
   const label = 'ID and face';
   if (!d) return cell('identity', label, 'person', null, 'Not checked yet');
   // The Truth funnel's real-person layer, coloured by the same risk checks (it needs no proof requests).
   const step = truthFunnel(d, [], now, risk?.checks).find((s) => s.key === 'identity');
   if (!step) return cell('identity', label, 'person', null, 'Not checked yet');
   // With the reason: a 0 next to "ID check ✓" comes from a risk check, not from the ID.
   const fact = [step.evidence, ...(step.reasons ?? []).map(stripEmoji)].join(' · ');
   return cell('identity', label, 'person', STEP_SCORE[step.status] ?? null, fact);
}

export const ACCOUNT_CHECKS = ['shared', 'linked_bad', 'linked_new', 'mule', 'device'];

function accountsCell(risk: AdminRiskChecks | null): ScoreCell {
   const label = 'Other accounts';
   if (!risk) return cell('accounts', label, 'person', null, 'Risk check did not load');
   const checks = risk.checks.filter((c) => ACCOUNT_CHECKS.includes(c.key));
   if (!checks.length) return cell('accounts', label, 'person', null, 'Not checked yet');
   const text = (c: AdminRiskCheck) => (c.lines.length ? c.lines.join(' · ') : c.title);
   const stop = checks.find((c) => c.status === 'stop');
   if (stop) return cell('accounts', label, 'person', 0, text(stop));
   const watch = checks.filter((c) => c.status === 'watch');
   return cell(
      'accounts',
      label,
      'person',
      Math.max(40, 100 - 20 * watch.length),
      watch.length ? text(watch[0]) : 'Nothing shared with another account'
   );
}

function fraudCell(d: Dossier | null): ScoreCell {
   const label = 'Fraud signals';
   const s = num(d?.user.current_risk_score);
   if (s == null) return cell('fraud', label, 'person', null, 'No risk score yet');
   const b = d?.user.current_risk_band;
   return cell('fraud', label, 'person', 100 - s, `Risk score ${s}${b ? ` (${b})` : ''}`);
}

// ── Track record ───────────────────────────────────────────────────────────────────────────────────────────
function repaysCell(d: Dossier | null, now: number): ScoreCell {
   const label = 'Repays on time';
   if (!d) return cell('repays', label, 'record', null, 'No loans yet');
   const s = loanStats(d.loans, now);
   const finished = s.onTime + s.late;
   const onTime = finished ? `${s.onTime} of ${finished} on time` : null;
   // A loan overdue now counts as one missed loan against their history, not as a 0 that hides it
   // (George 2026-12-13): 1 repaid on time + 1 overdue now = 1 of 2 = 50.
   if (s.overdue) {
      const total = finished + s.overdue;
      return cell('repays', label, 'record', (s.onTime / total) * 100, `${s.onTime} of ${total} on time · ${s.overdue} overdue now`);
   }
   if (!s.count) return cell('repays', label, 'record', null, 'No loans yet');
   if (!finished) return cell('repays', label, 'record', null, 'First loan open');
   const early = s.avgDaysEarly == null ? null : Math.round(s.avgDaysEarly);
   const pays = early == null ? null : early > 0 ? `pays ${early}d early` : early < 0 ? `pays ${-early}d late` : 'pays on the due day';
   return cell('repays', label, 'record', (s.onTime / finished) * 100, [onTime, pays].filter(Boolean).join(' · '));
}

export type LastLoan = { key: string; outcome: LoanOutcome | null };

/** The last 5 real loans (no test, refunded or still-requested ones), oldest first, then empty slots. Pure. */
export function lastFive(d: Dossier | null, now: number): LastLoan[] {
   const loans = (d?.loans ?? [])
      .filter((l) => !l.is_test)
      .map((l) => ({ key: l.id, at: l.funded_at ?? l.created_at, outcome: loanOutcome(l, now) as LoanOutcome | null }))
      .filter((x) => x.outcome !== 'refunded' && x.outcome !== 'requested')
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(-5)
      .map(({ key, outcome }) => ({ key, outcome }));
   return [...loans, ...Array.from({ length: 5 - loans.length }, (_, i) => ({ key: `empty-${i}`, outcome: null }))];
}

// ── The card ───────────────────────────────────────────────────────────────────────────────────────────────
export const GROUP_LABEL: Record<Exclude<CellGroup, 'musts'>, string> = {
   money: 'Money',
   answers: 'Answers and call',
   person: 'Real person',
   record: 'Track record'
};

/** The chip names the must that failed, so "No gambling" reads as "gambling" there. */
export const WEAK_NAME: Record<string, string> = { gambling: 'gambling', job: 'job and income', ambition: 'ambition' };

/** "Fails a must: gambling" / "Fails musts: gambling, ambition"; null when none. Pure. */
export const weakMustText = (labels: string[]): string | null =>
   labels.length ? `${labels.length === 1 ? 'Fails a must' : 'Fails musts'}: ${labels.join(', ')}` : null;

/** The chip's tooltip. */
export const WEAK_MUST_TITLE = 'One of the three things every borrower must have scored under 50.';

/** The income picture, never throwing: a surprise in one paper leaves the block out, not the card or its saved numbers. */
function incomePictureOf(d: Dossier | null, evidence: EvidenceLoad | null, incomeDocs: ScorecardIncomeDoc[] | null): IncomePicture | null {
   try {
      return buildIncomePicture({
         docs: incomeDocs ?? (d ? d.income_docs : null),
         scans: evidence ? evidence.scans : null,
         statements: evidence?.statements ?? null,
         intakeReads: evidence?.prescreen?.intake_reads,
         currency: d?.user.market === 'id' ? 'IDR' : null
      });
   } catch {
      return null;
   }
}

function moneyGoesOf(d: Dossier | null, incomeDocs: ScorecardIncomeDoc[] | null): MoneyGoes | null {
   try {
      const u = d?.user;
      return buildMoneyGoes({
         docs: incomeDocs ?? (d ? d.income_docs : null),
         ownName: [str(u?.display_name), str(u?.username)].filter(Boolean).join(' '),
         currency: u?.market === 'id' ? 'IDR' : null
      });
   } catch {
      return null;
   }
}

/**
 * What they sent without the pay on papers in somebody else's name, before any number is worked out: such a paper stays on
 * file and stays in the gambling check, but nothing on it counts as their pay. Pure.
 */
function ownPayOnly(input: ScorecardInput): Pick<ScorecardInput, 'evidence' | 'incomeDocs'> {
   const { evidence, incomeDocs } = input;
   const idName = idNameOf(input.dossier);
   if (!idName || !incomeDocs) return { evidence, incomeDocs };
   return {
      evidence: evidence && { ...evidence, scans: (evidence.scans ?? []).filter((s) => !othersScan(s, incomeDocs, idName)) },
      incomeDocs: incomeDocs.map((x) => (othersPaper(x, idName) ? { ...x, other_name: true, metrics: withoutPay(x.metrics) } : x))
   };
}

/** The claims the scorecard's numbers rest on, from the same own-papers-only reads. Pure. */
export function claimsFor(input: ScorecardInput): Claim[] {
   const { evidence, incomeDocs } = ownPayOnly(input);
   return evidenceViews(input.dossier, evidence, incomeDocs).claims;
}

export function buildScorecard(input: ScorecardInput): Scorecard {
   const { dossier: d, risk, now } = input;
   const { evidence, incomeDocs } = ownPayOnly(input);
   const { claims, income, rows } = evidenceViews(d, evidence, incomeDocs);
   const incomePicture = incomePictureOf(d, evidence, incomeDocs);

   // The host's "How long in this job?" tap: the open sheet's live one, else the newest saved sheet's.
   const hostTap = jobTimeBand(input.jobTimeOverride !== undefined ? input.jobTimeOverride : obj(d?.call_screenings?.[0]?.answers).jobTime);
   const musts = [
      gamblingCell(d, claims, incomeDocs, evidence?.proofRequests ?? [], evidence?.receiptBets),
      jobCell(claims, income, rows, hostTap, profileIncomeSaid(d), input.aiRead, incomePicture),
      ambitionCell(d, input.ambitionOverride, input.aiRead)
   ];
   const money = [incomeProofCell(d, incomeDocs), addsUpCell(income, evidence)];
   const answers = [answersCell(d), callCell(d, now)];
   const person = [identityCell(d, risk, now), accountsCell(risk), fraudCell(d)];
   const record = [repaysCell(d, now)];
   const cells = [...musts, ...money, ...answers, ...person, ...record];

   // Only people's own taps, papers and money history can fail a must: never a number resting on an AI read.
   const weakMusts = musts
      .filter((c) => (c.ai ? c.weakWithoutAi === true : c.score != null && c.score < 50))
      .map((c) => WEAK_NAME[c.key] ?? c.label);
   const verdict = risk?.rule_verdict ?? null;
   // No bad line is not the same as good: with nothing known, "Go" would read as a pass. Stop and careful always show.
   const nothingYet = verdict === 'go' && [...musts, ...money, ...answers].every((c) => c.score == null);

   const u = d?.user;
   const jobTitle = str(u?.profession) ?? str(obj(d?.call_screenings?.[0]?.answers).role);
   const joined = agoText(u?.created_at, now);
   const loans = d ? loanStats(d.loans, now).count : 0;
   const line = [jobTitle, joined ? `joined ${joined}` : null, d ? plural(loans, 'loan') : null].filter(Boolean).join(' · ');

   const goes = moneyGoesOf(d, incomeDocs);
   const slipMonth = d?.prescreens?.find((p) => p.payslip_month);
   const billPhotos = billPhotosOf(evidence?.rows, evidence?.prescreen?.intake_reads, now);

   return {
      name: str(u?.display_name) ?? str(u?.username) ?? 'Unknown',
      line,
      who: str(input.aiRead?.who),
      funded: (d?.loans ?? []).some((l) => !l.is_test && l.loan_status !== 'Requested'),
      verdict,
      showVerdict: verdict != null && !(verdict === 'go' && weakMusts.length > 0) && !nothingYet,
      nothingYet,
      weakMusts,
      musts,
      groups: [
         { key: 'money', label: GROUP_LABEL.money, cells: money },
         { key: 'answers', label: GROUP_LABEL.answers, cells: answers },
         { key: 'person', label: GROUP_LABEL.person, cells: person },
         { key: 'record', label: GROUP_LABEL.record, cells: record }
      ],
      cells,
      seen: { n: cells.filter((c) => c.score != null).length, m: cells.length },
      income: incomePicture,
      goes,
      whoseBetting: savedWhose(evidence?.betWhose),
      household: buildHouseholdBudget({
         user: u,
         income: incomePicture,
         goes,
         bills: billPhotos,
         intake: evidence?.prescreen?.intake,
         payslipMonth: monthOfPayslips(slipMonth?.payslip_month, slipMonth?.created_at, now)
      }),
      billPhotos,
      last5: lastFive(d, now)
   };
}
