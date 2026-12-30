// Does a question ask for a paper? Then it is not put to the borrower: what is still missing is asked in ONE place, the list
// (stillNeeded.ts and the rows of the loan form). The AI's own "Can you send a payslip …?" stood next to that row, 56 times in two
// weeks, 16 answers, and many sent the same paper again (measured 2026-12-31). The team reads its words instead (George, 2026-11-20:
// "dont block them just give us a flag").
//
// How sure: 'yes' = it is of kind file or photo, or asks to send, show or share a paper, or whether they have one.
// 'no' = a question to answer in words, also when it names a paper ("What is the deduction on your payslip?") or money that was sent.
// 'unsure' = it asks to send or show something we can't name, or speaks of a screenshot. Unsure goes to the team too: a question
// less costs nothing, a second asker does. English, Filipino and Bahasa, as the AI writes them. Pure, no imports.

export type WordsOfAsk = { en: string; local?: string | null; kind?: 'text' | 'file' | 'photo' | null };
export type AsksForPaper = 'yes' | 'no' | 'unsure';

const PAPER = new RegExp(
   `\\b(?:${[
      'pay ?-?slips?', 'payroll', 'papers?', 'documents?', 'docs?', 'files?', 'pdfs?', 'statements?', 'histor(?:y|ies)', 'screenshots?', 'screens?', 'photos?', 'pictures?', 'pics?',
      'cop(?:y|ies)', 'ids?', 'certificates?', 'coe', 'contracts?', 'receipts?', 'bills?', 'permits?', 'profile', 'proofs?', 'records?', 'letters?', 'pages?', 'invoices?',
      // Bahasa
      'slip gaji', 'dokumen', 'berkas', 'riwayat', 'mutasi', 'rekening koran', 'tangkapan layar', 'foto', 'ktp', 'surat', 'kontrak', 'bukti', 'struk', 'halaman',
      // Filipino
      'papel', 'dokumento', 'larawan', 'litrato', 'resibo', 'kontrata', 'patunay'
   ].join('|')})\\b`,
   'i'
);
/** Somebody is asked to hand something over. Never "who did you send …", "I can see …" or "ang pinadala mo": that is money. */
const HAND_OVER = new RegExp(
   [
      '\\b(?:can|could|will|would)\\b (?:you|u)\\b(?: (?:also|please|kindly|still|just|maybe|then))* (?:re-?send|send|show|share|upload|attach|provide|submit|forward|add|give)\\b',
      '\\b(?:can|could|may)\\b (?:we|i)\\b(?: (?:also|please))* (?:see|have|get)\\b',
      '\\b(?:please|kindly|pls)\\b(?: (?:also|just|then))* (?:re-?send|send|show|share|upload|attach|provide|submit|forward|add|give)\\b',
      '(?:^|[.!?:,] *)(?:(?:and|also|then|just) )?(?:re-?send|upload|attach|submit|send|show|share)\\b',
      '\\bwe(?:’|\')?(?:ll)? (?:(?:also|still|only|just) )?need\\b',
      '\\bpaki-? ?(?:send|share|upload|attach|pakita|padala|bigay|add|lagay|screenshot)',
      '\\b(?:pwede|puwede|maaari|kaya|pwedeng|puwedeng|maaaring)\\b[^.?!]{0,20}?\\b(?:i-?send|mag-?send|makapag-?send|ipadala|magpadala|ipakita|magpakita|i-?share|mag-?share|i-?upload|mag-?upload|i-?add|magbigay|ibigay|makita)\\b',
      '(?:^|[.!?:,] *)(?:i-?send|ipadala|ipakita|i-?share|i-?upload)\\b',
      '\\b(?:bisa|boleh|bisakah|bolehkah|tolong|mohon|silakan|harap)\\b(?: (?:kamu|anda|kami|juga|minta|untuk))* (?:kirim(?:kan)?|mengirim(?:kan)?|tunjukkan|menunjukkan|perlihatkan|bagikan|membagikan|unggah|mengunggah|lampirkan|melampirkan|tambah(?:kan)?|menambah(?:kan)?|lihat|melihat)\\b',
      '(?:^|[.!?:,] *)(?:kirim(?:kan)?|unggah|lampirkan)\\b'
   ].join('|'),
   'i'
);
/** Of those, the ones that hand over a thing and not a word. "Can you share more about her?" is a question. */
const A_THING = /(?:\bre-?send|\bsend|upload|attach|\bsubmit|\bshow|-?send\b|padala|pakita|\bkirim|mengirim|unggah|lampirkan|tunjukkan|perlihatkan)/i;
/** Right after the verb: something to say, not a paper ("send us the name of …", "share why …"). */
const IN_WORDS =
   /\b(?:share|show|give|send|provide|add|have|get|see|need) (?:us |me |with us |to know |to hear )*(?:(?:what|why|who|whom|whose|how|when|where|which|if|whether|more about)\b|(?:your |the |his |her |their |a |some )?(?:full |exact |more |short )?(?:names?|numbers?|reasons?|amounts?|dates?|details?|information|info|explanation)\b)/i;
