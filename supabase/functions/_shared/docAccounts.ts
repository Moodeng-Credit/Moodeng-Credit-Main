// Two accounts in one send (George, 2026-12-16). A borrower sent three files at once: a riyal wallet, a peso bank and
// a GCash screenshot. They were read as ONE history in one currency, so every jump from one account to the other was
// "the running balance doesn't add up": seven false breaks, a red "edited" and a score held at 30.
//
// Here each bank or wallet account in a send is read and checked on its own:
//   pageGroups      which pages are read together: every PDF alone, photos together (screenshots of one history overlap)
//   splitAccounts   the reads of one send → one main account (the shape every reader of `extracted` knows) + the other
//                   accounts in `extracted.accounts`. One account in the send = exactly the merge we always did.
//   allRows         every row of every account: gambling, the same-history-on-another-account check and the pay landing
//                   must never miss a row because it sits in the second account.
// Pure: no I/O, no clock. Names from incomeDocs.ts / payLanding.ts are only used inside functions (they import this file).
import { type Extracted, type ExtractedTransaction, slipsOf } from './incomeDocs.ts';
import { bankOf } from './payLanding.ts';

/** One more bank or wallet account in the same send, with its own rows and balances. */
export type AccountRead = Pick<
   Extracted,
   | 'doc_type'
   | 'holder_name'
   | 'institution'
   | 'institution_guess'
   | 'currency'
   | 'period_start'
   | 'period_end'
   | 'opening_balance'
   | 'closing_balance'
   | 'transactions'
   | 'unseen'
> & {
   /** Read from photos: a balance that doesn't follow is our misread, never an edit sign. */
   from_photos: boolean;
};
/** What the reader says a photo page belongs to, when the photos come from more than one account (ACCOUNTS_NOTE). */
export type PageAccount = { page: number; institution: string | null; currency: string | null; holder_name: string | null };
/** One read of some pages. file = the PDF they came from; null = photos. */
export type ReadPart = { doc: Extracted; file: number | null };

/** Added to the reader's prompt only when a send has two or more photos. */
export const ACCOUNTS_NOTE = `

PAGES FROM MORE THAN ONE ACCOUNT: people sometimes send screenshots of two different banks or wallets, or of two currencies, in one go. When these pages do, also give "page_accounts": one entry for EVERY page, [{"page": 1, "institution": "GCash", "currency": "PHP", "holder_name": null}], with what that page itself shows, and keep each transaction's "page" right. When every page is the same account, "page_accounts" is [].`;

const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);
export const isHistory = (doc: Pick<Extracted, 'doc_type'>): boolean => HISTORY.has(doc.doc_type);

/** The pages each PDF has are read alone; photos are read together. Kept in the order they were sent. Pure. */
export const pageGroups = <T extends { file: number; pdf: boolean }>(pages: T[]): T[][] => {
   const groups = new Map<string, T[]>();
   for (const p of pages) {
      const key = p.pdf ? `pdf ${p.file}` : 'photos';
      groups.set(key, [...(groups.get(key) ?? []), p]);
   }
   return [...groups.values()];
};

/** The model's page numbers back in the whole send's numbering: it may count a batch's pages from 1 again. Pure. */
export const pagesInSend = (doc: Extracted, from: number, count: number): Extracted => {
   const used = [...doc.transactions.map((t) => t.page), ...doc.fields.map((f) => f.page), ...(doc.page_accounts ?? []).map((a) => a.page)];
   if (!from || used.every((n) => n > from && n <= from + count)) return doc;
   // Never move a number that is not a page of this batch counted from 1.
   const page = (n: number) => (n >= 1 && n <= count ? from + n : n);
   return {
      ...doc,
      transactions: doc.transactions.map((t) => ({ ...t, page: page(t.page) })),
      fields: doc.fields.map((f) => ({ ...f, page: page(f.page) })),
      ...(doc.page_accounts ? { page_accounts: doc.page_accounts.map((a) => ({ ...a, page: page(a.page) })) } : {})
   };
};

const plain = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cur = (c: string | null | undefined) => c?.trim().toUpperCase() || null;
/**
 * The bank or wallet by its one name; a GCash or Maya history that prints no name is still that wallet. A bank page with no
 * name goes by the bank it looks like: only to keep two banks apart.
 */
const bankName = (a: Pick<Who, 'institution' | 'institution_guess' | 'doc_type'>): string | null => {
   const name = a.institution ?? a.institution_guess;
   return bankOf(name) ?? (a.doc_type === 'gcash_history' ? 'GCash' : a.doc_type === 'maya_history' ? 'Maya' : plain(name) || null);
};
const sameName = (a: string, b: string) =>
   a === b || (Math.min(a.length, b.length) >= 4 && (plain(a).includes(plain(b)) || plain(b).includes(plain(a))));

