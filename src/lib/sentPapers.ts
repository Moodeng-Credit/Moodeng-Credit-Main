import { daysWords, documentFault } from '@/lib/paperFaults';
import { dayMonthOf, keepDates, type PapersLanguage, sawWhy, type SawWhy } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { DayRange } from '@/lib/twoMonths';

// Everything they sent us, for My papers (my_sent_papers, migration 20270102000000). The server says it in codes; the words are here.

const WHATS = {
   gcash: ['GCash history', 'GCash history'],
   maya: ['Maya history', 'Maya history'],
   bank: ['Bank history', 'Bank history'],
   history: ['GCash or bank history', 'GCash o bank history'],
   payslip: ['Payslip', 'Payslip'],
   earnings: ['Earnings', 'Kita mo sa trabaho'],
   coe: ['Certificate of employment', 'Certificate of employment'],
   contract: ['Contract', 'Kontrata'],
   remittance: ['Money sent from abroad', 'Padala galing abroad'],
   permit: ['Business permit', 'Business permit'],
   sss: ['SSS contributions', 'SSS contributions'],
   bill: ['Bill', 'Bill'],
   gscore: ['GScore', 'GScore'],
   id_card: ['ID card', 'ID card'],
   credit_card: ['Credit card bill', 'Credit card bill'],
   loan_schedule: ['Loan schedule', 'Schedule ng loan'],
   chat: ['Chat screenshot', 'Screenshot ng chat'],
   home_screen: ['App home screen', 'Home screen ng app'],
   receipt: ['Receipt', 'Resibo'],
   photo: ['Photo', 'Photo'],
   pdf: ['PDF with a password', 'PDF na may password'],
   paper: ['Paper or photo', 'Papel o photo']
} as const; // FIL: native check
const DOORS = {
   form: ['loan form', 'loan form'],
   page: ['My papers', 'Mga papel ko'],
   link: ['our link', 'link namin'],
   sign_up: ['sign-up', 'sign-up'],
   messenger: ['Messenger', 'Messenger'],
   email: ['email', 'email'],
   home: ['Home', 'Home']
} as const; // FIL: native check
const STATES = ['received', 'reading', 'again', 'not_opened', 'unused'] as const;

export type SentState = (typeof STATES)[number];
export type SentPaper = {
   at: string;
   door: keyof typeof DOORS;
   what: keyof typeof WHATS;
   days: DayRange[];
   files: number;
   state: SentState;
   reason: string | null;
   why: SawWhy | null;
   /** Where to send it again. Null = nothing to do. */
   to: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const has = <T extends object>(words: T, key: unknown): key is keyof T => typeof key === 'string' && Object.hasOwn(words, key);

/** The server's answer. A line we do not understand is left out; null = not an answer at all. Pure. */
export function parseSentPapers(raw: unknown): SentPaper[] | null {
   if (!Array.isArray(raw)) return null;
   return raw.flatMap((line: unknown): SentPaper[] => {
      const r = (line ?? {}) as Record<string, unknown>;
      const state = STATES.find((s) => s === r.state);
      if (!state || typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at))) return [];
      const days = (Array.isArray(r.days) ? r.days : []) as Array<Partial<DayRange> | null>;
      return [
         {
            at: r.at,
            door: has(DOORS, r.door) ? r.door : 'page',
            what: has(WHATS, r.what) ? r.what : 'paper',
            days: days.flatMap((d) => (d?.from && d.to && DAY.test(d.from) && DAY.test(d.to) ? [{ from: d.from, to: d.to }] : [])),
            files: typeof r.files === 'number' && r.files > 0 ? r.files : 1,
            state,
            reason: typeof r.reason === 'string' ? r.reason : null,
            why: sawWhy(r.why),
            // Only a page of our own.
            to: typeof r.to === 'string' && /^\/(documents|proof)\b/.test(r.to) ? r.to : null
         }
      ];
   });
}

