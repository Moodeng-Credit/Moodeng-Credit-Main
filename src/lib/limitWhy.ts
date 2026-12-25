// "Why didn't my limit go up?" (George, 2026-12-03, after borrowers kept asking). The server
// (public.my_limit_why, migration 20261203130000) picks ONE reason about their latest repayment in the last
// 30 days, only when it did not raise the limit. This file turns that answer into the home-screen card's words.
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

export type LimitWhyAction = 'documents' | 'messenger' | 'play';

export type LimitWhyView = {
   reason: LimitWhyReason;
   title: string;
   body: string;
   /** The card's one button, or null when there is nothing to tap (the words are the whole answer). */
   button: { label: string; action: LimitWhyAction } | null;
   art: string;
};

const REASONS: readonly LimitWhyReason[] = ['top', 'team_top', 'small', 'check'];

// Cut-out Moodeng art (Gemini from the app's own hippos, background lifted with macOS Vision). New names bust the cache.
export const LIMIT_WHY_ART: Record<LimitWhyReason, string> = {
   top: '/limit-why/top-v2.webp',
   team_top: '/limit-why/top-v2.webp',
   small: '/limit-why/small-v2.webp',
   check: '/limit-why/check-v2.webp'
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
   // "Your last loan was $X" needs both numbers, and X below Y; otherwise say the general thing.
   if (answer.reason === 'small' && !(answer.borrowed != null && answer.limit != null && answer.borrowed < answer.limit)) {
      return { ...answer, reason: 'check' };
   }
   return answer;
};

const COPY = {
   en: {
      top: {
         title: 'You’re at your top for now',
         body: 'Your limit fits what you earn. Show your income to go higher.',
         button: 'Show my income'
      },
      team_top: {
         title: 'Your limit is set for now',
         body: 'Our team set it to fit you. Income changed? Tell us.',
         button: 'Message us'
      },
      small: {
         title: (limit: number) => `Borrow your full ${money(limit)} to grow it`,
         body: (borrowed: number) => `Your last loan was ${money(borrowed)}. Only full loans, paid on time, raise it.`,
         games: 'Games can add a little too.',
         button: 'Play now'
      },
      check: {
         title: 'Your limit stayed the same',
         body: 'Every loan is different. Message us and we’ll check yours.',
         button: 'Message us'
      }
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-03): every Filipino line below.
      top: {
         title: 'Nasa pinakamataas ka na sa ngayon',
         body: 'Akma ang limit mo sa kinikita mo. Ipakita ang kita mo para tumaas pa.',
         button: 'Ipakita ang kita ko'
      },
      team_top: {
         title: 'Naka-set na ang limit mo sa ngayon',
         body: 'Sinet ito ng team namin para bagay sa iyo. Nagbago ang kita mo? Sabihin sa amin.',
         button: 'I-message kami'
      },
      small: {
         title: (limit: number) => `Hiramin ang buong ${money(limit)} para tumaas`,
         body: (borrowed: number) =>
            `${money(borrowed)} ang huling loan mo. Ang buong loan lang, na nabayaran on time, ang nagpapataas ng limit.`,
         games: 'Puwede ring makadagdag nang kaunti ang mga laro.',
         button: 'Maglaro na'
      },
      check: {
         title: 'Hindi nagbago ang limit mo',
         body: 'Iba-iba ang bawat loan. I-message kami at titingnan namin ang sa iyo.',
         button: 'I-message kami'
      }
   }
} as const;

/** Pure: the words, picture and button for one answer. `canPlay` = a games entry is open for them today. */
export const limitWhyView = (answer: LimitWhyAnswer, language: LimitWhyLanguage | string, canPlay = false): LimitWhyView => {
   const copy = language === 'fil' ? COPY.fil : COPY.en;
   const base = { reason: answer.reason, art: LIMIT_WHY_ART[answer.reason] };
   switch (answer.reason) {
      case 'top':
         return {
            ...base,
            title: copy.top.title,
            body: copy.top.body,
            button: { label: copy.top.button, action: 'documents' }
         };
      case 'team_top':
         return {
            ...base,
            title: copy.team_top.title,
            body: copy.team_top.body,
            button: { label: copy.team_top.button, action: 'messenger' }
         };
      case 'small': {
         const body = copy.small.body(answer.borrowed ?? 0);
         return {
            ...base,
            title: copy.small.title(answer.limit ?? 0),
            body: canPlay ? `${body} ${copy.small.games}` : body,
            button: canPlay ? { label: copy.small.button, action: 'play' } : null
         };
      }
      default:
         return {
            ...base,
            title: copy.check.title,
            body: copy.check.body,
            button: { label: copy.check.button, action: 'messenger' }
         };
   }
};

/** Sample screens: ?why=top|team_top|small|check (add &play=1 to show the games line on "small"). */
export const previewLimitWhy = (value: string | null): LimitWhyAnswer | null => {
   if (value === 'small') return { reason: 'small', borrowed: 20, limit: 40 };
   return parseLimitWhy(value ? { reason: value } : null);
};
