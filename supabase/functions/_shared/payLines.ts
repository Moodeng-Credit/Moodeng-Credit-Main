// SIGN-UP PAYROLL PATH, the money lines of a history as the pay check and its AI see them (review P2 / P3 / P7, R2 / R6).
// A line's words are NEVER kept or sent as written: its sender becomes one token (the company they named, another
// company, a person's name, a masked name, a phone or account number, a betting site, a shop, their own account, no
// sender printed), plus transaction-type words from a fixed list, read only from the bank's own words for the line.
// Server only, pure.
import type { ExtractedTransaction } from './incomeDocs.ts';
import { notIncomeRows } from './incomeDocs.ts';
import { senderMatches, underOwnName } from './payRoute.ts';
import { matchGambling } from './intakeInterviewSignals.ts';
import { senderOf } from './scanFacts.ts';

export type SenderKind = 'company' | 'other_company' | 'person' | 'masked' | 'phone' | 'number' | 'gambling' | 'shop' | 'own' | 'none';

const textOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>) => `${t.description ?? ''} ${t.source_text ?? ''}`.replace(/\s+/g, ' ').trim();
const MASKED = /[A-Za-z][*•●]{2,}|[*•●]{2,}[A-Za-z]/;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
/** Words that make a name read as a company. */
const COMPANY_WORD =
   /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|llp|plc|gmbh|pte|pty|services?|solutions?|payroll|bpo|outsourcing|philippines|phils?|group|holdings?|enterprises?|trading|international|global|technolog(?:y|ies)|tech|systems?|center|centre|consulting|management|resources|staffing|agency|industries|ventures|logistics|foods?|marketing|digital|media|studios?|partners?|associates|cooperative|coop|foundation|school|university|college|hospital|clinic|store|mart|shop)\b/i;
/** Legal-form words only ("BDO Unibank, Inc." is a bank with its legal form, nobody else). */
const LEGAL_ONLY = /^(?:(?:inc|incorporated|corp|corporation|co|company|ltd|limited|llc|the|of|and|philippines|philippine|phils?|ph|bank|banking|unibank|savings|trust)\s*)+$/i;
/** Banks and wallets as printed, with the words that go with their names (payLanding.ts BANK_ALIASES, spelled out). */
const BANK_NAME =
   /\b(?:bank\s+of\s+the\s+philippine\s+islands|bpi(?:\s+family)?|banco\s+de\s+oro|bdo(?:\s+(?:unibank|network\s+bank))?|metro\s?bank|metropolitan\s+bank(?:\s+and\s+trust)?|mbtc|philippine\s+national\s+bank|pnb|rizal\s+commercial\s+banking(?:\s+corp(?:oration)?)?|rcbc|diskartech|land\s?bank(?:\s+of\s+the\s+philippines)?|lbp|union\s?bank(?:\s+of\s+the\s+philippines)?|ubp|security\s?bank|sec\s?bank|east\s?west(?:\s+bank)?|ewb|komo|china\s?bank(?:ing\s+corp(?:oration)?)?|cbc|gcash|g-cash|gxi|gxchange|globe\s+fintech|gsave|pay\s?maya|maya(?:\s+(?:bank|wallet|savings))?|seabank|gotyme|go\s?tyme|cimb|tonik|ing|psbank|aub|robinsons\s+bank|sterling\s+bank|bank)\b/gi;
/** Channel and transaction-type words: a line made only of these (and bank names) has no sender. */
const CHANNEL =
   /\b(?:received?|receiving|money|funds?|payments?|transfer(?:red|s)?|instapay|pesonet|inward|outward|remittance|remit|payroll|salary|credit(?:ed)?|memo|deposit(?:ed)?|cash|in|via|from|fr|frm|to|thru|through|express|send|sent|online|mobile|app|interbank|incoming|ibft|fast|wallet|e-?wallet|account|acct|acc|savings|sa|ca|atm|branch|otc|over|the|counter|ref(?:erence)?|no|nos|number|trace|txn|transaction|trans|id|type|sender|beneficiary|by|for|and|of|ft|cr|inw|php|peso|pesos|amount|amt|dr|cr|qr|ph|p2p|bills?|payment|pay)\b/gi;
/** Shops and wallets of shops: money back from a shop is not pay. */
const SHOP = /\b(shopee\s?pay|shopee|lazada|laz\s?pay|grab\s?pay|grab|foodpanda|tiktok\s?shop|amazon|zalora|alipay|wechat\s?pay)\b/i;
/** Text after these is what the sender typed (a note), never the bank's own words. */
const NOTE = /\b(?:note|notes|message|msg|remarks?|purpose|memo|description|desc|comment|details)\s*[:\-]/i;
const cutNote = (s: string) => {
   const m = NOTE.exec(s);
   return m ? s.slice(0, m.index) : s;
};
const LEAD =
   /^(?:received(?:\s+(?:gcash|money|maya|payment|funds))?|receive money|money received|transfer(?:red)?|fund transfer|bank transfer|instapay(?:\s+transfer)?|pesonet(?:\s+transfer)?|inward remittance|remittance|payroll(?:\s+credit)?|salary(?:\s+credit)?|credit(?:\s+memo)?|cash\s?in|deposit)\b\s*(?:from|fr|frm|-|:)?\s*/i;
