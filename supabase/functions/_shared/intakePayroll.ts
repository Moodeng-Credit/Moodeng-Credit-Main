// "How do you get paid?": the answer's shape and its checks, in one pure place (no imports, no I/O, no clock). The
// loan form's card (src/lib/payRoute.ts, which re-exports these) and the sign-up PAYROLL PATH (switch
// signup_payroll_path, George 2026-12-20: src/lib/intake/cards.ts) check the same answer the same way. The server
// keeps a copy (supabase/functions/_shared/intakePayroll.ts) that must stay byte-for-byte identical; the database's
// twins are public.save_pay_route + app_private.pay_route_name_ok (20261216130000) and app_private.intake_payroute_ok (20261220180000).

export const PAY_WHERE = ['gcash', 'maya', 'bank', 'cash'] as const;
export type PayWhere = (typeof PAY_WHERE)[number];
export const PAY_WHEN = ['once', 'twice', 'weekly', 'changes'] as const;
export type PayWhen = (typeof PAY_WHEN)[number];
export const PAY_WHO = ['employer', 'customers', 'family'] as const;
export type PayWho = (typeof PAY_WHO)[number];
/** The banks most people are paid into; anything else is typed. Same names as payLanding.ts BANK_ALIASES. */
export const PAY_BANKS = ['BPI', 'BDO', 'Landbank', 'UnionBank', 'Metrobank', 'RCBC', 'PNB', 'Security Bank'] as const;
/** The most one pay can be, in pesos (the same as src/lib/payAnswers.ts MAX_PESOS; src/test/signupPayrollPath.test.ts checks). */
export const PAY_MAX_PESOS = 2_000_000;

export type PayRoute = {
   where: PayWhere;
   /** The bank or app by name when where = bank, else null. */
   account: string | null;
   when: PayWhen;
   /** Days of the month (31 = the last day): one for once, two for twice, none otherwise. */
   days: number[];
   /** Pesos each time they are paid; for "changes", in a normal month. */
   amount: number;
   who: PayWho;
   /** The sender's name; null for customers. */
   from: string | null;
   /** The account they named first, when they changed it (change_pay_account, or the sign-up's "Not BPI? Change it"). For the team. */
   was?: string | null;
};

