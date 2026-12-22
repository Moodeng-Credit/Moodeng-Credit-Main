import { useLocalization } from '@/i18n/LocalizationProvider';
import { BLOCKED_INVITE_COPY, SCAM_WARNING_PATH } from '@/lib/blockedInvite';

/** Red box under an invite-code field once they type the banned scammer's name or code. */
export default function BlockedInviteWarning() {
   const { locale } = useLocalization();
   const copy = BLOCKED_INVITE_COPY[locale] ?? BLOCKED_INVITE_COPY.en;
   return (
      <div
         className="w-full rounded-[16px] border-2 border-[#dc2626] bg-[#fef2f2] px-4 py-3 text-left dark:bg-[#2c1216]"
         data-testid="blocked-invite"
         role="alert"
      >
         <p className="text-[17px] font-extrabold leading-6 text-[#b91c1c] dark:text-[#fca5a5]">⚠️ {copy.title}</p>
         <p className="mt-1 text-[14px] font-medium leading-5 text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.body}</p>
         <a className="mt-2 inline-block text-[14px] font-bold text-[#b91c1c] underline dark:text-[#fca5a5]" href={SCAM_WARNING_PATH}>
            {copy.more}
         </a>
      </div>
   );
}