const FROM = /\b(?:from|frm|fr\.)\s*[:\-]?\s+/i;
/** A line split in two: the bank's own words before the sender (its lead-in, the transaction type), and the sender part. */
const splitLine = (raw: string): { lead: string; rest: string } => {
   const line = raw.replace(/\s+/g, ' ').trim();
   const from = FROM.exec(line);
   if (from) return { lead: line.slice(0, from.index), rest: line.slice(from.index + from[0].length) };
   const lead = LEAD.exec(line);
   if (lead) return { lead: lead[0], rest: line.slice(lead[0].length) };
   return { lead: '', rest: line };
};
/** References, dates, times and amounts: never a sender. */
const dropNoise = (s: string) =>
   s
      .replace(/\b(?:ref(?:erence)?|trace|txn|trans(?:action)?|conf(?:irmation)?|invoice|inv)\.?\s*(?:no\.?|nos\.?|number|id|code|#)?\s*[:#.]?\s*[\w-]*\d[\w-]*/gi, ' ')
      .replace(/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}\b/g, ' ')
      .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s+\d{4})?\b/gi, ' ')
      .replace(/\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?\b/gi, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s?(?:am|pm)?\b/gi, ' ')
      .replace(/(?:₱|\bphp\b|\bp\b)\s?[\d,]+(?:\.\d{1,2})?/gi, ' ')
      .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?\b/g, ' ')
      .replace(/\b\d+\.\d{2}\b/g, ' ');
/** A phone in any way it is printed: "0917 123 4567", "(0917) 123 4567", "+63-917-123-4567", "917 123 4567", "02 8123 4567". */
const PHONE_RUN = /\+?\(?\d[\d\s().-]{5,}\d\)?/g;
const digitsOf = (s: string) => s.replace(/\D/g, '');
/** A run of digits that is a bank's reference (12+ digits that are no Philippine mobile number), not a sender. */
const isReference = (d: string) => d.length >= 12 && !/^(?:63|0)?9\d{9}$/.test(d);
const isPhone = (d: string) => /^(?:63|0)?9\d{9}$/.test(d) || /^(?:0?2|0?[3-8]\d)\d{7,8}$/.test(d);

/** What is left of a sender part once bank and wallet names and channel words are taken out. Pure. */
const residueOf = (rest: string): { email: boolean; phone: boolean; number: boolean; letters: string } => {
   let s = cutNote(rest).split(/\s+to\s+/i)[0];
   const email = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(s);
   s = s.replace(EMAIL, ' ');
   s = dropNoise(s);
   let phone = false;
   let number = false;
   // Masked numbers ("****4567", "0917***4567", "XXXX-1234"): an account or a phone, someone's.
   s = s.replace(/[*xX•●]{2,}[\s-]?\d{2,}|\d{2,}[*xX•●]{2,}[\d*xX•●-]*/g, () => {
      number = true;
      return ' ';
   });
   s = s.replace(PHONE_RUN, (m) => {
      const d = digitsOf(m);
      if (d.length < 4) return m;
      if (isPhone(d)) phone = true;
      else if (!isReference(d)) number = true;
      return ' ';
   });
   // Any other run of 4+ digits: an account-number tail (a reference was taken out above).
   s = s.replace(/\d{4,}/g, (m) => {
      if (!isReference(m)) number = true;
      return ' ';
   });
   const letters = s
      .replace(BANK_NAME, ' ')
      .replace(CHANNEL, ' ')
      .replace(/[^\p{L}' ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
   return { email, phone, number, letters };
};
/** Another company's name for the team (never the AI): letters only (emails and every digit dropped), 40 characters. */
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
/**
 * Review R6: the bank's own words for a line (its transaction type), never what the sender typed. The statements we read
 * have no separate type field, so it is the lead-in before the sender ("PAYROLL CREDIT", "Instapay transfer from …"),
 * or the whole line when no sender is printed at all; never the sender part, never text after "note:", "message:" … .
 * Pure.
 */
export const bankWords = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>): string => {
   const out: string[] = [];
   for (const raw of [t.description, t.source_text]) {
      const line = cutNote(String(raw ?? ''));
      if (!line.trim()) continue;
      const { lead, rest } = splitLine(line);
      const r = residueOf(rest);
      // Nothing of a sender in the rest: the whole line is the bank's.
      out.push((!r.letters && !r.email && !r.phone && !r.number ? `${lead} ${rest}` : lead).replace(/\s+/g, ' ').trim());
   }
   return [...new Set(out.filter(Boolean))].join(' ');
};
export const typeWords = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>): string[] => {
   const text = bankWords(t);
   return [...new Set(TYPE_WORDS.filter(([re]) => re.test(text)).map(([, w]) => w))];
};
/** Review R4 / R6: a payroll word in the bank's own words for the line (never in a note), and not a betting site. Pure. */
const PAY_WORD = /\b(payroll|salary|sahod|sweldo|wages?|pay\s?out)\b/i;
export const payWordOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>): boolean => PAY_WORD.test(bankWords(t)) && !matchGambling(textOf(t));

