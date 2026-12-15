import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import type { EvidenceStatement } from '@/app/admin/user/evidenceInput';
import { aiReadOf, RESEND_REASON, sameFilesAs } from '@/app/admin/user/proofSends';
import { docMeaningOf, type DocRole, type IncomeStrength, pesos } from '@/lib/evidence/docMeaning';
import { PAPER_KIND_LABEL, paperMonthly, paperWhyNot, type PayPaper, payPapersOf, usablePaper } from '@/lib/evidence/payPapers';
import { type IncomePart, type IncomePartKey, type IncomeView, paperFigure } from '@/lib/evidence/teamView';

// The account page's "Proof of income" section (ProofOfIncomeSection.tsx), worked out in code. George's rule
// (2026-12-07): a payslip alone is not proof. Proof = what they SAID + a PAPER that says the pay + the MONEY seen
// landing in an account, and the numbers agreeing. Everything here reads the four parts from teamView.ts incomeParts
// and the income_documents rows; nothing is decided here. Pure: no I/O, no clock, no React.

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

// ── 1. Header: where the proof stands ────────────────────────────────────────────────────────────────────────
export type PillLevel = 'proven' | 'nearly' | 'paper_only' | 'money_only' | 'nothing';
export type Tone = 'good' | 'warn' | 'bad' | 'muted';
export type Pill = { level: PillLevel; word: string; note: string; tone: Tone };

const partOf = (parts: IncomePart[], key: IncomePartKey) => parts.find((p) => p.key === key);
const noEnd = (s: string) => s.trim().replace(/\.+$/, '');

// The gap sentence itself shows once, on step 4 and in Still missing; the header only names the problem.
const NEARLY_NOTE = 'paper and money landing do not agree yet';
const NOT_COMPARED_NOTE = 'paper and money landing not compared yet';
const NOT_SAID_NOTE = 'paper and money landing agree, but they have not said what they earn';

/** The one word for where the proof stands, and a short note. Proven only when the numbers part agrees too. Pure. */
export function strengthPill(view: Pick<IncomeView, 'parts' | 'strength' | 'docs'>): Pill {
   const { strength } = view;
   const addsUp = partOf(view.parts, 'adds_up');
   switch (strength.level) {
      case 'agrees':
         // Proof needs all three: said, a paper and the money landing (George's rule above).
         if (!strength.gap && addsUp?.ok !== false && !partOf(view.parts, 'stated')?.ok)
            return { level: 'nearly', word: 'Nearly', note: NOT_SAID_NOTE, tone: 'warn' };
         return !strength.gap && addsUp?.ok !== false
            ? { level: 'proven', word: 'Proven', note: 'paper and money landing agree', tone: 'good' }
            : { level: 'nearly', word: 'Nearly', note: noEnd(strength.gap ?? addsUp?.text ?? ''), tone: 'warn' };
      case 'says_and_lands':
         return { level: 'nearly', word: 'Nearly', note: compared(view) ? NEARLY_NOTE : NOT_COMPARED_NOTE, tone: 'warn' };
      case 'says_only':
         return { level: 'paper_only', word: 'Paper only', note: 'not seen landing yet', tone: 'warn' };
      case 'lands_only':
         return {
            level: 'money_only',
            word: 'Money only',
            note: strength.gap?.startsWith('Remittance') ? 'only family support lands, not pay' : 'no paper says what it is for',
            tone: 'warn'
         };
      default:
         return { level: 'nothing', word: 'Nothing yet', note: 'no paper and no money seen landing', tone: 'muted' };
   }
}

// ── The four steps ───────────────────────────────────────────────────────────────────────────────────────────
/** done = ✓; off = looked at and it does not agree (✗); todo = not there yet (–, dashed: not bad, just not done). */
export type StepStatus = 'done' | 'off' | 'todo';
export type Step = { key: IncomePartKey; name: string; status: StepStatus; text: string };

export const STEP_NAME: Record<IncomePartKey, string> = {
   stated: 'They said what they earn',
   says: 'A paper says the pay',
   lands: 'Pay seen landing',
   adds_up: 'The numbers agree'
};

/** Step 3 when a history is on file but no line in it is named as pay. */
export const LANDS_NO_PAY_LINE = 'Money history on file';

/** Both amounts are known, so "the numbers agree" was really compared (not just waiting for a figure). */
function compared(view: Pick<IncomeView, 'docs' | 'strength'>): boolean {
   const said = view.docs.some((d) => docMeaningOf(d.type).role === 'says' && (num(d.monthly_php) ?? 0) > 0);
   const landed = view.docs.some((d) => docMeaningOf(d.type).role === 'lands' && d.type !== 'remittance' && (num(d.monthly_php) ?? 0) > 0);
   return said && landed;
}

