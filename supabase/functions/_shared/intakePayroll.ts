// "How do you get paid?": the answer's shape and its checks, in one pure place (no imports, no I/O, no clock). The
// loan form's card (src/lib/payRoute.ts, which re-exports these) and the sign-up PAYROLL PATH (switch
// signup_payroll_path, George 2026-12-20: src/lib/intake/cards.ts) check the same answer the same way. The server
// keeps a copy (supabase/functions/_shared/intakePayroll.ts) that must stay byte-for-byte identical; the database's
// twins are public.save_pay_route + app_private.pay_route_name_ok (20261216130000) and app_private.intake_payroute_ok (20261220120000).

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
 * Typed text that could become a link where the team reads it (Discord, Telegram render markdown): "://" or "](".
 * The sign-up's names (the company, the pay card's sender, the family sender's first name, the bank) refuse it; the
 * database's twin is app_private.intake_no_link (20261220120000). Pure.
 */
export const hasLinkText = (text: string | null | undefined): boolean => /:\/\/|\]\(/.test(text ?? '');

// Words in many companies' names: never what makes two names the same.
const COMPANY_COMMON = new Set(
   'the and of inc incorporated corp corporation co company ltd llc opc services service solutions group holdings philippines phils phil international intl global outsourcing bpo contact center centre'.split(
      ' '
   )
);
const companyWords = (s: string | null | undefined) =>
   (s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((w) => w.length >= 3 && !COMPANY_COMMON.has(w));
/** A company name with at least one word of its own (not only "Inc.", "Services", "Philippines"…): it can be compared. Pure. */
export const companyReadable = (s: string | null | undefined): boolean => companyWords(s).length > 0;
/** The company they named shares a word with this name (case-insensitive, common words left out). Pure. */
export const sameCompany = (said: string | null | undefined, seen: string | null | undefined): boolean => {
   const a = companyWords(said);
   const b = new Set(companyWords(seen));
   return a.some((w) => b.has(w));
};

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