// Words that name nobody: "okay", "my company", "wala", "Mama". Twin of app_private.pay_route_name_ok; both are tested on
// supabase/functions/_shared/payRouteNames.json.
const NOT_A_NAME = new Set(
   (
      'ok okay okey okie k yes yep yup no none nope na n a ab wala oo opo po sige hindi lang naman alam ' +
      'me my mine our ours self myself ako ko akin amin atin namin natin sarili the ang sa ng same test testing asdf abc xxx name ' +
      'company companies kumpanya employer employers employee boss amo manager owner hr work job trabaho office opisina agency ' +
      'salary sahod sweldo payroll pay cash bank bangko gcash maya paymaya money pera ' +
      'family pamilya customer customers client clients other others iba unknown secret private idk dont don t know ' +
      'mother mom mommy mama mum nanay inay ina father dad daddy papa tatay itay ama parent parents magulang brother sister bro sis kuya ate kapatid husband wife asawa hubby misis mister ' +
      'partner spouse boyfriend girlfriend bf gf jowa son daughter anak child children aunt auntie tita uncle tito cousin pinsan lola lolo grandmother grandfather grandma grandpa relative relatives kamag friend kaibigan in law'
   ).split(' ')
);
/** Is there a name in what they typed? "Okay" is not an answer; "SM" and "J&T" are. Pure. */
export const isPayerName = (text: string | null | undefined): boolean => {
   const s = (text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
   if (s.replace(/ /g, '').length < 2 || s.length > 60 || !/\p{L}/u.test(s) || /^(.)\1+$/u.test(s)) return false;
   return s.split(' ').some((w) => !NOT_A_NAME.has(w));
};
/** A bank or app name they typed. Pure. */
export const isAccountName = (text: string | null | undefined): boolean => {
   const s = (text ?? '').trim();
   return s.length >= 2 && s.length <= 40 && /\p{L}{2}/u.test(s) && !/^(ok|okay|none|wala|bank|other|iba|na|n\/a)$/i.test(s);
};

/** How many days each choice needs. */
export const daysWanted = (when: PayWhen | null): number => (when === 'once' ? 1 : when === 'twice' ? 2 : 0);

/** The days after one tap: one day moves; with two, a third tap moves the nearest one (15 and 30, tap "Last day" = 15 and last). Pure. */
export const tapPayday = (now: number[], day: number, want: number): number[] => {
   if (want <= 1) return [day];
   if (now.includes(day)) return now.filter((d) => d !== day);
   const near = (d: number) => Math.abs(d - day);
   const out = now.length < want ? null : now.reduce((a, b) => (near(b) < near(a) ? b : a));
   return [...now.filter((d) => d !== out), day].sort((a, b) => a - b);
};

/** Whole days 1..31, no repeats, at most 2 (the same rule as src/lib/paydayDates.ts cleanPaydays). */
const cleanDays = (raw: unknown): number[] => {
   if (!Array.isArray(raw)) return [];
   const days = raw.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
   return [...new Set(days)].sort((a, b) => a - b).slice(0, 2);
};

/** Pure: the whole answer makes sense (the same checks as save_pay_route on the server). */
export const validPayRoute = (r: Partial<PayRoute> | null | undefined): r is PayRoute => {
   if (!r || !(PAY_WHERE as readonly unknown[]).includes(r.where) || !(PAY_WHEN as readonly unknown[]).includes(r.when)) return false;
   if (!(PAY_WHO as readonly unknown[]).includes(r.who)) return false;
   if (!Number.isInteger(r.amount) || (r.amount as number) < 1 || (r.amount as number) > PAY_MAX_PESOS) return false;
   if (!Array.isArray(r.days) || r.days.length !== daysWanted(r.when as PayWhen) || cleanDays(r.days).length !== r.days.length)
      return false;
   if (r.where === 'bank' ? !isAccountName(r.account) : r.account != null) return false;
   return r.who === 'customers' ? r.from == null : isPayerName(r.from);
};

/** "GCash", "Maya", "BPI"; null for cash. Pure. */
export const accountName = (r: Pick<PayRoute, 'where' | 'account'>): string | null =>
   r.where === 'gcash' ? 'GCash' : r.where === 'maya' ? 'Maya' : r.where === 'bank' ? r.account : null;

/** Their pay for a month, from what they said. Pure. */
export const payRouteMonth = (r: Pick<PayRoute, 'when' | 'amount'>): number =>
   Math.round(r.when === 'twice' ? r.amount * 2 : r.when === 'weekly' ? (r.amount * 52) / 12 : r.amount);

/**
 * Any space (tab, line break, no-break space, the thin, wide and zero-width ones) as one plain space, ends trimmed: how
 * the sign-up's typed names are measured and compared on the phone AND in the database (its twin:
 * app_private.intake_name_text, 20261220180000; review P9, one rule both sides). Pure.
 */
export const nameText = (text: string | null | undefined): string =>
   (text ?? '').replace(/[\t\n\v\f\r \u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]+/g, ' ').replace(/^ | $/g, '');

/**
 * A typed name that is a real link (review P9): "://", a markdown link "](", "www.", a "/" right after a domain
 * ("shop.ph/abc"), or a link shortener (t.me, bit.ly, wa.me, m.me, fb.me, tinyurl.com, goo.gl, cutt.ly). Company names
 * with a dot are names: "OnlineJobs.ph", "Booking.com", "J.CO Donuts", "Support.com", "Amazon.com Services" (the team
 * card prints them so Telegram does not turn them into links: intakePlacement.ts noAutoLink).
 * The sign-up's names (the company, the pay card's sender, the family sender's first name, the bank) refuse it; the
 * database's twin is app_private.intake_no_link (20261220180000), the same pattern after the same nameText. Pure.
 */
export const LINK_PATTERN = '(://|\\]\\(|www\\.|[a-z0-9-]\\.[a-z]{2,}/|(^|[^a-z0-9.-])(t\\.me|bit\\.ly|wa\\.me|m\\.me|fb\\.me|tinyurl\\.com|goo\\.gl|cutt\\.ly)($|[^a-z0-9-]))';
export const hasLinkText = (text: string | null | undefined): boolean => new RegExp(LINK_PATTERN).test(nameText(text).toLowerCase());

// Legal endings: never part of a company's name for comparing ("Inc.", "Corp", "Co.", "Ltd", "OPC").
const LEGAL = new Set('inc incorporated corp corporation co company cos ltd limited llc llp opc plc pte pty gmbh sa'.split(' '));
// Words in many companies' names, and the big cities: never what makes two names the same.
const GENERIC = new Set(
   [
      ...LEGAL,
      ...'the and of de ng sa at for'.split(' '),
      ...'philippine philippines phils phil ph pilipinas filipino asia asian pacific international intl global worldwide world national'.split(' '),
      ...'business businesses service services solution solutions group groups holding holdings enterprise enterprises trading marketing'.split(' '),
      ...'staffing manpower agency outsourcing outsource technology technologies tech management consulting consultancy consultants'.split(' '),
      ...'system systems digital call calls center centre centers centres contact contacts bpo support customer care network networks'.split(' '),
      ...'resource resources partner partners industries industry ventures venture development corporate shared operations office offices'.split(' '),
      ...'manila cebu davao makati taguig quezon pasig city metro mandaluyong pasay paranaque muntinlupa alabang ortigas bgc clark iloilo bacolod baguio cavite laguna'.split(
         ' '
      )
   ]
);
// Very common first words of company names ("First Pacific" / "First Gen"): alone they never make two names the same.
const COMMON_LEAD = new Set(
   'first new united golden gold royal prime premier grand great star sun one true best top super mega east west north south blue green red silver alpha omega universal general standard'.split(
      ' '
   )
);
// Letters of any script count, accents left out ("Zé" = "ZE", "İK" = "IK"); one or two letters joined by "&" or "-"
// stay one word ("J&T", "P&G", "J & T", "S-R"), so a short name is never empty. A lone letter is not a word. One rule with
// the database (app_private.intake_company_tokens, 20261220190000): the same accent marks taken out (COMBINING), letters
// = \p{L}, digits = \p{Nd} (Postgres [[:alpha:]] / [[:digit:]] with the database's ICU locale), the same joins.
// The class holds combining marks on purpose (taken off after NFKD, as the database twin does).
// eslint-disable-next-line no-misleading-character-class
const COMBINING = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\u3099\u309a]/gu;
const companyTokens = (s: string | null | undefined) =>
   (s ?? '')
      .normalize('NFKD')
      .replace(COMBINING, '')
      .toLowerCase()
      .replace(COMBINING, '')
      // "J & T" / "S-R" as printed on some papers = "J&T" (one or two letters each side only: "Procter & Gamble" stays two words).
      .replace(/(^|[^\p{L}\p{Nd}])(\p{L}{1,2})\s*[&-]\s*(\p{L}{1,2})(?=$|[^\p{L}\p{Nd}])/gu, '$1$2&$3')
      .replace(/[^\p{L}\p{Nd}&]+/gu, ' ')
      .split(' ')
      .map((w) => w.replace(/^&+|&+$/g, ''))
      .filter((w) => [...w].length >= 2);
