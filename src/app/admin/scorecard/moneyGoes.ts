import { accountsOf, currencyOf } from '@/lib/docAccounts';
import { matchGambling, matchLender } from '@/lib/intake/interviewSignals';

// Where the money goes: the outgoing lines of ONE money history (the newest with enough lines), grouped by who or
// what received them. Team only, display only: no number, rule, limit or decision reads it.
//
// A statement can say money went to a person or to a bank account. It cannot say who that person is: their mother,
// a partner, a landlord, a lender's collector. So the biggest repeated people and accounts are marked `ask`: the
// question only the borrower can answer. Lenders and betting are named by the lists the app already keeps
// (matchLender, matchGambling), so they are never asked about.
//
// Pure: no I/O, no clock.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const round = (n: number) => Math.round(n * 100) / 100;

export type GoesKind = 'person' | 'account' | 'own' | 'lender' | 'betting' | 'bills' | 'shops' | 'cash' | 'transfer' | 'other';

export const GOES_LABEL: Record<GoesKind, string> = {
   person: 'Sent to people',
   account: 'Sent to bank accounts',
   own: 'Their own accounts and savings',
   lender: 'Lenders and pay-later',
   betting: 'Betting and gaming',
   bills: 'Bills and load',
   shops: 'Shops and payments',
   cash: 'Cash taken out',
   transfer: 'Transfers with no name shown',
   other: 'Everything else'
};
export const GOES_ORDER: readonly GoesKind[] = [
   'person',
   'account',
   'own',
   'lender',
   'betting',
   'bills',
   'shops',
   'cash',
   'transfer',
   'other'
];

export type GoesRecipient = {
   /** Stable for this person and recipient: the kind and the cleaned name or number. */
   key: string;
   /** As the team reads it, from the statement's own words. */
   label: string;
   kind: GoesKind;
   php: number;
   times: number;
   /** Share of all the money out on this paper, 0 to 1. */
   share: number;
   /** Only the borrower can say who this is, and it is big or repeated enough to ask. */
   ask: boolean;
};

export type MoneyGoes = {
   paper: string;
   days: number | null;
   lines: number;
   outPhp: number;
   kinds: Array<{ kind: GoesKind; label: string; php: number; share: number }>;
   /** The biggest recipients (people, accounts, lenders, betting names), biggest first. */
   recipients: GoesRecipient[];
   /** How many of them are marked `ask`. */
   asks: number;
   currency: string;
};

export type GoesDoc = {
   created_at: string;
   doc_type: string | null;
   verdict?: string | null;
   decision?: string | null;
   extracted?: unknown;
   /** What was sent: only photos overlap. Not known = nothing is taken for a copy. */
   files?: unknown;
};
export type GoesInput = { docs: readonly GoesDoc[] | null; ownName?: string | null; currency?: string | null };

/** A paper with fewer outgoing lines than this says too little to draw. */
export const GOES_MIN_LINES = 5;
/** At most this many recipients are listed, and this many asked about. */
export const GOES_MAX_RECIPIENTS = 6;
export const GOES_MAX_ASKS = 3;
/** Worth a question: sent at least twice, or one payment that is this share of the money out; and not small change. */
export const ASK_MIN_TIMES = 2;
export const ASK_MIN_SHARE = 0.1;
export const ASK_MIN_PHP = 500;

const HISTORY_PAPER: Record<string, string> = {
   bank_statement: 'Bank statement',
   gcash_history: 'GCash history',
   maya_history: 'Maya history'
};

const BANKS =
   /\b(mari\s?bank|go\s?tyme|bpi|bdo|union\s?bank|union|metro\s?bank|mbtc|land\s?bank|pnb|philippine national bank|philippine|rcbc|security bank|china\s?bank|east\s?west|sea\s?bank|tonik|cimb|maya|paymaya|gcash|komo|own\s?bank|uno|diskartech|coins|psbank|aub|robinsons bank|bank)\b/i;
