// "Why didn't my limit go up?" (George, 2026-12-03, after borrowers kept asking). The server
// (public.my_limit_why, migration 20261203130000) picks ONE reason about their latest repayment in the last
// 30 days, only when it did not raise the limit. This file turns that answer into the home-screen row + pop-up copy.
// Never says that other incomes get other limits or steps (income-limit-ceilings rule): "fits what you earn" only.
//
// Games (2026-12-03, George: "anyone could raise their limit, they can play games no?"): the daily spin's +$1 and
// lucky tries DO raise a limit, but never past the top (daily_spin_limit 'at_ceiling') and only inside the month's
// allowance. So the "at your top" answer never offers games; the "borrowed less than your limit" one does.

export type LimitWhyReason = 'top' | 'team_top' | 'small' | 'check';

export type LimitWhyAnswer = {
   reason: LimitWhyReason;
   borrowed?: number | null;
   limit?: number | null;
   since?: string | null;
};

export type LimitWhyLanguage = 'en' | 'fil';

export type LimitWhyAction = 'documents' | 'messenger' | 'play' | 'close';

export type LimitWhyView = {
   reason: LimitWhyReason;
   /** The home-screen row: a short headline and a "see why" line. */
   rowTitle: string;
   rowBody: string;
   chip: string;
   title: string;
   body: string;
   button: string;
   action: LimitWhyAction;
   art: string;
   close: string;
};

const REASONS: readonly LimitWhyReason[] = ['top', 'team_top', 'small', 'check'];

// New file names bust the cache. Gemini art from the app's own hippos (hippo-art-style).
export const LIMIT_WHY_ART: Record<LimitWhyReason, string> = {
   top: '/limit-why/top.webp',
   team_top: '/limit-why/top.webp',
   small: '/limit-why/small.webp',
   check: '/limit-why/check.webp'
};

const money = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

/** Pure: a trusted answer from the server's raw JSON, or null (anything unknown shows nothing). */
export const parseLimitWhy = (raw: unknown): LimitWhyAnswer | null => {
   if (!raw || typeof raw !== 'object') return null;
   const value = raw as Record<string, unknown>;
   const reason = value.reason;
   if (typeof reason !== 'string' || !REASONS.includes(reason as LimitWhyReason)) return null;
   const num = (input: unknown) => {
      const parsed = typeof input === 'string' ? Number(input) : input;
      return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
   };
   const answer: LimitWhyAnswer = {
      reason: reason as LimitWhyReason,
      borrowed: num(value.borrowed),
      limit: num(value.limit),
      since: typeof value.since === 'string' ? value.since : null
   };
   // "Borrowed $X of your $Y" needs both numbers, and X below Y; otherwise say the general thing.
   if (answer.reason === 'small' && !(answer.borrowed != null && answer.limit != null && answer.borrowed < answer.limit)) {
      return { ...answer, reason: 'check' };
   }
   return answer;
};

const COPY = {
   en: {
      chip: 'Your limit',
      close: 'Close',
      top: {
         rowTitle: 'You’re at your top for now',
         rowBody: 'See how to go higher',
         title: 'You’re at your top for now',
         body: 'Your limit fits what you earn. Show your income to go higher.',
         button: 'Show my income'
      },
      team_top: {
         rowTitle: 'Your limit is set for now',
         rowBody: 'See why',
         title: 'Your limit is set for now',
         body: 'Our team set it to fit you. Did your income change? Message us.',
         button: 'Message us'
      },
      small: {
         rowTitle: (limit: number) => `Borrow your full ${money(limit)} to grow it`,
         rowBody: 'See why',
         title: (limit: number) => `Borrow your full ${money(limit)} to grow it`,
         body: (borrowed: number, limit: number) =>
            `Your last loan was ${money(borrowed)} of your ${money(limit)}. Only full loans, paid on time, raise your limit. Today’s games can add a little too.`,
         play: 'Play now',
         ok: 'Got it'
      },
      check: {
         rowTitle: 'Your limit stayed the same',
         rowBody: 'Let’s check it together',
         title: 'Let’s check it together',
         body: 'Every loan is a little different. Message us and we’ll look at yours.',
         button: 'Message us'
      }
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-03): every Filipino line below.
      chip: 'Ang limit mo',
      close: 'Isara',
      top: {
         rowTitle: 'Nasa pinakamataas ka na sa ngayon',
         rowBody: 'Alamin kung paano tumaas pa',
         title: 'Nasa pinakamataas ka na sa ngayon',
         body: 'Akma ang limit mo sa kinikita mo. Ipakita ang kita mo para tumaas pa.',
         button: 'Ipakita ang kita ko'
      },
      team_top: {
         rowTitle: 'Nakatakda ang limit mo sa ngayon',
         rowBody: 'Alamin kung bakit',
         title: 'Nakatakda ang limit mo sa ngayon',
         body: 'Itinakda ito ng team para sa iyo. Nagbago ba ang kita mo? I-message kami.',
         button: 'I-message kami'
      },
      small: {
         rowTitle: (limit: number) => `Hiramin ang buong ${money(limit)} para tumaas`,
         rowBody: 'Alamin kung bakit',
         title: (limit: number) => `Hiramin ang buong ${money(limit)} para tumaas`,
         body: (borrowed: number, limit: number) =>
            `${money(borrowed)} lang ang huling loan mo sa ${money(limit)} na limit. Ang buong loan lang, na nabayaran on time, ang nagpapataas ng limit. Puwede ring makadagdag nang kaunti ang mga laro ngayong araw.`,
         play: 'Maglaro na',
         ok: 'Sige'
      },
      check: {
         rowTitle: 'Hindi nagbago ang limit mo',
         rowBody: 'Tingnan natin nang magkasama',
         title: 'Tingnan natin nang magkasama',
         body: 'Iba-iba ang bawat loan. I-message kami at titingnan namin ang sa iyo.',
         button: 'I-message kami'
      }
   }
} as const;

/** Pure: the words, picture and button for one answer. `canPlay` = a games entry is open for them today. */
export const limitWhyView = (answer: LimitWhyAnswer, language: LimitWhyLanguage | string, canPlay = false): LimitWhyView => {
   const copy = language === 'fil' ? COPY.fil : COPY.en;
   const base = { reason: answer.reason, chip: copy.chip, close: copy.close, art: LIMIT_WHY_ART[answer.reason] };
   switch (answer.reason) {
      case 'top':
         return { ...base, ...copy.top, action: 'documents' };
      case 'team_top':
         return { ...base, ...copy.team_top, action: 'messenger' };
      case 'small': {
         const limit = answer.limit ?? 0;
         const borrowed = answer.borrowed ?? 0;
         return {
            ...base,
            rowTitle: copy.small.rowTitle(limit),
            rowBody: copy.small.rowBody,
            title: copy.small.title(limit),
            body: copy.small.body(borrowed, limit),
            button: canPlay ? copy.small.play : copy.small.ok,
            action: canPlay ? 'play' : 'close'
         };
      }
      default:
         return { ...base, ...copy.check, action: 'messenger' };
   }
};

/** Sample screens: ?why=top|team_top|small|check. */
export const previewLimitWhy = (value: string | null): LimitWhyAnswer | null => {
   if (value === 'small') return { reason: 'small', borrowed: 20, limit: 40 };
   return parseLimitWhy(value ? { reason: value } : null);
};