/** The words of a company's own: legal endings, common company words and big city names left out. Pure. */
export const ownWords = (s: string | null | undefined): string[] => companyTokens(s).filter((w) => !GENERIC.has(w));
/**
 * A name with at least one word of its own: not only legal endings, common company words or city names ("Global
 * Services", "N. Contact Co." have none). For the TEAM's decisions only (review A8, corrected): a "Same company" pair of
 * such names is refused (A9; its database twin app_private.intake_own_word_ok, 20261220190000, holds GENERIC_WORDS
 * exactly), and such a name never matches by its words alone (sameCompany, the "names the client" mark). Never a reason
 * to refuse what a borrower types: that is hasNameLeft. Pure.
 */
export const hasOwnWord = (s: string | null | undefined): boolean => ownWords(s).length > 0;
/** The generic words, sorted: the database's twin holds exactly this list. */
export const GENERIC_WORDS: readonly string[] = [...GENERIC].sort();
// A legal form and the country, never a name by themselves ("Inc", "Co. Ltd", "Phils", "Philippines Inc").
const LEGAL_FORM = new Set([...LEGAL, ...'philippine philippines phils phil ph'.split(' ')]);
/** What is left of a typed name without legal forms, the country, punctuation and single letters. Pure. */
export const nameLeft = (s: string | null | undefined): string[] => companyTokens(s).filter((w) => !LEGAL_FORM.has(w));
/**
 * The company (job card) or client (client abroad) they typed is a name (review A8, corrected): something is left once
 * legal forms, the country, punctuation and single letters are taken out. Refused: "Inc", "Co.", "LLC", "Phils",
 * "Philippines Inc", "A". Accepted: everything else, "Cebu Pacific", "Global Services", "Customer Care Asia", "A/B
 * Trading", "First Gen", "Pacific" included (the team's checks decide what such a name proves, never the card). One
 * rule with the database (its twin: app_private.intake_name_left_ok, 20261220190000, holding LEGAL_FORM_WORDS exactly;
 * shared cases: supabase/tests/fixtures/own_word_cases.json). Pure.
 */
