// The way out of Shark Chomp, top left. From the races it goes back to them; else to Moodeng's place while that page is on for her;
// else one page back, when there is one (opened from Messenger there is none, and then nothing is shown).
import { Link, useNavigate } from 'react-router-dom';

import { usePlaceDoor } from '@/views/pandesal/entry';
import type { TansanT } from '@/views/tansan/strings';

/** The races open Shark Chomp as a new page load, so the browser knows where it came from. */
export function cameFromRaces(referrer: string, origin: string, entries: number): boolean {
   if (entries < 2) return false;
   try {
      const u = new URL(referrer);
      return u.origin === origin && u.pathname.replace(/\/+$/, '') === '/play';
   } catch {
      return false;
   }
}

export function BackLink({ t }: { t: TansanT }) {
   const navigate = useNavigate();
   const place = usePlaceDoor();
   const look =
      'inline-flex min-h-[44px] items-center rounded-full bg-[#fffaf0] px-4 text-[16px] font-bold text-[#4a35c9] shadow-[0_2px_0_rgba(43,35,64,0.18)] active:translate-y-[1px]';
   const races = cameFromRaces(document.referrer, window.location.origin, window.history.length);
   if (place && !races)
      return (
         <Link className={look} data-act="back" data-i18n-skip="" to={place.to}>
            ‹ {t('backPlace')}
         </Link>
      );
   if (!races && window.history.length < 2) return null;
   return (
      <button className={look} data-act="back" data-i18n-skip="" onClick={() => navigate(-1)} type="button">
         ‹ {t(races ? 'backFi' : 'backOne')}
      </button>
   );
}
