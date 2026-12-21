// EVIDENCE sign-up cards (switch evidence_signup, evidence spec 2026-12-07 phase 2): the small pure pieces the
// income-question screens use. Words live in src/app/screen/intake/copy.ts; the cards themselves in cards.ts
// (EVIDENCE_CARDS). Pure: no I/O, no clock (today's date is passed in), no browser.
//
// Off = nothing here is called: the cards, their order and the end are exactly as before.
import { EVIDENCE_KEYS } from '@/lib/evidence/claims';
import { BIZ_PHOTO_CARDS, BIZ_SLOT, bizAskFor, isBizPhotoCard } from '@/lib/intake/business';
import { type CardId, evidenceOnly, type IntakeAnswers, type IntakeRead, type IntakeReads, isEvidenceCard } from '@/lib/intake/cards';
import { ASK_CARDS, withoutAsks } from '@/lib/intake/followups';
import { HOWTO, type HowToStep, type ProviderId } from '@/lib/statement/howto';

// ── The switch on the card list ─────────────────────────────────────────────────────────────────────
/**
 * The reads the phone works the cards out from, with the evidence rule set (cards.ts evidenceOn) and, when
 * evidence_business is on too, the business rule (cards.ts bizOn); when evidence_apps_recording is on too, the apps
 * rule (cards.ts appsOn). The business branch and the apps recording each need the sign-up switch as well.
 */
export const withEvidenceRule = (reads: IntakeReads, on: boolean, business = false, apps = false): IntakeReads =>
   on
      ? {
           ...reads,
           rules: { ...(reads.rules ?? {}), evidence: true, ...(business ? { business: true } : {}), ...(apps ? { apps: true } : {}) }
        }
      : reads;
/**
 * The answers and reads with every evidence card answer, the rule, the GScore read and the reads' follow-up lines (asks)
 * taken out: what the interview, the statement step and the page get, so nothing outside these cards ever sees them.
 * Pure.
 */
export const withoutEvidence = (answers: IntakeAnswers, reads: IntakeReads): { answers: IntakeAnswers; reads: IntakeReads } => {
   const a: Record<string, unknown> = { ...answers };
   // FULL LIST (rules.full_list): "How long in this job?" is a saved answer then, and stays (evidenceOnly).
   for (const k of Object.keys(a)) if (evidenceOnly(k, reads)) delete a[k];
   const r: IntakeReads = { ...reads };
   delete r.gscore;
   // EVIDENCE business branch: the business photo reads stay with its cards.
   for (const c of BIZ_PHOTO_CARDS) delete r[c];
   // EVIDENCE apps recording: its reads stay with its card.
   delete r.apps;
   delete r.appsshots;
   // The read-then-ask lines (src/lib/intake/followups.ts) stay with the follow-up cards.
   for (const c of ASK_CARDS) {
      const read = r[c];
      if (read && 'asks' in read) r[c] = withoutAsks(read);
   }
   if (r.rules && ('evidence' in r.rules || 'business' in r.rules || 'apps' in r.rules)) {
      const rules = { ...r.rules };
      delete rules.evidence;
      delete rules.business;
      delete rules.apps;
      if (Object.keys(rules).length) r.rules = rules;
      else delete r.rules;
   }
   return { answers: a as IntakeAnswers, reads: r };
};
/** Only the evidence card answers (kept on this phone between visits, by link). */
export const evidenceAnswersOf = (answers: IntakeAnswers): IntakeAnswers =>
   Object.fromEntries(Object.entries(answers).filter(([k, v]) => isEvidenceCard(k) && v !== undefined)) as IntakeAnswers;

// ── What is recorded ────────────────────────────────────────────────────────────────────────────────
/**
 * The evidence record row an evidence card's answer is saved as (public.evidence_signup_save; keys and shapes as
 * src/lib/evidence/claims.ts reads them). A GScore that was read is written by the server, never from here (null).
 */
export const evidenceRowOf = (card: CardId, value: unknown): { key: string; value: Record<string, unknown> } | null => {
   if (card === 'jobstart' && typeof value === 'string') return { key: EVIDENCE_KEYS.jobStart, value: { band: value } };
   if (card === 'lands' && typeof value === 'string') return { key: EVIDENCE_KEYS.payLands, value: { where: value } };
   if (card === 'gcredit' && typeof value === 'string') return { key: EVIDENCE_KEYS.gcredit, value: { uses: value } };
   const status = (value as { status?: unknown } | null)?.status;
   if (card === 'gscore' && (status === 'cant' || status === 'call')) return { key: EVIDENCE_KEYS.gscore, value: { status } };
   return null;
};

/**
 * EVIDENCE business branch: the evidence record row a business card's answer is saved as (public.evidence_business_save,
 * migration 20261207160000; keys and shapes as src/lib/evidence/claims.ts reads them). A photo that was read is
 * written by the server, never from here: a photo card only records "I don't keep one" / "I can't" (null otherwise).
 */
export const businessRowOf = (
   card: CardId,
   value: unknown,
   answers: IntakeAnswers
): { key: string; value: Record<string, unknown> } | null => {
   if (card === 'biztype' && typeof value === 'string') return { key: 'business:type', value: { type: value } };
   if (card === 'permit' && typeof value === 'string') return { key: 'business:permit', value: { permit: value } };
   if (isBizPhotoCard(card)) {
      const status = (value as { status?: unknown } | null)?.status;
      return status === 'skip' || status === 'call'
         ? { key: `business:call:${BIZ_SLOT[card]}`, value: { status: status === 'skip' ? 'skip' : 'cant' } }
         : null;
   }
   if (card === 'bizq0' || card === 'bizq1') {
      const ask = bizAskFor(card, answers.biztype);
      const x = value as { v?: unknown; n?: unknown; text?: unknown } | null;
      if (!ask || !x) return null;
      const v = ask.kind === 'tap' ? { v: x.v, ...(typeof x.text === 'string' ? { text: x.text } : {}) } : { n: x.n };
      return { key: `business:ask:${ask.id}`, value: v };
   }
   return null;
};