export const hasNameLeft = (s: string | null | undefined): boolean => nameLeft(s).length > 0;
/** The legal endings companyKey leaves out, sorted: app_private.intake_company_key holds exactly this list. */
export const LEGAL_WORDS: readonly string[] = [...LEGAL].sort();
/** The legal-form words, sorted: the database's twin holds exactly this list. */
export const LEGAL_FORM_WORDS: readonly string[] = [...LEGAL_FORM].sort();
/** The whole name without its legal endings ("Cebu Pacific Air Inc" → cebu pacific air). */
const plainWords = (s: string | null | undefined) => companyTokens(s).filter((w) => !LEGAL.has(w));
/** A company name with something to compare (not only "Inc." or "Limited"): it can be compared. Pure. */
export const companyReadable = (s: string | null | undefined): boolean => plainWords(s).length > 0;
/**
 * The company they named is this name (case, punctuation, legal endings left out). Both have words of their own (not
 * "Services", "Philippines", "Contact", "Manila"…): same only when the FIRST is the same word and every own word of
 * the name with fewer is in the other ("Northwind Contact Co." = "NORTHWIND PHILS. CORPORATION"; "Maria Santos" ≠
 * "Santos Trading"). One has none ("Cebu Pacific", "Global Services"): same only when one whole name starts the other
 * and is at least two words ("Cebu Pacific" = "Cebu Pacific Air Inc"). A wrong "different" only makes a person look,
 * so it leans that way. Pure.
 */
export const sameCompany = (said: string | null | undefined, seen: string | null | undefined): boolean => {
   const a = ownWords(said);
   const b = ownWords(seen);
   const x = plainWords(said);
   const y = plainWords(seen);
   if (a.length && b.length) {
      const [few, many] = a.length <= b.length ? [a, new Set(b)] : [b, new Set(a)];
      // One very common word is all the shorter one has ("First Pacific" ≠ "First Gen"): only the same own words
      // ("Alpha" = "ALPHA BPO SOLUTIONS INC", review R11) or the same whole name.
      if (few.length === 1 && COMMON_LEAD.has(few[0])) return a.join(' ') === b.join(' ') || x.join(' ') === y.join(' ');
      return a[0] === b[0] && few.every((w) => many.has(w));
   }
   // Neither has a word of its own ("Customer Care Inc" / "Customer Care Asia"): only the same whole name.
   if (!a.length && !b.length) return x.length > 0 && x.join(' ') === y.join(' ');
   const [short, long] = x.length <= y.length ? [x, y] : [y, x];
   return short.length >= 2 && short.every((w, i) => long[i] === w);
};
/**
 * A company name as a key: the whole name, lower case, without punctuation and legal endings ("Northwind Contact Co." →
 * "northwind contact", "Cebu Pacific Air Inc" → "cebu pacific air"); '' for nothing comparable. The one normaliser for
 * the pairs the team marked "Same company" (pre-screening page): a pair is matched by these keys, so it only ever covers
 * those two names (never every company sharing one word with them). Pure.
 */
export const companyKey = (s: string | null | undefined): string => plainWords(s).join(' ');

const ordinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;
/**
 * Their paydays in words, from the pay card's own days: "on the 5th", "on the 15th and the last day", "every week",
 * "on days that change". Every sentence on the sign-up path says this, never the payday option worked out for old
 * readers. Pure.
 */
export const payDaysText = (r: Pick<PayRoute, 'when' | 'days'>): string =>
   r.when === 'weekly'
      ? 'every week'
      : r.when === 'changes'
        ? 'on days that change'
        : `on ${r.days.map((d) => (d === 31 ? 'the last day' : `the ${ordinal(d)}`)).join(' and ')}`;
/**
 * Their pay in one phrase, the amount said the way they said it: "₱9,000 on the 15th and the last day", "₱4,000 every
 * week", "about ₱18,000 a month, on days that change" (for "it changes" the amount is a normal month, never one pay).
 * Pure.
 */
export const payPhrase = (r: Pick<PayRoute, 'when' | 'days' | 'amount'>): string => {
   const php = `₱${Math.round(r.amount).toLocaleString('en-US')}`;
   return r.when === 'changes' ? `about ${php} a month, on days that change` : `${php} ${payDaysText(r)}`;
};
