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
   const parts = surname
      .flatMap((w) => w.split('-'))
      .map(squash)
      .filter((p) => p.length >= 2 && !PARTICLES.has(p));
   const out = [whole, ...(parts.length > 1 ? parts : [])].filter((x) => x.length >= 2);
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

/** Does a typed password that opened the file start with one of the account's surname forms? (store only the boolean). Pure. */
export const typedMatchesSurname = (typed: string, names: ReadonlyArray<string | null | undefined>) => {
   const t = squash(typed);
   return names.flatMap((n) => surnameForms(n)).some((s) => t.startsWith(s));
};
