// How one question about a paper is shown and answered (George, 2026-12-31: 35 shown, 6 answered in a day; every one of them was a box
// to write in). From the question as the server sends it: its short title, the line under it, and the way to answer: two buttons, a few
// answers to tap, a number, a photo, or words. Only the id and the kind decide, never the words of the question: the AI writes some of
// them. One thing more: a question about several loans or deductions carries them (`items`), and each gets a small box of its own. What is sent back is what it always was: words, or a photo. Pure. Drawn by @/components/PaperQuestionBox.
import { BILL_NAME_COPY } from '@/lib/billName';
import { type PaperAsk, type PaperQuestion, type PapersLanguage, type QuestionItem, SAW_APPS, SKIP_IS_AN_ANSWER } from '@/lib/papersStep';

export type CardLanguage = PapersLanguage | 'id';
/** `say` is sent, `label` is on the button. */
export type QuestionTap = { id: string; label: string; say: string };
export type AmountBox = { id: 'low' | 'high'; label: string | null; must: boolean };
export type QuestionWay =
   | { way: 'yes_no'; taps: [QuestionTap, QuestionTap] }
   /** `other` opens the box for their own words. */
   | { way: 'choice'; taps: QuestionTap[]; other: string; hint: string | null }
   /** One box for each loan or deduction. */
   | { way: 'items'; items: QuestionItem[] }
   | { way: 'amount'; boxes: AmountBox[]; every: QuestionTap[]; says: 'pay' | 'left' | 'earns'; quick: QuestionTap | null }
   | { way: 'photo' }
   /** files = more papers can be the answer too. */
   | { way: 'words'; files: boolean; quick: QuestionTap | null };
export type QuestionCard = {
   question: PaperQuestion;
   /** The question without the round in front of its id: what it is about, for the events. */
   about: string;
   /** What we saw, said before the question. */
   fact: string | null;
   title: string;
   /** How to answer, said after it. */
   help: string | null;
   picture: string;
   /** They may leave it: saved as skipped, so it does not come back. */
   skip: boolean;
   n: number;
   of: number;
} & QuestionWay;

const tap = (id: string, label: string, say = label): QuestionTap => ({ id, label, say });
/** Filipino and Bahasa (the Indonesian sign-up). FIL / ID: native check */
const pick = (lang: CardLanguage, en: string, fil: string, id = en) => (lang === 'fil' ? fil : lang === 'id' ? id : en);

/** "r2_d_pay_amount" (asked in a later round) is about the same thing as "d_pay_amount". Pure. */
export const questionAbout = (id: string): string => id.replace(/^r\d+_/, '');

