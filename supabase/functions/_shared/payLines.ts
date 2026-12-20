// SIGN-UP PAYROLL PATH, the money lines of a history as the pay check and its AI see them (review P2 / P3 / P7). A line's
// words are NEVER kept or sent as written: its sender becomes one token (the company they named, another company, a
// person's name, a masked name, a phone number, their own account, no sender printed), plus transaction-type words from
// a fixed list. Emails, runs of 4+ digits and any other free text are dropped. Server only, pure.
import type { ExtractedTransaction } from './incomeDocs.ts';
import { notIncomeRows } from './incomeDocs.ts';
import { bankOf } from './payLanding.ts';
import { senderMatches, underOwnName } from './payRoute.ts';
import { senderOf } from './scanFacts.ts';

export type SenderKind = 'company' | 'other_company' | 'person' | 'masked' | 'phone' | 'own' | 'none';

const textOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>) => `${t.description ?? ''} ${t.source_text ?? ''}`.replace(/\s+/g, ' ').trim();
const PHONE = /(?:\+?63|\b0)\s?9[\d*xX•]{2}[\s-]?[\d*xX•]{3}[\s-]?[\d*xX•]{4}\b/;
const MASKED = /[A-Za-z][*•●]{2,}|[*•●]{2,}[A-Za-z]/;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
/** Words that make a name read as a company. */
const COMPANY_WORD =
   /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|llp|plc|gmbh|pte|pty|services?|solutions?|payroll|bpo|outsourcing|philippines|phils?|group|holdings?|enterprises?|trading|international|global|technolog(?:y|ies)|tech|systems?|center|centre|consulting|management|resources|staffing|agency|industries|ventures|logistics|foods?|marketing|digital|media|studios?|partners?|associates|cooperative|coop|foundation|school|university|college|hospital|clinic|store|mart|shop)\b/i;
/** Channel and type words: a line made only of these has no sender. */
const NO_SENDER =
   /^(?:(?:received|receive|money|funds?|payment|transfer(?:red)?|fund|bank|instapay|pesonet|inward|remittance|payroll|salary|credit|memo|deposit|cash|in|via|from|to|gcash|maya|paymaya|express|send|sent|online|mobile|app|interbank|incoming|ibft|fast|wallet|account|acct|savings|atm|branch|otc|over|the|counter|ref|no|number)\s*)+$/i;
