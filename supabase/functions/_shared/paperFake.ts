// What can't be real on ONE paper: a test name, a day still to come, an example address (George, 2026-12-29: "it should be
// equipped in each check, for ai generated ones, and clearly fake dates, and fake adresses"). The test names came the same
// day: somebody signed up with a payslip from a payroll program's test page, employee "TESTING 3", number "TEST-03".
//
// The one rule for every paper we read. paperChecks.ts asks it for each saved paper (sign-up, proof links, proof of income,
// money histories, bills, papers from the chat), proofChecks.ts for the papers of a proof link, statementRead.ts for a money
// history, preScreening.ts for the grade. The third kind, a file an AI made, stands in the file itself: fileForensics.ts.
//
// THE READER COPIES, CODE DECIDES. The reader writes down what is printed (samplePaper.ts, the copy of a proof link). What it
// thinks of a paper never counts: on the paper this rule was made for, our AI did say "generic employer address", in the
// middle of a list, and nobody was warned.
//
// Measured on 985 papers of 137 people (60 days): no address, no date on them is a find. What looks like one and is NOT:
//   a pay period, a statement or a permit that ENDS after we got it   payslips come early, statements are asked "to Dec 31"
//   a due date                                                       is always still to come
//   a bank row two days ahead                                        a payment on Saturday is printed with Monday's date
//   a day with no year, or 03/12                                     the reader had to guess
//
// Red for the team, and no automatic yes. Never a no by itself. NEVER FOR THE BORROWER. Pure, no imports from the web: the
// admin page reads paperChecks.ts, which reads this file.
import { nameLevel } from './nameLevel.ts';
import { nameWords } from './ownName.ts';

