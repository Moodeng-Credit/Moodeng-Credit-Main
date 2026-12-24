import type { ReactNode } from 'react';

import { ChevronRight, Lock } from 'lucide-react';

import { useLocalization } from '@/i18n';
import { inviteLang, inviteText, type PandesalInvite } from '@/views/referral/inviteRewardCopy';
import { cardProgress, stampSrc } from '@/views/referral/sharkFighter/stampMath';

const PRIMARY_GRADIENT = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';
const GOLD_GRADIENT = 'linear-gradient(180deg, #ffe27a 0%, #ffbe1a 100%)';

// Shark Fighter Card (George, 2026-11-22; Figma "Shark Fighter Card – /refer"). Every friend who joins with
// your code and repays on time fills one stamp ($2 each); the 10th stamp is a $20 bonus, then a new card starts.
// Stamp art: public/shark-fighter/stamp-1..10.webp (Gemini, from the Moodeng sisters).
// invite_reward = pandesal (20261201120000): the same card in Pandesal (`pandesal` prop); without it, unchanged.

export function StampGrid({
   stamps,
   every,
   bonusUsd,
   size = 56,
   bonusLabel
}: {
   stamps: number;
   every: number;
   bonusUsd: number;
   size?: number;
   /** Pandesal mode: the gold cell's label instead of "+$20". */
   bonusLabel?: string;
}) {
   const { filled } = cardProgress(stamps, every);
   return (
      <ol className="grid grid-cols-5 justify-items-center gap-2" aria-label={`${filled} of ${every} stamps`}>
         {Array.from({ length: every }, (_, index) => {
            const isFilled = index < filled;
            const isBonus = index === every - 1;
            const style = { width: size, height: size };
            if (isFilled) {
               return (
                  <li key={index} style={style}>
                     <img
                        src={stampSrc(index)}
                        alt=""
                        className="h-full w-full rounded-full object-cover shadow-[0_2px_6px_rgba(76,35,159,0.25)]"
                        draggable={false}
                     />
                  </li>
               );
            }
            if (isBonus) {
               return (
                  <li
                     key={index}
                     style={{ ...style, backgroundImage: GOLD_GRADIENT }}
                     className="flex flex-col items-center justify-center rounded-full border-[3px] border-white text-[#4a2a00] shadow-[0_2px_6px_rgba(176,120,0,0.3)]"
                  >
                     <span style={{ fontSize: size * 0.34 }} aria-hidden="true">
                        🎁
                     </span>
                     <span className="font-black leading-none" style={{ fontSize: size * 0.2 }}>
                        {bonusLabel ?? `+$${bonusUsd}`}
                     </span>
                  </li>
               );
            }
            return (
               <li
                  key={index}
                  style={style}
                  className="flex items-center justify-center rounded-full border-2 border-dashed border-[#b9aeff] bg-[#f4f1fb] font-bold text-[#b9aeff] dark:bg-dv2-tab"
               >
                  <span style={{ fontSize: size * 0.32 }}>{index + 1}</span>
               </li>
            );
         })}
      </ol>
   );
}

