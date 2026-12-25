// "Whose name is on the bill?" under a bill on the loan form (migration 20261218020000). The server compares the name on it
// with their ID; only another name (or one it could not read or compare) is asked about. Another name is normal: the answer is
// for the team and never turns anything down. Pure.
import { type OtherLanguage, otherLanguage } from '@/lib/otherLanguages';
import type { PapersLanguage } from '@/lib/papersStep';

export const BILL_WHO = ['me', 'parent', 'spouse', 'sibling', 'child', 'landlord', 'other'] as const;
export type BillWho = (typeof BILL_WHO)[number];
/** Which bill on file, its name (read = we read it, else they type it), and their answer once there is one. */
export type BillWhose = { key: string; read: boolean; name: string | null; who: BillWho | null; words: string | null };
export type BillNameAnswer = { who: BillWho; name?: string; words?: string };

/** As public.say_bill_name keeps them. */
export const BILL_NAME_MAX = 80;
export const BILL_NAME_MIN = 2;

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, BILL_NAME_MAX) : null);

/** my_papers' "whose", or null when there is none we understand (an older database never sends it). Pure. */
export const parseBillWhose = (raw: unknown): BillWhose | null => {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   if (!r || typeof r.key !== 'string' || !r.key) return null;
   const who = (BILL_WHO as readonly unknown[]).includes(r.who) ? (r.who as BillWho) : null;
   const name = text(r.name);
   return { key: r.key, read: r.read === true && name !== null, name, who, words: text(r.words) };
};

/** Who can be picked: "My child" is for a school bill, not for the electric bill. Pure. */
export const billWhoChoices = (electric: boolean): BillWho[] => BILL_WHO.filter((w) => !electric || w !== 'child');

/** The answer can be saved: a name when we could not read one, and who it is in words for "Someone else". Pure. */
export const billAnswerReady = (whose: Pick<BillWhose, 'read'>, a: { who: BillWho | null; name: string; words: string }): boolean =>
   a.who !== null &&
   (a.who === 'me' ||
      ((whose.read || a.name.trim().length >= BILL_NAME_MIN) && (a.who !== 'other' || a.words.trim().length >= BILL_NAME_MIN)));

// FIL: native check
export const BILL_NAME_COPY: Record<
   PapersLanguage,
   {
      under: (name: string) => string;
      whoIs: string;
      whoseName: string;
      nameLabel: string;
      wordsLabel: string;
      wordsExample: string;
      save: string;
      change: string;
      failed: string;
      who: Record<BillWho, string>;
   }
> = {
   en: {
      under: (name) => `This is under ${name}.`,
      whoIs: 'Who is that to you?',
      whoseName: 'Whose name is on this bill?',
      nameLabel: 'Name on the bill',
      wordsLabel: 'Who are they to you?',
      wordsExample: 'Example: my aunt',
      save: 'Save',
      change: 'Change',
      failed: 'That didn’t save. Try again.',
      who: {
         me: 'That’s me',
         parent: 'My parent',
         spouse: 'Husband or wife',
         sibling: 'Brother or sister',
         child: 'My child',
         landlord: 'My landlord',
         other: 'Someone else'
      }
   },
   fil: {
      under: (name) => `Nakapangalan ito kay ${name}.`,
      whoIs: 'Kaano-ano mo siya?',
      whoseName: 'Kanino nakapangalan ang bill na ito?',
      nameLabel: 'Pangalan sa bill',
      wordsLabel: 'Kaano-ano mo siya?',
      wordsExample: 'Halimbawa: tita ko',
      save: 'I-save',
      change: 'Baguhin',
      failed: 'Hindi na-save. Subukan ulit.',
      who: {
         me: 'Ako ito',
         parent: 'Magulang ko',
         spouse: 'Asawa ko',
         sibling: 'Kapatid ko',
         child: 'Anak ko',
         landlord: 'Landlord ko',
         other: 'Ibang tao'
      }
   }
};

// The question has the name inside, so the page translator cannot match it: its own words for these languages.
const BILL_UNDER: Record<OtherLanguage, (name: string) => string> = {
   id: (name) => `Ini atas nama ${name}. Siapa dia bagimu?`,
   th: (name) => `บิลนี้เป็นชื่อของ ${name} เขาเป็นอะไรกับคุณ?`,
   vi: (name) => `Hóa đơn này đứng tên ${name}. Người đó là gì của bạn?`
};
/** "This is under Ana Cruz. Who is that to you?" in the page's language. Pure. */
export const billUnderQuestion = (name: string, lang: PapersLanguage, locale?: string | null): string => {
   const other = lang === 'fil' ? null : otherLanguage(locale);
   if (other) return BILL_UNDER[other](name);
   const copy = BILL_NAME_COPY[lang] ?? BILL_NAME_COPY.en;
   return `${copy.under(name)} ${copy.whoIs}`;
};
