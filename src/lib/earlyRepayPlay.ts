// "Repaid early: play to grow" (owner, 2026-12-01). Someone who repays super early gets NO direct limit raise
// (migration 20261202080000_early_rule_all.sql, for every loan repaid from EARLY_RULE_ALL_FROM). Instead the app
// shows ONE honest card: the limit doesn't jump yet, but games and spins earn Pandesal and small raises. It names
// the pace quest and its bump only when the server offers one (public.my_pace / public.my_pace_bump) and the bump
// is more than $0. Pure (no React, no Supabase): copy + the view, for the paid screen and the dashboard.
// Words: few; never "wallet", "tier", "score", "voucher", "bet" or "gamble".
import type { PaceQuest } from '@/lib/pace';
import { isRaiseAmountHidden } from '@/lib/raiseAmountHidden';

export type EarlyPlayLanguage = 'en' | 'fil';

export const EARLY_PLAY_COPY = {
   en: {
      title: 'Repaid early 🎉',
      body: "Your limit doesn't jump yet, but you can grow it: play today's games and spins to earn Pandesal and small raises.",
      questChomp: (bump: number) => `Today's quest: win 3 rounds of Shark Chomp → +$${bump} to what you can borrow.`,
      questQuiz: (bump: number) => `Today's quest: answer 3 quick money questions → +$${bump} to what you can borrow.`,
      startQuest: 'Start the quest',
      play: 'Play now',
      spin: 'Spin now',
      spinLimit: 'Spin for a chance at +$1',
      // raise_amount_hidden (owner, 2026-12-22): the same three lines without the dollars.
      hQuestChomp: "Today's quest: win 3 rounds of Shark Chomp → a small boost to what you can borrow.",
      hQuestQuiz: "Today's quest: answer 3 quick money questions → a small boost to what you can borrow.",
      hSpinLimit: 'Spin for a chance at a boost'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      title: 'Maagang nabayaran 🎉',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      body: 'Hindi pa tataas agad ang limit mo, pero kaya mo itong palakihin: maglaro ng games at spins ngayon para kumita ng Pandesal at maliliit na dagdag.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      questChomp: (bump: number) => `Quest ngayon: manalo ng 3 round sa Shark Chomp → +$${bump} sa puwede mong hiramin.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      questQuiz: (bump: number) => `Quest ngayon: sagutin ang 3 mabilis na tanong tungkol sa pera → +$${bump} sa puwede mong hiramin.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      startQuest: 'Simulan ang quest',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
      play: 'Maglaro na',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      spin: 'I-spin na',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      spinLimit: 'I-spin para sa chance na +$1',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hQuestChomp: 'Quest ngayon: manalo ng 3 round sa Shark Chomp → maliit na dagdag sa puwede mong hiramin.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hQuestQuiz: 'Quest ngayon: sagutin ang 3 mabilis na tanong tungkol sa pera → maliit na dagdag sa puwede mong hiramin.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hSpinLimit: 'I-spin para sa chance na madagdagan'
   }
} as const;

export const earlyPlayLanguage = (language: string | null | undefined): EarlyPlayLanguage => (language === 'fil' ? 'fil' : 'en');

/** Where "Play now" goes when the server names no games page: Shark Chomp (always there). */
export const EARLY_PLAY_FALLBACK_PATH = '/game';

/**
 * The paid screen's spin button (owner, 2026-12-06: early repayers did not find the daily spin). It opens the
 * dashboard with today's spin already turning (TodayCard reads `?spin=1`).
 */
export const EARLY_PLAY_SPIN_PATH = '/dashboard?spin=1';

/** 'limit' = today's spin can land on +$1; 'plain' = a spin is left but the +$1 slice is locked; null = no spin button. */
export type EarlySpinKind = 'limit' | 'plain' | null;

/**
 * Whether the card's one button should be the spin, from public.today_state (null = not read, or off for them).
 * Never when overdue, not in good standing, already spun, or today's Pandesal is full. "+$1" is named only when
 * the server says the limit slice is open today, and only as a chance.
 */
export function earlySpinKind(
   today: { overdue: boolean; notNow: boolean; spin: { left: number; full: boolean; limit: { open: boolean } | null } } | null | undefined
): EarlySpinKind {
   if (!today || today.overdue || today.notNow) return null;
   if (!(today.spin.left > 0) || today.spin.full) return null;
   return today.spin.limit?.open ? 'limit' : 'plain';
}

/** The spin button's words: the chance at a raise is named, how many dollars only while raises are not hidden. */
export const earlySpinLabel = (
   kind: Exclude<EarlySpinKind, null>,
   language: string | null | undefined,
   hideAmount: boolean = isRaiseAmountHidden()
): string => {
   const t = EARLY_PLAY_COPY[earlyPlayLanguage(language)];
   return kind === 'plain' ? t.spin : hideAmount ? t.hSpinLimit : t.spinLimit;
};

export type EarlyPlayView = {
   title: string;
   body: string;
   /** The quest line with its bump, or null (no quest on offer, not open yet, or it would add $0). */
   quest: { line: string; href: string; cta: string } | null;
   play: { label: string; to: string };
};

/**
 * What the card says. `quest` = public.my_pace()'s quest (a plain read), `bump` = public.my_pace_bump()'s number
 * (null = not known). The quest is named only when it is open now AND it adds at least $1: the card never
 * promises a raise the server would not give. `hideAmount` (raise_amount_hidden) = a small boost, never how many dollars.
 */
export function earlyPlayView(args: {
   language: string | null | undefined;
   quest: PaceQuest | null | undefined;
   bump: number | null | undefined;
   playTo?: string | null;
   /** Set = the one button is the daily spin instead of the games. */
   spin?: EarlySpinKind;
   hideAmount?: boolean;
}): EarlyPlayView {
   const hideAmount = args.hideAmount ?? isRaiseAmountHidden();
   const t = EARLY_PLAY_COPY[earlyPlayLanguage(args.language)];
   const bump = typeof args.bump === 'number' && Number.isFinite(args.bump) ? Math.floor(args.bump) : 0;
   const q = args.quest;
   const quest =
      q && q.available && bump >= 1
         ? {
              line: hideAmount
                 ? q.kind === 'chomp'
                    ? t.hQuestChomp
                    : t.hQuestQuiz
                 : q.kind === 'chomp'
                   ? t.questChomp(bump)
                   : t.questQuiz(bump),
              href: q.kind === 'chomp' ? '/game?quest=1' : '/money-quiz',
              cta: t.startQuest
           }
         : null;
   const play = args.spin
      ? { label: earlySpinLabel(args.spin, args.language, hideAmount), to: EARLY_PLAY_SPIN_PATH }
      : { label: t.play, to: args.playTo || EARLY_PLAY_FALLBACK_PATH };
   return { title: t.title, body: t.body, quest, play };
}

/** Words the card must never use (owner's list). Exported for the copy test. */
export const EARLY_PLAY_BANNED_WORDS = ['wallet', 'tier', 'score', 'voucher', 'bet', 'gamble'];
