// Facts worked out in code from the FULL copy of one document read (document_scans.extracted, George 2026-12-07:
// "scanned first, everything taken in as a copy, then analysed"). Saved next to the copy as document_scans.facts.
// Later follow-up questions read these instead of the reader:
//   top_in    "₱8,400 came in on Nov 15 from [sender]. Who is that?"
//   cash_in   "You put in ₱5,000 cash on Nov 20. Where was it from?"
//   payslip   "₱1,800 goes to [SSS loan] each payday. Still paying it?" (deductions labelled by kind)
//   senders / months_with_pay / sss / payslip.hire_date / ytd_gross   the "held this job 4+ months" cross-check
// Pure: no I/O, deterministic, never throws (odd input gives empty facts). Money as numbers, dates YYYY-MM-DD.
// Server-only; nothing here decides, scores or changes what a borrower sees.
import { isLoanLine } from './deductionType.ts';
import { nameLevel } from './nameLevel.ts';
import { oneTimeLines } from './oneTimePay.ts';
import { type Payslip, slipPeriod } from './payslipMath.ts';
import type { Slip } from './payslipMonth.ts';
import { cameBack } from './cameBack.ts';
import { type UnnamedRun, unnamedRuns } from './unnamedPays.ts';
import { type WebRun, webRuns } from './webPays.ts';

/**
 * The parts of a read (incomeDocs.ts Extracted) the facts are worked out from. Written out here, not imported, so the
 * admin page can use isCashIn / hireDateOf without type-checking the server-only files incomeDocs.ts pulls in.
 */
type Extracted = {
   doc_type: string;
   currency?: string | null;
   holder_name: string | null;
   period_start: string | null;
   period_end: string | null;
   payslip: Payslip | null;
   slips?: Slip[] | null;
   fields: Array<{ key: string; label: string; value: string }>;
   transactions: Array<{ date: string; description: string; amount: number; source_text: string }>;
};

export type DeductionKind = 'tax_contribution' | 'loan_advance' | 'other';
/** One payslip of several: the same words as `payslip`. */
export type PayslipFacts = Omit<NonNullable<ScanFacts['payslip']>, 'hire_date' | 'ytd_gross'>;
export type ScanFacts = {
   /** Up to 5 largest incoming rows that are not the holder putting in their own money. */
   top_in: Array<{ php: number; date: string | null; sender: string | null; text: string }>;
   /** Up to 5 largest rows that are the holder putting money in themselves (cash in, over the counter, own account). */
   cash_in: Array<{ php: number; date: string | null; text: string; via: string | null }>;
   /** Money in per sender (cash-ins left out), top 8 by total. months = YYYY-MM of each month it shows up. */
   senders: Array<{ sender: string; total_php: number; count: number; months: string[] }>;
   /** The sender seen in the most months (2+), and those months: who looks like the payer. */
   pay_sender: string | null;
   months_with_pay: string[];
   payslip: null | {
      employer: string | null;
      gross_pay: number | null;
      net_pay: number | null;
      /** 13th month and bonuses inside the pay above: not part of a normal month (oneTimePay.ts). Absent = none, or an older read. */
      one_time_pay?: Array<{ label: string; amount: number }>;
      total_deductions: number | null;
      deductions: Array<{ label: string; amount: number; kind: DeductionKind }>;
      hire_date: string | null;
      ytd_gross: number | null;
      period_start: string | null;
      period_end: string | null;
   };
   /** Every payslip of a send with several, each with its own deductions (George 2027-01-02). `payslip` above is the newest. Absent = one, or an older read. */
   payslips?: PayslipFacts[];
   sss: null | { employer: string | null; months: number; first: string | null; last: string | null };
   /** The same round amount to a QR code with no name, 3 times or more on one day (unnamedPays.ts). Only when there is one. */
   unnamed_pays?: UnnamedRun[];
   /** "Web Pay" with no name, 3 times or more on one day or in one week (webPays.ts). Team only. Only when there is one. */
   web_pays?: WebRun[];
};

