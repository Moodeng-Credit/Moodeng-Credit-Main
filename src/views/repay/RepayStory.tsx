import { type ReactNode, useState } from 'react';

import { Check, ChevronRight, Copy } from 'lucide-react';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { WHATSAPP_BUSINESS_NUMBER } from '@/config/contactVerification';
import { copyTextFromTap } from '@/lib/inAppHandoff';

// The Repay "story" look (owner 2026-12-05): a painted scene of the tiny hippo on top, the words in a cream
// caption under it (nothing on the picture), and a small 1-2-3-4 trail in the caption row.
// World: "tiny borrower" (a giant lamplit kitchen table, olive and honey), kept apart from registration's
// green summer. Art in public/repay-story/.

export type StoryStep = 'amount' | 'source' | 'send' | 'pay';
const STEPS: StoryStep[] = ['amount', 'source', 'send', 'pay'];
const LABELS: Record<StoryStep, string> = { amount: 'How much', source: 'Pick an app', send: 'Get USDC', pay: 'Pay' };

function Trail({ step, onPick }: { step: StoryStep; onPick: (step: StoryStep) => void }) {
   const index = STEPS.indexOf(step);
   return (
      <ol className="flex shrink-0 items-center" aria-label={`Step ${index + 1} of ${STEPS.length}: ${LABELS[step]}`}>
         {STEPS.map((key, i) => {
            const done = i < index;
            const isCurrent = i === index;
            return (
               <li key={key} className="flex items-center">
                  {/* Only a step that is done is a button (back to it). The others were filled circles too, and got tapped. */}
                  {done ? (
                     <button
                        type="button"
                        aria-label={LABELS[key]}
                        onClick={() => onPick(key)}
                        className="relative grid size-8 place-items-center rounded-full bg-[#2f8a4a] text-white before:absolute before:-inset-x-1 before:-inset-y-1.5 active:scale-95"
                     >
                        <Check aria-hidden="true" className="size-3.5" strokeWidth={3.5} />
                     </button>
                  ) : (
                     <span
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={LABELS[key]}
                        role="img"
                        className={`grid size-8 place-items-center text-[13px] font-extrabold ${
                           isCurrent
                              ? 'rounded-full bg-[#ffcf4a] text-[#3b2500] ring-[3px] ring-[#fff1c4] dark:ring-[#4a3a10]'
                              : 'text-[#5f5038] dark:text-[#bfb29a]'
                        }`}
                     >
                        {i + 1}
                     </span>
                  )}
                  {i < STEPS.length - 1 ? (
                     <span aria-hidden="true" className="mx-0.5 h-0.5 w-1.5 rounded-full bg-[#e3d5b4] dark:bg-[#3a3245]" />
                  ) : null}
               </li>
            );
         })}
      </ol>
   );
}

/**
 * Picture + caption + trail. `scene` is the full painting; `band` a pre-cropped strip for the steps that need the
 * room for app screenshots; with neither, `hippo` (a small cut-out) sits beside the title.
 */
export function RepayStoryHead({
   scene,
   band,
   hippo,
   title,
   subtitle,
   step,
   onPick
}: {
   scene?: string;
   band?: string;
   hippo?: string;
   title: ReactNode;
   subtitle?: ReactNode;
   step: StoryStep;
   onPick: (step: StoryStep) => void;
}) {
   return (
      <section className="overflow-hidden rounded-[26px] bg-[#fffdf8] shadow-[0_1px_2px_rgba(60,40,10,0.08),0_8px_22px_rgba(80,50,10,0.10)] dark:bg-[#1a1524] dark:shadow-none dark:ring-1 dark:ring-[#2e2638]">
         {scene ? (
            <img
               src={scene}
               fetchPriority="high"
               alt=""
               aria-hidden="true"
               draggable={false}
               className="block h-[min(164px,22vh)] w-full select-none object-cover [@media(max-height:700px)]:h-[92px]"
            />
         ) : band ? (
            <img
               src={band}
               alt=""
               aria-hidden="true"
               draggable={false}
               className="block aspect-[688/240] w-full select-none object-cover"
            />
         ) : null}
         <div className="flex items-center gap-3 px-4 py-3.5">
            {!scene && !band && hippo ? (
               <img
                  src={hippo}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="h-[56px] w-[48px] shrink-0 select-none object-contain"
               />
            ) : null}
            <div className="min-w-0 flex-1">
               <h2 className="text-[21px] font-extrabold leading-[25px] tracking-[-0.015em] text-[#2a1d0e] dark:text-[#f5efe3]">{title}</h2>
               {subtitle ? (
                  <p className="mt-1 text-[14px] font-semibold leading-[19px] text-[#6f5f40] dark:text-[#bfb29a]">{subtitle}</p>
               ) : null}
            </div>
            <Trail step={step} onPick={onPick} />
         </div>
      </section>
   );
}