/** What the shared reader copied off one photo or PDF. Words as printed, nothing it thinks. */
export type Printed = {
   addresses: readonly string[];
   /** The employer, company or shop that gave out the paper. null = the reader looked and none is printed. Not set = not looked for. */
   company?: string | null;
   /** A stamp that says the money WAS paid ("PAID"), with the date printed with it. */
   paid?: { words: string; date: string | null; printed: string | null } | null;
   /** The person the paper was made out to, and their employee number. */
   name?: string | null;
   employeeNo?: string | null;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

// ── names ────────────────────────────────────────────────────────────────────────────────────────────────
/** What people type to try out a program. */
const TEST_NAME = /^(?:test(?:ing|er|s)?|sample|specimen|dummy|demo|example|placeholder|fake|mock(?:up)?|lorem|ipsum|asdf\w*|qwerty\w*)$/;
/** "Test Employee", "Sample User Two". Alone they are a form's own label, which says nothing (nameLevel.isName). */
const BESIDE_TEST = /^(?:employee|user|name|account|person|customer|client|staff|worker|only|one|two|three|first|middle|last|surname)$/;
/** No "demo" here: a shop's demonstrators have numbers like DEMO-12. */
const TEST_NUMBER = /^(?:test(?:ing)?|sample|dummy|example)$/;
/** Names from examples that real people have too. */
const EXAMPLE_PERSON = /^(?:(?:john|jane) doe|doe (?:john|jane)|juana? (?:dela|de la) cruz|(?:dela|de la) cruz juana?)$/;
/** The whole name, its digits and initials left out. A hidden name ("DEMO******") can be anybody's: null. */
const wholeName = (name: string | null | undefined): string[] | null => {
   const words = nameWords(name ?? '');
   return words.length && !words.some((w) => w.masked) ? words.map((w) => w.letters) : null;
};
/** Is every word of it a test word? "Joe Sample" and "Testa" are people. Pure. */
export const isTestName = (name: string | null | undefined): boolean => {
   const words = wholeName(name);
   return !!words && words.some((w) => TEST_NAME.test(w)) && words.every((w) => TEST_NAME.test(w) || BESIDE_TEST.test(w));
};
/** "TEST-03", "SAMPLE 1". Pure. */
export const isTestNumber = (no: string | null | undefined): boolean => !!wholeName(no)?.every((w) => TEST_NUMBER.test(w));
/**
 * A paper made out to nobody, or null. A real person can be called Juan Dela Cruz: such a name counts only on a paper that has
 * to be their own (`own`), next to an account in another name. With no name on the account yet, nothing is said about it. Pure.
 */
export const nameSign = (names: ReadonlyArray<string | null | undefined>, numbers: ReadonlyArray<string | null | undefined>, o: { account?: string | null; own: boolean }): string | null => {
   const others = names.filter((n): n is string => !!n?.trim() && nameLevel(n, o.account) !== 'same');
   const test = others.find(isTestName);
   if (test) return `The name on it is a test name, as on a page made to try out a program: ${quoted(test)}. It is not made out to a real person.`;
   const no = numbers.find(isTestNumber);
   if (no) return `The employee number on it is a test number: ${quoted(no)}. Look at it closely.`;
   const example = o.own && o.account ? others.find((n) => EXAMPLE_PERSON.test(wholeName(n)?.join(' ') ?? '')) : undefined;
   return example ? `The name on it is one used in examples: ${quoted(example)}, and the account has another name. Look at it closely.` : null;
};

// ── addresses ────────────────────────────────────────────────────────────────────────────────────────────
const plain = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
const STREET = '(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|park|plaza|center|centre|building|bldg|tower|district)';
/** Street names nobody has to think about. Commerce Avenue, Innovation Drive and Industrial Road are real ones here: left out. */
const EXAMPLE = '(?:main|business|corporate|company|office|sample|example|any|fake|dummy|test|demo|your|template|street)';
const COUNTED = '(?:123|1234|12345|0{3,5})';
/**
 * Left in from a template: "Anytown", "Your Company Address", "Street Address, City, State ZIP". Only for a text the reader
 * copied as an address. "Company Address" alone is not in it: on a small employer's form that is a label with nothing behind it.
 */
const ANYTOWN = /\bany ?town\b/;
const LEFT_IN =
   /^(?:(?:enter|insert|type) )?your (?:(?:company|business|office|street|full) )*address(?: here)?$|^(?:enter|insert) (?:[a-z]+ )?address(?: here)?$|\byour (?:city|street)\b|^(?:street(?: address| name)? )?city state(?: (?:zip|postal)(?: code)?)?$/;
const BRACKETS = /[[<{][^\]>}]{0,30}\b(?:address|street|city|state|zip)\b[^\]>}]{0,20}[\]>}]/i;
const TEXTBOOK = new RegExp(`\\b${COUNTED} ${EXAMPLE} (?:[a-z]+ )?${STREET}\\b|\\b${COUNTED} street name\\b`);
/** Somebody's home: people do live at 123 Main Street, Barangay so-and-so. */
const HOME = /\b(?:brgy|bgy|barangay|purok|sitio|subd|subdivision|blk|block|lot|phase|village|compound|poblacion)\b/;
/** A street with an example name and any number. Alone it is an address like many: it counts only when no company is named. */
const PLAIN = new RegExp(
   `\\b\\d{1,5} ${EXAMPLE} (?:[a-z]+ )?${STREET}\\b|\\b${COUNTED} (?:elm|oak|maple|park|market|first|second|commerce|commercial|industrial|enterprise|innovation|finance|technology|tech) (?:[a-z]+ )?${STREET}\\b`
);
/** "Company Name", "Your Company Inc.", "ABC Company": a name that names nobody. */
const NO_NAME = /^(?:(?:your|the|my|sample|example|abc|xyz) )?(?:company|employer|business|organi[sz]ation|corporation|corp)(?: name)?(?: (?:inc|llc|ltd|co|corp|corporation))*$|^(?:n a|none|unknown)$/;

/** An example address, also in the middle of a page of text. Pure. */
const exampleInText = (line: string): boolean => {
   const a = plain(line);
   return ANYTOWN.test(a) || BRACKETS.test(line) || (TEXTBOOK.test(a) && !HOME.test(a));
};
/** An example address, whoever is on the paper. `address` = what the reader copied as one. Pure. */
export const isExampleAddress = (address: string): boolean => exampleInText(address) || LEFT_IN.test(plain(address));
const isPlainAddress = (address: string): boolean => PLAIN.test(plain(address)) && !HOME.test(plain(address));
/** Is this the name of a company? "Company Name" is not. Pure. */
export const namesNobody = (company: string | null | undefined): boolean => !str(company) || NO_NAME.test(plain(company as string));

