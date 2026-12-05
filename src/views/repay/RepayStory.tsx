import type { ReactNode } from 'react';

import { Check } from 'lucide-react';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { WHATSAPP_BUSINESS_NUMBER } from '@/config/contactVerification';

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
                  <button
                     type="button"
                     aria-current={isCurrent ? 'step' : undefined}
                     aria-label={LABELS[key]}
                     disabled={!done}
                     onClick={() => onPick(key)}
                     className={`grid size-8 place-items-center rounded-full text-[13px] font-extrabold ${
                        done
                           ? 'bg-[#2f8a4a] text-white'
                           : isCurrent
                             ? 'bg-[#ffcf4a] text-[#3b2500] ring-[3px] ring-[#fff1c4] dark:ring-[#4a3a10]'
                             : 'bg-[#efe4cc] text-[#5f5038] dark:bg-[#2a2335] dark:text-[#bfb29a]'
                     }`}
                  >
                     {done ? <Check aria-hidden="true" className="size-3.5" strokeWidth={3.5} /> : i + 1}
                  </button>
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
               alt=""
               aria-hidden="true"
               draggable={false}
               className="block h-[min(164px,22vh)] w-full select-none object-cover"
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
export function RepayHelpRow({ label = 'Stuck? Ask us', source }: { label?: string; source: string }) {
   const messenger = messengerSupportLinkProps(source);
   const whatsappHref = `https://wa.me/${WHATSAPP_BUSINESS_NUMBER}?text=${encodeURIComponent('Hi Moodeng, I need help repaying my loan.')}`;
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