export const EMPTY_FACTS: ScanFacts = { top_in: [], cash_in: [], senders: [], pay_sender: null, months_with_pay: [], payslip: null, sss: null };

const round2 = (n: number) => Math.round(n * 100) / 100;
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** A date as YYYY-MM-DD, only when it is a real day between 1950 and 2100: "2024-13-45", "2024-02-31" and year 0202 are no date. */
const isoDay = (v: unknown): string | null => {
   const day = /^(\d{4}-\d{2}-\d{2})/.exec(str(v).trim())?.[1];
   if (!day || day < '1950' || day >= '2101') return null;
   const at = new Date(`${day}T00:00:00Z`);
   return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : null;
};
const isoMonth = (v: unknown): string | null => isoDay(v)?.slice(0, 7) ?? null;
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Letters and digits only, lower case, for comparing names. */
const squash = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

// ── Who sent it ────────────────────────────────────────────────────────────────────────────────────────────
// Same idea as intakeRead.senderLabel (which feeds IntakeRead and stays as it is), extended: "… from X" anywhere
// in the line, bank payroll wording, reference numbers and masked phone numbers trimmed, original casing kept,
// and null (not 'unknown') when no sender can be found.
const LEAD =
   /^(?:received(?:\s+(?:gcash|money|maya|payment|funds))?|receive money|money received|transfer(?:red)?|fund transfer|bank transfer|instapay(?:\s+transfer)?|pesonet(?:\s+transfer)?|inward remittance|remittance|payroll(?:\s+credit)?|salary(?:\s+credit)?|credit(?:\s+memo)?)\b\s*(?:from|fr|frm|-|:)?\s*/i;