/** The ways an answer can be given, by what the question is about. No entry = words. FIL: native check */
function wayOf(about: string, { kind, items }: PaperQuestion, lang: CardLanguage): QuestionWay {
   if (kind === 'photo') return { way: 'photo' };
   const who = BILL_NAME_COPY[lang === 'fil' ? 'fil' : 'en'].who;
   const words = (quick: QuestionTap | null = null): QuestionWay => ({ way: 'words', files: kind === 'file', quick });
   // Pesos and Philippine banks: never asked in Indonesia.
   if (lang === 'id' && about.startsWith('d_')) return words();
   if (items?.length) return { way: 'items', items };
   switch (about) {
      case 'p1':
         return { way: 'yes_no', taps: [tap('yes', pick(lang, 'Yes', 'Oo', 'Ya')), tap('no', pick(lang, 'No', 'Hindi', 'Tidak'))] };
      case 'n1':
         return {
            way: 'choice',
            taps: [
               tap('me', pick(lang, 'It’s mine', 'Sa akin ito', 'Punyaku')),
               tap('spouse', lang === 'id' ? 'Suami atau istriku' : who.spouse),
               tap('parent', lang === 'id' ? 'Orang tuaku' : who.parent),
               tap('employer', pick(lang, 'My employer', 'Employer ko', 'Tempat kerjaku'))
            ],
            other: lang === 'id' ? 'Orang lain' : who.other,
            // The taps say why the paper came. Somebody else does not.
            hint: pick(lang, 'Who is it, and why this paper?', 'Sino ito, at bakit ang papel na ito?', 'Siapa, dan kenapa dokumen ini?')
         };
      case 'd_help_agree':
         return {
            way: 'choice',
            taps: [
               tap('agree', pick(lang, 'They know, and it’s OK', 'Alam nila, at OK lang')),
               tap('not_told', pick(lang, 'They don’t know yet', 'Hindi pa nila alam')),
               tap('against', pick(lang, 'They know, but it’s not OK', 'Alam nila, pero hindi OK'))
            ],
            other: pick(lang, 'Something else', 'Iba pa'),
            hint: null
         };
      case 'd_pay_stopped':
      case 'd_pay_from_self':
         return {
            way: 'choice',
            taps: Object.entries(SAW_APPS).map(([id, name]) => tap(id, name)),
            other: pick(lang, 'Another one', 'Iba pa'),
            hint: null
         };
      case 'd_pay_amount':
         return {
            way: 'amount',
            boxes: [
               { id: 'low', label: pick(lang, 'Lowest', 'Pinakamababa'), must: true },
               { id: 'high', label: pick(lang, 'Highest, if it changes', 'Pinakamataas, kung nagbabago'), must: false }
            ],
            every: [],
            says: 'pay',
            quick: null
         };
      case 'd_debts_paid':
         return {
            way: 'amount',
            boxes: [{ id: 'low', label: null, must: true }],
            every: [],
            says: 'left',
            quick: tap('paid', pick(lang, 'All paid', 'Bayad na lahat'))
         };
      case 'd_help_partner':
         return {
            way: 'amount',
            boxes: [{ id: 'low', label: null, must: true }],
            every: [
               tap('day', pick(lang, 'Daily', 'Araw-araw')),
               tap('week', pick(lang, 'Weekly', 'Lingguhan')),
               tap('month', pick(lang, 'Monthly', 'Buwanan'))
            ],
            says: 'earns',
            quick: tap('nobody', pick(lang, 'Nobody helps me', 'Walang tutulong'))
         };
      case 'd_help_any':
         return words(tap('nobody', pick(lang, 'Only me', 'Ako lang')));
      case 'd_help_side':
         return words(tap('none', pick(lang, 'No side income', 'Wala akong sideline')));
      case 'p3':
         return words(tap('cash', pick(lang, 'Cash', 'Cash', 'Tunai')));
      default:
         return words();
   }
}

/** One small Moodeng a subject, all from pictures the app has. */
const PICTURES: Record<string, string> = {
   p1: '/papers-guides/photo.webp',
   p2: '/papers-guides/mail.webp',
   n1: '/papers-faults/wrong_paper-other_name.webp',
   n2: '/papers-guides/payslip.webp',
   d_pay_amount: '/papers-guides/payslip.webp'
};
const PICTURE = '/hippos/connect/hello.webp';

/** Two questions always have the same words, so they have short ones of their own. FIL: native check */
const SHORT: Record<string, (lang: CardLanguage) => { fact: null; title: string; help: string | null }> = {
   p1: (lang) => ({
      fact: null,
      title: pick(
         lang,
         'Did you change this photo in an app, like Remini?',
         'Binago mo ba ang photo na ito sa isang app, gaya ng Remini?',
         'Apakah foto ini kamu ubah di aplikasi, seperti Remini?'
      ),
      help: null
   }),
   p2: (lang) => ({
      fact: null,
      title: pick(lang, 'Where did you get this payslip?', 'Saan mo nakuha ang payslip na ito?', 'Dari mana kamu dapat slip gaji ini?'),
      help: pick(
         lang,
         'Send a screenshot of the email, chat or company page, with the date.',
         'Mag-send ng screenshot ng email, chat o company page, kita ang date.',
         'Kirim screenshot email, chat, atau halaman perusahaan, dengan tanggalnya.'
      )
   })
};

