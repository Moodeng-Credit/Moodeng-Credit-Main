import { useQuery } from '@tanstack/react-query';

import { usePace } from '@/hooks/usePace';

import { EARLY_PLAY_SPIN_PATH, earlyPlayView, earlySpinKind, type EarlySpinKind, earlySpinLabel } from '@/lib/earlyRepayPlay';
import { fetchMyPaceBump, type PaceQuest } from '@/lib/pace';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { usePlayEntry } from '@/views/pandesal/entry';
import { useTodayState } from '@/views/pandesal/TodayCard';

// "Repaid early 🎉" (owner, 2026-12-01): a repayment too early to grow the limit gets this ONE card instead of a
// raise: the limit doesn't jump yet, play today's games and spins to grow it. ONE gold "Play now" (the games, or
// the "While you wait" hub; Shark Chomp when neither is on). The pace quest is named, with its real bump, only when
// public.my_pace offers it now and public.my_pace_bump says it adds at least $1. Shown on the paid screen right
// after an early repayment and on the dashboard while public.my_limit_notice says "stays" (LimitStaysCard).

export const EARLY_PLAY_BUMP_KEY = ['my-pace-bump'] as const;

export default function EarlyRepayPlayCard({
   language,
   className = '',
   enabled = true,
   spinButton = false,
   preview,
   spinOnly
}: {
   language: string;
   className?: string;
   /** False on sample screens: no reads at all (`preview` supplies the quest and bump). */
   enabled?: boolean;
   /**
    * Paid screen only: while today's spin is still left, the one gold button is the spin ("Spin now", or "Spin for
    * a chance at +$1" when the limit slice is open) instead of the games. Off on the dashboard, where the Today
    * card with its own spin button is already on screen.
    */
   spinButton?: boolean;
   preview?: { quest?: PaceQuest | null; bump?: number | null; playTo?: string | null; spin?: EarlySpinKind };
   /**
    * +$1 rule's paid carousel (spec design-plus-one §2.3): only today's spin. The caller's title, body and spin
    * kind; no quest line and no reads here.
    */
   spinOnly?: { title: string; body: string; kind: 'limit' | 'plain' };
}) {
   const reads = enabled && !spinOnly;
   const hideAmount = useRaiseAmountHidden();
   const { pace } = usePace(reads);
   const { data: bump } = useQuery({
      queryKey: EARLY_PLAY_BUMP_KEY,
      queryFn: fetchMyPaceBump,
      enabled: reads && Boolean(pace?.quest?.available),
      staleTime: 0,
      retry: false
   });
   const play = usePlayEntry(reads);
   const today = useTodayState(reads && spinButton);
   const view = spinOnly
      ? {
           title: spinOnly.title,
           body: spinOnly.body,
           quest: null,
           play: { label: earlySpinLabel(spinOnly.kind, language, hideAmount), to: EARLY_PLAY_SPIN_PATH }
        }
      : earlyPlayView({
      language,
      quest: preview ? (preview.quest ?? null) : (pace?.quest ?? null),
      bump: preview ? (preview.bump ?? null) : (bump ?? null),
      playTo: preview ? (preview.playTo ?? null) : (play?.to ?? null),
      spin: !spinButton ? null : preview ? (preview.spin ?? null) : earlySpinKind(today),
      hideAmount
   });
   return (
      <section
         className={`flex flex-col gap-3 rounded-[20px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-4 text-left dark:border-[#5a4818] dark:bg-[#2a2210] ${className}`}
         aria-label={view.title}
         data-testid="early-repay-play-card"
      >
         <div className="flex items-start gap-3">
            <img
               src="/tansan/h-dance.webp"
               alt=""
               aria-hidden="true"
               className="h-[64px] w-[54px] shrink-0 object-contain"
               draggable={false}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
               <p className="text-[18px] font-black leading-6 text-[#6b4a00] dark:text-[#ffe27a]">{view.title}</p>
               <p className="text-[14px] leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{view.body}</p>
            </div>
         </div>
         {view.quest ? (
            <a
               href={view.quest.href}
               className="rounded-[14px] bg-white/70 px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#5b3a06] dark:bg-black/20 dark:text-[#ffe27a]"
               data-testid="early-repay-play-quest"
            >
               {view.quest.line} <span className="underline">{view.quest.cta} ›</span>
            </a>
         ) : null}
         <a
            href={view.play.to}
            className="flex h-[46px] w-full items-center justify-center rounded-full bg-[#ffce1b] text-[16px] font-bold text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)] transition-transform active:scale-[0.98]"
            data-testid="early-repay-play-button"
            data-kind={view.play.to === EARLY_PLAY_SPIN_PATH ? 'spin' : 'play'}
         >
            {view.play.label}
         </a>
      </section>
   );
}
