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
import { DESCRIPTIVE_WORDS, plainChars } from './intakePayroll.ts';

export type SenderKind = 'company' | 'other_company' | 'person' | 'masked' | 'phone' | 'number' | 'gambling' | 'shop' | 'own' | 'none';

const textOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>) => plainChars(`${t.description ?? ''} ${t.source_text ?? ''}`).replace(/\s+/g, ' ').trim();
/** A name with letters hidden: "J***", "***A", "MA*A" (one star inside a word too). */
const MASKED = /[A-Za-z][*•●]{2,}|[*•●]{2,}[A-Za-z]|\p{L}[*•●]+\p{L}/u;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
/** Words that make a name read as a company. */
const COMPANY_WORD =
   /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|llp|plc|gmbh|pte|pty|services?|solutions?|payroll|bpo|outsourcing|philippines|phils?|group|holdings?|enterprises?|trading|international|global|technolog(?:y|ies)|tech|systems?|center|centre|consulting|management|resources|staffing|agency|industries|ventures|logistics|foods?|marketing|digital|media|studios?|partners?|associates|cooperative|coop|foundation|school|university|college|hospital|clinic|store|mart|shop)\b/i;
/** Legal-form words only ("BDO Unibank, Inc." is a bank with its legal form, nobody else). */
const LEGAL_ONLY = /^(?:(?:inc|incorporated|corp|corporation|co|company|ltd|limited|llc|the|of|and|philippines|philippine|phils?|ph|bank|banking|unibank|savings|trust)\s*)+$/i;
/** Banks and wallets as printed, with the words that go with their names (payLanding.ts BANK_ALIASES, spelled out), and the
 * services that carry pay from abroad (Payoneer, PayPal, Wise, Remitly …). */
const BANK_NAME =
   /\b(?:bank\s+of\s+the\s+philippine\s+islands|bpi(?:\s+family)?|banco\s+de\s+oro|bdo(?:\s+(?:unibank|network\s+bank))?|metro\s?bank|metropolitan\s+bank(?:\s+and\s+trust)?|mbtc|philippine\s+national\s+bank|pnb|rizal\s+commercial\s+banking(?:\s+corp(?:oration)?)?|rcbc|diskartech|land\s?bank(?:\s+of\s+the\s+philippines)?|lbp|union\s?bank(?:\s+of\s+the\s+philippines)?|ubp|security\s?bank|sec\s?bank|east\s?west(?:\s+bank)?|ewb|komo|china\s?bank(?:ing\s+corp(?:oration)?)?|cbc|gcash|g-cash|gxi|gxchange|globe\s+fintech|gsave|pay\s?maya|maya(?:\s+(?:bank|wallet|savings))?|seabank|gotyme|go\s?tyme|cimb|tonik|ing|psbank|aub|robinsons\s+bank|sterling\s+bank|payoneer|pay\s?pal|transfer\s?wise|wise|remitly|western\s+union|money\s?gram|xoom|world\s?remit|skrill|revolut|bank)\b/gi;
/** Channel and transaction-type words: a line made only of these (and bank names) has no sender. */
const CHANNEL =
   /\b(?:received?|receiving|money|funds?|payments?|transfer(?:red|s)?|instapay|pesonet|inward|outward|remittance|remit|payroll|salary|credit(?:ed)?|memo|deposit(?:ed)?|cash|in|via|from|fr|frm|to|thru|through|express|send|sent|online|mobile|app|interbank|incoming|ibft|fast|wallet|e-?wallet|account|acct|acc|savings|sa|ca|atm|branch|otc|over|the|counter|ref(?:erence)?|no|nos|number|trace|txn|transaction|trans|id|type|sender|beneficiary|by|for|and|of|ft|cr|inw|php|peso|pesos|amount|amt|dr|cr|qr|ph|p2p|bills?|payment|pay)\b/gi;
/** Shops and wallets of shops: money back from a shop is not pay. */
const SHOP = /\b(shopee\s?pay|shopee|lazada|laz\s?pay|grab\s?pay|grab|foodpanda|tiktok\s?shop|amazon|zalora|alipay|wechat\s?pay)\b/i;
/** Text after these is what the sender typed (a note), never the bank's own words. */
const NOTE = /\b(?:note|notes|message|msg|remarks?|purpose|memo|description|desc|comment|details|ref(?:erence)?)\s*[:\-]/i;
/** A line split at its note label: the bank's part, and the note after the label ('' when there is none). */
const splitNote = (s: string): { main: string; note: string } => {
   const m = NOTE.exec(s);
   return m ? { main: s.slice(0, m.index), note: s.slice(m.index + m[0].length) } : { main: s, note: '' };
};
const cutNote = (s: string) => splitNote(s).main;
const LEAD =
   /^(?:received(?:\s+(?:gcash|money|maya|payment|funds))?|receive money|money received|transfer(?:red)?|fund transfer|bank transfer|instapay(?:\s+transfer)?|pesonet(?:\s+transfer)?|inward remittance|remittance|payroll(?:\s+credit)?|salary(?:\s+credit)?|credit(?:\s+memo)?|cash\s?in|deposit)\b\s*(?:from|fr|frm|-|:)?\s*/i;