function WhatsAppGlyph() {
   return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className="block h-full w-full">
         <path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" />
         <path
            fill="#fff"
            d="M8.6 6.9c.2-.4.4-.4.7-.4h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.2.3 0 .6.3.5.9 1.4 1.8 2.1 1.1.9 1.9 1.2 2.2 1.3.3.1.4.1.6-.1l.8-1c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.2.5.3 0 .2 0 .8-.3 1.4-.3.6-1.4 1.2-2 1.2-.5 0-1.1.2-3.4-.8-2.9-1.2-4.6-4.1-4.8-4.3-.1-.2-1.1-1.5-1.1-2.9 0-1.4.7-2.1 1-2.3Z"
         />
      </svg>
   );
}

const iconButton =
   'grid size-11 place-items-center rounded-full bg-white shadow-[0_0_0_1px_#ece0c4] transition active:scale-95 dark:bg-[#1a1524] dark:shadow-[0_0_0_1px_#2e2638]';

/**
 * "Stuck? Ask us" + Messenger (first: the owner's pick) + WhatsApp. Quiet on purpose: the gold button stays the only
 * loud thing on screen (owner 2026-12-05: "a lot of colors… might cause confusion", "too much text").
 */
/** On the paste card: the address again, one tap to copy (something else may be on the clipboard by now). */
export function CopyAgain({ address, copied, onCopy }: { address: string; copied: boolean; onCopy: () => void }) {
   return (
      <button
         type="button"
         onClick={onCopy}
         className="flex min-h-[48px] w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[14px] border-2 border-dashed border-[#e0c97a] bg-[#fffaf0] px-3.5 py-2 text-left dark:border-[#4a3d1c] dark:bg-[#100d17]"
         data-testid="copy-again"
      >
         <span className="text-[15px] font-bold text-[#4a3c26] dark:text-[#d8ccb4]">
            <span>Your address</span>{' '}
            <span className="font-mono" data-i18n-skip="">
               {address.slice(0, 6)}…{address.slice(-4)}
            </span>
         </span>
         <span className="inline-flex items-center gap-1 text-[15px] font-extrabold text-[#6b4a00] dark:text-[#ffd36b]">
            {copied ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : <Copy aria-hidden="true" className="size-4" />}
            {copied ? 'Copied' : 'Copy'}
         </span>
      </button>
   );
}