type Who = { institution: string | null; institution_guess?: string; currency: string | null; doc_type?: string };
/** What a copy of a history carries along with its (missing) bank name. */
const guessOf = (h: Pick<Extracted, 'institution' | 'institution_guess'>): Pick<Extracted, 'institution_guess'> =>
   !h.institution && h.institution_guess ? { institution_guess: h.institution_guess } : {};
/** Nothing that is printed says these are two accounts. Something missing on one side never splits them. Pure. */
const couldBeOne = (a: Who, b: Who): boolean => {
   const [ca, cb] = [cur(a.currency), cur(b.currency)];
   if (ca && cb && ca !== cb) return false;
   const [na, nb] = [bankName(a), bankName(b)];
   return !na || !nb || sameName(na, nb);
};

/** Two papers that plainly show different money. A GCash or Maya history is in pesos, printed or not. Pure. */
const otherMoney = (a: Who, b: Who): boolean => {
   const of = (x: Who) => cur(x.currency) ?? (x.doc_type === 'gcash_history' || x.doc_type === 'maya_history' ? 'PHP' : null);
   const [ca, cb] = [of(a), of(b)];
   return !!ca && !!cb && ca !== cb;
};

const last4 = (doc: Pick<Extracted, 'fields'>): string | null => {
   const v = (doc.fields ?? []).find((f) => f.key === 'account_last4')?.value.replace(/\D/g, '') ?? '';
   return v.length >= 4 ? v.slice(-4) : null;
};
/**
 * Is what is printed enough to say these two histories are two accounts? A wallet next to a bank, two banks we know by name,
 * or two account numbers. A name the reader made up ("Bank app") says nothing. Pure.
 */
