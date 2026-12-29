import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import { paperWaitsForClaude, WAITS_FOR_CLAUDE } from '@/app/admin/incomeDocModel';
import { docRef, type PaperRef } from '@/app/admin/scorecard/paperRef';
import type { EvidenceStatement } from '@/app/admin/user/evidenceInput';
import { aiReadOf, RESEND_REASON, sameFilesAs } from '@/app/admin/user/proofSends';
import { allRowsOf } from '@/lib/docAccounts';
import { docMeaningOf, pesos } from '@/lib/evidence/docMeaning';
import { PAPER_KIND_LABEL, paperMonthly, paperWhyNot, type PayPaper, payPapersOf, usablePaper } from '@/lib/evidence/payPapers';
import { paperFigure } from '@/lib/evidence/teamView';

import { bettingNotes, bettingView } from '../../../../../supabase/functions/_shared/photoGambling';

// What one income paper is, in plain words: its title, its facts, how far it goes toward proving the income, and which of
// the AI's flags still stand. Read by "Files they sent" (../files/) and the evidence card. George's rule (2026-12-07): a
// payslip alone is not proof. Nothing is decided here. Pure: no I/O, no clock, no React.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown): number | null => {
   const n = typeof v === 'string' && v.trim() ? Number(v) : v;
   return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 Dec, 14:05" in Bangkok time. Pure. */
export const bkkShort = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const DAYS_A_MONTH = 30.4;
/** A history this many days or longer counts as a full month. */
export const FULL_MONTH_DAYS = 28;

// ── One entry per document ─────────────────────────────────────────────────────────────────────────────────
export type ProofDoc = Pick<
   AdminIncomeDocument,
   | 'id'
   | 'created_at'
   | 'status'
   | 'doc_type'
   | 'score'
   | 'verdict'
   | 'resend_reason'
   | 'ai_note'
   | 'error'
   | 'flags'
   | 'files'
   | 'file_hashes'
> & { extracted?: AdminIncomeDocument['extracted']; decision?: AdminIncomeDocument['decision'] };

const reading = (status: string | null | undefined) => status === 'pending' || status === 'processing';

/**
 * A pay paper sent ALONE (a certificate of employment, salary notice or contract by itself): the income reader types
 * the send "other", the COE reader found a usable paper in it, and the row waits for the team with no score
 * (incomeDocs.ts paperAlonePatch). Its first usable paper, else null. A send that is itself a history or payslip, one
 * still being read, or one they were asked to send again: null. Pure.
 */
export function alonePaperOf(
   doc: Pick<ProofDoc, 'doc_type' | 'status'> & { verdict?: string | null },
   metrics: Json | null | undefined
): PayPaper | null {
   if (doc.doc_type !== 'other' || doc.status !== 'done' || doc.verdict === 'resend') return null;
   return payPapersOf(metrics ?? null).find(usablePaper) ?? null;
}

/** "Payslip", "GCash history"… The big title on a card; a pay paper sent alone is named by its kind. Pure. */
export function docTitle(doc: Pick<ProofDoc, 'doc_type' | 'status'> & { verdict?: string | null }, metrics?: Json | null): string {
   const alone = alonePaperOf(doc, metrics);
   if (alone) return capital(PAPER_KIND_LABEL[alone.kind]);
   if (!doc.doc_type) return reading(doc.status) ? 'Not read yet' : 'Not an income paper';
   if (doc.doc_type === 'other' || docMeaningOf(doc.doc_type).role === 'none') return 'Not an income paper';
   return capital(docMeaningOf(doc.doc_type).label);
}

export type HelpLevel = 'strong' | 'some' | 'little' | 'unusable' | 'reading' | 'old' | 'paper';

/**
 * The 0-100 score means "how far this goes toward proving the income" only for sends read from this day on (the
 * points-per-part weights, #2165). Older scores mixed proof with lending risk, so they get no Strong / Little word.
 */
