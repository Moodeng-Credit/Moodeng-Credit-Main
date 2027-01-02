import { type ReactNode, useState } from 'react';

import { ChevronDown } from 'lucide-react';

import { LOST_LINE } from '@/views/baseLessons/strings';

// Top of Repay: "I already have USDC". A borrower who bought her USDC first had to pick an app and walk every step of its
// guide to find her own address. One tap shows it here.
//
// This is the one way to the address without the Base games (George, 2027-01-02: "showing the address right away"). So
// the Base warning stands open next to the address, never behind another tap.
//
// The page already watches the wallet: when the money lands, the one-tap Pay takes this card's place by itself.

const OPEN_KEY = 'repay_have_usdc_open';
/** They leave for PDAX or GCash and come back, often to a fresh page: still open then. */
const wasOpen = () => {
   try {
      return window.sessionStorage.getItem(OPEN_KEY) === '1';
   } catch {
      return false;
   }
};
const rememberOpen = (open: boolean) => {
   try {
      if (open) window.sessionStorage.setItem(OPEN_KEY, '1');
      else window.sessionStorage.removeItem(OPEN_KEY);
   } catch {
      // Storage blocked: closed again after a reload, nothing else.
   }
};

export default function HaveUsdc({
   address,
   copyButton,
   missing,
   philippineApps,
   onOpen
}: {
   address: string;
   /** The page's own tap-to-copy address. */
   copyButton: ReactNode;
   /** What is still needed for the payment, e.g. "55.00". Null = not known. */
   missing: string | null;
   /** PDAX and GCrypto call it USDCBASE; the Indonesian apps do not. */
   philippineApps: boolean;
   onOpen: () => void;
}) {
   const [open, setOpen] = useState(wasOpen);
   const toggle = () => {
      const next = !open;
      setOpen(next);
      rememberOpen(next);
      if (next) onOpen();
   };
   return (
      <section
         className="rounded-[20px] border border-[#f0e6c8] bg-white dark:border-[#2e2638] dark:bg-[#1a1524]"
         data-testid="have-usdc"
      >
         <h2>
            <button
               aria-controls="have-usdc-address"
               aria-expanded={open}
               className="flex min-h-[64px] w-full items-center gap-3 rounded-[20px] px-4 py-3 text-left"
               onClick={toggle}
               type="button"
            >
               <img alt="" aria-hidden="true" className="size-9 shrink-0" height={36} src="/icons/usdc-logo-108.webp" width={36} />
               <span className="min-w-0 flex-1 text-[18px] font-extrabold leading-[22px] text-[#2a1d0e] dark:text-[#f5efe3]">
                  I already have USDC
               </span>
               <ChevronDown
                  aria-hidden="true"
                  className={`size-6 shrink-0 text-[#6b4a00] transition-transform duration-200 motion-reduce:transition-none dark:text-[#ffd36b] ${open ? 'rotate-180' : ''}`}
                  strokeWidth={2.6}
               />
            </button>
         </h2>
         {open ? (
            <div className="flex flex-col gap-3 px-4 pb-4" id="have-usdc-address">
               <p className="text-[17px] leading-[23px] text-[#2a1d0e] dark:text-[#f5efe3]">
                  {missing ? (
                     <>
                        <span>Send at least</span>{' '}
                        <b className="whitespace-nowrap font-extrabold tabular-nums" data-i18n-skip="" data-testid="have-usdc-missing">
                           {missing} USDC
                        </b>{' '}
                        <span>to your Moodeng address.</span>
                     </>
                  ) : (
                     <span>Send it to your Moodeng address.</span>
                  )}
               </p>
               {copyButton}
               {/* In full as well: some in-app browsers refuse to copy, and this is what they compare with in the other app. */}
               <p
                  className="select-all break-all font-mono text-[15px] leading-[21px] text-[#6b5c40] dark:text-[#d8ccb4]"
                  data-i18n-skip=""
                  data-testid="have-usdc-full"
               >
                  {address}
               </p>
               <div className="rounded-[16px] border-[1.5px] border-[#c9d8ff] bg-[#eef3ff] px-3.5 py-3 dark:border-[#24365e] dark:bg-[#0f1a33]">
                  <b className="block text-[18px] font-extrabold text-[#0b2a7a] dark:text-[#c9d8ff]">Send on Base only</b>
                  {philippineApps ? (
                     <p className="mt-0.5 text-[16px] leading-[22px] text-[#2b3f73] dark:text-[#a9bce6]">In PDAX and GCrypto it is called USDCBASE.</p>
                  ) : null}
                  <p className="mt-1 text-[16px] font-bold leading-[22px] text-[#9b1c1c] dark:text-[#fca5a5]">{LOST_LINE}</p>
               </div>
               <p className="text-[16px] leading-[22px] text-[#6b5c40] dark:text-[#d8ccb4]">Then come back here to pay.</p>
            </div>
         ) : null}
      </section>
   );
}