/** The four steps in order, each with a one-line fact from its part. Pure. */
export function steps(view: Pick<IncomeView, 'parts' | 'docs' | 'strength'>): Step[] {
   const keys: IncomePartKey[] = ['stated', 'says', 'lands', 'adds_up'];
   const says = partOf(view.parts, 'says')?.ok ?? false;
   const lands = partOf(view.parts, 'lands')?.ok ?? false;
   return keys.map((key) => {
      const part = partOf(view.parts, key);
      const ok = part?.ok ?? false;
      let status: StepStatus = ok ? 'done' : 'todo';
      let text = part?.text ?? '';
      if (key === 'adds_up' && !ok) {
         // A payslip whose own sums are off, or two amounts that were compared and differ, is ✗. Otherwise it waits.
         const off = /^Payslip:/.test(text) || (says && lands && compared(view));
         status = off ? 'off' : 'todo';
         if (!says || !lands) text = 'Needs a paper and the money landing first';
      }
      const name = key === 'lands' && ok && part?.payFound === false ? LANDS_NO_PAY_LINE : STEP_NAME[key];
      return { key, name, status, text: noEnd(text) };
   });
}

// ── 2. Still missing ─────────────────────────────────────────────────────────────────────────────────────────
export const ASK = {
   says: 'A payslip or certificate of employment that states the pay.',
   lands: 'A month of bank, GCash or Maya history showing the pay arrive.',
   stated: 'Ask what they earn a month.',
   shortHistory: (days: number) => `The history covers only ${plural(days, 'day')}: ask for a full month.`
};

/**
 * What to ask for, one line each, from the four parts. `landsDays` = the longest history they sent, in days (null when
 * unknown). The numbers line only shows when both a paper and the money landing are there. Pure.
 */
export function missingAsks(parts: IncomePart[], strength: IncomeStrength, opts: { landsDays?: number | null } = {}): string[] {
   const out: string[] = [];
   const says = partOf(parts, 'says')?.ok ?? false;
   const lands = partOf(parts, 'lands')?.ok ?? false;
   if (!says) out.push(ASK.says);
   if (!lands) out.push(ASK.lands);
   const days = opts.landsDays;
   if (strength.lands.length && days != null && days < FULL_MONTH_DAYS) out.push(ASK.shortHistory(Math.max(1, Math.round(days))));
   const addsUp = partOf(parts, 'adds_up');
   if (says && lands && addsUp && !addsUp.ok) {
      const gap = noEnd(strength.gap ?? addsUp.text);
      if (gap) out.push(`${capital(gap)}.`);
   }
   if (!(partOf(parts, 'stated')?.ok ?? false)) out.push(ASK.stated);
   return out;
}

/** The longest money-landing history on file, in days: income documents (months_covered) and statements. Pure. */
export function landsDays(
   docs: Array<{ doc_type: string | null; metrics: Json | null }>,
   statements: Array<Pick<EvidenceStatement, 'status' | 'days_covered'>>
): number | null {
   const days: number[] = [];
   for (const d of docs) {
      if (!d.doc_type || docMeaningOf(d.doc_type).role !== 'lands' || d.doc_type === 'remittance') continue;
      const months = num(obj(d.metrics).months_covered);
      if (months != null && months > 0) days.push(months * DAYS_A_MONTH);
   }
   for (const s of statements)
      if ((s.status === 'complete' || s.status === 'partial') && (s.days_covered ?? 0) > 0) days.push(s.days_covered as number);
   return days.length ? Math.max(...days) : null;
}

// ── 3. One card per document ─────────────────────────────────────────────────────────────────────────────────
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

export const ROLE_TAG: Record<DocRole, string> = {
   says: 'Says the pay',
   lands: 'Shows money landing',
   record: 'A record, not pay',
   none: 'Not proof'
};
/** What the paper does for income proof; null while it is still being read. Pure. */
export const roleTag = (
   doc: Pick<ProofDoc, 'doc_type' | 'status'> & { verdict?: string | null },
   metrics?: Json | null
): { role: DocRole; text: string } | null => {
   if (alonePaperOf(doc, metrics)) return { role: 'says', text: ROLE_TAG.says };
   if (!doc.doc_type && reading(doc.status)) return null;
   const role = docMeaningOf(doc.doc_type ?? 'other').role;
   return { role, text: ROLE_TAG[role] };
};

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
 * paper sent alone has no score by design (it adds no points): "No score", never "Being read…". Pure.
 */