export const PROOF_SCORE_FROM = Date.parse('2026-12-12T00:00:00+07:00');
export type Help = { level: HelpLevel; word: string; filled: 0 | 1 | 2 | 3; score: number | null; reason: string | null };

/**
 * How far one paper goes toward proving the income, from its 0-100 score: 70+ Strong (3), 50-69 Some help (2), under 50
 * Little help (1). Asked to resend, failed or skipped = Could not use it (0) with the reason in plain words. A pay
 * paper that waits for Claude's batch did not fail: nobody has read it yet. A pay
 * paper sent alone has no score by design (it adds no points): "No score", never "Being read…". Pure.
 */
export function helpOf(
   doc: Pick<ProofDoc, 'score' | 'verdict' | 'status' | 'resend_reason' | 'error'> & {
      created_at?: string | null;
      doc_type?: string | null;
      decision?: string | null;
   },
   metrics?: Json | null
): Help {
   if (doc.status === 'failed' && paperWaitsForClaude(doc))
      return { level: 'reading', word: WAITS_FOR_CLAUDE, filled: 0, score: null, reason: null };
   if (doc.verdict === 'resend' || doc.status === 'failed' || doc.status === 'skipped') {
      const reason = doc.resend_reason
         ? (RESEND_REASON[doc.resend_reason] ?? doc.resend_reason.replace(/_/g, ' '))
         : doc.status === 'failed'
           ? 'the read failed'
           : doc.status === 'skipped'
             ? 'it was not read'
             : null;
      return { level: 'unusable', word: 'Could not use it', filled: 0, score: null, reason };
   }
   if (doc.score == null && alonePaperOf({ doc_type: doc.doc_type ?? null, status: doc.status, verdict: doc.verdict }, metrics))
      return { level: 'paper', word: 'No score', filled: 0, score: null, reason: null };
   if (reading(doc.status) || doc.score == null) return { level: 'reading', word: 'Being read…', filled: 0, score: null, reason: null };
   if (doc.created_at && Date.parse(doc.created_at) < PROOF_SCORE_FROM)
      return { level: 'old', word: 'Older score', filled: 0, score: doc.score, reason: null };
   if (doc.score >= 70) return { level: 'strong', word: 'Strong', filled: 3, score: doc.score, reason: null };
   if (doc.score >= 50) return { level: 'some', word: 'Some help', filled: 2, score: doc.score, reason: null };
   return { level: 'little', word: 'Little help', filled: 1, score: doc.score, reason: null };
}

export type AiSplit = { tag: string | null; first: string; rest: string };

/**
 * The AI's read cut for a card: the "LEAN LEND (lend, lend, maybe):" verdict becomes a small tag ("lean lend"), then
 * the first sentence, then the rest. Decimals ("₱19,700.50") and "e.g." do not end a sentence. Pure.
 */