/**
 * EVIDENCE apps recording: the evidence record row the apps card's answer is saved as (public.evidence_apps_save,
 * migration 20261207180000). Only "Show us in your call": what a recording or the screenshots show is written by the
 * server's reader, never from here (null otherwise).
 */
export const appsRowOf = (card: CardId, value: unknown): { key: string; value: Record<string, unknown> } | null =>
   card === 'apps' && (value as { status?: unknown } | null)?.status === 'call' ? { key: 'apps:call', value: { status: 'call' } } : null;

// ── The month the upload card asks for ──────────────────────────────────────────────────────────────
/** Today in Manila (YYYY-MM-DD) for a moment. */
export const manilaDay = (now: Date): string => new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
/** The last whole month before today (0 = January). Pure. */
export const lastFullMonth = (today: string): number => {
   const m = Number(today.slice(5, 7)) - 1;
   return Number.isInteger(m) && m >= 0 && m <= 11 ? (m + 11) % 12 : 0;
};
/** How many days that month has (28–31; December is last year's when today is in January). Pure. */
export const lastFullMonthDays = (today: string): number => {
   const m = lastFullMonth(today);
   const y = Number(today.slice(0, 4)) - (m === 11 ? 1 : 0);
   return Number.isInteger(y) && y > 0 ? new Date(Date.UTC(y, m + 1, 0)).getUTCDate() : 30;
};

// ── The exact action on the proof card ──────────────────────────────────────────────────────────────
export type ExactKind = 'gcash' | 'maya' | 'bank' | 'payslip';
/**
 * What the proof card asks for, from where the pay lands: that app's history (GCash, Maya, a bank), or a payslip when
 * a job is paid in cash. Cash for selling or family money: null (today's card; the business path is phase 3).
 */
export const exactKindOf = (a: IntakeAnswers): ExactKind | null => {
   if (a.lands === 'gcash' || a.lands === 'maya' || a.lands === 'bank') return a.lands;
   if (a.lands === 'cash' && a.work === 'job') return 'payslip';
   return null;
};
/** The history each exact kind asks for, as a read names it. */
const HISTORY_DOC: Record<Exclude<ExactKind, 'payslip'>, string> = { gcash: 'gcash_history', maya: 'maya_history', bank: 'bank_statement' };
/**
 * Never asked twice: when the statement step already gave a usable read of that same history (`statement`: the
 * GCash card's read, made by the statement step), the proof card does not ask for it again. It then asks what it asks
 * with the switch off (null = no exact action). An unreadable read, or another kind of history: unchanged. Pure.
 */
export const exactKindAfterStatement = (kind: ExactKind | null, statementRead: IntakeRead | undefined): ExactKind | null => {
   if (!kind || kind === 'payslip' || !statementRead || statementRead.statement !== true) return kind;
   const usable = statementRead.status === 'read' && statementRead.readable;
   return usable && statementRead.doc_type === HISTORY_DOC[kind] ? null : kind;
};
const PROVIDER: Record<Exclude<ExactKind, 'payslip'>, ProviderId> = { gcash: 'gcash', maya: 'maya', bank: 'other' };
/** The how-to steps under the card (the statement step's own data, src/lib/statement/howto.ts): the screenshot route. */
export const howToStepsOf = (kind: ExactKind | null): HowToStep[] => {
   if (!kind || kind === 'payslip') return [];
   const p = HOWTO[PROVIDER[kind]];
   return (p.routes.find((r) => r.output === 'screenshots') ?? p.routes[0])?.steps ?? [];
};

// ── "Here is what I see" ────────────────────────────────────────────────────────────────────────────
export type SeenFacts = { kind: string | null; from: string | null; to: string | null; moneyIn: number | null; pay: number | null };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/**
 * What the read the phone already has can say (no new AI call): the kind of document, the dates it covers, and money
 * in (a history) or pay (a payslip). Null when the read is not usable. Never a name match: the read has a name but no
 * check against theirs, so the recap does not claim one.
 */
export const seenFactsOf = (r: IntakeRead | undefined | null): SeenFacts | null => {
   if (!r || r.status !== 'read' || !r.readable) return null;
   const from = r.history?.from ?? r.period_start ?? null;
   const to = r.history?.to ?? r.period_end ?? null;
   const moneyIn = r.doc_type !== 'payslip' ? (r.history?.money_in ?? null) : null;
   const pay = r.doc_type === 'payslip' && typeof r.monthly_php === 'number' && r.monthly_php > 0 ? r.monthly_php : null;
   return {
      kind: r.doc_type && r.doc_type !== 'other' ? r.doc_type : null,
      from: from && ISO.test(from) ? from : null,
      to: to && ISO.test(to) ? to : null,
      moneyIn: typeof moneyIn === 'number' && moneyIn > 0 ? Math.round(moneyIn) : null,
      pay: pay != null ? Math.round(pay) : null
   };
};
/** How many times "This is wrong" may send them back before the card moves on (a person checks). */
export const MAX_TRIES = 3;