export const surelyTwoAccounts = (a: Extracted, b: Extracted): boolean => {
   if (!isHistory(a) || !isHistory(b)) return false;
   if (a.doc_type !== b.doc_type) return true;
   const [na, nb] = [bankOf(a.institution), bankOf(b.institution)];
   if (na && nb && na !== nb) return true;
   const [la, lb] = [last4(a), last4(b)];
   return !!la && !!lb && la !== lb;
};
/** Does this history print an account number? Pure. */
export const printsNumber = (doc: Extracted): boolean => last4(doc) !== null;
const rowDates = (tx: ExtractedTransaction[]) =>
   tx
      .map((t) => t.date.slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();

/** One read of photos from two accounts → one read per account, by the page each row is on. Pure. */
export const splitByPage = (doc: Extracted): Extracted[] => {
   const { page_accounts: pages, ...rest } = doc;
   if (!pages?.length || !isHistory(doc)) return [rest];
   const accounts: Array<{ who: PageAccount; pages: Set<number> }> = [];
   for (const p of pages) {
      const known = accounts.find((a) => couldBeOne(a.who, p));
      if (known) {
         known.pages.add(p.page);
         known.who = {
            ...known.who,
            institution: known.who.institution ?? p.institution,
            currency: known.who.currency ?? p.currency,
            holder_name: known.who.holder_name ?? p.holder_name
         };
      } else accounts.push({ who: p, pages: new Set([p.page]) });
   }
   if (accounts.length < 2) return [rest];
   const typeOf = (who: PageAccount): Extracted['doc_type'] => {
      const bank = bankOf(who.institution);
      return bank === 'GCash' ? 'gcash_history' : bank === 'Maya' ? 'maya_history' : who.institution ? 'bank_statement' : doc.doc_type;
   };
   return accounts.map(({ who, pages: mine }, i) => {
      // A row on a page the reader did not list stays with the first account: no row is ever dropped.
      const on = (page: number) => mine.has(page) || (i === 0 && !accounts.some((a) => a.pages.has(page)));
      const transactions = rest.transactions.filter((t) => on(t.page));
      const days = rowDates(transactions);
      return {
         ...rest,
         doc_type: typeOf(who),
         institution: who.institution ?? (i === 0 ? rest.institution : null),
         currency: who.currency ?? (i === 0 ? rest.currency : null),
         holder_name: who.holder_name ?? (i === 0 ? rest.holder_name : null),
         period_start: days[0] ?? null,
         period_end: days[days.length - 1] ?? null,
         // The balances read for the pages together belong to neither account.
         opening_balance: null,
         closing_balance: null,
         transactions,
         fields: rest.fields.filter((f) => on(f.page)),
         ...(i === 0 ? {} : { payslip: null, visual_anomalies: [], id_numbers: [], slips: [] })
      };
   });
};

type Unit = { docs: Extracted[]; whole: Extracted; photo: boolean; order: number };

/**
 * The reads of one send → one document. With one account in it, `merge` of all the reads, as always. With more, the
 * main account keeps the document's shape (one currency, its own rows) and the others go to `accounts`. Main = the
 * payslip's currency first, then the account with the most real income (`income`, in dollars; null = can't be told),
 * then the most rows. Pure.
 */
export const splitAccounts = (
   parts: ReadPart[],
   merge: (docs: Extracted[]) => Extracted,
   income: (doc: Extracted) => number | null
): Extracted => {
   // One PDF is one account, whatever its later pages leave out (page 3 of a bank statement prints no bank name).
   const units: Unit[] = [];
   const byFile = new Map<number, Extracted[]>();
   for (const p of parts) {
      if (p.file == null) for (const doc of splitByPage(p.doc)) units.push({ docs: [doc], whole: doc, photo: true, order: units.length });
      else if (byFile.has(p.file)) (byFile.get(p.file) as Extracted[]).push(p.doc);
      else {
         const docs = [p.doc];
         byFile.set(p.file, docs);
         units.push({ docs, whole: p.doc, photo: false, order: units.length });
      }
   }
   for (const u of units) if (u.docs.length > 1) u.whole = merge(u.docs);
   // A payslip read on its own may give no list: its own numbers are the list, so two half-month files still add up.
   for (const u of units) {
      if (u.whole.doc_type !== 'payslip' || u.whole.slips?.length) continue;
      u.whole = { ...u.whole, slips: slipsOf(u.whole) };
      u.docs = [u.whole];
   }
   const docsOf = (us: Unit[]) => [...us].sort((a, b) => a.order - b.order).flatMap((u) => u.docs);

   const groups: Unit[][] = [];
   const histories = units.filter((x) => x.whole.readable && isHistory(x.whole) && x.whole.transactions.length);
   // A paper with rows in other money than the history (a dollar Deel invoice next to peso GCash) is counted on its own:
   // $400 must never be added up with pesos.
   const ownMoney = units.filter(
      (x) =>
         x.whole.readable &&
         !isHistory(x.whole) &&
         x.whole.doc_type !== 'payslip' &&
         !x.whole.payslip &&
         x.whole.transactions.length > 0 &&
         histories.some((h) => otherMoney(h.whole, x.whole))
   );
   for (const u of [...histories, ...ownMoney]) {
      const same = (g: Unit[]) =>
         g.every((o) => {
            if (isHistory(o.whole) !== isHistory(u.whole)) return false;
            if (!couldBeOne(o.whole, u.whole)) return false;
            // Two files of one bank with two account numbers are two accounts. Photos print a number only sometimes.
            const [a, b] = [last4(o.whole), last4(u.whole)];
            return o.photo || u.photo || !a || !b || a === b;
         });
      // A photo that prints no bank goes with the photos next to it before it goes with a PDF.
      const fits = groups.filter(same);
      const g = fits.find((x) => x.some((o) => o.photo === u.photo)) ?? fits[0];
      if (g) g.push(u);
      else groups.push([u]);
   }
   const newest = units
      .filter((u) => u.whole.payslip)
      .sort((a, b) => String(b.whole.period_end ?? '').localeCompare(String(a.whole.period_end ?? '')))[0]?.whole;
   const withPayslip = (doc: Extracted): Extracted => (newest?.payslip ? { ...doc, payslip: newest.payslip } : doc);
   // A payslip read first gives the document its type; the history that came with it keeps its own name and dates, so
   // the pay landing still looks in it.
   const withHistory = (doc: Extracted, h: Extracted): Extracted =>
      isHistory(doc)
         ? doc
         : { ...doc, history_in: { doc_type: h.doc_type, institution: h.institution, ...guessOf(h), currency: h.currency, period_start: h.period_start, period_end: h.period_end } };
   // The bank, the money and the dates of a history are the ones printed on the history, never on a letter or contract
   // sent with it (2026-12-17: a US client's letter was read first, and ₱139,186 of GCash became "USD 139,186 a month").
   // A history that prints no currency stays without one, as when it is sent alone. `mine` = the units of this account.
   const asPrinted = (doc: Extracted, h: Extracted, mine: Unit[]): Extracted => {
      if (!isHistory(h) || doc.doc_type === 'payslip') return doc;
      if (!isHistory(doc) && !otherMoney(h, doc)) return doc;
      // A page of the same history without rows (its cover) still says whose bank it is.
      const pages = mine.filter((u) => u.whole.readable && isHistory(u.whole) && couldBeOne(u.whole, h));
      if (pages.length === mine.length) return doc;
      const own = docsOf(pages);
      const printed = own.length === 1 ? own[0] : merge(own);
      return {
         ...doc,
         doc_type: printed.doc_type,
         institution: printed.institution,
         ...guessOf(printed),
         currency: printed.currency,
         period_start: printed.period_start,
         period_end: printed.period_end,
         opening_balance: printed.opening_balance,
         closing_balance: printed.closing_balance
      };
   };
   if (groups.length < 2) {
      const all = docsOf(units);
      const doc = withPayslip(all.length === 1 ? all[0] : merge(all));
      if (!groups.length) return doc;
      const h = groups[0].length === 1 ? groups[0][0].whole : merge(docsOf(groups[0]));
      return withHistory(asPrinted(doc, h, units), h);
   }

   const ranked = groups
      .map((g) => ({ g, doc: g.length === 1 && g[0].docs.length === 1 ? g[0].whole : merge(docsOf(g)) }))
      .map((x) => ({ ...x, slip: !!newest && cur(newest.currency) === cur(x.doc.currency), income: income(x.doc) ?? -1 }))
      .sort((a, b) => Number(b.slip) - Number(a.slip) || b.income - a.income || b.doc.transactions.length - a.doc.transactions.length);
   const main = ranked[0];
   const others = ranked.slice(1);
   const left = new Set(others.flatMap((x) => x.g));
   const mine = units.filter((u) => !left.has(u));
   const kept = docsOf(mine);
   const doc = asPrinted(withPayslip(kept.length === 1 ? kept[0] : merge(kept)), main.doc, mine);
   const allPhotos = (g: Unit[]) => g.every((u) => u.photo);
   return {
      ...(isHistory(main.doc) ? withHistory(doc, main.doc) : doc),
      // The bank and the currency of the rows, also when a payslip was read first.
      institution: main.doc.institution ?? doc.institution,
      currency: main.doc.currency ?? doc.currency,
      // Every account's printed facts stay, the main one's first (its account number is the one the card shows).
      fields: [...doc.fields, ...others.flatMap((x) => x.doc.fields)],
      visual_anomalies: [...new Set([...doc.visual_anomalies, ...others.flatMap((x) => x.doc.visual_anomalies)])],
      from_photos: allPhotos(main.g),
      accounts: others.map((x) => ({
         doc_type: x.doc.doc_type,
         holder_name: x.doc.holder_name,
         institution: x.doc.institution,
         ...guessOf(x.doc),
         currency: x.doc.currency,
         period_start: x.doc.period_start,
         period_end: x.doc.period_end,
         opening_balance: x.doc.opening_balance,
         closing_balance: x.doc.closing_balance,
         transactions: x.doc.transactions,
         from_photos: allPhotos(x.g)
      }))
   };
};

/** The history in a read: the read itself, or the rows that came in one send with a payslip (`history_in`). Pure. */
export const ownHistory = (doc: Extracted): Extracted | null =>
   isHistory(doc) ? doc : doc.history_in ? { ...doc, ...doc.history_in, payslip: null } : null;

/** The other accounts of a read, as documents of their own (no payslip, no fields). Pure. */
export const otherAccounts = (doc: Pick<Extracted, 'accounts'> | null | undefined): Array<Extracted & { from_photos: boolean }> =>
   (Array.isArray(doc?.accounts) ? doc.accounts : []).map((a) => ({
      readable: true,
      unreadable_reason: null,
      payslip: null,
      fields: [],
      visual_anomalies: [],
      ...a,
      transactions: Array.isArray(a.transactions) ? a.transactions : []
   }));

/** Every row of every account in the send. Pure. */
export const allRows = (doc: Pick<Extracted, 'transactions' | 'accounts'>): ExtractedTransaction[] => [
   ...(doc.transactions ?? []),
   ...otherAccounts(doc).flatMap((a) => a.transactions)
];

/** "UnionBank (PHP)": an account as the team's card names it. Pure. */
export const accountLabel = (a: Pick<Extracted, 'institution' | 'currency' | 'doc_type'>): string =>
   `${a.institution ?? a.doc_type.replace(/_/g, ' ')} (${cur(a.currency) ?? 'currency not printed'})`;

/** The team's line: which accounts came in one send, and which one the figures are from. Null with one account. Pure. */
export const accountsLine = (doc: Extracted): string | null => {
   const others = otherAccounts(doc);
   if (!others.length) return null;
   const rows = (n: number) => `${n} row${n === 1 ? '' : 's'}`;
   return `${others.length + 1} accounts in this send, each checked on its own: ${[doc, ...others].map((a) => `${accountLabel(a)}, ${rows(a.transactions.length)}`).join('; ')}. The income and the score are from ${accountLabel(doc)}.`;
};