/** The printed field that names the employer or company. */
const NAMES_IT = /^(?:employer|company)(?:_(?:name|brand|legal_name))?$/i;
/** Papers an employer or client gives out: they say who that is. A letter from work is 'other': the clear examples count there. */
const PAY_PAPERS = new Set(['payslip', 'freelance_earnings']);
/** Papers on which "PAID" means that this person got the money. A bill paid before its due date is a good thing. */
const PAID_PAPERS = new Set(['payslip', 'remittance', 'freelance_earnings', 'gig_earnings']);
const quoted = (s: string) => {
   const one = s.replace(/\s+/g, ' ').trim();
   return `“${one.length > 90 ? `${one.slice(0, 89).trimEnd()}…` : one}”`;
};
/**
 * The first address that can't be the real one, in words, or null. `nobody` = somebody looked, and no company is named: then
 * a street with an example name is enough on a paper that says who pays them. Pure.
 */
export const addressSign = (addresses: readonly string[], o: { payPaper: boolean; nobody: boolean }): string | null => {
   const check = `Check that ${o.payPaper ? 'this employer' : 'the company on it'} is real.`;
   const example = addresses.find(isExampleAddress);
   if (example) return `The address on it is an example, like in a template: ${quoted(example)}${o.nobody ? ', and no company name is printed' : ''}. ${check}`;
   const bare = o.payPaper && o.nobody ? addresses.find(isPlainAddress) : undefined;
   return bare ? `No company name is printed on it, only a general address: ${quoted(bare)}. ${check}` : null;
};
/** An address or a name on a photo that is worth a second read before anybody is told. Pure. */
export const worthSecondLook = (p: Printed): boolean => isTestName(p.name) || isTestNumber(p.employeeNo) || p.addresses.some((a) => isExampleAddress(a) || (p.company === null && isPlainAddress(a)));
/** What stays after it: a test name or an example address only when both saw one, a company when either did. Pure. */
export const afterSecondLook = (first: Printed, second: Printed): Printed => ({
   ...first,
   addresses: second.addresses.some(isExampleAddress) ? first.addresses : first.addresses.filter((a) => !isExampleAddress(a)),
   ...(first.company !== undefined ? { company: first.company ?? second.company ?? null } : {}),
   ...(isTestName(first.name) && !isTestName(second.name) ? { name: null } : {}),
   ...(isTestNumber(first.employeeNo) && !isTestNumber(second.employeeNo) ? { employeeNo: null } : {})
});