const ALL_BANKS = new RegExp(BANKS.source, 'gi');
/** Words that go with a bank's name and name nobody. */
const BANK_WORDS = /\b(bank|banking|account|acct|savings?|of|the|islands?|philippines?|national|digital|inc|corp|corporation)\b/gi;
const OWN = /\b(goal\s?save|gsave|my\s?savings?|savings?|time deposit|to my|own account|self)\b/i;
const CASH = /\b(atm|withdrawal|withdraw|cash[\s-]?out|w\/d|wdl|papiwdl|encash\w*)\b/i;
/** A debit card used in a shop: BDO writes "POS W/D" for it, and no cash comes out. */
const CARD_IN_SHOP = /\bpos\s+(w\/d|wdl|withdrawal)\b/i;
const BILLS =
   /\b(bills? payment|biller|meralco|electric|water|maynilad|manila water|pldt|globe|smart|converge|dito|sky\s?cable|load|internet|rent|tuition|sss|pag-?ibig|philhealth)\b/i;
const SHOPS =
   /\b(payment to|payment via|qr\s?ph|qrph|qr payment|p2m|card payment|pos|purchase|merchant|grab|food\s?panda|shopee|lazada|tiktok|7-?eleven|jollibee|mcdo|mercury|sm store|puregold)\b/i;
const NO_NAME =
   /\b(ibtw|inter-?bank|interbank|instapay|pesonet|online transfer|fund transfer|outbound|principal amount|off us sending|sending)\b/i;
