import clsx from 'clsx';
import { ArrowUpRight, Bell, BellOff, Facebook, Share, Video, Wallet } from 'lucide-react';

import { useVerificationJourney } from '@/hooks/useVerificationJourney';

import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';
// Pandesal hook: the reward words follow voucher_rewards (today's words unless the server says pandesal).
import { useStreakRewardUnit } from '@/views/pandesal/entry';

// The verify banner is exported from Figma as a whole 440px-wide frame (20px side margins and copy baked in),
// so it renders full width at its native aspect ratio.
const BANNER_BUTTON = 'block w-full transition active:scale-[0.99]';

// Not verified yet: the banner shows their actual next step on the way to a first loan (wallet →
// Messenger → bio → call → apply, with the ID check at the end of the request — see
// src/lib/verificationJourney.ts). The wallet step has its own ConnectWalletBanner, so it's skipped
// here; only an ID check already with Didit keeps the old "Verify My Identity" banner (it shows status).
export function VerifyIdentityBanner({ onVerify }: { onVerify: () => void }) {
   const journey = useVerificationJourney();
   if (journey.isLoading || journey.stage === 'wallet' || journey.stage === 'verified') return null;
   if (journey.stage === 'id_with_didit') {
      return (
         <button type="button" onClick={onVerify} className={BANNER_BUTTON}>
            <DesignImage
               src={DASHBOARD_V2_ASSETS.verifyBanner}
               alt="Verify My Identity: +10 Pandesal. Unlock borrowing and feeding Moodeng pandesal."
               className="aspect-[880/128] h-auto w-full"
            />
         </button>
      );
   }
   return (
      <button
         type="button"
         onClick={journey.go}
         className="mx-5 flex w-[calc(100%-40px)] items-center gap-3 rounded-[20px] bg-white px-3.5 py-3.5 text-left shadow-[var(--dv2-shadow)] transition-transform duration-150 active:scale-[0.99] dark:bg-dv2-card"
      >
         <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#efeaff] dark:bg-dv2-tab">
            <Video className="h-5 w-5 text-[#6b55f7] dark:text-[#b3a6ff]" aria-hidden="true" />
         </span>
         <span className="min-w-0 flex-1">
            {journey.onboarding && journey.step ? (
               <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#6b55f7]">{`Step ${journey.step} of 3 to your first loan`}</span>
            ) : null}
            <span className="block text-[18px] font-medium leading-6 text-[#0f172b] dark:text-[#d9cfe6]">{journey.title}</span>
            <span className="block text-[14px] leading-[18px] text-[#45556c] dark:text-[#8f819e]">{journey.body}</span>
         </span>
         <span className="shrink-0 rounded-full bg-[#6b55f7] px-3 py-1.5 text-[13px] font-bold text-white">{journey.cta}</span>
      </button>
   );
}

// Real words, not the designer's picture (banner_2), so every language reads it in its own. Drawn to that picture's
// measures in light mode; long words wrap.
export function ConnectWalletBanner({ onConnect }: { onConnect: () => void }) {
   return (
      <button type="button" onClick={onConnect} aria-label="Connect Wallet: +10 Pandesal. Receive USDC loans." className={BANNER_BUTTON}>
         <span className="mx-[clamp(14px,4.4vw,19px)] flex min-h-[clamp(52px,14.6vw,64px)] items-center justify-between gap-2 rounded-lg border-2 border-[#e8e4ff] bg-white px-2 py-1 text-left dark:mx-5 dark:my-0.5 dark:min-h-[60px] dark:rounded-[20px] dark:border-dv2-tab dark:bg-dv2-card dark:px-2.5">
            <span className="flex min-w-0 flex-col">
               <span className="text-[clamp(17px,5.4vw,23.5px)] font-black italic leading-[1.1] text-[#877897] dark:text-[clamp(17px,5.6vw,24px)] dark:leading-6 dark:text-[#d9cfe6]">
                  Connect Wallet
               </span>
               <span className="text-[clamp(11px,3.1vw,13.5px)] leading-[1.25] text-[#c3bbce] dark:text-[clamp(12px,3.7vw,14px)] dark:leading-[18px] dark:text-[#8f819e]">
                  Receive USDC loans
               </span>
            </span>
            <span className="flex h-[clamp(24px,6.8vw,30px)] shrink-0 items-center whitespace-nowrap rounded-full bg-[#6d57f7] px-[clamp(12px,4.2vw,18px)] text-[clamp(11px,3.1vw,13.5px)] font-bold text-white dark:h-8 dark:bg-[#6b55f7] dark:px-[clamp(10px,3.7vw,16px)] dark:text-[clamp(13px,4.2vw,16px)]">
               +10 Pandesal
            </span>
         </span>
      </button>
   );
}