/** "Do you have a payslip for November?", never "do you have a loan on your payslip?" or "do you have other bills?". */
const HAVE_ONE = new RegExp(
   '\\b(?:do you (?:still |also )?have|have you got|meron ka|mayroon ka|may|apakah (?:kamu |anda )?(?:punya|ada)|kamu punya|anda punya)\\b' +
      '(?: (?!(?:on|in|at|for|from|with|that|sa|ng|di|pada|dari|untuk)\\b)[\\p{L}\\d’\'-]+){0,4}? ' +
      '(?:pay ?-?slips?|statements?|histor(?:y|ies)|screenshots?|certificates?|coe|contracts?|receipts?|permits?|documents?|papers?|proofs?|copy|copies|ids?|slip gaji|dokumen|riwayat|surat|kontrak|bukti|papel|dokumento|resibo|kontrata)\\b',
   'iu'
);
const SHOT = /\b(?:screen ?shots?|tangkapan layar|upload|attach)\b/i;

const inWords = (text: string): AsksForPaper => {
   const t = text.replace(/\s+/g, ' ').trim();
   if (!t) return 'no';
   if (HAND_OVER.test(t)) {
      if (IN_WORDS.test(t) && !SHOT.test(t)) return 'no';
      return PAPER.test(t) ? 'yes' : A_THING.test(t) ? 'unsure' : 'no';
   }
   if (HAVE_ONE.test(t)) return 'yes';
   return SHOT.test(t) ? 'unsure' : 'no';
};

/** Pure. */
export const asksForPaper = (q: WordsOfAsk): AsksForPaper => {
   if (q.kind === 'file' || q.kind === 'photo') return 'yes';
   const all = [inWords(q.en), inWords(q.local ?? '')];
   return all.includes('yes') ? 'yes' : all.includes('unsure') ? 'unsure' : 'no';
};

/** The questions for the borrower, and those that are for the team. Pure. */
export const splitAsks = <Q extends WordsOfAsk>(questions: readonly Q[]): { ask: Q[]; team: Q[] } => ({
   ask: questions.filter((q) => asksForPaper(q) === 'no'),
   team: questions.filter((q) => asksForPaper(q) !== 'no')
});

const LABEL = 'A paper the AI would like';
/** For the team's post, or null. The AI's words, unchanged. Pure. */
export const wantedLine = (team: readonly WordsOfAsk[]): string | null =>
   team.length ? `📄 ${LABEL}. Not asked: what is missing is asked in one place, their list.\n${team.map((q) => `• ${q.en}`).join('\n')}` : null;

/** The same on a link's read, one note a paper. Never given to an AI that writes to them (stillNeeded.ts isNotAskedLine). Pure. */
export const wantedNote = (words: string): string => `${LABEL} (not asked, their list asks for what is missing): “${words}”`;
export const isWantedNote = (words: string): boolean => words.startsWith(`${LABEL} (`);

type Check = { key: string; label: string; status: 'pass' | 'warn' | 'fail' | 'skip'; notes: string[] };
export const PAPER_WANTED = 'paper_wanted';
/**
 * The same words kept on the send, as a check of its own that neither passes nor fails. Never in `flags`: a payslip with an empty list
 * of flags counts as proof of pay (app_private.limit_ai_evidence), and one more line there would lower somebody's limit. Pure.
 */
export const withWanted = <C extends Check>(checks: readonly C[] | null | undefined, team: readonly WordsOfAsk[]): Array<C | Check> => {
   const list: Array<C | Check> = Array.isArray(checks) ? [...checks] : [];
   if (!team.length) return list;
   const old = list.find((c) => c.key === PAPER_WANTED);
   const before = old?.notes ?? [];
   const notes = [...before, ...team.map((q) => q.en).filter((w) => !before.includes(w))];
   return [...list.filter((c) => c.key !== PAPER_WANTED), { ...old, key: PAPER_WANTED, label: LABEL, status: 'skip', notes }];
};