const WALLET = /transfer\s+from\s+(\+?\d[\d\s-]{8,14}\d)\s+to\s+(\+?\d[\d\s-]{8,14}\d)/i;

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
/** A name's letters only, lowercased, as tokens ("Lito S. Dimaano" → lito, s, dimaano). */
const tokens = (s: string) =>
   s
      .toLowerCase()
      .replace(/[^a-zñ*\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
const title = (s: string) =>
   tidy(s)
      .toLowerCase()
      .replace(/(^|[\s.-])([a-zñ])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Cuts reference numbers, dates and amounts off the end of a name. */
const nameOnly = (s: string) =>
   tidy(
      s
         .replace(/\b(ref(erence)?|txn|trace|trn|id)\b.*$/i, '')
         .replace(/[#(].*$/, '')
         .replace(/\d[\d,./-]*/g, ' ')
         .replace(/[-–:,.\s]+$/, '')
   );

/** The person named on an outgoing line, in the shapes statements use, or null. */
function personOn(text: string): string | null {
   const shapes = [
      /\b(?:transfer(?:red)?(?: money)?|sent(?: money| gcash| via \w+)?|send money|fund transfer)\s+to\s*[:-]?\s+(.+)$/i,
      /\btransfer\s+[-–]\s+(.+)$/i,
      /^to\s*:\s*(.+)$/i,
      /^(.+?)\s+transfer$/i
   ];
   for (const shape of shapes) {
      const m = shape.exec(text);
      const name = m ? nameOnly(m[1]) : '';
      if (name && tokens(name).length >= 2 && tokens(name).length <= 6 && !NO_NAME.test(name)) return name;
   }
   return null;
}

/** The words of a name besides the bank's ("MariBank Carla Demo" → carla, demo); [] when only a bank is named. Pure. */
export const wordsBesideBank = (name: string): string[] => tokens(name.replace(ALL_BANKS, ' ').replace(BANK_WORDS, ' '));

/** One name for a person however the statement spells them: first and last word ("lito dimaano"). */
const personKey = (name: string) => {
   const t = tokens(name);
   return t.length > 1 ? `${t[0]} ${t[t.length - 1]}` : (t[0] ?? '');
};

const maskNumber = (lastTen: string) => `0${lastTen.slice(0, 3)} ••• ${lastTen.slice(-4)}`;

type Sorted = { kind: GoesKind; key: string; label: string };

/** Who or what one outgoing line went to. `own` = the borrower's own name tokens. Pure. */
export function sortLine(text: string, own: ReadonlySet<string> = new Set()): Sorted {
   const t = tidy(text);
   const bet = matchGambling(t);
   if (bet) return { kind: 'betting', key: `betting:${bet.toLowerCase()}`, label: title(bet) };
   const lender = matchLender(t);
   if (lender) return { kind: 'lender', key: `lender:${lender.toLowerCase()}`, label: title(lender) };
   if (BILLS.test(t)) return { kind: 'bills', key: 'bills', label: GOES_LABEL.bills };
   if (CARD_IN_SHOP.test(t)) return { kind: 'shops', key: 'shops', label: GOES_LABEL.shops };
   if (CASH.test(t)) return { kind: 'cash', key: 'cash', label: GOES_LABEL.cash };

   const wallet = WALLET.exec(t);
   if (wallet) {
      const digits = wallet[2].replace(/\D/g, '');
      if (digits.length >= 10) {
         const ten = digits.slice(-10);
         return { kind: 'person', key: `person:${ten}`, label: maskNumber(ten) };
      }
   }
   if (OWN.test(t)) return { kind: 'own', key: 'own', label: GOES_LABEL.own };

   // "Sent GCash to MariBank": a bank is named, not a person. Whose account it is, only they can say.
   const toBank = /\b(?:sent(?: gcash| money)?|transfer(?:red)?(?: money)?|send money)\s+to\s+(.+)$/i.exec(t);
   const bankName = toBank ? nameOnly(toBank[1]) : '';
   // Only when nothing but the bank is named: "Maya" and "Uno" are also people's names ("Transfer to Maya Santos").
   if (bankName && BANKS.test(bankName) && !tokens(bankName.replace(BANKS, ' ').replace(BANK_WORDS, ' ')).length) {
      const bank = title(bankName.replace(/\b(account|acct|savings?)\b/gi, ''));
      return { kind: 'account', key: `account:${bank.toLowerCase()}`, label: `${bank} account` };
   }
   if (SHOPS.test(t)) return { kind: 'shops', key: 'shops', label: GOES_LABEL.shops };

   const person = personOn(t);
   if (person) {
      const key = personKey(person);
      const [first, last] = key.split(' ');
      if (own.size && own.has(first) && (!last || own.has(last))) return { kind: 'own', key: 'own', label: GOES_LABEL.own };
      return { kind: 'person', key: `person:${key}`, label: title(person) };
   }
   if (NO_NAME.test(t)) return { kind: 'transfer', key: 'transfer', label: GOES_LABEL.transfer };
   return { kind: 'other', key: 'other', label: GOES_LABEL.other };
}

type OutLine = { php: number; text: string; day: number; moved?: boolean };

/** A transfer fee on top of the amount (InstaPay ₱10 to ₱25), and the days it can take to arrive. */
const FEE_PHP = 30;
const ARRIVES_DAYS = 2;
/** Lines that can be a move between their own accounts; a person, a lender, a shop or a bill never is. */
const CAN_BE_MOVED: ReadonlySet<GoesKind> = new Set(['account', 'own', 'transfer', 'other']);
const dayAt = (date: string | null) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? Date.parse(`${date.slice(0, 10)}T00:00:00Z`) : NaN);

/**
 * Photos of one history overlap, so the last lines of one are the first of the next: the same day, amount and words on
 * another photo is the same payment (the reader's own rule, incomeDocs.ts mergeExtracted). Without the marks between the
 * words: two photos can be read as "Joy — Transfer" and "Joy Transfer". Twice on one photo is two payments. Pure.
 */
export function onceAcrossPhotos(rows: Json[]): Json[] {
   const kept = new Map<string, number>();
   const here = new Map<string, number>();
   return rows.filter((t) => {
      const words = (str(t.description) ?? str(t.source_text) ?? '')
         .toLowerCase()
         .replace(/[^\p{L}\p{N}*]+/gu, ' ')
         .trim();
      if (num(t.page) == null) return true;
      const key = `${str(t.date)}|${num(t.amount)}|${num(t.balance) ?? words}`;
      const onPage = `${num(t.page)}|${key}`;
      const n = (here.get(onPage) ?? 0) + 1;
      here.set(onPage, n);
      if (n <= (kept.get(key) ?? 0)) return false;
      kept.set(key, n);
      return true;
   });
}

const photosOnly = (doc: GoesDoc) => {
   const files = list(doc.files).map((f) => str(obj(f).path));
   return files.length > 1 && files.every((p) => p != null && !/\.pdf$/i.test(p));
};

function outLines(doc: GoesDoc, currency: string): OutLine[] {
   const out: OutLine[] = [];
   const accounts = accountsOf(doc)
      .filter((a) => currencyOf(a.extracted) === currency)
      .map((a) => list(obj(a.extracted).transactions).map(obj))
      .map((rows) => (photosOnly(doc) ? onceAcrossPhotos(rows) : rows));
   // Money in, per account: what arrives there from another account of this send was only moved, not spent.
   const came = accounts.map((rows) =>
      rows.map((t) => ({ amount: num(t.amount) ?? 0, day: dayAt(str(t.date)), used: false })).filter((t) => t.amount > 0)
   );
   accounts.forEach((rows, i) => {
      for (const t of rows) {
         const amount = num(t.amount);
         const text = str(t.description) ?? str(t.source_text);
         if (amount == null || amount >= 0 || !text) continue;
         const day = dayAt(str(t.date));
         const there = CAN_BE_MOVED.has(sortLine(text).kind)
            ? came
                 .filter((_, j) => j !== i)
                 .flat()
                 .find(
                    (c) =>
                       !c.used &&
                       -amount >= c.amount &&
                       -amount - c.amount <= FEE_PHP &&
                       c.day >= day &&
                       c.day - day <= ARRIVES_DAYS * 86_400_000
                 )
            : undefined;
         if (there) there.used = true;
         out.push({ php: -amount, text, day, ...(there ? { moved: true } : {}) });
      }
   });
   return out;
}

const usable = (d: GoesDoc) =>
   Boolean(d.doc_type && HISTORY_PAPER[d.doc_type]) && d.decision !== 'declined' && obj(d.extracted).readable !== false;

/**
 * The picture, or null when no money history has enough outgoing lines. One send only (the newest with at least
 * GOES_MIN_LINES outgoing lines), so two sends of the same month are never added together. Two accounts in that send are
 * added up, in one currency only: pesos when there are enough lines in pesos, else the main account's. Pure.
 */
export function buildMoneyGoes(input: GoesInput): MoneyGoes | null {
   const docs = [...(input.docs ?? [])].filter(usable).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
   const picked = docs
      .flatMap((doc) => {
         const all = [...new Set(accountsOf(doc).map((a) => currencyOf(a.extracted)))];
         return [...all.filter((c) => c === 'PHP'), ...all.filter((c) => c !== 'PHP')].map((currency) => ({ doc, currency }));
      })
      .find((x) => outLines(x.doc, x.currency).length >= GOES_MIN_LINES);
   if (!picked) return null;
   const { doc } = picked;
   const lines = outLines(doc, picked.currency);
   const outPhp = round(lines.reduce((s, l) => s + l.php, 0));
   if (outPhp <= 0) return null;
   const own = new Set(tokens(input.ownName ?? '').filter((w) => w.length > 1));

   const byKind = new Map<GoesKind, number>();
   const byKey = new Map<string, { kind: GoesKind; label: string; php: number; times: number }>();
   for (const l of lines) {
      const s: Sorted = l.moved ? { kind: 'own', key: 'own', label: GOES_LABEL.own } : sortLine(l.text, own);
      byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + l.php);
      const row = byKey.get(s.key) ?? { kind: s.kind, label: s.label, php: 0, times: 0 };
      row.php += l.php;
      row.times += 1;
      // The longest spelling of a name is the fullest one.
      if (s.label.length > row.label.length) row.label = s.label;
      byKey.set(s.key, row);
   }

   const named: GoesKind[] = ['person', 'account', 'lender', 'betting'];
   let asks = 0;
   const recipients = [...byKey.entries()]
      .filter(([, r]) => named.includes(r.kind))
      .sort((a, b) => b[1].php - a[1].php)
      .slice(0, GOES_MAX_RECIPIENTS)
      .map(([key, r]): GoesRecipient => {
         const share = r.php / outPhp;
         const worth =
            (r.kind === 'person' || r.kind === 'account') && r.php >= ASK_MIN_PHP && (r.times >= ASK_MIN_TIMES || share >= ASK_MIN_SHARE);
         const ask = worth && asks < GOES_MAX_ASKS;
         if (ask) asks += 1;
         return { key, label: r.label, kind: r.kind, php: round(r.php), times: r.times, share, ask };
      });

   const days = lines.map((l) => l.day).filter(Number.isFinite);
   return {
      paper: HISTORY_PAPER[doc.doc_type ?? ''] ?? 'Money history',
      days: days.length ? Math.round((Math.max(...days) - Math.min(...days)) / 86_400_000) + 1 : null,
      lines: lines.length,
      outPhp,
      kinds: GOES_ORDER.filter((k) => (byKind.get(k) ?? 0) > 0).map((k) => ({
         kind: k,
         label: GOES_LABEL[k],
         php: round(byKind.get(k) ?? 0),
         share: (byKind.get(k) ?? 0) / outPhp
      })),
      recipients,
      asks,
      currency: input.currency ?? picked.currency
   };
}

/** "in 4 payments" */
export const goesTimes = (r: Pick<GoesRecipient, 'times'>) => `in ${r.times} payment${r.times === 1 ? '' : 's'}`;