const CONNECT_FACEBOOK_COPY = {
   en: {
      title: 'Connect your Facebook',
      body: "Your verification is almost done. Connect Messenger so we can tell you the moment it's approved.",
      cta: 'Connect'
   },
   fil: {
      title: 'I-connect ang Facebook mo',
      body: 'Malapit nang matapos ang verification mo. I-connect ang Messenger para masabihan ka namin agad kapag approved na.',
      cta: 'I-connect'
   }
} as const;

// A declined ID check: they can't fix it alone, so the card asks for the line we'll help them on.
const DECLINED_CONNECT_COPY = {
   en: {
      title: "Your ID check didn't go through",
      body: "Let's sort it out together. Connect Messenger and the team will message you to help.",
      cta: 'Connect'
   },
   fil: {
      title: 'Hindi natuloy ang ID check mo',
      body: 'Ayusin natin nang magkasama. I-connect ang Messenger at ime-message ka ng team para matulungan ka.',
      cta: 'I-connect'
   }
} as const;

/**
 * Shown while a borrower's ID is in manual review — or was declined — and they haven't connected
 * Facebook yet, so we have a line to tell them on (review) or talk them through it (declined).
 * Opens /verify, which lands on the Facebook step.
 */
export function ConnectFacebookBanner({
   language,
   onConnect,
   declined = false
}: {
   language: DashboardV2Language;
   onConnect: () => void;
   // ID check declined (not in review): "let's talk" copy instead of "almost done".
   declined?: boolean;
}) {
   const copy = (declined ? DECLINED_CONNECT_COPY : CONNECT_FACEBOOK_COPY)[language];
   return (
      <button
         type="button"
         onClick={onConnect}
         className="mx-5 flex items-center gap-3 rounded-[20px] bg-white px-3.5 py-3.5 text-left shadow-[var(--dv2-shadow)] transition-transform duration-150 active:scale-[0.99]"
      >
         <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e7f0ff] dark:bg-[#102a3f]">
            <Facebook className="h-5 w-5 text-[#0866FF]" aria-hidden="true" />
         </span>
         <span className="min-w-0 flex-1">
            <span className="block text-[18px] font-medium leading-6 text-[#0f172b]">{copy.title}</span>
            <span className="block text-[14px] leading-[18px] text-[#45556c]">{copy.body}</span>
         </span>
         <span className="shrink-0 rounded-full bg-[#6b55f7] px-3 py-1.5 text-[13px] font-bold text-white">{copy.cta}</span>
      </button>
   );
}

/** The live dashboard's "Withdraw your USDC" button, in the new card style (not in the Figma). */
export function WithdrawBanner({ onWithdraw }: { onWithdraw: () => void }) {
   return (
      <button
         type="button"
         onClick={onWithdraw}
         className="mx-5 flex items-center gap-3 rounded-[20px] bg-white px-3.5 py-3.5 text-left shadow-[var(--dv2-shadow)] transition-transform duration-150 active:scale-[0.99]"
      >
         <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#efeaff] dark:bg-dv2-tab">
            <Wallet className="h-5 w-5 text-[#6b55f7] dark:text-[#b3a6ff]" aria-hidden="true" />
         </span>
         <span className="min-w-0 flex-1">
            <span className="block text-[18px] font-medium leading-6 text-[#0f172b]">Withdraw your USDC</span>
            <span className="block text-[14px] leading-[18px] text-[#45556c]">Cash out your funded loan to local currency.</span>
         </span>
         <ArrowUpRight className="h-5 w-5 shrink-0 text-[#6b55f7] dark:text-[#b3a6ff]" aria-hidden="true" />
      </button>
   );
}