export function helpOf(
   doc: Pick<ProofDoc, 'score' | 'verdict' | 'status' | 'resend_reason' | 'error'> & {
      created_at?: string | null;
      doc_type?: string | null;
   },
   metrics?: Json | null
): Help {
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
   doc.doc_type === 'payslip' && doc.verdict !== 'resend' && doc.decision !== 'declined' && !(doc.flags ?? []).some((f) => f.severity === 'red');

type LandedFrom = Pick<ProofDoc, 'flags' | 'verdict'> & Partial<Pick<ProofDoc, 'doc_type' | 'decision' | 'extracted'>>;
/**
 * A payslip's take-home pay found in one of their histories (the reader's salary_landed flag), each one once, oldest
 * first. Not when the only payslips with that pay are ones with a red flag (another person's name), sent back or declined.
 */
export type LandedPay = { net: number; date: string; where: string };
export function landedPays(docs: LandedFrom[]): LandedPay[] {
   const out = new Map<string, LandedPay>();
   for (const d of docs) {
      if (d.verdict === 'resend') continue;
      for (const f of d.flags ?? []) {
         const m = f.code === 'salary_landed' ? /net pay ([\d.]+) landed on (\d{4}-\d{2}-\d{2}) in (.+?)\s*✅?$/.exec(f.detail) : null;
         if (!m || !(Number(m[1]) > 0)) continue;
         const net = Number(m[1]);
         const slips = docs.filter((s) => s.doc_type === 'payslip' && Math.abs((num(slipOf(s).net_pay) ?? 0) - net) <= 1);
         if (slips.length && !slips.some((s) => cleanPayslip({ doc_type: 'payslip', verdict: s.verdict, decision: s.decision, flags: s.flags }))) continue;
         out.set(`${m[1]}|${m[2]}`, { net, date: m[2], where: m[3].replace(/\s*\(.*$/, '') });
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
export function readRightIn<D extends Pick<ProofDoc, 'id' | 'doc_type' | 'flags' | 'extracted' | 'created_at' | 'verdict' | 'decision'>>(doc: D, docs: D[]): D | null {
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
            o.id !== doc.id && cleanPayslip(o) && r.net != null && r.gross === mine.gross && r.off === mine.off && r.to === mine.to && r.from >= mine.from && r.from <= r.to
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
const ALWAYS_SHOWN = new Set(['visual_anomaly', 'edited_image', 'made_in_editor', 'edited_after_creation', 'name_mismatch', 'name_mismatch_after_id']);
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
   const transactions = obj(doc.extracted).transactions;
   const own = landedPays([{ flags: doc.flags, verdict: doc.verdict ?? null }]);
   const payHere =
      own.some((o) => landed.some((l) => l.net === o.net && l.date === o.date)) ||
      (Array.isArray(transactions) &&
         transactions.map(obj).some((t) => landed.some((l) => Math.abs((num(t.amount) ?? 0) - l.net) <= 1 && t.date === l.date)));
   const days = (Date.parse(String(obj(doc.extracted).period_end ?? '')) - Date.parse(String(obj(doc.extracted).period_start ?? ''))) / 86_400_000;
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

const dayMonth = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** "📄 PDF · 5 Dec to 11 Dec": what each file is, so the team can pick the one that opens. Pure. */
const statementFiles = (files: EvidenceStatement['files']): StatementFile[] =>
   (files ?? []).map((f) => {
      const pdf = f.mime === 'application/pdf' || /\.pdf$/i.test(f.path);
      const dates = f.from && f.to ? ` · ${dayMonth(f.from)} to ${dayMonth(f.to)}` : '';
      return { path: f.path, mime: f.mime ?? undefined, label: `${pdf ? '📄 PDF' : '🖼️ Screenshot'}${dates}` };
   });

const lockLine = (s: EvidenceStatement): string | null => {
   if (s.unlock === 'typed') return '🔓 They gave the PDF password and the AI opened it. Older files can still ask you for one: we never save passwords.';
   if (s.unlock === 'standard') return '🔓 The AI opened the PDF with the app’s standard password. Older files can still ask you for one.';
   if (s.unlock === 'failed' || s.problems?.includes('locked')) return '🔒 The PDF is still locked. When they send the password in the chat, the AI types it in.';
   return null;
};

/** A statement-step history as a card: what it is, how long, money in, betting, and how helpful its length is. Pure. */
export function statementCard(s: EvidenceStatement): StatementCardModel {
   const days = Math.max(0, Math.round(s.days_covered ?? 0));
   const facts = [plural(days, 'day')];
   if (s.income_in_php != null) facts.push(`${pesos(s.income_in_php)} in (all money, not only pay)`);
   facts.push(`betting ${pesos(s.bet_total_php ?? 0)}`);
   let help: Help;
   if (s.status === 'complete' && days >= FULL_MONTH_DAYS) help = { level: 'strong', word: 'Strong', filled: 3, score: null, reason: null };
   else if (days >= 14) help = { level: 'some', word: 'Some help', filled: 2, score: null, reason: `only ${plural(days, 'day')}` };
   else help = { level: 'little', word: 'Little help', filled: 1, score: null, reason: `only ${plural(days, 'day')}` };
   const at = s.submitted_at ?? s.created_at ?? null;
   const app = s.source_app ? (APP[s.source_app] ?? capital(s.source_app)) : 'Bank';
   return { key: s.id ?? `${s.source_app ?? 'bank'}:${at ?? ''}:${days}:${s.status}`, title: `${app} statement`, facts, help, at, files: statementFiles(s.files), lock: lockLine(s) };
}

/** The statements that were read (complete or partial). Pure. */
export const readStatements = <S extends Pick<EvidenceStatement, 'status'>>(list: S[]): S[] =>
   list.filter((s) => s.status === 'complete' || s.status === 'partial');

// ── 4. Messenger pictures ────────────────────────────────────────────────────────────────────────────────────
export interface MessengerFile {
   id: string;
   kind: 'image' | 'file' | 'video';
   path: string | null;
   mime: string | null;
   size: number | null;
   skipped: string | null;
   category: string | null;
   sent_at: string;
   url: string | null;
}

export const INCOME_PICTURE: Record<string, string> = { proof_of_income: 'Income picture', work_or_business: 'Work photo' };
export const OTHER_PICTURE: Record<string, { label: string; one: string; many: string }> = {
   screenshot: { label: 'App screenshot', one: 'app screenshot', many: 'app screenshots' },
   payment_proof: { label: 'Repayment receipt', one: 'repayment receipt', many: 'repayment receipts' },
   document: { label: 'Bill or other document', one: 'bill or document', many: 'bills or documents' },
   id: { label: 'ID', one: 'ID', many: 'IDs' },
   unchecked: { label: 'Not sorted yet', one: 'not sorted yet', many: 'not sorted yet' },
   file: { label: 'File', one: 'file', many: 'files' },
   video: { label: 'Video (not saved)', one: 'video (not saved)', many: 'videos (not saved)' }
};
const ORDER = Object.keys(OTHER_PICTURE);
/**
 * Messenger pictures are saved as an income document some time after they arrive: at once, or hours later when the
 * borrower sent them in pieces (live 2026-12: sent 22:41, document saved 02:56). So a picture counts as read when a
 * document made from Messenger files was saved up to 12 hours after it (3 minutes of clock slack before).
 */
export const READ_ABOVE_MS = 12 * 3_600_000;
export const READ_SLACK_MS = 3 * 60_000;

/** Was an income document saved from Messenger files soon after this picture arrived? Pure. */
export const readAbove = (sentAt: string, docTimes: string[]): boolean => {
   const t = Date.parse(sentAt);
   return docTimes.some((d) => {
      const gap = Date.parse(d) - t;
      return gap >= -READ_SLACK_MS && gap <= READ_ABOVE_MS;
   });
};

const otherKey = (f: MessengerFile): string => {
   if (f.kind === 'video') return 'video';
   if (f.category && OTHER_PICTURE[f.category]) return f.category;
   if (!f.category) return f.kind === 'image' ? 'unchecked' : 'file';
   return 'file';
};

export type SortedMessenger = {
   income: Array<{ file: MessengerFile; label: string; readAbove: boolean }>;
   other: Array<{ file: MessengerFile; label: string }>;
   /** "4 app screenshots · 2 repayment receipts · 1 bill or document". */
   otherSummary: string;
};

/**
 * Every Messenger file lands in exactly one list: income pictures (proof_of_income, work_or_business) or the rest,
 * labelled. Nothing is dropped. Newest first. Pure.
 */
export function sortMessengerFiles(files: MessengerFile[], incomeDocTimes: string[]): SortedMessenger {
   const newest = [...files].sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at));
   const income: SortedMessenger['income'] = [];
   const other: SortedMessenger['other'] = [];
   const counts = new Map<string, number>();
   for (const f of newest) {
      if (f.kind !== 'video' && f.category && INCOME_PICTURE[f.category]) {
         income.push({ file: f, label: INCOME_PICTURE[f.category], readAbove: readAbove(f.sent_at, incomeDocTimes) });
         continue;
      }
      const key = otherKey(f);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      other.push({ file: f, label: OTHER_PICTURE[key].label });
   }
   const otherSummary = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
      .map(([key, n]) => `${n} ${n === 1 ? OTHER_PICTURE[key].one : OTHER_PICTURE[key].many}`)
      .join(' · ');
   return { income, other, otherSummary };
}
