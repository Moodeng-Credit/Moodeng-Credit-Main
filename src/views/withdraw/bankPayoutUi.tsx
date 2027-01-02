import { Fragment, useEffect, useState } from 'react';

import { Check, Loader2, ScanFace } from 'lucide-react';

import { SETUP_ART } from '@/views/withdraw/bankPayoutStyle';

// The small parts of the cash-out to a bank (BankPayoutFlow.tsx): bank logos, the card they sit in, the waiting card,
// and the one-time setup banner.

export function Panel({ children }: { children: React.ReactNode }) {
   return (
      <div className="space-y-[14px] rounded-[12px] border-2 border-[#e8e4ff] bg-[var(--surface)] p-[16px] dark:border-[var(--border-2)]">
         {children}
      </div>
   );
}

export function Title({ children }: { children: string }) {
   // Balanced lines would cut "cash-out" in two at its dash.
   const balance = children.includes('-') ? '' : 'text-balance';
   return <h2 className={`${balance} text-[24px] font-extrabold leading-[1.2] tracking-[-0.4px] text-[var(--ink)]`}>{children}</h2>;
}

export function Text({ children }: { children: string }) {
   return <p className="text-[17px] leading-[24px] text-[var(--ink)]">{children}</p>;
}

export function ErrorLine({ text }: { text: string }) {
   return (
      <p
         role="alert"
         className="rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-[12px] py-[10px] text-[16px] font-semibold leading-[22px] text-[var(--danger-text)]"
      >
         {text}
      </p>
   );
}

/** The payout partner's own words, as they wrote them. Never translated, never the only thing said. */
export function PartnerWords({ text }: { text: string | null | undefined }) {
   if (!text) return null;
   return (
      <p className="break-words rounded-[10px] bg-[var(--surface-2)] px-[12px] py-[10px] text-[15px] leading-[21px] text-[var(--text-2)]">
         <span>The bank partner says:</span> <span data-i18n-skip="">“{text}”</span>
      </p>
   );
}

// Logos for the banks most borrowers use: each bank's official app icon (PH App Store, publisher
// checked), 96px, in public/bank-logos. Keyed by Stableyard's bank name. Everything else gets initials.
const BANK_LOGOS: Record<string, string> = {
   'MAYA BANK, INC.': 'maya',
   'GOTYME BANK': 'gotyme',
   BDO: 'bdo',
   BPI: 'bpi',
   MARIBANK: 'maribank',
   'UNIONDIGITAL BANK': 'uniondigital',
   METROBANK: 'metrobank',
   'LANDBANK /OFBANK': 'landbank',
   'SECURITY BANK': 'securitybank',
   'RCBC/DISKARTECH': 'rcbc',
   PNB: 'pnb',
   'TONIK BANK': 'tonik',
   CHINABANK: 'chinabank',
   'UNION BANK': 'unionbank',
   'PHILIPPINE SAVINGS BANK': 'psbank',
   'EASTWEST BANK': 'eastwest',
   ALLBANK: 'allbank',
   'ASIA UNITED BANK': 'aub',
   'BANK OF COMMERCE': 'bankcom',
   'BPI GLOBE BANKO': 'banko',
   'CARD BANK INC.': 'cardbank',
   'CARD SME BANK': 'cardsme',
   'CHINA BANK SAVINGS INC.': 'cbs',
   'CIMB PHILIPPINES, INC.': 'cimb',
   'CITY SAVINGS BANK': 'citysavings',
   'CTBC BANK (PHILIPPINES) CORP.': 'ctbc',
   'EASTWEST RURAL BANK / KOMO': 'komo',
   'ISLA BANK': 'islabank',
   MAYBANK: 'maybank',
   NETBANK: 'netbank',
   'OWN BANK': 'ownbank',
   PBCOM: 'pbcom',
   PVB: 'pvb',
   'STERLING BANK': 'sterling',
   UNOBANK: 'unobank'
};
const INITIALS_SKIP = new Set(['BANK', 'INC', 'THE', 'OF', 'A', 'AND', 'CORP', 'CORPORATION', 'RURAL', 'SAVINGS']);