/**
 * What they are asked is the title; what we saw comes before it, how to answer after it. No question mark = all of it is the title.
 * Only whole sentences move, no word changes. A last sentence that says to type something goes: there is a button for it. Pure.
 */
export function questionWords(q: string, hasQuick = false): { fact: string | null; title: string; help: string | null } {
   const parts = q.trim().split(/(?<=[.?!”])\s+(?=[\p{Lu}“])/u);
   const first = parts.findIndex((p) => p.endsWith('?'));
   if (first < 0) return { fact: null, title: q.trim(), help: null };
   let last = first;
   while (parts[last + 1]?.endsWith('?')) last += 1;
   const after = parts.slice(last + 1).filter((p) => !(hasQuick && /type/i.test(p) && /“[^”]+”\.?$/.test(p)));
   return { fact: parts.slice(0, first).join(' ') || null, title: parts.slice(first, last + 1).join(' '), help: after.join(' ') || null };
}

/** The ones that need an answer first, the ones they may leave last; else the server's order. Pure. */
export const inOrder = (open: readonly PaperQuestion[]): PaperQuestion[] => [
   ...open.filter((q) => !maySkip(q)),
   ...open.filter((q) => maySkip(q))
];
/** Only the loan form's list says `optional`; the two payslip questions are the same everywhere. Pure. */
export const maySkip = (q: PaperQuestion): boolean => q.optional === true || SKIP_IS_AN_ANSWER.has(q.id);

/** The card for the question that comes now, or null. own = this screen has words of its own (English, Filipino). Pure. */
export function questionCard(ask: PaperAsk, lang: CardLanguage, own = true): QuestionCard | null {
   const [question] = inOrder(ask.open);
   if (!question) return null;
   const about = questionAbout(question.id);
   const way = wayOf(about, question, lang);
   const of = Math.max(ask.total, ask.open.length);
   const words = (own && SHORT[about]?.(lang)) || questionWords(question.q, 'quick' in way && way.quick !== null);
   return {
      question,
      about,
      ...words,
      // Their names and amounts stand next to the boxes: not twice.
      ...(way.way === 'items' && way.items.length > 1 ? { fact: words.fact?.replace(/: ₱[^]*$/, '.') ?? null } : {}),
      // Two boxes that say "lowest" and "highest" need no sentence about it.
      ...(way.way === 'amount' && way.boxes.length > 1 ? { help: null } : {}),
      picture: PICTURES[about] ?? PICTURE,
      skip: maySkip(question),
      n: of - ask.open.length + 1,
      of,
      ...way
   };
}

/** "9,300" as they type it: digits only, at most eight. Pure. */
export const typedPesos = (text: string): string => {
   const digits = text
      .replace(/\.\d*$/, '')
      .replace(/\D/g, '')
      .replace(/^0+/, '')
      .slice(0, 8);
   return digits.replace(/\B(?=(\d{3})+$)/g, ',');
};
const pesos = (text: string | undefined): number => Number((text ?? '').replace(/,/g, '')) || 0;

/** Their numbers as the words we send, or null while something is still open. FIL: native check. Pure. */
export function amountAnswer(
   card: Extract<QuestionWay, { way: 'amount' }>,
   typed: Partial<Record<AmountBox['id'], string>>,
   every: string | null,
   lang: CardLanguage
): string | null {
   if (card.boxes.some((b) => b.must && !pesos(typed[b.id]))) return null;
   const often = card.every.find((e) => e.id === every);
   if (card.every.length && !often) return null;
   const [low, high] = [pesos(typed.low), pesos(typed.high)].sort((a, b) => (a && b ? a - b : 0));
   const money = (n: number) => `₱${n.toLocaleString('en-US')}`;
   if (card.says === 'left') return pick(lang, `${money(low)} is left`, `${money(low)} pa ang natitira`);
   if (card.says === 'earns') return `${money(low)}, ${often!.say.toLowerCase()}`;
   const range = high && high !== low ? pick(lang, `${money(low)} to ${money(high)}`, `${money(low)} hanggang ${money(high)}`) : money(low);
   return pick(lang, `${range} each payday`, `${range} kada payday`);
}