// ── days ─────────────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && Number.isFinite(Date.parse(v.slice(0, 10)));
const dayOf = (v: unknown): string | null => (isDay(v) ? v.slice(0, 10) : null);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const inWords = (d: string, year = false) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}${year ? ` ${d.slice(0, 4)}` : ''}`;
/** The day in Manila at this moment. */
export const manilaDay = (at: number): string => new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const MONTH_FIRST = new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d\\d)\\b`, 'i');
const DAY_FIRST = new RegExp(`(?:^|[^\\d.,])(\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -]${MONTH}[ ,-]{1,2}(20\\d\\d)\\b`, 'i');
type Written = { y: number; m: number; d: number };
/** The first whole date printed, as its three numbers: with its year, and no doubt which one is the month. */
const written = (words: string): Written | null => {
   const s = words.replace(/\s+/g, ' ');
   const name = (m: string) => MONTHS.findIndex((x) => x.toLowerCase() === m.slice(0, 3).toLowerCase()) + 1;
   let r = MONTH_FIRST.exec(s);
   if (r) return { y: Number(r[3]), m: name(r[1]), d: Number(r[2]) };
   r = DAY_FIRST.exec(s);
   if (r) return { y: Number(r[3]), m: name(r[2]), d: Number(r[1]) };
   r = /(?:^|\D)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s);
   if (r) return { y: Number(r[1]), m: Number(r[2]), d: Number(r[3]) };
   r = /(?:^|[^\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)(?!\d)/.exec(s);
   if (!r) return null;
   const [a, b, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
   // 03/12 can be March or December. 28/12 can't.
   return a > 12 && b <= 12 ? { y, m: b, d: a } : b > 12 && a <= 12 ? { y, m: a, d: b } : a === b ? { y, m: a, d: b } : null;
};
const isoOf = (w: Written | null): string | null => {
   if (!w || w.m < 1 || w.m > 12 || w.d < 1) return null;
   const iso = `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
   // Feb 30 would silently become March 2.
   return Number.isFinite(Date.parse(iso)) && new Date(Date.parse(iso)).toISOString().slice(0, 10) === iso ? iso : null;
};
/** The day printed in these words, only when nothing about it had to be guessed. Pure. */
export const dayPrinted = (words: string | null | undefined): string | null => (words ? isoOf(written(words)) : null);
/** "Feb 30, 2026": month first and with its year, so two columns next to each other are not taken for a date. Pure. */
export const dayThatIsNone = (words: string | null | undefined): string | null => {
   const r = words ? MONTH_FIRST.exec(words.replace(/\s+/g, ' ')) : null;
   const w = r ? written(r[0]) : null;
   return r && w && w.d >= 30 && w.d <= 31 && !isoOf(w) ? r[0] : null;
};

/** Further away than this, the reader guessed the year (a payslip of "Dec 30", sent on January 3). */
const GUESSED_AFTER = 120;
/** 02/01 read as February 1 may be January 2. True when the other way round is a day that has been. Pure. */
const maybeSwapped = (day: string, sentDay: string): boolean => {
   const other = isoOf({ y: Number(day.slice(0, 4)), m: Number(day.slice(8, 10)), d: Number(day.slice(5, 7)) });
   return !!other && other !== day && other <= addDays(sentDay, 1);
};
/**
 * Is this printed day still to come? Some apps print the year the WEEK belongs to: GCash on one iPhone said "As of Dec 29,
 * 2027" on December 29, 2026. So one of the last days of December that has just been, one year too far, is nothing to look
 * at. Pure.
 */
export const stillToCome = (day: string, sentDay: string, room: number): boolean => {
   if (day <= addDays(sentDay, room)) return false;
   const yearBefore = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
   return !(day.slice(5) >= '12-26' && yearBefore <= addDays(sentDay, room) && yearBefore >= addDays(sentDay, -GUESSED_AFTER));
};
/**
 * "PAID" on a payslip or a receipt with a day after the day we got it. A payslip handed out a few days before payday is
 * normal, so without a paid stamp nothing is said. One day later is a clock or a bank's night, not a finding. Pure.
 */
export const paidTooEarly = (p: { paid: string | null; pay_date: string | null; printed?: string | null }, sentDay: string, paper = 'A payslip'): string | null => {
   const payday = dayOf(p.pay_date);
   if (!p.paid?.trim() || !payday || !stillToCome(payday, sentDay, 1)) return null;
   if ((payday > addDays(sentDay, GUESSED_AFTER) || maybeSwapped(payday, sentDay)) && dayPrinted(p.printed) !== payday) return null;
   return `${paper} says it was already paid (“${p.paid.trim().slice(0, 40)}”) on ${inWords(payday)}, but they sent it on ${inWords(sentDay)}, before that day. Ask for proof that this pay arrived.`;
};

const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);
/** Saturday's payment gets Monday's date, and around New Year the next banking day is five days away. */
const BANK_ROOM = 5;
const notYetPaid = /schedul|pending|processing|upcoming|expected|estimat|arriv|should|due/i;
/** A payment that is said to have happened, on a day still to come. `printed` = its own words. Pure. */
export const paymentToCome = (p: { date: string | null; printed: string | null }, sentDay: string, history: boolean): string | null => {
   const day = dayOf(p.date);
   if (!day || !stillToCome(day, sentDay, history ? BANK_ROOM : 1) || dayPrinted(p.printed) !== day || notYetPaid.test(p.printed ?? '')) return null;
   return `A payment on it is dated ${inWords(day, true)}, but they sent it on ${inWords(sentDay)}, before that day. Look at it closely.`;
};

/** The day a paper was made. Never a due date, a pay date, the end of a period or a permit. */
const MADE_ON =
   /^(?:statement_date|request_date|as_of(?:_date)?|statement_as_of|(?:date_)?(?:issued?|printed|generated|signed|tendered)(?:_(?:date|on))?|(?:issue|issued|print|printed|run|letter|bill|billing|invoice|receipt|transaction)_date|date_letter)$/;
const madeLater = (field: Json, sentDay: string): string | null => {
   if (!MADE_ON.test(String(field.key ?? ''))) return null;
   const day = dayPrinted(str(field.source_text)) ?? dayPrinted(str(field.value));
   return day && stillToCome(day, sentDay, BANK_ROOM)
      ? `It is dated ${inWords(day, true)}, but they sent it on ${inWords(sentDay)}, before that day. Look at it closely.`
      : null;
};
/** Pay for days that had not started. Payslips only: internet and rent are billed ahead. */
const startsLater = (start: unknown, sentDay: string): string | null => {
   const day = dayOf(start);
   if (!day || day <= addDays(sentDay, 1) || day > addDays(sentDay, GUESSED_AFTER) || maybeSwapped(day, sentDay)) return null;
   return `It pays for days that start on ${inWords(day)}, but they sent it on ${inWords(sentDay)}, before that day.`;
};

// ── one paper ────────────────────────────────────────────────────────────────────────────────────────────
export type PaperSeen = {
   docType: string | null;
   /** Our reader's whole output (incomeDocs.ts Extracted). `readable` false = only what is printed counts. */
   extracted: unknown;
   /** What the shared reader copied, a photo or PDF each. Not set = it did not look (switch off, an older paper). */
   printed?: readonly Printed[] | null;
   /** The day we got it (Manila). */
   sentDay: string;
   /** The name on the account, from the ID check. Not known yet = names real people have too are left alone. */
   account?: string | null;
   /** true = look only at `printed`; the read just says what kind of paper it is. So a find gets its own photo (fileChecks.ts). */
   printOnly?: boolean;
};
export type MadeUpKind = 'name' | 'paid' | 'period' | 'payment' | 'made' | 'no day' | 'address';
export type MadeUpFind = { kind: MadeUpKind; words: string };
/** Whose paper it is, on the field that says so. A nickname or a profile name is what somebody typed for fun. */
const WHOSE = /^(?:(?:employee|account|member|contractor|customer|payee|full)(?:_holder)?_name|account_holder|employee)$/i;
const EMPLOYEE_NO = /^(?:employee|emp|staff|payroll|personnel)_?(?:no|number|id|code)$/i;
/** These can be in somebody else's name: a bill of the father, a receipt from a sister. */
const NOT_THEIR_OWN = new Set(['', 'other', 'remittance', 'business_permit']);
/** Everything on one paper that can't be real, in words for the team: the name, the days, the address. [] = nothing. Pure. */
export const madeUpSigns = (p: PaperSeen): string[] => madeUpFinds(p).map((f) => f.words);
/** The same, with what each is about. At most one of a kind. Pure. */
export const madeUpFinds = (p: PaperSeen): MadeUpFind[] => {
   const x = obj(p.extracted);
   const read = x.readable !== false;
   const type = p.docType ?? str(x.doc_type) ?? '';
   const printed = p.printed ?? [];
   const slip = obj(x.payslip);
   const all = read ? list(x.fields) : [];
   const whole = read && !p.printOnly;
   const fields = whole ? all : [];
   const rows = whole ? [...list(x.transactions), ...list(x.accounts).flatMap((a) => list(a.transactions))] : [];
   // The same thing on twenty rows is one line.
   const out = new Map<MadeUpKind, string>();
   const say = (what: MadeUpKind, words: string | null | undefined) => {
      if (words && !out.has(what)) out.set(what, words);
   };

   const keyed = (key: RegExp) => fields.filter((f) => key.test(String(f.key ?? ''))).map((f) => str(f.value));
   const names = [...(whole ? [str(x.holder_name), ...list(x.accounts).map((a) => str(a.holder_name))] : []), ...keyed(WHOSE), ...printed.map((q) => q.name)];
   say('name', nameSign(names, [...keyed(EMPLOYEE_NO), ...printed.map((q) => q.employeeNo)], { account: p.account, own: read && !NOT_THEIR_OWN.has(type) }));
   for (const { paid } of printed) {
      // On a paper our reader could not use, the shared one looked for the stamp on payslips and receipts only.
      if (!paid || (read && !PAID_PAPERS.has(type))) continue;
      const words = { paid: paid.words, pay_date: paid.date ?? (read ? dayOf(slip.pay_date) : null), printed: paid.printed };
      say('paid', paidTooEarly(words, p.sentDay, type === 'payslip' ? undefined : 'The paper'));
   }
   if (type === 'payslip' && whole) say('period', startsLater(x.period_start, p.sentDay));
   if (HISTORY.has(type) || type === 'remittance') {
      for (const t of rows) if (!t.date_unsure) say('payment', paymentToCome({ date: str(t.date), printed: str(t.source_text) }, p.sentDay, HISTORY.has(type)));
   }
   for (const f of fields) say('made', madeLater(f, p.sentDay));
   const none = [...rows.map((t) => str(t.source_text)), ...fields.flatMap((f) => [str(f.source_text), str(f.value)])].map(dayThatIsNone).find(Boolean);
   if (none) say('no day', `A date on it does not exist: “${none}”.`);

   const onPaper = fields.filter((f) => /address/i.test(`${f.key} ${f.label}`)).flatMap((f) => str(f.value) ?? []);
   const employer = str(slip.employer) ?? str(all.find((f) => NAMES_IT.test(String(f.key ?? '')))?.value);
   const payPaper = PAY_PAPERS.has(type);
   const looked = printed.filter((q) => q.company !== undefined);
   const nobody = namesNobody(employer) && looked.length > 0 && looked.every((q) => namesNobody(q.company));
   say('address', addressSign([...printed.flatMap((q) => q.addresses), ...onPaper], { payPaper, nobody }));
   return [...out].map(([kind, words]) => ({ kind, words }));
};

/** On a proof of income (incomeDocs.ts): red, among the checks for an edited paper. */
export const MADE_UP_FLAG = 'made_up_paper';
export const madeUpFlag = (sign: string): { code: string; severity: 'red'; detail: string } => ({ code: MADE_UP_FLAG, severity: 'red', detail: sign });

/** The lines of a PDF's own text that count here: an example address, a line that only says PAID. Pure. */
export const printedInText = (text: string): Printed => {
   const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
   const paid = lines.find((l) => /^(?:fully )?paid$/i.test(l));
   return { addresses: lines.filter((l) => l.length <= 160 && exampleInText(l)).slice(0, 3), ...(paid ? { paid: { words: paid, date: null, printed: null } } : {}) };
};
/** The reader's answer → what is printed. Anything that is not text is left out. Pure. */
export const toPrinted = (raw: unknown): Printed => {
   const r = obj(raw);
   const none = (v: unknown) => {
      const s = str(v);
      return s && !/^(?:null|none|n\/a)$/i.test(s) ? s.slice(0, 200) : null;
   };
   const paid = obj(r.paid);
   const words = none(paid.words);
   return {
      addresses: (Array.isArray(r.addresses) ? r.addresses : []).flatMap((a) => none(a) ?? []).slice(0, 6),
      ...('company' in r ? { company: none(r.company) } : {}),
      ...(none(r.name) ? { name: none(r.name) } : {}),
      ...(none(r.employee_no) ? { employeeNo: none(r.employee_no) } : {}),
      ...(words ? { paid: { words, date: dayOf(paid.date), printed: none(paid.printed) } } : {})
   };
};