const REMINDERS_COPY = {
   en: {
      title: 'Get your reward reminder',
      body: 'We remind you before your due date, so you keep your streak and your food reward.',
      blockedTitle: 'Reminders are blocked',
      blockedBody: 'Allow notifications for moodeng.app in your browser settings.',
      homeScreenTitle: 'Get reminders on your iPhone',
      homeScreenBody: 'Tap Share, then "Add to Home Screen". Open Moodeng from your Home Screen, log in and turn on reminders.'
   },
   fil: {
      title: 'I-on ang reward reminder mo',
      body: 'Paalalahanan ka namin bago ang due date, para hindi mawala ang streak at food reward mo.',
      blockedTitle: 'Naka-block ang mga reminder',
      blockedBody: 'I-allow ang mga notification para sa moodeng.app sa browser settings mo.',
      homeScreenTitle: 'Makatanggap ng mga reminder sa iPhone mo',
      homeScreenBody:
         'I-tap ang Share, tapos "Add to Home Screen". Buksan ang Moodeng mula sa Home Screen, mag-log in, at i-on ang mga reminder.'
   }
} as const;

/** The reminders banner in Pandesal mode (voucher-mode follow-up; Filipino is a DRAFT for the native check). */
export const PANDESAL_REMINDERS_BODY = {
   en: 'We remind you before your due date, so you keep your streak and your Pandesal.',
   fil: 'Paalalahanan ka namin bago ang due date, para hindi mawala ang streak at Pandesal mo.'
} as const;

/**
 * Shown to borrowers with a loan to repay who haven't allowed push. When push can't be turned on
 * from here (the browser blocked it, or it's iPhone Safari, which only offers push from the Home
 * Screen) it explains what to do instead of offering a button.
 */
export function TurnOnRemindersBanner({
   language,
   variant,
   isBusy,
   onEnable
}: {
   language: DashboardV2Language;
   variant: 'enable' | 'blocked' | 'home-screen';
   isBusy: boolean;
   onEnable: () => void;
}) {
   const copy = REMINDERS_COPY[language];
   // Only shown on the real dashboard (isReal), so the rewards read is the borrower's own.
   const pandesal = useStreakRewardUnit().kind === 'pandesal';
   const Icon = variant === 'blocked' ? BellOff : variant === 'home-screen' ? Share : Bell;
   const title = variant === 'blocked' ? copy.blockedTitle : variant === 'home-screen' ? copy.homeScreenTitle : copy.title;
   const body =
      variant === 'blocked'
         ? copy.blockedBody
         : variant === 'home-screen'
           ? copy.homeScreenBody
           : pandesal
             ? PANDESAL_REMINDERS_BODY[language]
             : copy.body;
   const content = (
      <>
         <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#efeaff] dark:bg-dv2-tab">
            <Icon className="h-5 w-5 text-[#6b55f7] dark:text-[#b3a6ff]" aria-hidden="true" />
         </span>
         <span className="min-w-0 flex-1">
            <span className="block text-[18px] font-medium leading-6 text-[#0f172b]">{title}</span>
            <span className="block text-[14px] leading-[18px] text-[#45556c]">{body}</span>
         </span>
      </>
   );
   const cardClass =
      'mx-5 flex items-center gap-3 rounded-[20px] bg-white px-3.5 py-3.5 text-left shadow-[var(--dv2-shadow)] transition-transform duration-150';

   if (variant !== 'enable') {
      return <div className={cardClass}>{content}</div>;
   }

   return (
      <button type="button" onClick={onEnable} disabled={isBusy} className={clsx(cardClass, 'active:scale-[0.99] disabled:opacity-60')}>
         {content}
         <span className="shrink-0 rounded-full bg-[#6b55f7] px-3 py-1.5 text-[13px] font-bold text-white">
            {language === 'fil' ? 'I-on' : 'Turn on'}
         </span>
      </button>
   );
}
