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
   'hidden', 'given', 'asked', 'with', 'from', 'that', 'there', 'their', 'theirs', 'working', 'locked', 'never', 'none', 'pending', 'invalid'
]);
/** Quotes off, ends kept (":" after a word says the password follows). */
const strip2 = (w: string) => w.replace(/["'“”‘’`)\]}>.,!?]+$/g, '');
const PASSWORD_WORD = /^(?:pass(?:words?|codes?|wd)|pwd|pw|sandi)$/i;
const CONNECTOR = /^(?:[:=–-]+|is|ay|was|adalah)$/i;
/** How many words after "password" are looked at. */
const PASSWORD_REACH = 8;

/** Where the passwords are in a longer text: the indexes of its words (split on spaces). Pure. */
const passwordSpots = (words: string[]): number[] => {
   const low = words.map((w) => strip(w).toLowerCase().replace(/[:=]+$/, ''));
   const spots = new Set<number>();
   words.forEach((w, i) => {
      // "Password:JUAN1990" in one go.
      const glued = /^["'“(]?pass(?:word|code)?s?[:=](.{4,64})$/i.exec(w);
      if (glued) spots.add(i);
      const two = low[i] === 'pass' && /^(?:words?|codes?)$/.test(low[i + 1] ?? '');
      if (!PASSWORD_WORD.test(low[i]) && !two && low[i] !== 'pass') return;
      let said = /[:=]$/.test(strip2(w)) || (two && /[:=]$/.test(strip2(words[i + 1])));
      for (let j = i + (two ? 2 : 1); j < Math.min(words.length, i + 1 + PASSWORD_REACH); j++) {
         const bare = strip(words[j]);
         if (CONNECTOR.test(words[j]) || CONNECTOR.test(bare)) {
            said = true;
            continue;
         }
         const l = low[j];
         if (FILLER.has(l)) continue;
         const clear = strongShape(bare) && bare.length >= 4;
         const word = said && bare.length >= 4 && !STOP.has(l) && !NOT_A_PASSWORD.has(l);
         if (clear || word) {
            spots.add(j);
            // "DELACRUZ 1234": the four digits belong to it.
            if (/^\d{4}$/.test(strip(words[j + 1] ?? ''))) spots.add(j + 1);
         }
         said = /[:=]$/.test(strip2(words[j]));
      }
   });
   return [...spots].sort((a, b) => a - b);
};

/**
 * A note with a password in it ("Password is JUAN1990" in a host's call notes) → the same note without it. A clear
 * password shape near the word "password" goes, and so does any word right after "is" or ":"; "password protected"
 * stays readable. For every text that goes into an AI prompt: what the AI never sees it can't repeat. Pure.
 */
export const withoutPasswords = (text: string): string => {
   if (!/pass|pwd|\bpw\b|sandi/i.test(text)) return text;
   const bits = text.split(/(\s+)/);
   const at = bits.map((b, i) => (i % 2 === 0 ? i : -1)).filter((i) => i >= 0 && bits[i] !== '');
   const spots = passwordSpots(at.map((i) => bits[i]));
   for (const s of spots) {
      const w = bits[at[s]];
      const glued = /^(["'“(]?pass(?:word|code)?s?[:=])/i.exec(w);
      bits[at[s]] = `${glued ? glued[1] : ''}${PASSWORD_IN_TEXT}${/[.,;!?)]$/.exec(w)?.[0] ?? ''}`;
   }
   return spots.length ? bits.join('') : text;
};

/** Every text inside a JSON value, without written-down passwords. Pure. */
export const deepWithoutPasswords = <T>(value: T): T => {
   if (typeof value === 'string') return withoutPasswords(value) as T;
   if (Array.isArray(value)) return value.map((v) => deepWithoutPasswords(v)) as T;
   if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, deepWithoutPasswords(v)])) as T;
   return value;
};

/** What a note gives as a password, to try on a locked file (memory only, never shown). Pure. */
export const passwordsIn = (text: string | null | undefined): string[] => {
   const words = String(text ?? '').split(/\s+/).filter(Boolean);
   const spots = passwordSpots(words);
   const out: string[] = [];
   for (const i of spots) {
      const raw = words[i].replace(/^["'“(]?pass(?:word|code)?s?[:=]/i, '');
      out.push(strip(raw), raw);
      if (spots.includes(i + 1)) out.push(`${strip(raw)}${strip(words[i + 1])}`, `${strip(raw)} ${strip(words[i + 1])}`);
   }
   return [...new Set(out)].filter((w) => w.length >= 4 && w.length <= 64).slice(0, 12);
};