/** Money that is there but not enough yet: never the green "done" row. `rest` = what is still to add. */
export function WalletSoFar({ usd, rest = null }: { usd: number; rest?: number | null }) {
   return (
      <p
         className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-1 text-[15px] font-semibold leading-[20px] text-[#6b5c40] dark:text-[#d8ccb4]"
         data-testid="wallet-so-far"
      >
         <span>
            <span>In your wallet:</span> <b className="tabular-nums">${usd.toFixed(2)}</b>
         </span>
         {rest !== null && rest > 0 ? (
            <span>
               <span>Still to add:</span> <b className="tabular-nums">${rest.toFixed(2)}</b>
            </span>
         ) : null}
      </p>
   );
}

export function RepayHelpRow({
   label = 'Stuck? Ask us',
   source,
   about = 'I need help repaying my loan.'
}: {
   label?: string;
   source: string;
   /** What the WhatsApp message starts with. */
   about?: string;
}) {
   const messenger = messengerSupportLinkProps(source);
   const whatsappHref = `https://wa.me/${WHATSAPP_BUSINESS_NUMBER}?text=${encodeURIComponent(`Hi Moodeng, ${about}`)}`;
   return (
      <div className="flex items-center justify-center gap-2 pt-1" data-testid="repay-help-row">
         <span className="text-[15px] font-bold text-[#4a3c26] dark:text-[#d8ccb4]">{label}</span>
         <a {...messenger} rel="noopener noreferrer" aria-label="Ask us on Messenger" className={iconButton}>
            <span className="size-6">
               <MessengerGlyph />
            </span>
         </a>
         <a href={whatsappHref} target="_blank" rel="noopener noreferrer" aria-label="Ask us on WhatsApp" className={iconButton}>
            <span className="size-6">
               <WhatsAppGlyph />
            </span>
         </a>
      </div>
   );
}

/**
 * The whole GCrypto or PDAX guide on one page (public/gcrypto-guide.html, public/pdax-guide.html), with this loan's
 * amount filled in. Same tab on purpose: Messenger's browser has no tabs, and the guide's "Get my address" comes back here to the saved step.
 */
export type PictureGuideApp = 'gcrypto' | 'pdax';

export const hasPictureGuide = (app: string): app is PictureGuideApp => app === 'gcrypto' || app === 'pdax';

export const pictureGuideHref = (app: PictureGuideApp, missingUsd: number | null) =>
   missingUsd !== null && missingUsd > 0 ? `/${app}/${missingUsd.toFixed(2)}` : `/${app}`;

export function PictureGuideLink({
   app,
   missingUsd,
   onOpen,
   className = ''
}: {
   app: PictureGuideApp;
   missingUsd: number | null;
   onOpen: () => void;
   className?: string;
}) {
   return (
      <a
         href={pictureGuideHref(app, missingUsd)}
         onClick={onOpen}
         data-testid={`${app}-guide-link`}
         className={`flex min-h-12 items-center gap-3 rounded-2xl bg-[#f3ebff] px-3.5 py-2.5 text-[16px] font-bold leading-5 text-[#6010D2] transition active:scale-[0.99] dark:bg-[#2a1d44] dark:text-[#d9c4ff] ${className}`}
      >
         <img src="/icons/guide.png" alt="" aria-hidden="true" className="size-6 shrink-0 dark:brightness-[2.2]" />
         <span className="flex-1">See every step with pictures</span>
         <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </a>
   );
}

/**
 * GCrypto "How much USDC to buy": the one number, big, in the same flat purple as the money box, with the lines
 * that add up to it. Nothing to copy here (that's the next card).
 */
export function BuyAmountBox({
   amount,
   unit,
   sub,
   lines
}: {
   amount: string;
   unit: string;
   sub?: string;
   lines: { label: string; value: string }[];
}) {
   return (
      <div className="flex flex-col gap-2.5">
         <section
            className="rounded-[22px] bg-[#6010D2] px-5 py-[18px] text-white shadow-[0_2px_3px_rgba(60,10,140,0.18),0_10px_22px_rgba(96,16,210,0.22)]"
            data-testid="repay-buy-amount"
         >
            <div className="flex items-baseline gap-2">
               <span className="text-[44px] font-extrabold leading-none tracking-[-0.025em] tabular-nums">{amount}</span>
               <span className="text-[18px] font-bold text-[#efe6ff]">{unit}</span>
            </div>
            {sub ? <div className="mt-1 text-[15px] font-semibold text-[#efe6ff] tabular-nums">{sub}</div> : null}
            {lines.length ? (
               <dl className="mt-3.5 grid gap-2 border-t border-white/20 pt-3">
                  {lines.map((line) => (
                     <div key={line.label} className="flex items-baseline justify-between gap-3 text-[15px]">
                        <dt className="font-semibold text-[#efe6ff]">{line.label}</dt>
                        <dd className="font-extrabold tabular-nums">{line.value}</dd>
                     </div>
                  ))}
               </dl>
            ) : null}
         </section>
      </div>
   );
}

/**
 * The amount to type into the app, with one Copy button that says what it copies (owner 2026-12-05: one copy per
 * card). Copies the bare number (no ₱, $ or commas) so it pastes straight into the app's field.
 */
export function CopyAmountField({
   label,
   amount,
   unit,
   copyText,
   note
}: {
   label: string;
   amount: string;
   unit: string;
   copyText: string;
   note?: ReactNode;
}) {
   const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
   const copy = () => {
      void copyTextFromTap(copyText).then((r) => {
         setState(r.ok ? 'copied' : 'failed');
         window.setTimeout(() => setState('idle'), r.ok ? 1800 : 4000);
      });
   };
   return (
      <div className="flex flex-col gap-1.5" data-testid="repay-copy-amount">
         <span className="text-[15px] font-bold text-[#2a1d0e] dark:text-[#f5efe3]">{label}</span>
         <div className="flex flex-wrap items-center gap-2 rounded-[14px] border-2 border-[#2a1d0e] bg-white py-1.5 pl-4 pr-1.5 dark:border-[#d8ccb4] dark:bg-[#100d17]">
            {/* Number over its unit, so the whole number always fits beside the button (never "105…."). */}
            <span className="flex shrink-0 flex-col">
               <span
                  className={`whitespace-nowrap font-extrabold leading-none tracking-[-0.02em] text-[#2a1d0e] tabular-nums dark:text-[#f5efe3] ${
                     amount.length > 7 ? 'text-[22px]' : 'text-[26px]'
                  }`}
               >
                  {amount}
               </span>
               <span className="mt-0.5 text-[13px] font-bold leading-none text-[#6f5f40] dark:text-[#bfb29a]">{unit}</span>
            </span>
            <button
               type="button"
               onClick={copy}
               className={`ml-auto inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-[10px] px-3.5 text-[14px] font-extrabold text-white transition active:scale-[0.97] ${
                  state === 'copied' ? 'bg-[#2f8a4a]' : 'bg-[#6010D2]'
               }`}
            >
               {state === 'copied' ? (
                  <Check className="size-4" strokeWidth={3} aria-hidden="true" />
               ) : (
                  <Copy className="size-4" aria-hidden="true" />
               )}
               {state === 'copied' ? 'Copied' : 'Copy amount'}
            </button>
         </div>
         {state === 'failed' ? (
            <p className="text-[14px] font-bold text-[#b91c1c] dark:text-[#fca5a5]" role="status">
               Copy didn't work here. Type it in.
            </p>
         ) : note ? (
            <p className="text-[14px] font-semibold text-[#6f5f40] dark:text-[#bfb29a]">{note}</p>
         ) : null}
      </div>
   );
}

/**
 * GCrypto's Buy screen has two boxes: pesos on top, USDC under it. Our number is USDC, so it goes in the bottom one
 * (Dec 2026: a borrower bought about 16.3 USDC instead of 17, came up short and had to buy again). Drawn, not a
 * screenshot; the box names are GCrypto's own words, so they are never translated.
 */
export function GcryptoBuyBoxes({ amount }: { amount: string }) {
   return (
      <div className="flex flex-col gap-1.5" data-testid="repay-gcrypto-boxes">
         <span className="text-[15px] font-bold text-[#2a1d0e] dark:text-[#f5efe3]">In GCrypto, paste it in the bottom box</span>
         <div
            className="flex flex-col gap-2 rounded-[14px] bg-[#f4f7fc] p-3 dark:bg-[#100d17]"
            data-i18n-skip=""
            role="img"
            aria-label={`GCrypto: Crypto Quantity, ${amount} USDC`}
         >
            <div className="opacity-45">
               <span className="text-[13px] font-bold text-[#0b2a5b] dark:text-[#c9d8ff]">Peso Amount</span>
               <div className="mt-0.5 rounded-[8px] border border-[#d5dbe6] bg-white px-3 py-1.5 text-[15px] font-semibold text-[#6b7280] dark:border-[#2e2638] dark:bg-[#1a1524]">
                  PHP
               </div>
            </div>
            <div>
               <span className="text-[13px] font-bold text-[#0b2a5b] dark:text-[#c9d8ff]">Crypto Quantity</span>
               <div className="mt-0.5 flex items-center gap-3 rounded-[8px] border-[2.5px] border-[#6010D2] bg-white px-3 py-1.5 text-[15px] font-semibold text-[#0b2a5b] dark:bg-[#1a1524] dark:text-[#f5efe3]">
                  USDC <b className="text-[17px] font-extrabold tabular-nums">{amount}</b>
               </div>
            </div>
         </div>
      </div>
   );
}

/**
 * "Send on Base only", with the real screen from their app (owner 2026-12-05: "there's no logo on these
 * exchanges"), always open. Apps without a screenshot get the words only.
 */
export function BaseOnlyBox({ appLabel, img, alt, lost }: { appLabel: string; img?: string; alt?: string; lost: string }) {
   return (
      <div
         className="rounded-[16px] border-[1.5px] border-[#c9d8ff] bg-[#eef3ff] px-3 pb-2.5 pt-3 dark:border-[#24365e] dark:bg-[#0f1a33]"
         data-testid="repay-base-only"
      >
         <b className="block text-[18px] font-extrabold text-[#0b2a7a] dark:text-[#c9d8ff]">Send on Base only</b>
         {img ? (
            <>
               <span className="mt-0.5 block text-[14px] text-[#2b3f73] dark:text-[#a9bce6]">In {appLabel} it looks like this:</span>
               <img
                  src={img}
                  alt={alt ?? ''}
                  draggable={false}
                  className="mt-2 block w-full rounded-[10px] bg-white shadow-[0_0_0_1px_#c9d8ff] dark:shadow-[0_0_0_1px_#24365e]"
               />
            </>
         ) : (
            <span className="mt-0.5 block text-[14px] text-[#2b3f73] dark:text-[#a9bce6]">Pick the Base network in {appLabel}.</span>
         )}
         <p className="mt-2 text-[14px] font-bold text-[#9b1c1c] dark:text-[#fca5a5]">{lost}</p>
      </div>
   );
}