const FROM = /\b(?:from|frm|fr\.)\s*[:\-]?\s+(.+)$/i;
const REF_TAIL = /\s*(?:\bref(?:erence)?\.?\s*(?:no\.?|number|#)?\s*[:#]?\s*[\w-]+.*|\btxn\s*(?:id|no\.?)?\s*[:#]?\s*[\w-]+.*)$/i;
const PHONE = /(?:\+?63|\b0)\s?9[\d*xX•]{2}[\s-]?[\d*xX•]{3}[\s-]?[\d*xX•]{4}\b/g;
const MASKED_ACCT = /(?:^|\s)(?:[*xX•]{2,}[\d*xX•-]*\d{2,}|\d{2,}[*xX•]{2,}[\d*xX•-]*)(?=\s|$)/g;

/** The other party of a money-in row, from its description (then its printed text), or null. Pure. */
export const senderOf = (t: { description?: unknown; source_text?: unknown }): string | null => {
   for (const raw of [str(t.description), str(t.source_text)]) {
      const line = clean(raw);
      if (!line) continue;
      let rest: string | null = null;
      const from = FROM.exec(line);
      if (from) rest = from[1];
      else {
         const stripped = line.replace(LEAD, '');
         if (stripped !== line) rest = stripped;
      }
      if (rest == null) continue;
      let s = rest
         .split(/\s+to\s+/i)[0]
         .replace(REF_TAIL, '')
         .replace(/\s+(?:on\s+)?\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?.*$/, '')
         .replace(/\s+[+-]?₱?\s?[\d,]+\.\d{2}.*$/, '');
      const noPhone = clean(s.replace(PHONE, ' ').replace(MASKED_ACCT, ' '));
      // Keep the phone when it is all there is (an unnamed GCash sender).
      if (/[A-Za-z]{2,}/.test(noPhone)) s = noPhone;
      s = clean(s).replace(/^[\s\-:,.]+|[\s\-:,.]+$/g, '');
      if (!/[A-Za-z0-9]/.test(s)) continue;
      return s.slice(0, 40).trim();
   }
   return null;
};

// ── The holder's own money going in ────────────────────────────────────────────────────────────────────────
const CASH_IN =
   /\bcash[\s-]?in\b|\bcash\s+deposit\b|\bdeposit\s+(?:over\s+the\s+counter|otc)\b|\bover[\s-]the[\s-]counter\b|\botc\s+deposit\b|\bfrom\s+(?:my\s+)?own\s+account\b|\bown[\s-]account\b|\bself[\s-]transfer\b|\btransfer\s+from\s+(?:my\s+)?(?:savings|own)\b/i;
const CHANNELS: Array<[RegExp, string]> = [
   [/7[\s-]?eleven|7-11|\b711\b/i, '7-Eleven'],
   [/cebuana/i, 'Cebuana'],
   [/palawan/i, 'Palawan'],
   [/m\.?\s?lhuillier|mlhuillier/i, 'M Lhuillier'],
   [/bayad\s*cent(er|re)|\bbayad\b/i, 'Bayad Center'],
   [/tambunting/i, 'Tambunting'],
   [/\brd\s+pawnshop/i, 'RD Pawnshop'],
   [/villarica/i, 'Villarica'],
   [/ministop/i, 'Ministop'],
   [/family\s*mart/i, 'FamilyMart'],
   [/lawson/i, 'Lawson'],
   [/puregold/i, 'Puregold'],
   [/robinsons/i, 'Robinsons'],
   [/\bsm\b|sm\s+(?:store|supermarket|bills)/i, 'SM'],
   [/touchpay|touch\s*pay/i, 'TouchPay'],
   [/ecpay/i, 'ECPay'],
   [/over[\s-]the[\s-]counter|\botc\b/i, 'Over the counter']
];
const BANK =
   /\b(?:bank|instapay|pesonet|bpi|bdo|unionbank|metrobank|landbank|security\s*bank|rcbc|pnb|china\s*bank|eastwest|psbank|gotyme|seabank|maribank|cimb|tonik|ing|aub)\b/i;

const sameName = (a: string, b: string) => {
   const x = squash(a).split(' ').filter((w) => w.length > 1);
   const y = squash(b).split(' ').filter((w) => w.length > 1);
   if (x.length < 2 || y.length < 2) return false;
   const [short, long] = x.length <= y.length ? [x, y] : [y, x];
   return short.every((w) => long.includes(w));
};

/** Where a cash-in was made ("7-Eleven", "Bank transfer"), or null. Pure. */
export const viaOf = (text: string): string | null => {
   for (const [re, label] of CHANNELS) if (re.test(text)) return label;
   if (BANK.test(text)) return 'Bank transfer';
   const m = /\b(?:via|thru|through)\s+([A-Za-z0-9][\w .&'-]{1,28})/i.exec(text);
   return m ? clean(m[1]).slice(0, 30) : null;
};

/** Is this money-in row the holder putting in their own money? Pure. */
export const isCashIn = (t: { description?: unknown; source_text?: unknown }, holders: string[]): boolean => {
   const text = `${str(t.description)} ${str(t.source_text)}`;
   if (CASH_IN.test(text)) return true;
   const sender = senderOf(t);
   return !!sender && holders.some((h) => sameName(sender, h));
};

// ── Payslip deductions ─────────────────────────────────────────────────────────────────────────────────────
// Loans first: "SSS Loan" and "Pag-IBIG Loan" are loans, not contributions.
const LOAN =
   /\bloans?\b|\bsal(?:ary)?\.?\s*loan|\bcalamity\b|\bcash\s*adv(?:ance)?\.?|\badvances?\b|(?:^|[^a-z])c\.?\s?\/?\s?a\.?(?:$|[^a-z])|\bvale\b|\bamorti[sz]ation\b|\bamort\.?(?:$|[^a-z])|\bmpl\b|\butang\b|\bpautang\b/i;
// Voluntary savings, not a contribution.
const SAVINGS = /\bmp2\b|\bsavings?\b|\bshare\s*capital\b/i;
const TAX =
   /\bsss\b|\bphil\s*health\b|\bphic\b|\bpag[\s-]?ibig\b|\bhdmf\b|\bwithholding\b|\bw[\s/-]?tax\b|\bwht\b|\btax(?:es)?\b|\bbir\b|\bcontributions?\b|\bpremiums?\b|\bgovernment\b|\bgov'?t\b|\bstatutory\b|\bmandatory\b|\bec\b/i;

/** A payslip deduction line, by its label: tax or government contribution, a loan or advance, or other. Pure. */
export const deductionKind = (label: unknown): DeductionKind => {
   const s = clean(str(label));
   if (!s) return 'other';
   // Also what the other screens call a loan: a bank, a lender, "SLOAN", "MP Ln" (deductionType.ts).
   if (LOAN.test(s) || isLoanLine(s)) return 'loan_advance';
   if (SAVINGS.test(s)) return 'other';
   if (TAX.test(s)) return 'tax_contribution';
   return 'other';
};

// ── SSS contributions record ───────────────────────────────────────────────────────────────────────────────
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
/** The YYYY-MM a field names ("2026-10", "Oct 2026", "October 2026", "10/2026", "2026/10"), or null. Pure. */
export const monthOfText = (text: string): string | null => {
   const t = text.toLowerCase();
   let m = /\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/.exec(t);
   if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
   m = /\b(0?[1-9]|1[0-2])[-/](20\d{2})\b/.exec(t);
   if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
   m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s,-]*(20\d{2})\b/.exec(t);
   if (m) return `${m[2]}-${MONTHS[m[1]]}`;
   m = /\b(20\d{2})[\s,-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t);
   if (m) return `${m[1]}-${MONTHS[m[2]]}`;
   return null;
};
const NOT_A_MONTH = /employer|name|address|number|\bno\b|\bid\b|period|total|member|sss_?no|account/i;
const monthsBetween = (a: string, b: string) => {
   const [ya, ma] = a.split('-').map(Number);
   const [yb, mb] = b.split('-').map(Number);
   return (yb - ya) * 12 + (mb - ma) + 1;
};

const sssFacts = (doc: Extracted): ScanFacts['sss'] => {
   const fields = Array.isArray(doc.fields) ? doc.fields : [];
   const employerField = fields.find((f) => /employer/i.test(`${str(f?.key)} ${str(f?.label)}`) && str(f?.value).trim());
   const months = new Set<string>();
   for (const f of fields) {
      const head = `${str(f?.key)} ${str(f?.label)}`;
      if (NOT_A_MONTH.test(head) && !/contribution|month/i.test(head)) continue;
      const m = monthOfText(head) ?? monthOfText(str(f?.value));
      if (m) months.add(m);
   }
   const sorted = [...months].sort();
   if (sorted.length) return { employer: employerField ? clean(str(employerField.value)).slice(0, 80) : null, months: sorted.length, first: sorted[0], last: sorted[sorted.length - 1] };
   // No month per field: the period the reader gave (first and last month shown), counted inclusive.
   const first = isoMonth(doc.period_start);
   const last = isoMonth(doc.period_end);
   const span = first && last && last >= first ? monthsBetween(first, last) : first || last ? 1 : 0;
   return { employer: employerField ? clean(str(employerField.value)).slice(0, 80) : null, months: span, first: first ?? last, last: last ?? first };
};

// ── Payslip ────────────────────────────────────────────────────────────────────────────────────────────────
const HIRE_FIELD = /date\s*hired|hire\s*date|hired\s*on|date\s*of\s*(?:hire|employment)|employment\s*date|date\s*started|start\s*date|date_hired|hire_date/i;

/** A label that holds the words above but is no first day at work: an end date, the certificate's own date, a project, regularisation. */
const NOT_HIRE_FIELD = /\b(?:end(?:ed|s)?|until|certificate|issued?|project|regulari[sz]ation|regulari[sz]ed|separation|resign(?:ed|ation)?|birth)\b/i;
const manilaToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

/**
 * A printed hire / start date on any document (a payslip's date hired, a certificate of employment's start date):
 * the payslip's own field first, then any field labelled like one. YYYY-MM-DD or null; never an impossible day or one
 * after `today` (the Manila day). Never throws.
 */
export const hireDateOf = (doc: Pick<Extracted, 'payslip' | 'fields'> | null | undefined, today = manilaToday()): string | null => {
   try {
      if (!doc || typeof doc !== 'object') return null;
      const past = (v: unknown) => {
         const day = isoDay(v);
         return day && day <= today ? day : null;
      };
      const own = doc.payslip && typeof doc.payslip === 'object' ? past(doc.payslip.hire_date) : null;
      if (own) return own;
      for (const f of Array.isArray(doc.fields) ? doc.fields : []) {
         const head = `${str(f?.key)} ${str(f?.label)}`;
         const day = HIRE_FIELD.test(head) && !NOT_HIRE_FIELD.test(head.replace(/_/g, ' ')) ? past(f?.value) : null;
         if (day) return day;
      }
      return null;
   } catch {
      return null;
   }
};

type Lines = ReadonlyArray<{ label: string; amount: number }> | null | undefined;
/** Every line, else the block subtotals. */
const deductionsOf = (every: Lines, blocks: Lines): NonNullable<ScanFacts['payslip']>['deductions'] =>
   (Array.isArray(every) && every.length ? every : Array.isArray(blocks) ? blocks : [])
      .map((x) => ({ label: clean(str(x?.label)).slice(0, 60), amount: num(x?.amount) }))
      .filter((x): x is { label: string; amount: number } => x.amount != null && x.amount > 0)
      .map((x) => ({ label: x.label, amount: round2(x.amount), kind: deductionKind(x.label) }));
const oneTimeFacts = (lines: Parameters<typeof oneTimeLines>[0]) =>
   oneTimeLines(lines).map((x) => ({ label: clean(str(x.label)).slice(0, 60), amount: round2(x.amount) }));

/** A send can hold a payslip for each payday of some months: more than this is not one person's pay. */
const MAX_PAYSLIPS = 12;
const payslipsFacts = (doc: Extracted): PayslipFacts[] => {
   const slips = doc.doc_type === 'payslip' && Array.isArray(doc.slips) ? doc.slips : [];
   if (slips.length < 2) return [];
   return slips.slice(0, MAX_PAYSLIPS).map((s) => {
      const oneTime = oneTimeFacts(s.one_time_pay);
      return {
         employer: s.employer ? clean(str(s.employer)).slice(0, 80) : null,
         gross_pay: num(s.gross_pay),
         net_pay: num(s.net_pay),
         ...(oneTime.length ? { one_time_pay: oneTime } : {}),
         total_deductions: num(s.total_deductions),
         // The lines themselves or nothing: block subtotals would pass for lines, and push out a copy that has them.
         deductions: deductionsOf(s.deduction_lines, null),
         period_start: isoDay(s.period_start),
         period_end: isoDay(s.period_end)
      };
   });
};

const payslipFacts = (doc: Extracted): ScanFacts['payslip'] => {
   const p = doc.payslip;
   if (!p || typeof p !== 'object') return null;
   const deductions = deductionsOf(p.deduction_lines, p.deduction_sections);
   const oneTime = oneTimeFacts(p.one_time_pay);
   const period = slipPeriod(doc);
   return {
      employer: p.employer ? clean(str(p.employer)).slice(0, 80) : null,
      gross_pay: num(p.gross_pay),
      net_pay: num(p.net_pay),
      ...(oneTime.length ? { one_time_pay: oneTime } : {}),
      total_deductions: num(p.total_deductions),
      deductions,
      hire_date: hireDateOf(doc),
      ytd_gross: num(p.ytd_gross),
      period_start: isoDay(period.period_start),
      period_end: isoDay(period.period_end)
   };
};

/** Pesos only, and never from a history in another person's name. */
const unnamedFacts = (doc: Extracted, holderName: string | null | undefined): Pick<ScanFacts, 'unnamed_pays' | 'web_pays'> => {
   if (!/^php$/i.test(str(doc.currency) || 'PHP') || nameLevel(doc.holder_name, holderName) === 'different') return {};
   const runs = unnamedRuns(doc.transactions).slice(0, 12);
   const web = webRuns(doc.transactions).slice(0, 12);
   return { ...(runs.length ? { unnamed_pays: runs } : {}), ...(web.length ? { web_pays: web } : {}) };
};

// ── All of it ──────────────────────────────────────────────────────────────────────────────────────────────
type Row = { php: number; date: string | null; text: string; sender: string | null; cashIn: boolean; via: string | null; i: number };
const biggestFirst = (a: Row, b: Row) => b.php - a.php || str(a.date).localeCompare(str(b.date)) || a.i - b.i;

/** The facts for one read. holderName: the account's real name, besides the name printed on the document. Pure. */
export const scanFacts = (doc: Extracted | null | undefined, opts: { holderName?: string | null } = {}): ScanFacts => {
   try {
      if (!doc || typeof doc !== 'object') return { ...EMPTY_FACTS };
      const holders = [doc.holder_name, opts.holderName].filter((h): h is string => typeof h === 'string' && h.trim().length > 1);
      const rows: Row[] = (Array.isArray(doc.transactions) ? doc.transactions : [])
         .map((t, i) => ({ t, i, amount: num(t?.amount) }))
         .filter((x): x is { t: Extracted['transactions'][number]; i: number; amount: number } => x.amount != null && x.amount > 0 && !cameBack({ amount: x.amount, description: x.t.description }))
         .map(({ t, i, amount }) => {
            const text = clean(str(t.source_text) || str(t.description)).slice(0, 120);
            const cashIn = isCashIn(t, holders);
            return { php: round2(amount), date: isoDay(t.date), text, sender: cashIn ? null : senderOf(t), cashIn, via: cashIn ? viaOf(`${str(t.description)} ${str(t.source_text)}`) : null, i };
         });
      const incoming = rows.filter((r) => !r.cashIn);
      const top_in = [...incoming].sort(biggestFirst).slice(0, 5).map((r) => ({ php: r.php, date: r.date, sender: r.sender, text: r.text }));
      const cash_in = rows.filter((r) => r.cashIn).sort(biggestFirst).slice(0, 5).map((r) => ({ php: r.php, date: r.date, text: r.text, via: r.via }));

      const by = new Map<string, { sender: string; total: number; count: number; months: Set<string>; first: number }>();
      for (const r of incoming) {
         if (!r.sender) continue;
         const key = squash(r.sender);
         if (!key) continue;
         const g = by.get(key) ?? { sender: r.sender, total: 0, count: 0, months: new Set<string>(), first: r.i };
         g.total += r.php;
         g.count += 1;
         if (r.date) g.months.add(r.date.slice(0, 7));
         by.set(key, g);
      }
      const groups = [...by.values()];
      const senders = [...groups]
         .sort((a, b) => b.total - a.total || a.first - b.first)
         .slice(0, 8)
         .map((g) => ({ sender: g.sender, total_php: round2(g.total), count: g.count, months: [...g.months].sort() }));
      const payer = [...groups].filter((g) => g.months.size >= 2).sort((a, b) => b.months.size - a.months.size || b.total - a.total || a.first - b.first)[0] ?? null;

      const payslips = payslipsFacts(doc);
      return {
         top_in,
         cash_in,
         senders,
         pay_sender: payer?.sender ?? null,
         months_with_pay: payer ? [...payer.months].sort() : [],
         payslip: payslipFacts(doc),
         ...(payslips.length ? { payslips } : {}),
         sss: doc.doc_type === 'sss_contributions' ? sssFacts(doc) : null,
         ...unnamedFacts(doc, opts.holderName)
      };
   } catch {
      return { ...EMPTY_FACTS };
   }
};
