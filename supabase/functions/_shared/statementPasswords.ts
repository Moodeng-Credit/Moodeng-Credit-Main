// Statement step: the short list of passwords to try on a locked statement PDF (owner's rule 2026-11-30:
// open them automatically, from the provider's PUBLISHED rule and the borrower's OWN account data only; no
// guessing beyond the list). GCash (help.gcash.com, see statement-howto-research.md): the surname in small
// letters + the last 4 digits of the mobile number, e.g. delacruz1234. Other providers: none today (GoTyme
// sends the password in its email), so their files go straight to the ask.
// Every candidate lives in memory only for one read. Never stored, never logged, never sent to the AI or put
// in an analytics event. Pure: no Deno, no npm, so vitest imports it too.

export const MAX_CANDIDATES = 10;
export type PasswordRule = 'gcash_surname_last4';

// Particles that belong to a Filipino compound surname ("dela Cruz", "de los Santos", "San Juan").
const PARTICLES = new Set(['de', 'del', 'dela', 'la', 'las', 'los', 'delos', 'delas', 'san', 'sta', 'santa', 'sto', 'santo', 'di', 'da', 'van', 'von', 'mac', 'mc']);
const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;

/** Lowercase letters only: ñ → n, accents dropped, spaces, hyphens, dots and apostrophes removed. Pure. */
export const squash = (s: string) =>
   s
      .toLowerCase()
      .replace(/ñ/g, 'n')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z]/g, '');

/**
 * The surname forms to try, longest first: the whole compound surname squashed ("delacruz"), and each part
 * of a compound one ("santos-reyes" → "santosreyes", "santos", "reyes"; "dela cruz" → "delacruz", "cruz").
 * Accepts "Juan Dela Cruz", "DELA CRUZ, JUAN", "Ana Santos-Reyes Jr.". Pure.
 */
export const surnameForms = (fullName: string | null | undefined): string[] => {
   const raw = String(fullName ?? '').trim();
   if (!raw) return [];
   let surname: string[];
   if (raw.includes(',')) {
      surname = raw.split(',')[0].trim().split(/\s+/);
   } else {
      const words = raw.split(/\s+/).filter((w) => !SUFFIX.test(w));
      if (words.length < 2) return [];
      // The last word, plus any particles right before it ("Juan Dela Cruz" → "Dela Cruz").
      let i = words.length - 1;
      while (i - 1 >= 1 && PARTICLES.has(squash(words[i - 1]))) i--;
      surname = words.slice(i);
   }
   const whole = squash(surname.join(''));
   const all = surname.flatMap((w) => w.split('-')).map(squash);
   const parts = all.filter((p) => p.length >= 2 && !PARTICLES.has(p));
   const out = [whole, ...(all.length > 1 ? parts : [])].filter((x) => x.length >= 2);
   return [...new Set(out)];
};

/** The last 4 digits of each distinct mobile number (any format: +63 917…, 0917…). Pure. */
export const lastFours = (phones: ReadonlyArray<string | null | undefined>): string[] => [
   ...new Set(
      phones
         .map((p) => String(p ?? '').replace(/\D/g, ''))
         .filter((d) => d.length >= 10)
         .map((d) => d.slice(-4))
   )
];

/** At most MAX_CANDIDATES passwords for a provider's rule, from the account's own name and numbers. Pure. */
export const candidatePasswords = (
   rule: PasswordRule | null | undefined,
   account: { names: ReadonlyArray<string | null | undefined>; phones: ReadonlyArray<string | null | undefined> }
): string[] => {
   if (rule !== 'gcash_surname_last4') return [];
   const surnames = [...new Set(account.names.flatMap((n) => surnameForms(n)))];
   const fours = lastFours(account.phones);
   const out: string[] = [];
   for (const s of surnames) for (const f of fours) out.push(`${s}${f}`);
   return [...new Set(out)].slice(0, MAX_CANDIDATES);
};

/** A Philippine mobile number they typed (0917 123 4567, +63917…, 917…), digits only; null when it is anything else. Pure. */
export const typedMobile = (typed: string | null | undefined): string | null => {
   const t = String(typed ?? '').trim();
   const digits = t.replace(/\D/g, '');
   return /^[+\d][\d\s().-]*$/.test(t) && /^(?:0?63|0)?9\d{9}$/.test(digits) ? digits : null;
};

/**
 * What to try for the text they typed, most likely first: the text itself and, when it is a mobile number, GCash's
 * published password for that number (their surname + its last 4 digits). George, 2026-12-26: asking for a "password"
 * feels wrong to people. Every GCash file we had to ask about was under another number than the ones we hold, so the
 * screens ask for the GCash number instead. The number is used like a password: in memory, never kept. Pure.
 */