export function BankBadge({ name, size = 28 }: { name: string; size?: number }) {
   const logo = BANK_LOGOS[name];
   if (logo)
      return (
         <img
            src={`/bank-logos/${logo}.webp`}
            alt=""
            width={size}
            height={size}
            className="shrink-0 rounded-[7px] border border-[var(--border-card)]"
            style={{ width: size, height: size }}
         />
      );
   const words = name
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .filter((w) => w && !INITIALS_SKIP.has(w));
   const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? name).slice(0, 2)).toUpperCase();
   // Same colour for the same bank every time.
   let hue = 0;
   for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
   return (
      <span
         aria-hidden="true"
         className="shrink-0 rounded-full flex items-center justify-center text-white font-bold"
         style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 45% 52%)` }}
      >
         {initials}
      </span>
   );
}

// Shown while the cash-out connects to Stableyard (it can take several seconds). The ticks move on a
// timer so the wait feels like progress; the last line keeps spinning until the setup answer is back.
// The setup usually takes 12–30s (what the card tells people), so the ticks are spread over that.
const CONNECT_STEPS_MS = [4000, 10000];
// Moodeng changes with each step: on the phone to Stableyard → plugging in → running with the peso bag. Still
// loading after CONNECT_SLOW_MS → the stopwatch one, "Almost there…".
const CONNECTING_ART = {
   connect: '/withdraw-setup/connecting-phone.webp',
   check: '/withdraw-setup/connecting-plug.webp',
   bank: '/withdraw-setup/connecting-run.webp',
   slow: '/withdraw-setup/connecting-stopwatch.webp'
};
const CONNECT_SLOW_MS = 22000;

export function ConnectingCard() {
   const [done, setDone] = useState(0);
   const [slow, setSlow] = useState(false);
   useEffect(() => {
      // Warm the cache so each picture is ready when its step comes up.
      Object.values(CONNECTING_ART).forEach((src) => {
         new Image().src = src;
      });
      const timers = CONNECT_STEPS_MS.map((ms, i) => window.setTimeout(() => setDone(i + 1), ms));
      timers.push(window.setTimeout(() => setSlow(true), CONNECT_SLOW_MS));
      return () => timers.forEach((t) => window.clearTimeout(t));
   }, []);
   const art = slow ? CONNECTING_ART.slow : [CONNECTING_ART.connect, CONNECTING_ART.check, CONNECTING_ART.bank][done];
   const lines = ['Connecting to the bank partner', 'Checking your account', 'Loading your banks'];
   return (
      <div className="space-y-[12px]">
         <div className="relative w-full h-[124px] rounded-[12px] overflow-hidden bg-[linear-gradient(100deg,#efeaff_0%,#ddd5ff_100%)] dark:bg-[linear-gradient(100deg,#252035_0%,#30285a_100%)]">
            <img
               key={art}
               src={art}
               alt=""
               aria-hidden="true"
               className="moo-float absolute right-[10px] bottom-[-6px] h-[122px] w-auto pointer-events-none select-none"
            />
            <div className="relative flex h-full flex-col justify-center pl-[16px] pr-[150px]">
               <h2 className="text-[22px] font-black italic leading-[1.1] tracking-[-0.5px] text-[#6b55f7] dark:text-[#b3a6ff]">
                  {slow ? 'Almost there…' : 'Getting ready…'}
               </h2>
               <p className="mt-[4px] text-[15px] font-semibold text-[#594d65] dark:text-[#e6def0]">
                  {slow ? 'Just a few more seconds' : 'This takes a moment'}
               </p>
            </div>
         </div>
         <Panel>
            <ul className="space-y-[12px]">
               {lines.map((line, i) => {
                  const state = i < done ? 'done' : i === done ? 'active' : 'waiting';
                  return (
                     <li
                        key={line}
                        className={`flex items-center gap-[10px] text-[15px] ${state === 'waiting' ? 'text-[var(--text-muted)] opacity-60' : 'text-[var(--ink)]'}`}
                     >
                        {state === 'done' ? (
                           <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#22c55e]">
                              <Check className="h-[14px] w-[14px] text-white" strokeWidth={3} />
                           </span>
                        ) : state === 'active' ? (
                           <Loader2 className="h-[22px] w-[22px] shrink-0 animate-spin text-[#6b55f7]" />
                        ) : (
                           <span className="h-[22px] w-[22px] shrink-0 rounded-full border-2 border-[#e8e4ff]" />
                        )}
                        <span className="flex-1">{line}</span>
                     </li>
                  );
               })}
            </ul>
            <p className="flex items-center gap-[10px] rounded-[10px] bg-[var(--surface-2,#f1eeff)] px-[10px] py-[8px] text-[16px] font-semibold text-[var(--ink)]">
               <span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface,#fff)]">
                  <img src="/withdraw-setup/clock.webp" alt="" aria-hidden="true" className="h-[24px] w-auto" />
               </span>
               <span>
                  Takes 12–30 seconds
                  <span className="block text-[15px] font-normal text-[var(--text-muted)]">Keep this page open</span>
               </span>
            </p>
         </Panel>
      </div>
   );
}

// One-time setup (Milestone design): a banner where Moodeng's pandesal grows with each step (tiny →
// bun → giant hug), three dots, and just the input or button. Keep every step to a few words.
export function SetupBanner({ art, line }: { art: keyof typeof SETUP_ART; line: string }) {
   return (
      <div className="relative w-full h-[112px] rounded-[12px] overflow-hidden bg-[linear-gradient(100deg,#efeaff_0%,#ddd5ff_100%)] dark:bg-[linear-gradient(100deg,#252035_0%,#30285a_100%)]">
         <img
            key={art}
            src={SETUP_ART[art]}
            alt=""
            aria-hidden="true"
            className="moo-float absolute right-[18px] bottom-[-6px] h-[122px] w-auto pointer-events-none select-none"
         />
         <div className="relative flex h-full flex-col justify-center pl-[16px] pr-[130px]">
            <h2 className="text-[22px] font-black italic leading-[1.1] tracking-[-0.5px] text-[#6b55f7] dark:text-[#b3a6ff]">
               Set up cash-out
            </h2>
            <p className="mt-[4px] text-[15px] font-semibold text-[#594d65] dark:text-[#e6def0]">{line}</p>
         </div>
      </div>
   );
}

const SETUP_STEPS = ['Email', 'ID', 'Form'];

export function SetupStepper({ done }: { done: number }) {
   return (
      <div className="flex items-start px-[4px]">
         {SETUP_STEPS.map((label, i) => {
            const state = i < done ? 'done' : i === done ? 'current' : 'next';
            return (
               <Fragment key={label}>
                  <div className="flex w-[52px] shrink-0 flex-col items-center gap-[4px]">
                     <span
                        className={`flex h-[28px] w-[28px] items-center justify-center rounded-full text-[13px] font-bold ${
                           state === 'done'
                              ? 'bg-[#1baf7a] text-white'
                              : state === 'current'
                                ? 'bg-[#6b55f7] text-white shadow-[0_0_0_4px_rgba(107,85,247,0.18)]'
                                : 'border-2 border-[#e8e4ff] text-[var(--text-muted)]'
                        }`}
                     >
                        {state === 'done' ? <Check className="w-[15px] h-[15px]" strokeWidth={3} /> : i + 1}
                     </span>
                     <span className={`text-[14px] ${state === 'next' ? 'text-[var(--text-muted)]' : 'font-semibold text-[var(--ink)]'}`}>
                        {label}
                     </span>
                  </div>
                  {i < SETUP_STEPS.length - 1 ? (
                     <div className={`mt-[13px] h-[3px] flex-1 rounded-full ${i < done ? 'bg-[#1baf7a]' : 'bg-[#e8e4ff]'}`} />
                  ) : null}
               </Fragment>
            );
         })}
      </div>
   );
}

// Heads-up on the first setup screens: Stableyard does its own ID check, even for people Moodeng already
// checked. Said before they start so the second ID check isn't a surprise.
export function IdCheckNote() {
   return (
      <div className="flex items-start gap-[10px] rounded-[12px] bg-[#f3f0ff] px-[12px] py-[10px] dark:bg-[#252035]">
         <ScanFace className="mt-[1px] h-[20px] w-[20px] shrink-0 text-[#6b55f7] dark:text-[#b3a6ff]" />
         <p className="text-[15px] leading-[21px] text-[var(--ink)]">
            <span className="font-bold">One more ID check.</span>{' '}
            <span>The bank partner sends your pesos, so they check your ID too. One time, about 5 minutes.</span>
         </p>
      </div>
   );
}