/** /affiliate: the full card with progress and the bonus line. */
export function SharkFighterCard({
   stamps,
   every,
   rewardUsd,
   bonusUsd,
   bonusesEarned,
   unlocked,
   pandesal = null,
   claim = null
}: {
   stamps: number;
   every: number;
   rewardUsd: number;
   bonusUsd: number;
   bonusesEarned: number;
   unlocked: boolean;
   /** Pandesal mode (get_my_interest_refunds inviteReward): amounts in Pandesal; null = cash, unchanged. */
   pandesal?: PandesalInvite | null;
   /** Pandesal mode: the "Claim N Pandesal" button for waiting invite rewards. */
   claim?: ReactNode;
}) {
   const { locale } = useLocalization();
   const lang = inviteLang(locale);
   const { filled, cardNumber, toGo } = cardProgress(stamps, every);
   const p = pandesal;
   return (
      <section
         className="mt-6 overflow-hidden rounded-[20px] bg-white shadow-[0_2px_8px_rgba(28,5,61,0.08)] dark:bg-dv2-card"
         aria-label="Shark Fighter Card"
      >
         <div className="px-5 py-4" style={{ backgroundImage: 'linear-gradient(90deg, #4c239f, #7e6afa)' }}>
            <p className="text-[22px] font-black italic leading-7 text-white">
               🦛 Shark Fighter Card{cardNumber > 1 ? ` #${cardNumber}` : ''}
            </p>
            <p className="mt-0.5 text-[14px] font-semibold text-[#e4dafb]">
               {p ? inviteText(lang, 'perFriendLine', { n: p.perFriend }) : `$${rewardUsd} per friend who repays on time`}
            </p>
         </div>
         <div className="px-5 pb-5 pt-4">
            <StampGrid
               stamps={stamps}
               every={every}
               bonusUsd={bonusUsd}
               bonusLabel={p ? inviteText(lang, 'bonusCell', { b: p.bonus }) : undefined}
            />
            <p className="mt-4 text-[16px] font-bold text-[#2a1e5c] dark:text-white">
               {p
                  ? inviteText(lang, 'cardEarned', { f: filled, e: every, n: stamps * p.perFriend + bonusesEarned * p.bonus })
                  : `${filled} of ${every} friends · $${stamps * rewardUsd + bonusesEarned * bonusUsd} earned`}
            </p>
            <div className="mt-2 h-2.5 rounded-full bg-[#ece6fa] dark:bg-dv2-tab">
               <div className="h-full rounded-full" style={{ width: `${(filled / every) * 100}%`, backgroundImage: PRIMARY_GRADIENT }} />
            </div>
            <p className="mt-2 text-[14px] font-semibold text-[#b07800] dark:text-[#ffe27a]">
               {p
                  ? inviteText(lang, filled === every ? 'cardFull' : 'cardToGo', { t: toGo, b: p.bonus })
                  : filled === every
                    ? `Card full! +$${bonusUsd} bonus is on its way 🎁`
                    : `${toGo} more → +$${bonusUsd} bonus 🎁`}
            </p>
            {p && claim ? claim : null}
            {!unlocked ? (
               <p className="mt-3 flex items-center gap-1.5 rounded-[12px] bg-[#f4f1fb] px-3 py-2 text-[13px] font-semibold text-[#6b55f7] dark:bg-dv2-tab dark:text-[#b3a6ff]">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Repay your first loan to start collecting
               </p>
            ) : null}
         </div>
      </section>
   );
}

/** The home's More card: one row with the stamps, opens /affiliate. */
export function SharkFighterRow({
   stamps,
   every,
   rewardUsd,
   bonusUsd,
   unlocked,
   onOpen,
   pandesal = null
}: {
   stamps: number;
   every: number;
   rewardUsd: number;
   bonusUsd: number;
   unlocked: boolean;
   onOpen: () => void;
   /** Pandesal mode: amounts in Pandesal; null = cash. */
   pandesal?: PandesalInvite | null;
}) {
   const { locale } = useLocalization();
   const lang = inviteLang(locale);
   const { filled } = cardProgress(stamps, every);
   const p = pandesal;
   return (
      <button
         type="button"
         onClick={onOpen}
         className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.98]"
         aria-label={
            p
               ? inviteText(lang, 'miniAria', { f: filled, e: every, n: p.perFriend })
               : `Shark Fighter Card: ${filled} of ${every} friends. $${rewardUsd} per friend who repays on time.`
         }
      >
         <img src="/cards2/stamp.webp" alt="" className="h-9 w-9 shrink-0 object-contain" draggable={false} />
         <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold leading-5 text-[#040033] dark:text-[#f3eefc]">Shark Fighter Card</span>
            <span className="block text-[13px] leading-[17px] text-[#70617f] dark:text-[#a99cb8]">
               {unlocked
                  ? p
                     ? inviteText(lang, 'miniEach', { f: filled, e: every, n: p.perFriend })
                     : `${filled} of ${every} · $${rewardUsd} each`
                  : 'Repay first to start 🔒'}
            </span>
            <span className="mt-1.5 flex gap-1" aria-hidden="true">
               {Array.from({ length: every }, (_, index) =>
                  index < filled ? (
                     <img
                        key={index}
                        src={stampSrc(index)}
                        alt=""
                        className="aspect-square w-5 min-w-0 rounded-full object-cover"
                        draggable={false}
                     />
                  ) : index === every - 1 ? (
                     <span
                        key={index}
                        className="flex aspect-square w-5 min-w-0 items-center justify-center rounded-full text-[10px]"
                        style={{ backgroundImage: GOLD_GRADIENT }}
                        title={p ? inviteText(lang, 'bonusCell', { b: p.bonus }) : `+$${bonusUsd}`}
                     >
                        🎁
                     </span>
                  ) : (
                     <span
                        key={index}
                        className="aspect-square w-5 min-w-0 rounded-full border-[1.5px] border-dashed border-[#b9a8ff] dark:border-[#4a3f7a]"
                     />
                  )
               )}
            </span>
         </span>
         <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[#4f36ef] dark:text-[#b3a6ff]" strokeWidth={2.4} aria-hidden="true" />
      </button>
   );
}