export const typedTries = (typed: string | null | undefined, names: ReadonlyArray<string | null | undefined>): string[] => {
   const t = String(typed ?? '').trim();
   if (!t) return [];
   const mobile = typedMobile(t);
   return [...new Set([t, ...(mobile ? candidatePasswords('gcash_surname_last4', { names, phones: [mobile] }) : [])])];
};

/** Does a typed password that opened the file start with one of the account's surname forms? (store only the boolean). Pure. */
export const typedMatchesSurname = (typed: string, names: ReadonlyArray<string | null | undefined>) => {
   const t = squash(typed);
   return names.flatMap((n) => surnameForms(n)).some((s) => t.startsWith(s));
};

// ── More providers (fix round 2026-11-30, research: scratchpad statement-password-rules.md) ─────────────────
// Birthdate rules come ONLY from the ID check's record (kyc_identities.date_of_birth); without it they are
// skipped. Several PH banks use the birthdate in one of three shapes, so a locked file from a bank or from an
// unknown provider tries all three (cheap local tries). Weak rules (a developer's notes, not the provider) are
// tried but never shown as a hint. Every try is local; nothing here is stored, logged or sent anywhere.

/** Hard cap on the tries for one locked file, all rules together. */
export const MAX_TRIES = 24;

export type PdfProvider =
   | 'gcash'
   | 'maya'
   | 'maya_credit'
   | 'gotyme'
   | 'bdo'
   | 'security_bank'
   | 'china_bank'
   | 'bank'
   | 'payslip'
   | 'unknown';

