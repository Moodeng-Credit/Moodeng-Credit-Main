// What they answered in the app, copied into their Messenger chat: the words (George, 2026-12-26: "like in the app you were
// asked this and you answered this, nice job"). The questions come in the words and the language they saw. Pure, and it
// imports nothing: chatAnswers.ts knows our copies by isAnswerCopy.
export type Lang = 'en' | 'fil' | 'id';
/** missing = a paper they say they cannot send: `q` is its name, `a` is why. */
export type CopyItem = { ref: string; q: string; a: string | null; files?: number; video?: boolean; missing?: boolean };

const SITE = 'https://moodeng.app';
/** Facebook takes 2,000 characters. */
const MAX_TEXT = 1800;
const MAX_ITEMS = 8;
const MAX_WORDS = 220;

const HEAD: Record<Lang, string> = {
   en: 'You answered our questions in the Moodeng app. Here is a copy:',
   // FIL: native check
   fil: 'Sinagot mo ang mga tanong namin sa Moodeng app. Heto ang kopya:',
   // ID: native check
   id: 'Kamu sudah menjawab pertanyaan kami di aplikasi Moodeng. Ini salinannya:'
};
const FILES: Record<Lang, (n: number) => string> = {
   en: (n) => (n === 1 ? 'You sent it ✅' : `You sent ${n} files ✅`),
   fil: (n) => (n === 1 ? 'Na-send mo na ✅' : `Nag-send ka ng ${n} files ✅`),
   id: (n) => (n === 1 ? 'Kamu sudah mengirimnya ✅' : `Kamu mengirim ${n} file ✅`)
};
const VIDEO: Record<Lang, string> = { en: 'You answered in a video ✅', fil: 'Sinagot mo sa video ✅', id: 'Kamu menjawab lewat video ✅' };
const CANNOT: Record<Lang, string> = { en: 'You can’t send it:', fil: 'Hindi mo ito ma-send:', id: 'Kamu tidak bisa mengirimnya:' };
const NICE: Record<Lang, string> = {
   en: 'Nice job! 👍 We got your answers.',
   fil: 'Ang galing! 👍 Natanggap namin ang mga sagot mo.',
   id: 'Kerja bagus! 👍 Jawabanmu sudah kami terima.'
};
/** Something could not be sent: thanks, not praise. */
const THANKS: Record<Lang, string> = {
   en: 'Thank you for telling us. We got your answers.',
   fil: 'Salamat sa pagsabi sa amin. Natanggap namin ang mga sagot mo.',
   id: 'Terima kasih sudah memberi tahu kami. Jawabanmu sudah kami terima.'
};
const OPEN: Record<Lang, (n: number) => string> = {
   en: (n) => `Thank you! ${n === 1 ? '1 question is' : `${n} questions are`} still open in the app 👉 ${SITE}/dashboard`,
   fil: (n) => `Salamat! May ${n} pang tanong sa app 👉 ${SITE}/dashboard`,
   id: (n) => `Terima kasih! Masih ada ${n} pertanyaan di aplikasi 👉 ${SITE}/dashboard`
};

/** Is this message of ours such a copy? Its questions are old ones, answered already. Pure. */
export const isAnswerCopy = (text: string | null | undefined): boolean => Object.values(HEAD).some((h) => (text ?? '').includes(h));

const cut = (s: string): string => {
   const t = s.replace(/\s+/g, ' ').trim();
   return t.length > MAX_WORDS ? `${t.slice(0, MAX_WORDS - 1).trimEnd()}…` : t;
};
/** Never put in a chat, whatever the question was. */
const SECRET = /\b(password|passcode|pass\s?word|pin|mpin|otp|cvv|one[- ]time|(verification|security|log\s?in) code)\b/i;
/** We never write in their chat that we look at betting (George). The app may still have asked it in such words. */
const BETTING =
   /\b(bet|bets|betting|bettor|gaming|gambl\w*|casino|bingo\w*|sabong|slots?|jili\w*|wager\w*|lotto|e-?games?|online games?|sugal|pagsusugal|taya|tumataya|pustahan|judi)\b/i;
/** Never copied: a password or a code, and a question about betting. */
export const isLeftOut = (i: Pick<CopyItem, 'q' | 'a'>): boolean => SECRET.test(i.q) || SECRET.test(i.a ?? '') || BETTING.test(i.q);

/** "I don't have this", "I cannot send it": thanks fits, praise does not. When in doubt, thanks. */
const CANT = /\b(can(no|['’]?)t|can not|do(n['’]?t| not) have|wala|hindi ko|tidak bisa|tidak punya)\b/i;

const answerLine = (i: CopyItem, lang: Lang): string | null => {
   const words = cut(i.a ?? '');
   if (i.missing) return words ? `${CANNOT[lang]} “${words}”` : null;
   const sent = i.video ? VIDEO[lang] : i.files ? FILES[lang](i.files) : '';
   return [sent, words].filter(Boolean).join(' ') || null;
};

/**
 * One message, and the answers that are in it: what does not fit goes in a later one. `hide` takes long numbers out. Null =
 * nothing to say. The number in front of each question also tells our older chat readers that this line is automatic.
 */
export const copyText = (o: {
   lang: Lang;
   first: string | null;
   items: CopyItem[];
   open: number;
   hide?: (s: string) => string;
}): { text: string; refs: string[] } | null => {
   const hide = o.hide ?? ((s: string) => s);
   const head = `Hi${o.first ? ` ${o.first}` : ''}! ${HEAD[o.lang]}`;
   const blocks: string[] = [];
   const refs: string[] = [];
   const said = new Set<string>();
   let missing = false;
   let size = head.length + 160;
   for (const i of o.items) {
      const a = isLeftOut(i) ? null : answerLine(i, o.lang);
      if (!a) continue;
      const pair = `${hide(cut(i.q))}\n➡️ ${hide(a)}`;
      // Two payslips, the same question about both, the same answer: said once.
      if (said.has(pair)) {
         refs.push(i.ref);
         continue;
      }
      const block = `${blocks.length + 1}️⃣ ${pair}`;
      if (blocks.length === MAX_ITEMS || size + block.length + 2 > MAX_TEXT) break;
      blocks.push(block);
      said.add(pair);
      refs.push(i.ref);
      size += block.length + 2;
      missing ||= i.missing === true || (!i.video && !i.files && CANT.test(i.a ?? ''));
   }
   if (!blocks.length) return null;
   const end = o.open > 0 ? OPEN[o.lang](o.open) : missing ? THANKS[o.lang] : NICE[o.lang];
   return { text: [head, ...blocks, end].join('\n\n'), refs };
};