/** Transaction-type words the AI may see, as fixed tokens (never the line's own spelling). */
const TYPE_WORDS: Array<[RegExp, string]> = [
   [/\bpayroll\b/i, 'payroll'],
   [/\b(salary|sahod|sweldo|wages?)\b/i, 'salary'],
   [/\binstapay\b/i, 'instapay'],
   [/\bpesonet\b/i, 'pesonet'],
   [/\bcash[\s-]?in\b/i, 'cash in'],
   [/\bcash[\s-]?out\b/i, 'cash out'],
   [/\bbank\s+transfer\b|\binterbank\b|\bibft\b/i, 'bank transfer'],
   [/\bfund\s+transfer\b/i, 'fund transfer'],
   [/\breceived?\s+(money|gcash|maya|funds?)\b|\bmoney\s+received\b/i, 'received money'],
   [/\bsend\s+money\b/i, 'send money'],
   [/\bremittance\b|\bremit\b/i, 'remittance'],
   [/\bdeposit\b/i, 'deposit'],
   [/\bloans?\b|\blending\b|\bfinancing\b/i, 'loan'],
   [/\brefund\b/i, 'refund'],
   [/\breversal\b|\breversed\b/i, 'reversal'],
   [/\bcash\s?back\b|\brebate\b/i, 'cashback'],
   [/\binterest\b/i, 'interest'],
   [/\bbonus\b|\b13th\b/i, 'bonus'],
   [/\ballowance\b/i, 'allowance'],
   [/\bcommission\b/i, 'commission'],
   [/\bpay\s?out\b/i, 'payout'],
   [/\bbills?\s+pay(ment)?\b/i, 'bills payment'],
   [/\bgcash\b/i, 'gcash'],
   [/\bmaya\b|\bpaymaya\b/i, 'maya']
];
export const typeWords = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>): string[] => {
   const text = textOf(t);
   return [...new Set(TYPE_WORDS.filter(([re]) => re.test(text)).map(([, w]) => w))];
};
/** Another company's name for the AI and the team: letters only (emails and every digit dropped), 40 characters. */
export const cleanCompanyName = (s: string): string =>
   s
      .replace(EMAIL, ' ')
      .replace(/\d+/g, ' ')
      .replace(/[^\p{L}&.\-' ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
/** A person's name as the team sees it: "JO*** RA***" (never the whole name). */
export const maskName = (s: string): string =>
   s
      .replace(EMAIL, ' ')
      .split(/\s+/)
      .filter((w) => /\p{L}/u.test(w))
      .slice(0, 3)
      .map((w) => `${w.replace(/[^\p{L}]/gu, '').slice(0, 2).toUpperCase()}***`)
      .join(' ');
/** "2–4 words of letters" (initials allowed) with no company word: a person's name. */
const personLike = (s: string) => {
   const w = s.split(/\s+/).filter(Boolean);
   return w.length >= 2 && w.length <= 5 && w.every((x) => /^[\p{L}][\p{L}'.-]*$/u.test(x)) && !COMPANY_WORD.test(s);
};

/**
 * Who a line came from, as one kind: their own account (own name or the account they hold), the company they named
 * (payRoute senderMatches), a masked name, a phone number, a person's name, another company, or no sender printed (bank
 * and channel words only: "Instapay transfer", "Received from BPI", a bare payroll credit). shown = what the team may
 * see: a masked name ("JO*** RA***"), "a phone number", another company's cleaned name, or null.
 */
const wordsOf = (s: string) => s.toUpperCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
const ownWords = (own: string) => wordsOf(own);
export const senderKind = (
   t: Pick<ExtractedTransaction, 'description' | 'source_text'>,
   company: string | null,
   own: string | null
): { kind: SenderKind; shown: string | null } => {
   if (own && underOwnName(t, own)) return { kind: 'own', shown: null };
   if (company && senderMatches(company, t) === true) return { kind: 'company', shown: null };
   const text = textOf(t);
   const raw = senderOf(t);
   if (MASKED.test(raw ?? text)) return { kind: 'masked', shown: maskName((raw ?? text).replace(/[*•●]+/g, '')) || 'a masked name' };
   const s = (raw ?? '').replace(EMAIL, ' ').replace(PHONE, ' ').replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
   const letters = s.replace(/[^\p{L} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
   if (!letters) return PHONE.test(raw ?? text) ? { kind: 'phone', shown: 'a phone number' } : { kind: 'none', shown: null };
   // Their own name after words payRoute.ts underOwnName does not read ("Cash in from RIZA MAKABAYAN"): their own money.
   if (own && ownWords(own).length >= 2 && ownWords(own).every((w) => wordsOf(letters).includes(w))) return { kind: 'own', shown: null };
   if (NO_SENDER.test(letters) || bankOf(letters)) return { kind: 'none', shown: null };
   if (personLike(letters)) return { kind: 'person', shown: maskName(letters) };
   return { kind: 'other_company', shown: cleanCompanyName(letters) || null };
};
/** The token the AI sees for a sender kind. */
export const senderToken = (k: { kind: SenderKind; shown: string | null }): string =>
   k.kind === 'company'
      ? '[the company they named]'
      : k.kind === 'other_company'
        ? `[another company: ${cleanCompanyName(k.shown ?? '') || 'unnamed'}]`
        : k.kind === 'person'
          ? "[a person's name]"
          : k.kind === 'masked'
            ? '[a masked name]'
            : k.kind === 'phone'
              ? '[a phone number]'
              : k.kind === 'own'
                ? '[their own account]'
                : '[no sender printed]';

/** A loan paid out or a reversal: never pay (the refs payRoute.ts moneyIn leaves out: "T1" = the first line). */
export const notPayLines = (tx: ExtractedTransaction[]): Set<ExtractedTransaction> => {
   const refs = new Set(notIncomeRows(tx).filter((x) => x.kind === 'loan' || x.kind === 'reversal').flatMap((x) => x.refs));
   return new Set(tx.filter((_, i) => refs.has(`T${i + 1}`)));
};
