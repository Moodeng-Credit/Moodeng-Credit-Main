// The shape of a locked PDF's password typed in Messenger (privacy fix 2026-11-30; used by pdfPasswordReply.ts and
// lockedPdfAsk.ts). The same rules exist in SQL as app_private.pdf_password_like (migration
// 20261201130000_hide_pdf_passwords.sql); pdfPasswordShape.test.ts and supabase/tests/hide_pdf_passwords.test.sql
// check the same list of examples. Pure: no Deno, no npm.

/** What every store and forward gets instead of the password. */
export const PASSWORD_HIDDEN = '🔒 password sent (hidden)';
/** The stored messenger_contact_events.payload of a hidden message (readers look at last_message). */
export const HIDDEN_PAYLOAD = Object.freeze({ redacted: 'pdf_password', last_message: PASSWORD_HIDDEN });

// Words around a password that aren't it ("ito po JUAN1990", "password ko ay …").
const FILLER = new Set([
   'po', 'opo', 'ito', 'eto', 'heto', 'iyan', 'yan', 'yung', 'ung', 'ang', 'ng', 'na', 'nya', 'niya', 'ko', 'ay', 'is', 'its', "it's", 'it',
   'my', 'the', 'this', 'here', 'sir', 'maam', "ma'am", 'mam', 'miss', 'pala', 'lang', 'ata', 'yata', 'e', 'eh', 'ok', 'okay', 'oo', 'hi',
   'hello', 'nga', 'kasi', 'adalah', 'ini', 'nih', 'kak', 'ya'
]);
const KEYWORD = new Set(['password', 'pass', 'passcode', 'passwd', 'pw', 'pwd', 'sandi', 'kata']);
// One-word replies that are never a password (bot keywords included: PROOF, SPIN, DOCS…).
const STOP = new Set([
   'proof', 'proofs', 'photo', 'photos', 'litrato', 'reward', 'rewards', 'spin', 'docs', 'menu', 'start', 'thanks', 'thank', 'thankyou',
   'salamat', 'noted', 'sige', 'okey', 'okie', 'done', 'sent', 'yes', 'yup', 'yeah', 'nope', 'wait', 'please', 'sorry', 'goodmorning',
   'goodafternoon', 'goodevening', 'goodnight', 'morning', 'evening', 'umaga', 'hapon', 'gabi', 'received', 'natanggap', 'paid', 'bayad',
   'wala', 'hindi', 'ewan', 'alam', 'unlocked', 'unlock', 'resend', 'screenshot', 'screenshots', 'ready', 'tapos', 'nasend', 'napadala',
   'help', 'tulong', 'already', 'tomorrow', 'bukas', 'mamaya', 'later', 'cancel', 'confirm', 'confirmed', 'payslip', 'statement', 'gcash',
   'maya', 'terima', 'kasih', 'sudah', 'belum', 'tidak', 'nothing', 'forgot', 'nakalimutan',
   // amounts and questions ("php 1200", "what password?")
   'php', 'peso', 'pesos', 'usd', 'idr', 'about', 'around', 'mga', 'salary', 'sahod', 'sweldo', 'income', 'kita', 'monthly', 'month', 'months',
   'year', 'years', 'days', 'weeks', 'hours', 'what', 'where', 'which', 'when', 'why', 'ano', 'anong', 'saan', 'nasaan', 'paano', 'bakit',
   'alin', 'apa', 'mana', 'bagaimana', 'kenapa'
]);
const strip = (w: string) => w.replace(/^["'“”‘’`([{<]+|["'“”‘’`)\]}>.,!?:;]+$/g, '');

/** A password's shape: letters mixed with digits ("delacruz1234", "Maria@2020"), or an 8-digit date ("01011990"). Pure. */
const strongShape = (w: string) => (/\p{L}/u.test(w) && /\d/.test(w)) || /^\d{8}$/.test(w);

/**
 * Does this message look like the password of a locked PDF? Only asked while a password ask is open, and a yes
 * takes the message out of every other handler, so only clear shapes count: "Juan1990", "delacruz1234",
 * "ito po 01011990", "delacruz 1234" (GCash: surname + last 4 digits), or a word right after "password"
 * ("password: delacruz"). Not a mobile number, a bot keyword, a link, an amount ("php 1200", "15000"), a lone
 * plain word ("Cashier", "GCrypto") or a sentence. Pure.
 */
export const looksLikePasswordReply = (text: string | null | undefined): boolean => {
   const t = String(text ?? '').trim();
   if (!t || t.length > 200) return false;
   const words = t.split(/\s+/).map(strip).filter(Boolean);
   let keyword = false;
   const rest: string[] = [];
   for (const w of words) {
      const low = w.toLowerCase().replace(/[:=]+$/, '');
      if (KEYWORD.has(low)) keyword = true;
      else if (!FILLER.has(low) && !/^[:=\-]+$/.test(w)) rest.push(w);
   }
   const ok = (w: string) => {
      if (w.length < 4 || w.length > 64) return false;
      if (/^(https?:|www\.)/i.test(w) || w.includes('://')) return false;
      if (/^(\+?63|0)9\d{9}$/.test(w.replace(/[-.]/g, ''))) return false;
      if (STOP.has(w.toLowerCase())) return false;
      return true;
   };
   if (rest.length === 1) {
      const w = rest[0];
      if (!ok(w)) return false;
      // after "password" any word counts ("password: delacruz"); alone, only a clear password shape
      return keyword || strongShape(w);
   }
   // GCash's surname + last 4 digits typed with a space: "delacruz 1234".
   if (!keyword && rest.length === 2) {
      const [a, b] = rest;
      const pair = (l: string, d: string) => /^\p{L}{3,}$/u.test(l) && !STOP.has(l.toLowerCase()) && /^\d{4}$/.test(d);
      return pair(a, b) || pair(b, a);
   }
   // "my password is juan1990 po salamat"? Only a clear password-shaped word next to the keyword.
   return keyword && rest.length > 1 && rest.length <= 3 && rest.some((w) => ok(w) && strongShape(w));
};

/** What an AI gets instead of a password someone wrote down in a longer text. */
export const PASSWORD_IN_TEXT = '🔒 (hidden)';
const NOT_A_PASSWORD = new Set([
   'wrong', 'correct', 'incorrect', 'needed', 'required', 'missing', 'unknown', 'different', 'same', 'still', 'already', 'sent', 'protected',
   'hidden', 'given', 'asked', 'with', 'from', 'that', 'there', 'their', 'theirs', 'working', 'locked', 'never', 'none', 'pending', 'invalid',
   'expired', 'birthday', 'birthdate', 'surname', 'lastname', 'last', 'first', 'name', 'typed', 'shared', 'below', 'above', 'attached', 'saved',
   'changed', 'requested', 'written', 'printed', 'provided', 'received', 'forgotten', 'reset', 'resent', 'inside', 'nasa', 'chat', 'tama', 'mali',
   'unreadable', 'unclear', 'not', 'full', 'maiden', 'followed', 'plus', 'asking', 'waiting', 'okay', 'good', 'fine'
]);
// Plain words for it. "PWD" is also a person with disability, "Sandi" a first name, "pass" a verb: after those three only
// a clear password shape counts, never a plain word.
const PASSWORD_WORD = /^(?:pass(?:words?|codes?|wd)(?:nya|ny|niya)?|pw|sandinya)$/i;
const WEAK_WORD = /^(?:pwd|sandi|pass)$/i;
/** "Password:JUAN1990", "pw=…", "password(JUAN1990)" in one go: what comes before the password, and the rest. */
const GLUED = /^([*_"'“‘([]*(pass(?:words?|codes?|wd)?(?:nya|ny|niya)?|pwd|pw|sandi(?:nya)?)[*_"'”’]*([:=/(–-])[*_"'“‘(]*)(.{4,64})$/i;
const CONNECTOR = /^(?:[:=–—-]+|is|ay|was|adalah)$/i;
/** Words that may stand between "password" and its "is" or ":" ("password for the payslip is …"). */
const BETWEEN = new Set(['for', 'of', 'to', 'sa', 'pdf', 'file', 'gcash', 'maya', 'bank', 'statement', 'payslip', 'payslips', 'his', 'her', 'their', 'mine', 'a']);
/** How many words after "password" are looked at. */
const PASSWORD_REACH = 8;

/** A word without the marks around it ("**Password:**" → "Password"). */
const bareOf = (w: string) => strip(w.replace(/^[*_]+|[*_]+$/g, '')).replace(/^[*_]+|[*_:=–—-]+$/g, '');
const endsSentence = (w: string) => /[.!?;][)"'”’*_]*$/.test(w);
const FILE_OR_EMAIL = /\.(?:pdf|jpe?g|png|heic|docx?|xlsx?)$|^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
/** Letters and digits together that are no password: "15th", "₱25k", "100php", "6months", "Nov2026", "payslip2". */
const PLAIN_FACT =
   /^(?:\d{1,2}[a-z]{1,7}|[₱$]?[\d.,]+(?:k|m|php|pesos?|usdc?|idr)?|(?:php|usd|idr|rp|p)[\d.,]+k?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-./]?(?:\d{1,2}|20[2-4]\d)|(?:pay)?slips?_?\d{1,3}|(?:page|photo|file|pic|img|image|statement|bill|screenshot|loan|kyc)_?\d{1,3})$/i;
/** Also "12k-15k", "15th-30th", "Oct-Nov2026"; but "maria-1990" has no such part and stays a password. */
const isPlainFact = (w: string) => {
   if (PLAIN_FACT.test(w)) return true;
   const parts = w.split(/[-–]/);
   return (
      parts.length > 1 &&
      parts.every((p) => PLAIN_FACT.test(p) || /^\p{L}+$/u.test(p)) &&
      parts.some((p) => PLAIN_FACT.test(p) && /\p{L}/u.test(p) && /\d/.test(p))
   );
};
const isPhone = (w: string) => /^(\+?63|0)9\d{9}$/.test(w.replace(/[-.]/g, ''));
const clearPassword = (raw: string) => {
   const w = bareOf(raw);
   if (w.length < 4 || w.length > 64 || /^@|[/\\]|:\/\//.test(w) || FILE_OR_EMAIL.test(w)) return false;
   if (/^\d{8}$/.test(w)) return true;
   return strongShape(w) && !isPlainFact(w) && !isPhone(w);
};
/** Right after "is" or ":", any word or a 4 to 8 digit number can be it. */
const anyPassword = (raw: string) => {
   const w = bareOf(raw);
   const l = w.toLowerCase();
   if (/^\d{4,8}$/.test(w)) return true;
   return w.length >= 4 && !/\d/.test(w) && !/^@|[/\\₱$]/.test(w) && !FILE_OR_EMAIL.test(w) && !STOP.has(l) && !FILLER.has(l) && !NOT_A_PASSWORD.has(l);
};

/** The password in a one-go word, or null ("password-protected", "pw/pwd" and "password:needed" have none). */
const gluedPassword = (w: string): { before: string; rest: string } | null => {
   const m = GLUED.exec(w);
   if (!m) return null;
   const said = (m[3] === ':' || m[3] === '=') && !WEAK_WORD.test(m[2]);
   return clearPassword(m[4]) || (said && anyPassword(m[4])) ? { before: m[1], rest: m[4] } : null;
};

/** GCash's own form, the surname and four digits: "DE GUZMAN 4821". How many words it takes from j on; 0 = not that. */
const surnameAndDigits = (words: string[], j: number, said: boolean): number => {
   for (let n = 1; n <= 3; n++) {
      const w = words[j + n - 1] ?? '';
      const l = bareOf(w).toLowerCase();
      if (!/^\p{L}{2,}$/u.test(bareOf(w)) || /[.,;:!?]$/.test(w) || STOP.has(l) || FILLER.has(l) || NOT_A_PASSWORD.has(l) || BETWEEN.has(l)) return 0;
      const digits = bareOf(words[j + n] ?? '');
      // Without "is" or ":", a year is more likely a year ("password of Acme 2026").
      if (/^\d{4}$/.test(digits)) return said || !/^20[2-4]\d$/.test(digits) ? n + 1 : 0;
   }
   return 0;
};

/**
 * Where the passwords are in a longer text: runs of its words (split on spaces), first and last. Looks on in the same
 * sentence only and stops at the first one found ("A and B" are two), so a payday or a name later in the note stays. Pure.
 */
const passwordRuns = (words: string[]): Array<[number, number]> => {
   const low = words.map((w) => bareOf(w).toLowerCase());
   const runs = new Map<number, number>();
   const add = (j: number, n = 1) => {
      runs.set(j, j + n - 1);
      const end = j + n - 1;
      const joined = /^(?:and|or|at|o|dan|atau|&)$/i.test(words[end + 1] ?? '') ? end + 2 : /,$/.test(words[end]) ? end + 1 : -1;
      if (joined > 0 && joined < words.length && !runs.has(joined) && clearPassword(words[joined])) add(joined);
   };
   words.forEach((w, i) => {
      if (gluedPassword(w)) {
         add(i);
         return;
      }
      const two = (low[i] === 'pass' && /^(?:words?|codes?)$/.test(low[i + 1] ?? '')) || (low[i] === 'kata' && /^sandi(?:nya)?$/.test(low[i + 1] ?? ''));
      const weak = !two && WEAK_WORD.test(low[i]) && low[i - 1] !== 'kata';
      if (!two && !weak && !PASSWORD_WORD.test(low[i])) return;
      const at = two ? i + 1 : i;
      // Before it: "JUAN1990 is the password", "opens with JUAN1990 (password)". Not a username ("juan1990 password needed").
      let linked = /^[([]/.test(w);
      for (let j = i - 1; j >= Math.max(0, i - 4) && !/[.!?;,]$/.test(words[j]); j--) {
         if (linked && clearPassword(words[j])) {
            add(j);
            break;
         }
         if (CONNECTOR.test(words[j]) || /^(?:ang|yung)$/.test(low[j])) linked = true;
         else if (!FILLER.has(low[j])) break;
      }
      let said = /[:=–—-][*_"'”’)]*$/.test(words[at]);
      if (!said && endsSentence(words[at])) return;
      // next = nothing else was said yet: a plain word counts only here, a clear password shape in the whole sentence.
      let next = true;
      for (let j = at + 1; j < Math.min(words.length, at + 1 + PASSWORD_REACH); j++) {
         const l = low[j];
         if (CONNECTOR.test(words[j])) {
            // "password was changed": a clear shape counts after "was", a plain word doesn't.
            if (next) said = !/^was$/i.test(words[j]);
            continue;
         }
         if (clearPassword(words[j]) && (next || (!weak && bareOf(words[j]).replace(/\D/g, '').length >= 3))) {
            add(j);
            break;
         }
         const run = next && !weak ? surnameAndDigits(words, j, said) : 0;
         if (run) {
            add(j, run);
            break;
         }
         // "passcode 482155"
         if (next && !weak && !said && /^\d{6}$/.test(bareOf(words[j]))) {
            add(j);
            break;
         }
         if (FILLER.has(l)) {
            // "password niya delacruz": a bare name that ends the sentence.
            const last = j + 2 === words.length || endsSentence(words[j + 1] ?? '');
            if (next && !weak && /^(?:niya|nya|ko)$/.test(l) && j + 1 < words.length && last) said = true;
         } else if (next && said && !weak && anyPassword(words[j])) {
            add(j);
            break;
         } else if (said || !BETWEEN.has(l)) {
            if (weak) break;
            next = false;
         }
         if (endsSentence(words[j])) break;
      }
   });
   return [...runs].sort((a, b) => a[0] - b[0]);
};

/**
 * A note with a password in it ("Password is JUAN1990" in a host's call notes) → the same note without it. A clear
 * password shape near the word "password" goes, and so does any word right after "is" or ":"; "password protected"
 * stays readable. For every text that goes into an AI prompt: what the AI never sees it can't repeat. Pure.
 */
export const withoutPasswords = (text: string): string => {
   if (!/pass|pwd|\bpw\b|sandi/i.test(text)) return text;
   const bits = text.split(/(\s+)/);
   const at = bits.map((_, i) => (i % 2 === 0 ? i : -1)).filter((i) => i >= 0 && bits[i] !== '');
   const runs = passwordRuns(at.map((i) => bits[i]));
   for (const [from, to] of runs) {
      const before = gluedPassword(bits[at[from]])?.before ?? '';
      const after = /[.,;!?)]$/.exec(bits[at[to]])?.[0] ?? '';
      for (let i = at[from]; i <= at[to]; i++) bits[i] = '';
      bits[at[from]] = `${before}${PASSWORD_IN_TEXT}${after}`;
   }
   return runs.length ? bits.join('') : text;
};

/** Every text inside a JSON value, without written-down passwords. Pure. */
export const deepWithoutPasswords = <T>(value: T): T => {
   if (typeof value === 'string') return withoutPasswords(value) as T;
   if (Array.isArray(value)) return value.map((v) => deepWithoutPasswords(v)) as T;
   if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>;
      // {question: "What is the PDF password?", answer: "JUAN1990"}: the answer alone doesn't say what it is.
      const asked = ['question', 'label', 'q'].some((k) => typeof o[k] === 'string' && /password|passcode|sandi/i.test(o[k] as string));
      return Object.fromEntries(
         Object.entries(o).map(([k, v]) => [k, asked && typeof v === 'string' && looksLikePasswordReply(v) ? PASSWORD_IN_TEXT : deepWithoutPasswords(v)])
      ) as T;
   }
   return value;
};

/** What a note gives as a password, to try on a locked file (memory only, never shown). Pure. */
export const passwordsIn = (text: string | null | undefined): string[] => {
   const words = String(text ?? '').split(/\s+/).filter(Boolean);
   const out: string[] = [];
   for (const [from, to] of passwordRuns(words)) {
      if (to > from) {
         const parts = words.slice(from, to + 1).map(bareOf);
         out.push(parts.join(''), parts.join(' '), parts.slice(-2).join(''));
         continue;
      }
      const raw = gluedPassword(words[from])?.rest ?? words[from];
      out.push(bareOf(raw), strip(raw), raw);
   }
   return [...new Set(out)].filter((w) => w.length >= 4 && w.length <= 64).slice(0, 12);
};
