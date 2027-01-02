import { Link } from 'react-router-dom';

import { NEW_USER_PAUSE_UNTIL } from '@/components/NewUserPauseGate';

import { EXTERNAL_LINKS } from '@/config/externalLinks';

// "Moodeng is under maintenance": shown by NewUserPauseGate while new sign-ups are paused.

const MAINTENANCE_HIPPO = '/hippos/connect/maintenance.webp';

// Android Chrome can't open m.me links, so Android goes to messenger.com/t.
const messengerHref = () =>
   typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
      ? EXTERNAL_LINKS.support.messengerLoginCodeAndroid
      : EXTERNAL_LINKS.support.messengerNewUserPause;

const reopenDay = (lang: 'en' | 'fil') =>
   new Date(NEW_USER_PAUSE_UNTIL).toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-US', {
      timeZone: 'Asia/Manila',
      weekday: 'long',
      month: 'short',
      day: 'numeric'
   });

export function NewUserPauseScreen({ lang }: { lang: 'en' | 'fil' }) {
   const fil = lang === 'fil';
   return (
      <div
         role="dialog"
         aria-modal="true"
         aria-label={fil ? 'Nasa maintenance si Moodeng' : 'Moodeng is under maintenance'}
         className="connect-ui fixed inset-0 z-[900] flex items-center justify-center overflow-y-auto bg-gradient-to-b from-[#f3ecff] via-[#faf7ff] to-white px-6 py-10 dark:from-[#211735] dark:via-[#171024] dark:to-[#100d17]"
      >
         <div className="flex w-full max-w-[360px] flex-col items-center text-center">
            <img
               alt=""
               aria-hidden="true"
               className="h-[220px] w-auto select-none object-contain drop-shadow-[0_10px_16px_rgba(89,77,101,0.2)]"
               draggable={false}
               src={MAINTENANCE_HIPPO}
            />
            <h1 className="mt-5 text-[24px] font-extrabold leading-[29px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {fil ? 'Nasa maintenance muna si Moodeng' : 'Moodeng is under maintenance'}
            </h1>
            <p className="mt-2 text-[16px] leading-[22px] text-[#7b6b8c] dark:text-[#b9abcc]">
               {fil ? `Bukas ulit ang sign-up sa ${reopenDay('fil')}.` : `New sign-ups open again ${reopenDay('en')}.`}
            </p>
            <a
               href={messengerHref()}
               target="_blank"
               rel="noreferrer"
               className="mt-7 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#6b55f7] px-5 text-[17px] font-bold text-white shadow-[0_4px_0_#4a35c9] transition duration-100 ease-out hover:brightness-110 active:translate-y-[4px] active:shadow-none"
            >
               💬 {fil ? 'Mag-message sa Messenger' : 'Message us on Messenger'}
            </a>
            <Link
               to="/sign-out"
               className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] mt-5 text-[14px] font-semibold text-[#8f80a3] underline-offset-2 hover:underline dark:text-[#9d8fb2]"
            >
               {fil ? 'Mag-sign out' : 'Sign out'}
            </Link>
         </div>
      </div>
   );
}