export type PasswordAccount = {
   names: ReadonlyArray<string | null | undefined>;
   phones: ReadonlyArray<string | null | undefined>;
   /** From the ID check only (YYYY-MM-DD). */
   birthdate?: string | null;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The birthdate shapes the banks publish, from "1985-01-08":
 *   Mmmddyyyy  Jan081985  (BDO credit card eSOA since 2025-06-15)
 *   ddMmmyyyy  08Jan1985  (BDO before that, China Bank CASA eSOA, Maya credit card's first half)
 *   DDMMMYYYY  08JAN1985  (Security Bank credit card eSOA)
 * A missing or impossible date gives nothing. Pure.
 */
export const birthdateForms = (iso: string | null | undefined) => {
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
   if (!m) return null;
   const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
   if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
   const mmm = MONTHS[mo - 1];
   const dd = m[3];
   return { Mmmddyyyy: `${mmm}${dd}${m[1]}`, ddMmmyyyy: `${dd}${mmm}${m[1]}`, DDMMMYYYY: `${dd}${mmm.toUpperCase()}${m[1]}` };
};

/** "juan" → "Juan". Pure. */
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The first given name of each real name ("Juan Dela Cruz" → "juan"; "DELA CRUZ, JUAN" → "juan"), squashed. Pure. */
export const firstNames = (names: ReadonlyArray<string | null | undefined>) => [
   ...new Set(
      names
         .map((n) => String(n ?? '').trim())
         .filter(Boolean)
         .map((n) => (n.includes(',') ? n.split(',')[1]?.trim().split(/\s+/)[0] ?? '' : n.split(/\s+/)[0]))
         .map(squash)
         .filter((x) => x.length >= 2)
   )
];

/** Last N digits of each distinct mobile (N = 5 or 6 for Maya's rules). Pure. */
const lastDigits = (phones: ReadonlyArray<string | null | undefined>, n: number) => [
   ...new Set(
      phones
         .map((p) => String(p ?? '').replace(/\D/g, ''))
         .filter((d) => d.length >= 10)
         .map((d) => d.slice(-n))
   )
];

const gcashRule = (a: PasswordAccount) => candidatePasswords('gcash_surname_last4', a);
const birthRule = (a: PasswordAccount, order: Array<'Mmmddyyyy' | 'ddMmmyyyy' | 'DDMMMYYYY'>) => {
   const f = birthdateForms(a.birthdate);
   return f ? order.map((k) => f[k]) : [];
};
const ALL_BIRTH: Array<'Mmmddyyyy' | 'ddMmmyyyy' | 'DDMMMYYYY'> = ['ddMmmyyyy', 'Mmmddyyyy', 'DDMMMYYYY'];
// Maya wallet statement (weak): first-name initial + Surname + last 5 of the mobile (JDelacruz12345), and the
// full first name + surname variant (JuanDelacruz12345).
const mayaWalletRule = (a: PasswordAccount) => {
   const surnames = [...new Set(a.names.flatMap((n) => surnameForms(n)))];
   const out: string[] = [];
   for (const f of firstNames(a.names))
      for (const s of surnames)
         for (const five of lastDigits(a.phones, 5)) out.push(`${f[0].toUpperCase()}${cap(s)}${five}`, `${cap(f)}${cap(s)}${five}`);
   return out;
};
// Maya credit card (weak): birthdate ddMmmyyyy + last 6 of the mobile.
const mayaCreditRule = (a: PasswordAccount) => {
   const f = birthdateForms(a.birthdate);
   return f ? lastDigits(a.phones, 6).map((six) => `${f.ddMmmyyyy}${six}`) : [];
};

/**
 * The passwords to try on one locked PDF, most likely first, at most MAX_TRIES. Known provider: its own rule
 * first; banks and unknown providers also get the three birthdate shapes; an unknown provider gets every rule
 * (GCash first: most of our borrowers' files). Payslips need a TIN we do not hold: only the birthdate shapes.
 * Pure.
 */
export const passwordCandidates = (provider: PdfProvider | null | undefined, a: PasswordAccount): string[] => {
   const p = provider ?? 'unknown';
   const lists: string[][] =
      p === 'gcash'
         ? [gcashRule(a)]
         : p === 'bdo'
           ? [birthRule(a, ['Mmmddyyyy', 'ddMmmyyyy', 'DDMMMYYYY'])]
           : p === 'security_bank'
             ? [birthRule(a, ['DDMMMYYYY', 'ddMmmyyyy', 'Mmmddyyyy'])]
             : p === 'china_bank' || p === 'bank' || p === 'gotyme' || p === 'payslip'
               ? [birthRule(a, ALL_BIRTH)]
               : p === 'maya'
                 ? [mayaWalletRule(a), mayaCreditRule(a), birthRule(a, ALL_BIRTH)]
                 : p === 'maya_credit'
                   ? [mayaCreditRule(a), birthRule(a, ALL_BIRTH)]
                   : [gcashRule(a), birthRule(a, ALL_BIRTH), mayaWalletRule(a), mayaCreditRule(a)];
   // Round-robin so one rule with many numbers cannot crowd the others out of the cap.
   const out: string[] = [];
   for (let i = 0; out.length < MAX_TRIES && lists.some((l) => i < l.length); i++)
      for (const l of lists) if (i < l.length && !out.includes(l[i]) && out.length < MAX_TRIES) out.push(l[i]);
   return out;
};

/** A statement's source app / an institution name → the provider for the rules above. Pure. */
export const providerOf = (source: string | null | undefined): PdfProvider => {
   const s = String(source ?? '').toLowerCase();
   if (!s) return 'unknown';
   if (/gcash|g-xchange/.test(s)) return 'gcash';
   if (/maya[ _-]?credit|credit.*maya/.test(s)) return 'maya_credit';
   if (/maya|paymaya/.test(s)) return 'maya';
   if (/gotyme/.test(s)) return 'gotyme';
   if (/\bbdo\b|banco de oro/.test(s)) return 'bdo';
   if (/security[ _-]?bank|secbank/.test(s)) return 'security_bank';
   if (/china[ _-]?bank/.test(s)) return 'china_bank';
   if (/payslip|sprout|payroll/.test(s)) return 'payslip';
   if (/bank|bpi|metrobank|unionbank|landbank|pnb|rcbc|eastwest|komo|tonik|seabank|maribank|cimb|uno|ownbank/.test(s)) return 'bank';
   return 'unknown';
};

/**
 * The hint the ask card may show for a provider. ONLY the published (official) rules — GCash, BDO credit card,
 * Security Bank credit card, China Bank — worded generically, and verified:false (the reviewer marker shows in
 * test mode). Payslips get the HR line. Weak rules (Maya, GoTyme…) never surface. Pure.
 */
export const passwordHint = (provider: PdfProvider | null | undefined, lang: 'en' | 'fil'): { text: string; verified: false } | null => {
   const t = (en: string, fil: string) => ({ text: lang === 'fil' ? fil : en, verified: false as const });
   switch (provider) {
      case 'gcash':
         return t('Usually your surname in small letters + the last 4 digits of your number, like delacruz1234', 'Kadalasan apelyido mo sa maliliit na letra + huling 4 na numero mo, gaya ng delacruz1234');
      case 'bdo':
         return t('Usually your birthday, like Jan081985', 'Kadalasan ang birthday mo, gaya ng Jan081985');
      case 'security_bank':
         return t('Usually your birthday, like 08JAN1985', 'Kadalasan ang birthday mo, gaya ng 08JAN1985');
      case 'china_bank':
         return t('Usually your birthday, like 08Jan1985', 'Kadalasan ang birthday mo, gaya ng 08Jan1985');
      case 'payslip':
         return t('Payslip files often open with a password from your HR (ask them or check the payslip email)', 'Kadalasan may password galing sa HR ang payslip file (itanong sa kanila o tingnan ang email ng payslip)');
      default:
         return null;
   }
};
