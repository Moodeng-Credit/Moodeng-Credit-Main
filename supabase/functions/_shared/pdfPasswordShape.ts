// The shape of a locked PDF's password typed in Messenger (privacy fix 2026-11-30; used by pdfPasswordReply.ts and
// lockedPdfAsk.ts). The same rules exist in SQL as app_private.pdf_password_like (migration
// 20261130190000_hide_pdf_passwords.sql); pdfPasswordShape.test.ts and supabase/tests/hide_pdf_passwords.test.sql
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
   'maya', 'terima', 'kasih', 'sudah', 'belum', 'tidak', 'nothing', 'forgot', 'nakalimutan'
]);
const strip = (w: string) => w.replace(/^["'“”‘’`([{<]+|["'“”‘’`)\]}>.,!?:;]+$/g, '');

/** A password's shape: letters with digits or a symbol, a 6–12 digit number, or (alone) a 6+ letter word. Pure. */
const strongShape = (w: string) => {
   const letters = /\p{L}/u.test(w);
   const digits = /\d/.test(w);
   const symbol = /[^\p{L}\p{N}]/u.test(w);
   return (letters && (digits || symbol)) || /^\d{6,12}$/.test(w);
};

/**
 * Does this message look like the password of a locked PDF? Only asked while a password ask is open. Not a PH
 * mobile number, a bot keyword, a link, an amount ("15000") or a sentence; yes for "Juan1990", "delacruz1234",
 * "password: abc123", "ito po 01011990", a lone surname-style word ("delacruz"). Pure.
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
      return strongShape(w) || (/^\p{L}+$/u.test(w) && w.length >= 6);
   }
   // GCash's surname + last 4 digits typed with a space: "delacruz 1234".
   if (!keyword && rest.length === 2) {
      const [a, b] = rest;
      const pair = (l: string, d: string) => /^\p{L}{3,}$/u.test(l) && !STOP.has(l.toLowerCase()) && /^\d{4,8}$/.test(d);
      return pair(a, b) || pair(b, a);
   }
   // "my password is juan1990 po salamat"? Only a clear password-shaped word next to the keyword.
   return keyword && rest.length > 1 && rest.length <= 3 && rest.some((w) => ok(w) && strongShape(w));
};
