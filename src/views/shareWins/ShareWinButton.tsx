import { useState } from 'react';

import { useQuery } from '@tanstack/react-query';

import { useFriendReferrals } from '@/hooks/useFriendReferrals';

import { useLocalization } from '@/i18n';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { useQueryClientSafe, useUserIdSafe } from '@/views/referral/safeHooks';
import ShareFightSheet from '@/views/referral/sharkFighter/ShareFightSheet';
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