export function splitAiRead(text: string | null | undefined): AiSplit | null {
   const t = text?.trim();
   if (!t) return null;
   const m = /^([A-Z][A-Z ]{1,30}?)\s*(?:\([^)]*\))?\s*:\s*/.exec(t);
   const tag = m ? m[1].trim().toLowerCase() : null;
   const body = m ? t.slice(m[0].length) : t;
   const end = /[.!?](?=\s+[A-Z₱"“(0-9])/.exec(body.replace(/\b(e\.g|i\.e|vs|approx)\./gi, (x) => x.replace(/\./g, '․')));
   const cut = end ? end.index + 1 : body.length;
   return { tag, first: body.slice(0, cut).trim(), rest: body.slice(cut).trim() };
}

/** The AI read for a card, already split. Pure. */
export const aiSplitOf = (doc: Parameters<typeof aiReadOf>[0]): AiSplit | null => splitAiRead(aiReadOf(doc));

const hasFlag = (doc: Pick<ProofDoc, 'flags'>, code: string) => (doc.flags ?? []).some((f) => f.code === code);
const slipOf = (doc: { extracted?: ProofDoc['extracted'] }) => obj(obj(doc.extracted).payslip);

/** A payslip nothing serious was found on: not sent back, not declined by the team, no red flag. Pure. */
export const cleanPayslip = (doc: Pick<ProofDoc, 'doc_type' | 'verdict' | 'decision' | 'flags'>): boolean =>
   doc.doc_type === 'payslip' &&
   doc.verdict !== 'resend' &&
   doc.decision !== 'declined' &&
   !(doc.flags ?? []).some((f) => f.severity === 'red');

type LandedFrom = Pick<ProofDoc, 'flags' | 'verdict'> &
   Partial<Pick<ProofDoc, 'id' | 'created_at' | 'files' | 'doc_type' | 'decision' | 'extracted'>>;
/** The history that shows this pay on this day, and the page it is on; the flag can sit on the payslip instead. */
function landedIn(docs: LandedFrom[], net: number, date: string): PaperRef | undefined {
   for (const d of docs) {
      if (!d.created_at || d.doc_type === 'payslip') continue;
      const row = allRowsOf(d.extracted).find(
         (t) => String(t.date ?? '').slice(0, 10) === date && Math.abs((num(t.amount) ?? 0) - net) <= Math.max(net * 0.02, 1)
      );
      if (row) return docRef({ id: d.id, created_at: d.created_at, files: d.files }, row.page);
   }
   return undefined;
}
/**
 * A payslip's take-home pay found in one of their histories (the reader's salary_landed flag), each one once, oldest
 * first. Not when the only payslips with that pay are ones with a red flag (another person's name), sent back or declined.
 */
export type LandedPay = { net: number; date: string; where: string; from?: PaperRef };
export function landedPays(docs: LandedFrom[]): LandedPay[] {
   const out = new Map<string, LandedPay>();
   for (const d of docs) {
      if (d.verdict === 'resend') continue;
      for (const f of d.flags ?? []) {
         const m = f.code === 'salary_landed' ? /net pay ([\d.]+) landed on (\d{4}-\d{2}-\d{2}) in (.+?)\s*✅?$/.exec(f.detail) : null;
         if (!m || !(Number(m[1]) > 0)) continue;
         const net = Number(m[1]);
         const slips = docs.filter((s) => s.doc_type === 'payslip' && Math.abs((num(slipOf(s).net_pay) ?? 0) - net) <= 1);
         if (
            slips.length &&
            !slips.some((s) => cleanPayslip({ doc_type: 'payslip', verdict: s.verdict, decision: s.decision, flags: s.flags }))
         )
            continue;
         const from = landedIn(docs, net, m[2]);
         out.set(`${m[1]}|${m[2]}`, { net, date: m[2], where: m[3].replace(/\s*\(.*$/, ''), ...(from ? { from } : {}) });
      }
   }
   return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * A payslip whose sum didn't work, most likely because the AI misread a number: another send of the SAME payslip (same
 * last day of the pay period, same total pay, same deductions) was read and does add up. Fixed pay repeats every payday,
 * so the period must be known and the same; a file with several payslips may start earlier. That send, else null.
 * Shown only: the row keeps its flags. Pure.
 */
export function readRightIn<D extends Pick<ProofDoc, 'id' | 'doc_type' | 'flags' | 'extracted' | 'created_at' | 'verdict' | 'decision'>>(
   doc: D,
   docs: D[]
): D | null {
   if (doc.doc_type !== 'payslip' || !hasFlag(doc, 'payslip_math')) return null;
   const read = (d: D) => ({
      from: String(obj(d.extracted).period_start ?? ''),
      to: String(obj(d.extracted).period_end ?? ''),
      gross: num(slipOf(d).gross_pay),
      off: num(slipOf(d).total_deductions),
      net: num(slipOf(d).net_pay)
   });
   const mine = read(doc);
   if (!mine.from || !mine.to || mine.gross == null || mine.off == null) return null;
   return (
      docs.find((o) => {
         const r = read(o);
         return (
            o.id !== doc.id &&
            cleanPayslip(o) &&
            r.net != null &&
            r.gross === mine.gross &&
            r.off === mine.off &&
            r.to === mine.to &&
            r.from >= mine.from &&
            r.from <= r.to
         );
      }) ?? null
   );
}

const netOf = (doc: Pick<ProofDoc, 'extracted'>) => num(slipOf(doc).net_pay);
/** What the team reads on a payslip that was read right in another send. A changed copy looks the same to us, so it says what to look at. Pure. */
export const misreadLine = (doc: Pick<ProofDoc, 'extracted'>, right: Pick<ProofDoc, 'extracted' | 'created_at'>): string => {
   const cur = String(obj(right.extracted).currency ?? 'PHP');
   const [read, good] = [netOf(doc), netOf(right)];
   if (read == null || good == null) return `The same payslip sent ${bkkShort(right.created_at)} adds up: use that one.`;
   return `The AI read ${money(read, cur)} take-home pay here. The same payslip sent ${bkkShort(right.created_at)} says ${money(good, cur)} and adds up: use that one. If this photo really shows ${money(read, cur)}, it was changed.`;
};

/** Signs that a paper was changed, or is not theirs: shown whatever else was misread. */
const ALWAYS_SHOWN = new Set([
   'visual_anomaly',
   'edited_image',
   'made_in_editor',
   'edited_after_creation',
   'name_mismatch',
   'name_mismatch_after_id',
   'name_unsure'
]);
/** "Net pay … does not reconcile with …": the sum again, in the AI's words. With a sign of editing in it, it stays. */
const ABOUT_THE_SUM = /reconcile|add up|minus|\bsum\b|does(?: not|n['’]t) (?:match|equal)/i;
const LOOKS_CHANGED = /font|edit|alter|modif|paste|overlay|overlaid|tamper|align|blurr|cover|different (?:size|colou?r)/i;
/** The warnings of a payslip that was read wrong, without its sum and the notes about the wrong take-home pay. Others stay. Pure. */
export const withoutMisread = <F extends { code: string; detail: string }>(doc: Pick<ProofDoc, 'extracted'>, flags: F[]): F[] => {
   const net = num(slipOf(doc).net_pay);
   // The whole number only: 17 is not in "2026-11-17".
   const wrong = net == null ? null : new RegExp(`(?<![\\d.-])${String(net).replace('.', '\\.')}(?:\\.?0+)?(?!\\d|-|\\.\\d)`);
   return flags.filter(
      (f) =>
         f.code !== 'payslip_math' &&
         (!wrong?.test(f.detail.replace(/,/g, '')) ||
            (ALWAYS_SHOWN.has(f.code) && (f.code !== 'visual_anomaly' || LOOKS_CHANGED.test(f.detail) || !ABOUT_THE_SUM.test(f.detail))))
   );
};

const STORY = "Doesn't fit across their answers: ";
const NO_PAY_SHOWN = /shows no regular pay\.?$/i;
/**
 * Red flags first, then orange; info flags are not shown. "No regular pay" is left out on a history where their
 * payslip's pay was found landing (`landed`, landedPays): the two lines said the opposite of each other. Not on a
 * history long enough to show the pay twice: there one deposit is no regular pay. The other points of the same line
 * stay. Pure.
 */
export const worryFlags = (
   doc: Pick<ProofDoc, 'flags'> & Partial<Pick<ProofDoc, 'extracted' | 'verdict'>>,
   landed: LandedPay[] = landedPays([{ flags: doc.flags, verdict: doc.verdict ?? null }])
) => {
   const transactions = allRowsOf(doc.extracted);
   const own = landedPays([{ flags: doc.flags, verdict: doc.verdict ?? null }]);
   const payHere =
      own.some((o) => landed.some((l) => l.net === o.net && l.date === o.date)) ||
      transactions.some((t) => landed.some((l) => Math.abs((num(t.amount) ?? 0) - l.net) <= 1 && t.date === l.date));
   const days =
      (Date.parse(String(obj(doc.extracted).period_end ?? '')) - Date.parse(String(obj(doc.extracted).period_start ?? ''))) / 86_400_000;
   const longEnough = days > 45;
   return (doc.flags ?? [])
      .filter((f) => f.severity === 'red' || f.severity === 'orange')
      .flatMap((f) => {
         if (!payHere || longEnough) return [f];
         if (f.code === 'no_regular_income') return [];
         if (f.code !== 'story_mismatch' || !f.detail.startsWith(STORY)) return [f];
         const points = f.detail.slice(STORY.length).split(' · ');
         const left = points.filter((p) => !NO_PAY_SHOWN.test(p.trim()));
         return left.length === points.length ? [f] : left.length ? [{ ...f, detail: STORY + left.join(' · ') }] : [];
      })
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'red' ? -1 : 1));
};

/** Where a send came from: photos the Page got on Messenger are saved as <user>/messenger-…; the rest came from the website. Pure. */
export const sourceOf = (files: ProofDoc['files']): 'Messenger' | 'website' | null =>
   !files?.length ? null : files.some((f) => /(^|\/)messenger-/.test(f.path)) ? 'Messenger' : 'website';

export const money = (n: number, currency: string | null | undefined) => {
   const cur = (currency ?? 'PHP').toUpperCase();
   return cur === 'PHP' ? pesos(n) : `${cur} ${Math.round(n).toLocaleString('en-US')}`;
};

/** "7 days" under a month, else "2 months". Pure. */
export const coverText = (months: number): string => {
   const days = Math.round(months * DAYS_A_MONTH);
   if (days < FULL_MONTH_DAYS) return plural(Math.max(1, days), 'day');
   const m = Math.round(months);
   return plural(Math.max(1, m), 'month');
};

/**
 * The facts on a card, short: the paper's take-home pay, or a history's money in a month (all money, not only pay)
 * and the part that looks like pay, then how long it covers. Pure.
 */
export function factsOf(doc: Pick<ProofDoc, 'doc_type' | 'extracted'>, metrics: Json | null): string[] {
   const m = obj(metrics);
   const role = doc.doc_type ? docMeaningOf(doc.doc_type).role : 'none';
   const cur = doc.extracted?.currency ?? null;
   const out: string[] = [];
   if (role === 'says') {
      const net = num(m.net_pay);
      if (net != null && net > 0) out.push(`${money(net, cur)} take-home pay`);
      const extra = num(m.one_time_pay);
      if (extra != null && extra > 0) out.push(`${money(extra, cur)} of 13th-month or bonus pay not counted`);
   } else if (role === 'lands') {
      const inMonth = num(m.monthly_in);
      if (inMonth != null && inMonth > 0) out.push(`${money(inMonth, cur)} a month coming in (all money, not only pay)`);
      const pay = num(obj(m.pay).monthly);
      if (pay != null && pay > 0) out.push(`${money(pay, cur)} a month looks like pay`);
   }
   const months = num(m.months_covered);
   if (months != null && months > 0 && role !== 'says') out.push(`covers ${coverText(months)}`);
   return out;
}

// ── A pay paper found in a history send (metrics.pay_papers) ────────────────────────────────────────────────────
export type PaperLine = { usable: boolean; text: string };

const BASIS_WORDS: Record<PayPaper['basis'], string | null> = {
   basic: 'basic pay',
   gross: 'gross pay',
   net: 'take-home pay',
   unknown: null
};
const PER_WORDS: Record<NonNullable<PayPaper['per']>, string> = {
   month: 'a month',
   half_month: 'each half month',
   year: 'a year',
   day: 'a day',
   hour: 'an hour'
};

/** "₱23,456 a month (basic pay)"; not printed per month: "₱22,000 a month (₱11,000 each half month as printed, basic pay)". Pure. */
function paperPay(p: PayPaper): string {
   const monthly = paperMonthly(p);
   const printed = p.amount != null && p.per ? `${money(p.amount, p.currency)} ${PER_WORDS[p.per]}` : '';
   const head = monthly == null ? printed : `${money(monthly, p.currency)} a month`;
   const notes = [monthly != null && p.per !== 'month' ? `${printed} as printed` : null, BASIS_WORDS[p.basis]].filter(Boolean);
   return notes.length ? `${head} (${notes.join(', ')})` : head;
}

/**
 * One line per pay paper found in this send, for its card: "Also in this send: salary notice from <employer>: ₱23,456
 * a month (basic pay), page 1." A paper that could not be used: "A salary notice is in this send (page 1) but could not
 * be used: the reads did not agree." `alone` (the send IS the paper, alonePaperOf): "Says ₱23,456 a month (basic pay),
 * from <employer>. Sent alone: no money history in this send." Pure.
 */
export function paperLines(metrics: Json | null, alone = false): PaperLine[] {
   return payPapersOf(metrics).map((p) => {
      const kind = PAPER_KIND_LABEL[p.kind];
      const why = paperWhyNot(p);
      if (why)
         return {
            usable: false,
            text: `${capital(/^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`)} is in this send (page ${p.page}) but could not be used: ${why}.`
         };
      if (alone)
         return {
            usable: true,
            text: `Says ${paperPay(p)}${p.employer ? `, from ${p.employer}` : ''}. Sent alone: no money history in this send.`
         };
      return {
         usable: true,
         text: `Also in this send: ${kind}${p.employer ? ` from ${p.employer}` : ''}: ${paperPay(p)}, page ${p.page}.`
      };
   });
}

/**
 * A payslip sent inside a history (the reader's own payslip read, with a history's doc_type): its own line on the
 * card, and it says the pay. Its net pay is never pay seen landing. null = none. Pure.
 */
export function slipLine(doc: Pick<ProofDoc, 'doc_type' | 'extracted'>, metrics: Json | null): string | null {
   const fig = paperFigure(doc.doc_type, metrics);
   const slip = obj(obj(doc.extracted).payslip);
   const net = num(slip.net_pay) ?? 0;
   const gross = num(slip.gross_pay) ?? 0;
   const printed = net > 0 ? net : gross;
   if (!doc.doc_type || doc.doc_type === 'remittance' || docMeaningOf(doc.doc_type).role !== 'lands') return null;
   const amount = fig?.kind === 'slip_inside' ? fig.amount : printed;
   if (!(amount > 0)) return null;
   const employer = typeof slip.employer === 'string' && slip.employer.trim() ? ` from ${slip.employer.trim()}` : '';
   const grossOnly = num(obj(metrics).net_pay) == null && net <= 0;
   return `Also in this send: payslip${employer}: ${money(amount, doc.extracted?.currency)} ${grossOnly ? 'gross pay' : 'take-home pay'}.`;
}

export type ProofCardModel<D extends ProofDoc = ProofDoc> = { doc: D; again: D[] };

/**
 * One card per send, newest first. A send of the very same file(s) as an earlier one (sameFilesAs) has no card of its
 * own: it is listed on the first send of those files as "sent again". Pure.
 */
export function proofCards<D extends ProofDoc>(docs: D[]): Array<ProofCardModel<D>> {
   const byId = new Map(docs.map((d) => [d.id, d]));
   const rootOf = (d: D): D => {
      let at = d;
      for (let i = 0; i < docs.length; i++) {
         const prev = sameFilesAs(at, docs);
         const next = prev ? byId.get(prev.id) : undefined;
         if (!next) break;
         at = next;
      }
      return at;
   };
   const cards = new Map<string, ProofCardModel<D>>();
   const sorted = [...docs].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
   for (const d of sorted) {
      const root = rootOf(d);
      if (root.id === d.id) cards.set(d.id, { doc: d, again: [] });
      else cards.get(root.id)?.again.push(d);
   }
   return [...cards.values()].sort((a, b) => Date.parse(b.doc.created_at) - Date.parse(a.doc.created_at));
}

/** The dossier's metrics for each income document, matched on the instant (the two reads write the time differently). Pure. */
export function metricsById(
   docs: Array<Pick<ProofDoc, 'id' | 'created_at'>>,
   dossierDocs: Array<{ created_at: string; metrics: unknown }> | null | undefined
): Map<string, Json | null> {
   const at = new Map((dossierDocs ?? []).map((d) => [Date.parse(d.created_at), (d.metrics ?? null) as Json | null]));
   return new Map(docs.map((d) => [d.id, at.get(Date.parse(d.created_at)) ?? null]));
}

// ── Statements from the statement step ───────────────────────────────────────────────────────────────────────
const APP: Record<string, string> = { gcash: 'GCash', maya: 'Maya' };

export type StatementFile = { path: string; mime?: string; label: string };
export type StatementCardModel = {
   key: string;
   title: string;
   facts: string[];
   help: Help;
   at: string | null;
   files: StatementFile[];
   /** Was a locked PDF opened with their password? Null = nothing was locked. */
   lock: string | null;
};

const dayMonth = (ymd: string) =>
   new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** "📄 PDF · 5 Dec to 11 Dec": what each file is, so the team can pick the one that opens. Pure. */
const statementFiles = (files: EvidenceStatement['files']): StatementFile[] =>
   (files ?? []).map((f) => {
      const pdf = f.mime === 'application/pdf' || /\.pdf$/i.test(f.path);
      const dates = f.from && f.to ? ` · ${dayMonth(f.from)} to ${dayMonth(f.to)}` : '';
      return { path: f.path, mime: f.mime ?? undefined, label: `${pdf ? 'PDF' : 'Screenshot'}${dates}` };
   });

const lockLine = (s: EvidenceStatement): string | null => {
   if (s.unlock === 'typed')
      return 'They gave the PDF password and the AI opened it. Older files can still ask you for one: we never save passwords.';
   if (s.unlock === 'standard') return 'The AI opened the PDF with the app’s standard password. Older files can still ask you for one.';
   if (s.unlock === 'failed' || s.problems?.includes('locked'))
      return 'The PDF is still locked. When they send the password in the chat, the AI types it in.';
   return null;
};

/** A statement-step history as a card: what it is, how long, money in, betting, and how helpful its length is. Pure. */
export function statementCard(s: EvidenceStatement): StatementCardModel {
   const days = Math.max(0, Math.round(s.days_covered ?? 0));
   const facts = [plural(days, 'day')];
   if (s.income_in_php != null) facts.push(`${pesos(s.income_in_php)} in (all money, not only pay)`);
   // Only when some was found: "betting ₱0" next to a history another read found betting in says the wrong thing.
   // Photos nobody could check for it are said too (photoGambling.ts).
   const bet = bettingNotes(bettingView(s));
   if (s.bet_total_php) facts.push(`betting ${pesos(s.bet_total_php)}`);
   facts.push(...[bet.instead, ...bet.more].filter((x): x is string => Boolean(x)));
   let help: Help;
   if (s.status === 'complete' && days >= FULL_MONTH_DAYS) help = { level: 'strong', word: 'Strong', filled: 3, score: null, reason: null };
   else if (days >= 14) help = { level: 'some', word: 'Some help', filled: 2, score: null, reason: `only ${plural(days, 'day')}` };
   else help = { level: 'little', word: 'Little help', filled: 1, score: null, reason: `only ${plural(days, 'day')}` };
   const at = s.submitted_at ?? s.created_at ?? null;
   const app = s.source_app ? (APP[s.source_app] ?? capital(s.source_app)) : 'Bank';
   return {
      key: s.id ?? `${s.source_app ?? 'bank'}:${at ?? ''}:${days}:${s.status}`,
      title: `${app} statement`,
      facts,
      help,
      at,
      files: statementFiles(s.files),
      lock: lockLine(s)
   };
}

// ── Messenger files ────────────────────────────────────────────────────────────────────────────────────
export interface MessengerFile {
   id: string;
   kind: 'image' | 'file' | 'video';
   path: string | null;
   mime: string | null;
   size: number | null;
   skipped: string | null;
   category: string | null;
   /** What the second AI called it when both looked; null = one AI only. */
   second_category?: string | null;
   sent_at: string;
   url: string | null;
}