/** What the signed-in person sent, newest first. Null = it could not be read. Never throws. */
export async function fetchSentPapers(): Promise<SentPaper[] | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_sent_papers' as never);
      return error ? null : parseSentPapers(data);
   } catch {
      return null;
   }
}

const OLD_MS = 300 * 86_400_000;
/** "2026" after a day long ago, else nothing: "3 Dec" alone is this winter. */
const year = (day: string, now: number) => (now - Date.parse(day) > OLD_MS ? ` ${day.slice(0, 4)}` : '');
const manilaDay = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 10);

export type SentWords = { title: string; days: string | null; sent: string; state: string; reason: string | null; button: string | null };

const STATE_WORDS: Record<SentState, readonly [string, string]> = {
   received: ['We have it', 'Nasa amin na'],
   reading: ['We are reading it', 'Binabasa pa namin'],
   again: ['Please send it again', 'Paki-send ulit'],
   not_opened: ['We could not open it', 'Hindi namin nabuksan'],
   unused: ['We could not use it', 'Hindi namin nagamit']
}; // FIL: native check

/** One line of the list, in words. Pure. */
export function sentWords(paper: SentPaper, lang: PapersLanguage, now = Date.now()): SentWords {
   const fil = lang === 'fil';
   const n = fil ? 1 : 0;
   const at = manilaDay(paper.at);
   const isLocked = paper.reason === 'password_protected';
   const fault = paper.reason && !isLocked ? documentFault(paper.reason, lang, paper.why) : null;
   const files = paper.files > 1 ? `${paper.files} files · ` : '';
   return {
      title: WHATS[paper.what][n],
      days: paper.days.length
         ? keepDates(paper.days.map((d) => (d.from === d.to ? dayMonthOf(d.from) : daysWords(d, fil)) + year(d.to, now)).join(', '))
         : null,
      // "My papers" is this page: no word for it.
      sent: keepDates(
         `${files}${fil ? 'Na-send' : 'Sent'} ${dayMonthOf(at)}${year(at, now)}${paper.door === 'page' ? '' : ` · ${DOORS[paper.door][n]}`}`
      ), // FIL: native check
      state: STATE_WORDS[paper.state][n],
      // What to send only while it is asked for.
      reason: fault ? `${fault.title}.${paper.to ? ` ${fault.send}` : ''}` : null,
      button: !paper.to ? null : isLocked ? (fil ? 'Tulungan kaming buksan' : 'Help us open it') : fil ? 'I-send ulit' : 'Send it again' // FIL: native check
   };
}

export const SENT_COPY = {
   en: {
      title: 'My papers',
      back: 'Back to Account',
      intro: 'Everything you sent us, newest first.',
      empty: 'You have not sent anything yet',
      emptyHint: 'Payslips, GCash or bank history, bills: what you send shows here.',
      failed: 'Your papers did not load',
      failedHint: 'Check your connection and try again.',
      retry: 'Try again',
      needed: 'We still need something from you',
      neededButton: 'See what to send',
      send: 'Send a paper',
      all: (n: number) => `Show all ${n}`,
      link: 'See everything you sent'
   },
   // FIL: native check
   fil: {
      title: 'Mga papel ko',
      back: 'Bumalik sa Account',
      intro: 'Lahat ng na-send mo sa amin, pinakabago muna.',
      empty: 'Wala ka pang na-send',
      emptyHint: 'Payslip, GCash o bank history, bill: makikita rito ang ise-send mo.',
      failed: 'Hindi nag-load ang mga papel mo',
      failedHint: 'I-check ang connection mo at subukan ulit.',
      retry: 'Subukan ulit',
      needed: 'May kailangan pa kami sa iyo',
      neededButton: 'Tingnan kung ano',
      send: 'Mag-send ng papel',
      all: (n: number) => `Ipakita lahat (${n})`,
      link: 'Tingnan lahat ng na-send mo'
   }
} satisfies Record<PapersLanguage, unknown>;