const wordsOf = (s: string) => s.toUpperCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
const RANK_KIND: Record<SenderKind, number> = { person: 6, masked: 5, phone: 5, number: 5, other_company: 4, gambling: 3, shop: 3, company: 2, own: 1, none: 0 };
/**
 * Who a line came from, as one kind (review R2: "when unsure, it is a person"): their own account (own name or the
 * account they hold), the company they named (payRoute senderMatches), a betting site, a shop, a masked name, a phone
 * number, an account number, an email or any name-like word left (a person), another company (a name with a company
 * word), or no sender printed: ONLY when nothing name-like, number-like or email-like is left once bank and wallet names,
 * channel words, references, dates and amounts are taken out ("Instapay transfer", "Received from BPI", a bare payroll
 * credit). The description and the printed text are both read; the one that says most wins. shown = what the team may
 * see: a masked name ("JO*** RA***"), "a phone number", another company's cleaned name, or null.
 */
export const senderKind = (
   t: Pick<ExtractedTransaction, 'description' | 'source_text'>,
   company: string | null,
   own: string | null
): { kind: SenderKind; shown: string | null } => {
   if (own && underOwnName(t, own)) return { kind: 'own', shown: null };
   if (company && senderMatches(company, t) === true) return { kind: 'company', shown: null };
   const text = textOf(t);
   if (matchGambling(text)) return { kind: 'gambling', shown: 'a betting site' };
   if (SHOP.test(text)) return { kind: 'shop', shown: 'a shop' };
   const raw = senderOf(t);
   if (MASKED.test(raw ?? text)) return { kind: 'masked', shown: maskName((raw ?? text).replace(/[*•●]+/g, '')) || 'a masked name' };
   let best: { kind: SenderKind; shown: string | null } = { kind: 'none', shown: null };
   for (const line of [t.description, t.source_text]) {
      const s = String(line ?? '').trim();
      if (!s) continue;
      const r = residueOf(splitLine(s).rest);
      let k: { kind: SenderKind; shown: string | null } = { kind: 'none', shown: null };
      // Their own name after words payRoute.ts underOwnName does not read ("Cash in from RIZA MAKABAYAN"): their own money.
      if (r.letters && own && wordsOf(own).length >= 2 && wordsOf(own).every((w) => wordsOf(r.letters).includes(w))) k = { kind: 'own', shown: null };
      else if (r.letters && LEGAL_ONLY.test(r.letters)) k = { kind: 'none', shown: null };
      else if (r.letters && COMPANY_WORD.test(r.letters)) k = { kind: 'other_company', shown: cleanCompanyName(r.letters) || null };
      else if (r.letters || r.email) k = { kind: 'person', shown: r.letters ? maskName(r.letters) || 'a person' : 'an email address' };
      else if (r.phone) k = { kind: 'phone', shown: 'a phone number' };
      else if (r.number) k = { kind: 'number', shown: 'an account number' };
      if (k.kind === 'own') return k;
      if (RANK_KIND[k.kind] > RANK_KIND[best.kind]) best = k;
   }
   return best;
};
/** The token the AI sees for a sender kind: never any of its text (review R6: not even another company's name). */
export const senderToken = (k: { kind: SenderKind; shown: string | null }): string =>
   ({
      company: '[the company they named]',
      other_company: '[another company]',
      person: "[a person's name]",
      masked: '[a masked name]',
      phone: '[a phone number]',
      number: '[an account number]',
      gambling: '[a betting site]',
      shop: '[a shop]',
      own: '[their own account]',
      none: '[no sender printed]'
   })[k.kind];

/** A loan paid out or a reversal: never pay (the refs payRoute.ts moneyIn leaves out: "T1" = the first line). */
export const notPayLines = (tx: ExtractedTransaction[]): Set<ExtractedTransaction> => {
   const refs = new Set(notIncomeRows(tx).filter((x) => x.kind === 'loan' || x.kind === 'reversal').flatMap((x) => x.refs));
   return new Set(tx.filter((_, i) => refs.has(`T${i + 1}`)));
};
