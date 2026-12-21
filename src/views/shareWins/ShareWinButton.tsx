import { useEffect, useState } from 'react';

import { useQuery } from '@tanstack/react-query';

import { useFriendReferrals } from '@/hooks/useFriendReferrals';

import { useLocalization } from '@/i18n';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { useQueryClientSafe, useUserIdSafe } from '@/views/referral/safeHooks';
import ShareFightSheet from '@/views/referral/sharkFighter/ShareFightSheet';
import { drawFightImage } from '@/views/referral/sharkFighter/shareFightImage';
import { type ShareMoment, WIN_FILE_NAME, winCaption, winImageCopy, winLang, winSheetTexts, winText } from '@/views/shareWins/strings';

// "Share my win" (share_wins switch: off | test | on, migration 20261201120000; spec 6u). ONE quiet link on the
// screen of the moment (a promise kept, Moodeng grew, a game round); a tap opens the same sheet and drawn card
// as "Share my fight" (selfie or Moodeng), with words that never mention a loan or money. Nothing is posted by
// itself and the photo stays on the phone. Off, unknown, signed out, preview, or a failed read: renders nothing,
// so every host screen is exactly as before.

export const SHARE_WINS_KEY = ['share-wins'] as const;

/** Is "Share my win" on for this person (public.my_share_wins)? False until the server says yes (and without a store or QueryClient). */
export const useShareWinsOn = (enabled = true): boolean => {
   const userId = useUserIdSafe();
   const { client, present } = useQueryClientSafe();
   const { data } = useQuery(
      {
         queryKey: [...SHARE_WINS_KEY, userId],
         queryFn: async () => {
            const { data: raw, error } = await getSupabaseBrowserClient().rpc('my_share_wins');
            if (error) throw error;
            return (raw as { on?: unknown } | null)?.on === true;
         },
         enabled: enabled && present && Boolean(userId) && isSupabaseBrowserConfigured(),
         retry: false,
         staleTime: 5 * 60_000,
         refetchOnWindowFocus: false
      },
      client
   );
   return enabled && present && data === true;
};

const QUIET =
   'inline-flex min-h-[44px] items-center justify-center px-2 text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]';

/** The sheet itself (also used by the harness and tests). */
export function ShareWinSheet({ moment, link, onClose }: { moment: ShareMoment; link: string | null; onClose: () => void }) {
   const { locale } = useLocalization();
   const lang = winLang(locale);
   return (
      <ShareFightSheet
         streak={moment.kind === 'streak' ? moment.n : 1}
         caption={winCaption(lang, link)}
         image={winImageCopy(lang, moment)}
         texts={winSheetTexts(lang)}
         fileName={WIN_FILE_NAME}
         compact
         onClose={onClose}
      />
   );
}

/** What the screens render: the quiet link, or nothing. `forceOn` is for previews / the harness only. */
export function ShareWinView({ moment, link, className }: { moment: ShareMoment; link: string | null; className?: string }) {
   const { locale } = useLocalization();
   const [open, setOpen] = useState(false);
   return (
      <>
         <button type="button" className={className ?? QUIET} onClick={() => setOpen(true)} data-testid="share-win">
            {winText(winLang(locale), 'button')}
         </button>
         {open ? <ShareWinSheet moment={moment} link={link} onClose={() => setOpen(false)} /> : null}
      </>
   );
}

export default function ShareWinButton({
   moment,
   enabled = true,
   className
}: {
   moment: ShareMoment;
   enabled?: boolean;
   className?: string;
}) {
   const on = useShareWinsOn(enabled);
   if (!on) return null;
   return <ShareWinLive moment={moment} className={className} />;
}

/** Switch on: the link, with the person's invite link in the caption once known. */
function ShareWinLive({ moment, className }: { moment: ShareMoment; className?: string }) {
   const { inviteCode } = useFriendReferrals(true);
   return <ShareWinView moment={moment} link={inviteCode ? buildInviteLink(inviteCode) : null} className={className} />;
}

/** The link in a win share's caption: the invite link, marked so a friend's sign-up counts as source `win`. */
export const winShareLink = (inviteCode: string | null | undefined): string | null =>
   inviteCode ? `${buildInviteLink(inviteCode)}?src=win` : null;

const SHARE_CARD_BUTTON =
   'h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold text-white shadow-[0_5px_0_#3d0890,0_10px_20px_rgba(96,16,210,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890]';

/**
 * +$1 rule (spec design-plus-one §4): on a claimed limit card, a small preview of the share picture ("MY MOODENG
 * GREW 🦛", no number: the hard rule above) and ONE purple "Share my win 🎉" that opens the same sheet. Only when
 * share_wins is on for them (`forceOn`: sample screens). No reward is promised here (that backend does not exist).
 */
export function ShareWinCard({ enabled = true, forceOn = false, className = '' }: { enabled?: boolean; forceOn?: boolean; className?: string }) {
   const on = useShareWinsOn(enabled && !forceOn);
   if (!on && !forceOn) return null;
   return <ShareWinCardLive preview={forceOn} className={className} />;
}

function ShareWinCardLive({ preview, className }: { preview: boolean; className: string }) {
   const { locale } = useLocalization();
   const lang = winLang(locale);
   const { inviteCode } = useFriendReferrals(!preview);
   const [open, setOpen] = useState(false);
   const [picture, setPicture] = useState<string | null>(null);
   useEffect(() => {
      let url: string | null = null;
      let alive = true;
      drawFightImage(null, winImageCopy(lang, { kind: 'grew' }))
         .then((blob) => {
            if (!alive) return;
            url = URL.createObjectURL(blob);
            setPicture(url);
         })
         .catch(() => {
            // No picture (old browser, no canvas): the button still opens the sheet.
         });
      return () => {
         alive = false;
         if (url) URL.revokeObjectURL(url);
      };
   }, [lang]);
   return (
      <div className={`flex flex-col gap-3 ${className}`} data-testid="share-win-card">
         {picture ? (
            <img
               src={picture}
               alt={winText(lang, 'imageAlt')}
               className="mx-auto max-h-[260px] w-auto rounded-[16px] object-contain"
               draggable={false}
               data-testid="share-win-picture"
            />
         ) : null}
         <button type="button" className={SHARE_CARD_BUTTON} onClick={() => setOpen(true)} data-testid="share-win">
            {winText(lang, 'button')}
         </button>
         {open ? <ShareWinSheet moment={{ kind: 'grew' }} link={winShareLink(inviteCode)} onClose={() => setOpen(false)} /> : null}
      </div>
   );
}