/** What they said about one of them so far. `is` = what it is, when that is what we ask · paid = nothing left. */
export type ItemSaid = { is?: 'loan' | 'other'; paid?: boolean; left?: string; what?: string };
/** The whole answer has to fit in the 500 letters an answer may have, with six of them. */
export const itemWordsMax = (count: number): number => (count > 3 ? 24 : 60);
/** Each one as the paper prints it, then what they said. Null while one is still open. FIL: native check. Pure. */
export function itemsAnswer(items: readonly QuestionItem[], said: ReadonlyArray<ItemSaid | undefined>, lang: CardLanguage): string | null {
   const money = (n: number) => `₱${n.toLocaleString('en-US')}`;
   const parts = items.map((item, i): string | null => {
      const s = said[i] ?? {};
      if (item.want === 'what' && s.is === 'other') return s.what?.trim() || null;
      if (item.want === 'what' && s.is !== 'loan') return null;
      const left = pesos(s.left);
      const owed = s.paid
         ? pick(lang, 'all paid', 'bayad na lahat')
         : left
           ? pick(lang, `${money(left)} is left`, `${money(left)} pa ang natitira`)
           : null;
      return owed && item.want === 'what' ? pick(lang, `a loan, ${owed}`, `utang, ${owed}`) : owed;
   });
   return parts.every((p) => p !== null) ? items.map((item, i) => `${item.label} (${money(item.amount)}): ${parts[i]}`).join('; ') : null;
}

/** The words of the card itself. FIL: native check */
export const QUESTION_COPY = {
   en: {
      of: (n: number, of: number) => `${n} of ${of}`,
      skip: 'Skip',
      inWords: 'Answer in words',
      amount: 'Amount in pesos',
      often: 'How often?',
      later: 'Skip for now',
      again: (n: number) =>
         n > 1 ? 'No need to send it again. A few questions about it:' : 'No need to send it again. One question about it:',
      paid: 'All paid',
      loan: 'A loan',
      notLoan: 'Something else',
      what: 'What is it for?',
      left: 'How much is left?'
   },
   fil: {
      of: (n: number, of: number) => `${n} sa ${of}`,
      skip: 'Laktawan',
      inWords: 'Sagutin sa sariling salita',
      amount: 'Halaga sa piso',
      often: 'Gaano kadalas?',
      later: 'Laktawan muna',
      again: (n: number) =>
         n > 1
            ? 'Hindi na kailangang i-send ulit. May ilang tanong lang tungkol dito:'
            : 'Hindi na kailangang i-send ulit. Isang tanong lang tungkol dito:',
      paid: 'Bayad na lahat',
      loan: 'Utang',
      notLoan: 'Iba pa',
      what: 'Para saan ito?',
      left: 'Magkano pa ang natitira?'
   },
   id: {
      of: (n: number, of: number) => `${n} dari ${of}`,
      skip: 'Lewati',
      inWords: 'Jawab dengan kata-kata',
      amount: 'Jumlah dalam peso',
      often: 'Seberapa sering?',
      later: 'Lewati dulu',
      again: (n: number) =>
         n > 1 ? 'Tidak perlu kirim lagi. Hanya beberapa pertanyaan tentang ini:' : 'Tidak perlu kirim lagi. Satu pertanyaan tentang ini:',
      paid: 'Sudah lunas',
      loan: 'Pinjaman',
      notLoan: 'Yang lain',
      what: 'Untuk apa?',
      left: 'Berapa sisanya?'
   }
} as const satisfies Record<CardLanguage, unknown>;
