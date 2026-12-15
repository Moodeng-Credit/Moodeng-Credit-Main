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
   'expired', 'birthday', 'birthdate', 'surname', 'lastname', 'last', 'first', 'name', 'typed', 'shared', 'below', 'above', 'attached', 'saved'
]);
// Plain words for it. "PWD" is also a person with disability, "Sandi" a first name, "pass" a verb: those three need more.
const PASSWORD_WORD = /^pass(?:words?|codes?|wd)$/i;
const WEAK_WORD = /^(?:pwd|pw|sandi|pass)$/i;
/** "Password:JUAN1990", "pw=…", "password(JUAN1990)" in one go: what comes before the password, and the rest. */
const GLUED = /^([*_"'“‘([]*(?:pass(?:words?|codes?|wd)?|pwd|pw|sandi)[*_"'”’]*([:=/(–-])[*_"'“‘(]*)(.{4,64})$/i;
const CONNECTOR = /^(?:[:=–—-]+|is|ay|was|adalah)$/i;
/** Words that may stand between "password" and its "is" or ":" ("password for the payslip is …"). */
const BETWEEN = new Set(['for', 'of', 'to', 'sa', 'pdf', 'file', 'gcash', 'maya', 'bank', 'statement', 'payslip', 'payslips', 'his', 'her', 'their', 'mine', 'a']);
/** How many words after "password" are looked at. */
const PASSWORD_REACH = 8;

/** A word without the marks around it ("**Password:**" → "Password"). */
const bareOf = (w: string) => strip(w.replace(/^[*_]+|[*_]+$/g, '')).replace(/^[*_]+|[*_:=–—-]+$/g, '');
const endsSentence = (w: string) => /[.!?;][)"'”’*_]*$/.test(w);
/** Letters and digits together that are no password: "15th", "₱25k", "100php", "6months", "Nov2026", "slip1.pdf". */
const PLAIN_FACT =
   /^(?:\d{1,2}[a-z]{1,7}|[₱$]?[\d.,]+(?:k|m|php|pesos?|usdc?|idr)?|(?:php|usd|idr|rp|p)[\d.,]+k?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-./]?(?:\d{1,2}|20[2-4]\d)|.*\.(?:pdf|jpe?g|png|docx?))$/i;
const clearPassword = (raw: string) => {
   const w = bareOf(raw);
   if (w.length < 4 || w.length > 64 || /[/\\]|:\/\//.test(w)) return false;
   if (/^\d{8}$/.test(w)) return true;
   return strongShape(w) && !PLAIN_FACT.test(w) && !/^(\+?63|0)9\d{9}$/.test(w.replace(/[-.]/g, ''));
};

/** The password in a one-go word, or null ("password-protected", "pw/pwd" and "password:needed" have none). */
const gluedPassword = (w: string): { before: string; rest: string } | null => {
   const m = GLUED.exec(w);
   if (!m) return null;
   const bare = bareOf(m[3]);
   const l = bare.toLowerCase();
   const ok = m[2] === ':' || m[2] === '=' ? bare.length >= 4 && !STOP.has(l) && !NOT_A_PASSWORD.has(l) : clearPassword(m[3]);
   return ok ? { before: m[1], rest: m[3] } : null;
};

/**
 * Where the passwords are in a longer text: the indexes of its words (split on spaces). Looks on in the same sentence
 * only and stops at the first one found, so a payday or a name later in the note stays. Pure.
 */
const passwordSpots = (words: string[]): number[] => {
   const low = words.map((w) => bareOf(w).toLowerCase());
   const spots = new Set<number>();
   const add = (j: number) => {
      spots.add(j);
      // "DELACRUZ 1234": the four digits belong to it.
      if (!endsSentence(words[j]) && /^\p{L}+$/u.test(bareOf(words[j])) && /^\d{4}$/.test(bareOf(words[j + 1] ?? ''))) spots.add(j + 1);
   };
   words.forEach((w, i) => {
      if (gluedPassword(w)) {
         spots.add(i);
         return;
      }
      const two = low[i] === 'pass' && /^(?:words?|codes?)$/.test(low[i + 1] ?? '');
      const weak = !two && WEAK_WORD.test(low[i]);
      if (!two && !weak && !PASSWORD_WORD.test(low[i])) return;
      const at = two ? i + 1 : i;
      // Before it: "JUAN1990 is the password", "opens with JUAN1990 (password)".
      for (let j = i - 1; j >= Math.max(0, i - 4) && !/[.!?;,]$/.test(words[j]); j--) {
         if (clearPassword(words[j])) {
            add(j);
            break;
         }
         if (!FILLER.has(low[j]) && !CONNECTOR.test(words[j])) break;
      }
      // "password:" or "**password** -": the very next word is it, whatever it looks like.
      let said = /[:=–—-][*_"'”’)]*$/.test(words[at]);
      if (!said && endsSentence(words[at])) return;
      // next = nothing else was said yet: a plain word counts only here, a clear password shape in the whole sentence.
      let next = true;
      for (let j = at + 1; j < Math.min(words.length, at + 1 + PASSWORD_REACH); j++) {
         const l = low[j];
         if (CONNECTOR.test(words[j])) {
            // "PWD is …" and "Sandi is …" are about a person.
            if (next && !(/^(?:pwd|pw|sandi)$/.test(low[i]) && /^(?:is|ay|was)$/i.test(words[j]))) said = true;
            continue;
         }
         if (clearPassword(words[j]) && (next || !weak)) {
            add(j);
            break;
         }
         if (FILLER.has(l)) {
            // "password niya delacruz": a bare name that ends the sentence.
            const last = j + 2 === words.length || endsSentence(words[j + 1] ?? '');
            if (next && !weak && /^(?:niya|nya|ko)$/.test(l) && j + 1 < words.length && last) said = true;
         } else if (next && said && l.length >= 4 && !/\d/.test(l) && !STOP.has(l) && !NOT_A_PASSWORD.has(l)) {
            add(j);
            break;
         } else if (said || !BETWEEN.has(l)) {
            if (weak) break;
            next = false;
         }
         if (endsSentence(words[j])) break;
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
   const at = bits.map((_, i) => (i % 2 === 0 ? i : -1)).filter((i) => i >= 0 && bits[i] !== '');
   const spots = passwordSpots(at.map((i) => bits[i]));
   for (const s of spots) {
      const w = bits[at[s]];
      bits[at[s]] = `${gluedPassword(w)?.before ?? ''}${PASSWORD_IN_TEXT}${/[.,;!?)]$/.exec(w)?.[0] ?? ''}`;
   }
   return spots.length ? bits.join('') : text;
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
   const spots = passwordSpots(words);
   const out: string[] = [];
   for (const i of spots) {
      const raw = gluedPassword(words[i])?.rest ?? words[i];
      out.push(bareOf(raw), strip(raw), raw);
      if (spots.includes(i + 1)) out.push(`${bareOf(raw)}${bareOf(words[i + 1])}`, `${bareOf(raw)} ${bareOf(words[i + 1])}`);
   }
   return [...new Set(out)].filter((w) => w.length >= 4 && w.length <= 64).slice(0, 12);
};
