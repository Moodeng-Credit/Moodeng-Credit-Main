import { useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import Cards2Localized from '@/components/cards2/Cards2Localized';
import EarnCard from '@/components/cards2/EarnCard';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import { prepareShareImage, shareInvite } from '@/components/cards2/shareInvite';

import { useFriendReferrals } from '@/hooks/useFriendReferrals';

import { useLocalization } from '@/i18n';
import type { LocaleCode } from '@/i18n/translations';
import { EMPTY_INTEREST_REFUNDS, getMyInterestRefunds } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { inviteLang, inviteText, pandesalInviteOf } from '@/views/referral/inviteRewardCopy';
import { inviteMessage } from '@/views/referral/sharkFighter/inviteMessage';
import ShareFightSheet from '@/views/referral/sharkFighter/ShareFightSheet';
import { StampGrid } from '@/views/referral/sharkFighter/SharkFighterStamps';
import { cardProgress } from '@/views/referral/sharkFighter/stampMath';

// "Spread the word" (George, 2026-11-22; Figma "Spread the word – after voucher"), on the Loan repaid screen
// under the streak/voucher card. A preview of the Ride the Hippo share card, the Shark Fighter stamps, and one
// "Share my fight" button: selfie + fighter Moodeng + streak, with the invite link in the caption.
// (Kept the old export name: Repay renders it in two places.)

const PRIMARY_GRADIENT = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';
const SAMPLE_CODE = 'MARIAC12345';

/** "3 of 10 · 10th stamp = +$20 bonus": the 10 comes twice, which the page translator can't follow, so it is said here. */
const COUNT_LINE: Partial<Record<LocaleCode, (filled: number, every: number, bonus: string) => string>> = {
   fil: (filled, every, bonus) => `${filled} sa ${every} · ika-${every} na stamp = +${bonus} bonus`,
   id: (filled, every, bonus) => `${filled} dari ${every} · stempel ke-${every} = bonus +${bonus}`,
   th: (filled, every, bonus) => `${filled} จาก ${every} · แสตมป์ดวงที่ ${every} = โบนัส +${bonus}`,
   vi: (filled, every, bonus) => `${filled}/${every} · con dấu thứ ${every} = thưởng +${bonus}`
};

export function AffiliateUnlockedCard({ isPreview = false }: { isPreview?: boolean }) {
   const navigate = useNavigate();
   const cardsV2 = useCardsV2Enabled();
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const live = !isPreview && Boolean(userId) && isSupabaseBrowserConfigured();
   const refunds = useQuery({
      queryKey: ['friend-referrals', 'interest-refunds', userId],
      queryFn: getMyInterestRefunds,
      enabled: live,
      staleTime: 0
   });
   const { inviteCode, rewards } = useFriendReferrals(live);
   const [sharing, setSharing] = useState(false);
   const { locale } = useLocalization();
   const lang = inviteLang(locale);

   const data = isPreview ? { ...EMPTY_INTEREST_REFUNDS, stamps: 3, isAffiliate: true } : (refunds.data ?? EMPTY_INTEREST_REFUNDS);
   const code = isPreview ? SAMPLE_CODE : inviteCode;
   const streak = isPreview ? 3 : rewards.streak.current;
   const link = code ? buildInviteLink(code) : '';
   // invite_reward = pandesal: the same card in Pandesal; null = cash, unchanged.
   const pandesal = pandesalInviteOf(data);
   const { filled } = cardProgress(data.stamps, data.bonusEvery);

   // cards v2 hook (switch cards_v2): the same numbers, drawn as card D1 (the share sheet carries the D2 picture). Only for
   // borrowers whose friends can earn them money (get_my_interest_refunds isAffiliate). Off = the card below.
   if (cardsV2) {
      if (!isPreview && !data.isAffiliate) return null;
      return (
         <Cards2Localized
            render={(copy) => (
               <div className="w-full">
                  <EarnCard
                     copy={copy}
                     rewardUsd={data.rewardUsd}
                     bonusEvery={data.bonusEvery}
                     bonusUsd={data.bonusUsd}
                     pandesal={pandesal}
                     stamps={cardProgress(data.stamps, data.bonusEvery).filled}
                     link={code ? link : ''}
                     onShare={async () => (code ? shareInvite({ copy, code, link, caption: inviteMessage(code, link, locale) }) : 'failed')}
                     onPrepare={() => {
                        if (code) void prepareShareImage(copy, code).catch(() => undefined);
                     }}
                  />
               </div>
            )}
         />
      );
   }

   return (
      <section
         className="flex w-full flex-col items-center gap-3 overflow-hidden rounded-[20px] bg-gradient-to-b from-[#f3ecff] via-white via-40% to-white px-5 pb-5 pt-4 text-center shadow-[0_2px_8px_rgba(28,5,61,0.08)] dark:from-dv2-tab dark:via-dv2-card dark:to-dv2-card"
         aria-label="Spread the word"
      >
         <p className="text-[22px] font-black italic leading-7 text-[#4c239f] dark:text-[#c4b8ff]">Spread the word! 🦈</p>
         <img src="/shark-fighter/fighter-moodeng.webp" alt="" className="h-[150px] object-contain" draggable={false} />
         <div className="text-[#594d65] dark:text-[#d9cfe6]">
            <p className="text-[20px] font-bold leading-6">You&apos;re a shark fighter 🥊</p>
            <p className="mt-1 text-[15px]">
               {pandesal
                  ? inviteText(lang, 'unlockedLine', { n: pandesal.perFriend })
                  : `Friend repays on time = $${data.rewardUsd} for you`}
            </p>
         </div>
         <button type="button" onClick={() => navigate('/affiliate')} className="w-full" aria-label="Open your Shark Fighter Card">
            <StampGrid
               stamps={data.stamps}
               every={data.bonusEvery}
               bonusUsd={data.bonusUsd}
               size={46}
               bonusLabel={pandesal ? inviteText(lang, 'bonusCell', { b: pandesal.bonus }) : undefined}
            />
         </button>
         <p className="text-[13px] font-semibold text-[#7a6fa3] dark:text-[#b3a9d9]">
            {COUNT_LINE[locale]?.(filled, data.bonusEvery, pandesal ? `${pandesal.bonus} Pandesal` : `$${data.bonusUsd}`) ??
               (pandesal
                  ? inviteText(lang, 'unlockedCount', { f: filled, e: data.bonusEvery, b: pandesal.bonus })
                  : `${filled} of ${data.bonusEvery} · ${data.bonusEvery}th stamp = +$${data.bonusUsd} bonus`)}
         </p>
         <button
            type="button"
            disabled={!code}
            onClick={() => setSharing(true)}
            className="flex h-[52px] w-full max-w-[346px] items-center justify-center rounded-[35px] text-[20px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
            style={{ backgroundImage: PRIMARY_GRADIENT }}
         >
            Share my fight 🥊
         </button>
         {sharing && code ? (
            <ShareFightSheet streak={streak} caption={inviteMessage(code, link, locale)} onClose={() => setSharing(false)} />
         ) : null}
      </section>
   );
}
