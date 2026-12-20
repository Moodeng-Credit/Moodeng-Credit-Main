// SIGN-UP PAYROLL PATH, A CLIENT ABROAD (migration 20261220190000): the history they sent, looked at for the person
// deciding. Up to 2 money-in lines near the days they said, as printed, each marked when it names the service they
// picked, is in a foreign currency, or names the client. Information only, never a rule: this route always waits for a
// person (cards.ts payCheckState 'abroad'). Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted, ExtractedTransaction } from './incomeDocs.ts';
import {
   type AbroadCheck,
   type AbroadRoute,
   abroadRouteKey,
   type AbroadVia,
   type IntakeAnswers,
   type IntakeReads,
   isAbroad,
   onPayroll,
   validAbroad
} from './intakeCards.ts';
import { ownWords } from './intakePayroll.ts';
import { underOwnName } from './payRoute.ts';
import { senderOf } from './scanFacts.ts';

/** Their client-abroad answer, when this pre-screening is on the payroll path and they picked a client abroad; else null. Pure. */
export const abroadRouteOf = (answers: unknown, reads: unknown): AbroadRoute | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   if (!onPayroll(a, r) || !isAbroad(a)) return null;
   return validAbroad(a.abroad) ? a.abroad : null;
};

// The words each service prints on a GCash, Maya or bank line (a remittance: the big remittance companies too).
const VIA_TEXT: Record<AbroadVia, RegExp> = {
   wise: /\b(wise|transferwise)\b/i,
   paypal: /\bpay\s?pal\b/i,
   payoneer: /\bpayoneer\b/i,
   upwork: /\bupwork\b/i,
   remit: /\b(remit\w*|western union|moneygram|remitly|xoom|worldremit|lbc|cebuana|palawan|lhuillier|ria)\b/i,
   bank: /\b(swift|wire|telegraphic|tt|inward|foreign (?:transfer|remittance))\b/i
};
// A foreign amount printed on the line ("USD 480.00", "US$480", "$480", "EUR 300").
const FOREIGN = /\b(USD|US\$|EUR|GBP|AUD|CAD|SGD|NZD|JPY|HKD|AED)\b|\$\s?\d/i;
const DAY_MS = 86_400_000;
const isoDay = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null);
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Days apart from the nearest of their paydays in that month or the months either side (31 = the month's last day). */
const daysFromPayday = (day: string, paydays: number[]): number => {
   const t = Date.parse(`${day}T00:00:00Z`);
   const d = new Date(t);
   let best = Infinity;
   for (const shift of [-1, 0, 1]) {
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + shift;
      const yy = y + Math.floor(m / 12);
      const mm = ((m % 12) + 12) % 12;
      for (const p of paydays) {
         const pd = Date.UTC(yy, mm, Math.min(p, lastDayOf(yy, mm)));
         best = Math.min(best, Math.abs(Math.round((t - pd) / DAY_MS)));
      }
   }
   return best;
};
/** Near a payday: within 5 days either way (pay from abroad can take days to land, or come early). */
const NEAR_DAYS = 5;
const textOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>) => `${t.description ?? ''} ${t.source_text ?? ''}`;

/**
 * The line names the client (review A10): two or more words of the client's own (legal endings, common company words and
 * cities left out), all on the line as whole words; or one such word of 6 letters or more on the line as a whole word.
 * A short one-word client ("Mark") is never marked: it is in too many names ("MARK SANTOS"). Pure.
 */
export const namesClient = (client: string, text: string): boolean => {
   const own = [...new Set(ownWords(client))];
   if (!own.length || (own.length === 1 && own[0].length < 6)) return false;
   const words = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
   return own.every((w) => words.includes(` ${w} `));
};

/** The marks on one line: names the service, a foreign currency, names the client. Pure. */
export const abroadMarks = (
   route: Pick<AbroadRoute, 'via' | 'client'>,
   t: Pick<ExtractedTransaction, 'description' | 'source_text'>,
   docCurrency: string | null
): AbroadCheck['rows'][number]['marks'] => {
   const text = textOf(t);
   const marks: AbroadCheck['rows'][number]['marks'] = [];
   if (VIA_TEXT[route.via].test(text)) marks.push('service');
   if ((docCurrency ?? 'PHP').toUpperCase() !== 'PHP' || FOREIGN.test(text)) marks.push('foreign');
   if (namesClient(route.client, text)) marks.push('client');
   return marks;
};

/**
 * The lines for one history read (all its pages merged). Once or twice a month: money in within 5 days of a payday they
 * said, nearest first (then the closest amount); none = "nothing near those days". Every week or days that change: no
 * fixed days, the biggest money in. Never a line under their own name. idName = their own name when known. Pure.
 */
export const intakeAbroadCheck = (
   route: AbroadRoute,
   doc: Pick<Extracted, 'transactions' | 'currency' | 'holder_name'>,
   o: { idName?: string | null } = {}
): AbroadCheck => {
   const own = o.idName ?? doc.holder_name ?? null;
   const currency = (doc.currency ?? 'PHP').toUpperCase();
   const ins = (doc.transactions ?? []).filter((t) => t.amount > 0 && isoDay(t.date) && !underOwnName(t, own));
   const fixed = route.when === 'once' || route.when === 'twice';
   const picked = fixed
      ? ins
           .map((t) => ({ t, gap: daysFromPayday(isoDay(t.date) as string, route.days) }))
           .filter((x) => x.gap <= NEAR_DAYS)
           .sort((x, y) => x.gap - y.gap || Math.abs(x.t.amount - route.amount) - Math.abs(y.t.amount - route.amount))
           .map((x) => x.t)
      : [...ins].sort((x, y) => y.amount - x.amount);
   return {
      route: abroadRouteKey(route),
      near: fixed,
      rows: picked
         .slice(0, 2)
         .map((t) => ({
            date: isoDay(t.date) as string,
            amount: t.amount,
            sender: senderOf(t),
            currency,
            marks: abroadMarks(route, t, currency)
         }))
   };
};