const FROM = /\b(?:from|frm|fr\.)\s*[:\-]?\s+/i;
/** A line split in two: the bank's own words before the sender (its lead-in, the transaction type), and the sender part. */
const splitLine = (raw: string): { lead: string; rest: string; from: boolean } => {
   const line = raw.replace(/\s+/g, ' ').trim();
   const from = FROM.exec(line);
   if (from) return { lead: line.slice(0, from.index), rest: line.slice(from.index + from[0].length), from: true };
   const lead = LEAD.exec(line);
   if (lead) return { lead: lead[0], rest: line.slice(lead[0].length), from: false };
   return { lead: '', rest: line, from: false };
};
/**
 * Review P8: a wallet or bank name that is also a first name ("MAYA", "ING"). Alone after "from" it is a person
 * ("Received from MAYA"); it is the channel only inside a phrase the banks print ("via Maya", "Maya wallet", "from GCash
 * to …", "Received Maya").
 */
const NAME_BANKS = /^(?:maya|ing)$/i;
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
const residueOf = (rest: string, from = false): { email: boolean; phone: boolean; number: boolean; letters: string } => {
   const parts = cutNote(rest).split(/\s+to\s+/i);
   let s = parts[0];
   // P8: "from MAYA" alone (no "to …" after it): a person's first name, never the wallet.
   const bare = s.replace(/[^\p{L}]+/gu, ' ').trim();
   if (from && parts.length === 1 && NAME_BANKS.test(bare)) return { email: false, phone: false, number: false, letters: bare };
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
      const { lead, rest, from } = splitLine(line);
      const r = residueOf(rest, from);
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
/** Legal forms and the country: never a name left on a company's line. */
const LEGAL_WORD = /^(?:inc|incorporated|corp|corporation|co|cos|company|ltd|limited|llc|llp|plc|gmbh|pte|pty|opc|sa|the|of|and|philippine|philippines|phils?|ph|pilipinas)$/i;
const DESCRIPTIVE = new Set(DESCRIPTIVE_WORDS);
/**
 * Review P4: the words of a note that are no one's name (what the pay is for, thanks, months, "po"). Anything else in a
 * note is taken as a name: when unsure, it is a person.
 */
const NOTE_WORDS = new Set(
   (
      'payroll salary salaries sahod sweldo wage wages pay payment payout bayad padala allowance bonus incentive incentives commission overtime ot ' +
      'refund reimbursement adjustment advance cash gift loan utang period cutoff cut off half first second 1st 2nd 13th month monthly week weekly ' +
      'for the of and to from my your our thank thanks ty tnx salamat po ok okay net gross basic regular ' +
      'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'
   ).split(' ')
);
/** The name-like words of a text: 2+ letters, no bank, wallet, channel or note word, none of `drop`. */
const nameWordsOf = (text: string, drop: Set<string>): string[] => {
   const r = residueOf(text);
   return r.letters
      .split(' ')
      .filter((w) => [...w].length >= 2 && !NOTE_WORDS.has(w.toLowerCase()) && !drop.has(w.toUpperCase()));
};
/**
 * Who a line came from, as one kind (review R2: "when unsure, it is a person"): their own account (own name or the
 * account they hold), the company they named, a betting site, a shop, a masked name, a phone number, an account number,
 * an email or any name-like word left (a person), another company (a name with a company word), or no sender printed:
 * ONLY when nothing name-like, number-like or email-like is left once bank and wallet names, channel words, references,
 * dates and amounts are taken out ("Instapay transfer", "Received from BPI", a bare payroll credit). The description and
 * the printed text are both read; the one that says most wins.
 * The company (review P3): the company's name is on the line (payRoute senderMatches) AND nothing name-like, masked or
 * number-like is left once the company's own words, legal forms, the country, descriptive company words
 * (DESCRIPTIVE_WORDS), company words, their own name and the channel words are taken out ("Instapay from BPI - MARIA
 * SANTOS" with BPI typed is Maria Santos). A note that names someone (review P4: "Remarks: JUAN DELA CRUZ") makes the line
 * a person's (token "[note names a person]"); a note with no name in it is never read. shown = what the team may see: a
 * masked name ("JO*** RA***"), "a phone number", another company's cleaned name, or null.
 */
export const senderKind = (
   t: Pick<ExtractedTransaction, 'description' | 'source_text'> & { amount?: number | null },
   company: string | null,
   own: string | null
): { kind: SenderKind; shown: string | null; note?: boolean } => {
   if (own && underOwnName(t, own)) return { kind: 'own', shown: null };
   // The line's own amount printed bare ("… NORTHWIND CONTACT CO 9000") is the amount, never an account number.
   const amt = typeof t.amount === 'number' && Number.isFinite(t.amount) && t.amount !== 0 ? Math.abs(t.amount) : null;
   const noAmount = (l: string) => {
      if (amt === null) return l;
      const whole = Math.trunc(amt);
      const forms = [String(whole), whole.toLocaleString('en-US')].map((f) => f.replace(/,/g, ',?'));
      return l.replace(new RegExp(`(^|[^\\d.,])(?:${forms.join('|')})(?:\\.\\d{1,2})?(?![\\d,])`, 'g'), '$1 ');
   };
   const lines = [t.description, t.source_text].map((l) => noAmount(plainChars(String(l ?? ''))).replace(/\s+/g, ' ').trim()).filter(Boolean);
   const ownDrop = new Set(own ? wordsOf(own) : []);
   // P4: a note naming someone other than them.
   const noteNames = lines.map((l) => nameWordsOf(splitNote(l).note, ownDrop)).find((w) => w.length) ?? null;
   // The company's own words, single letters included ("J&T" → J, T).
   const companyDrop = new Set(company ? company.toUpperCase().split(/[^\p{L}]+/u).filter(Boolean) : []);
   // Round Q5: their whole own name (2+ words) printed on the line.
   const ownHere = (l: string) => ownDrop.size >= 2 && [...ownDrop].every((w) => wordsOf(l).includes(w));
   const leftOf = (l: string) => {
      const { rest, from } = splitLine(splitNote(l).main);
      const r = residueOf(rest, from);
      // A single letter left counts too ("J T SANTOS" with Santos typed: initials of a person), except next to their own
      // whole name, where it is their middle initial (round Q5: "PAYROLL STARTEK MAKABAYAN RIZA M").
      const words = r.letters
         .split(' ')
         .filter((w) => w && !companyDrop.has(w.toUpperCase()) && !ownDrop.has(w.toUpperCase()) && !(ownHere(l) && [...w].length === 1));
      const named = words.filter((w) => !LEGAL_WORD.test(w) && !DESCRIPTIVE.has(w.toLowerCase()) && !COMPANY_WORD.test(w));
      return { r, named, masked: MASKED.test(rest) };
   };
   const isCompany = Boolean(company && senderMatches(company, t) === true);
   if (isCompany && !noteNames && lines.every((l) => {
      const x = leftOf(l);
      return !x.named.length && !x.masked && !x.r.email && !x.r.phone && !x.r.number;
   }))
      return { kind: 'company', shown: null };
   const text = textOf(t);
   if (matchGambling(text)) return { kind: 'gambling', shown: 'a betting site' };
   if (SHOP.test(text)) return { kind: 'shop', shown: 'a shop' };
   if (noteNames) return { kind: 'person', shown: maskName(noteNames.join(' ')) || 'a person', note: true };
   const raw = senderOf(t);
   if (MASKED.test(raw ?? text)) {
      // Shown as the masked name printed, without the bank's and the channel's words ("BDO account of J*** D." → "J*** D***").
      const line = lines.find((l) => MASKED.test(l)) ?? raw ?? text;
      const { rest, from } = splitLine(splitNote(line).main);
      const left = residueOf(rest.replace(/(\p{L})[*•●]+(?=\p{L})/gu, '$1').replace(/[*•●]+/g, ''), from).letters;
      return { kind: 'masked', shown: maskName(left || (raw ?? text).replace(/[*•●]+/g, '')) || 'a masked name' };
   }
   let best: { kind: SenderKind; shown: string | null } = { kind: 'none', shown: null };
   for (const s of lines) {
      const { rest, from } = splitLine(s);
      const r = residueOf(rest, from);
      // The company's name on a line with a person's name too (P3): the person is shown, never the company's words.
      const letters = isCompany ? leftOf(s).named.join(' ') : r.letters;
      let k: { kind: SenderKind; shown: string | null } = { kind: 'none', shown: null };
      // Their own name after words payRoute.ts underOwnName does not read ("Cash in from RIZA MAKABAYAN"): their own money.
      // Round Q5: never a line that carries the company or a payroll word too: that is their pay, credited to their name.
      if (r.letters && own && wordsOf(own).length >= 2 && wordsOf(own).every((w) => wordsOf(r.letters).includes(w)) && !isCompany && !payWordOf(t)) k = { kind: 'own', shown: null };
      else if (letters && LEGAL_ONLY.test(letters)) k = { kind: 'none', shown: null };
      else if (letters && COMPANY_WORD.test(letters)) k = { kind: 'other_company', shown: cleanCompanyName(letters) || null };
      else if (letters || r.email) k = { kind: 'person', shown: letters ? maskName(letters) || 'a person' : 'an email address' };
      else if (r.phone) k = { kind: 'phone', shown: 'a phone number' };
      else if (r.number) k = { kind: 'number', shown: 'an account number' };
      if (k.kind === 'own') return k;
      if (RANK_KIND[k.kind] > RANK_KIND[best.kind]) best = k;
   }
   return best;
};
/** The token the AI sees for a sender kind: never any of its text (review R6: not even another company's name). */
export const senderToken = (k: { kind: SenderKind; shown: string | null; note?: boolean }): string =>
   k.note ? '[note names a person]' : ({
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
