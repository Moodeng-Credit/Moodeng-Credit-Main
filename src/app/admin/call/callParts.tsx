import type { ReactNode } from 'react';

import { Check } from 'lucide-react';

import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';

// The shapes the call page is built from: a part of the call, a question, a row of choices, a thing to tick. The page is
// used while talking, so labels are large, hints are readable, and purple means one thing only: chosen, or press here.

export const INPUT =
   'w-full rounded-lg border border-[#d9d0f0] bg-white px-3 py-2 text-[15px] text-[#1c1530] placeholder:text-[#70617f] focus:border-[#6d3cff] focus:outline-none focus:ring-2 focus:ring-[#6d3cff]/20';
export const QUIET_BUTTON =
   'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[#d9d0f0] bg-white px-3 text-[13px] font-semibold text-[#1c1530] hover:bg-[#f6f3fc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6d3cff] disabled:opacity-50';
export const MAIN_BUTTON =
   'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#6d3cff] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#5a2be0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d3cff] disabled:opacity-50';
export const TEXT_LINK =
   'rounded font-semibold text-[#5a2be0] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6d3cff]';

/** One part of the call, or one card about them. */
export function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
   return (
      <section className="rounded-2xl border border-[#e7e1f4] bg-white p-5">
         <h2 className="text-lg font-bold leading-tight text-[#1c1530]">{title}</h2>
         {hint ? <p className="mt-0.5 text-[13px] text-[#6b6280]">{hint}</p> : null}
         <div className="mt-4 space-y-5">{children}</div>
      </section>
   );
}

/** A card that opens on a tap, so the left side stays short. */
export function Fold({
   title,
   art,
   startOpen,
   children
}: {
   title: string;
   /** A picture before the title. */
   art?: BentoIconName;
   startOpen?: boolean;
   children: ReactNode;
}) {
   return (
      <details className="group rounded-2xl border border-[#e7e1f4] bg-white" open={startOpen}>
         <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-5 py-4 text-[15px] font-bold text-[#1c1530] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6d3cff]">
            <span>
               {art ? <BentoIcon inline name={art} size={26} /> : null}
               {title}
            </span>
            <svg
               aria-hidden="true"
               className="size-4 text-[#6b6280] transition-transform group-open:rotate-180 motion-reduce:transition-none"
               fill="none"
               stroke="currentColor"
               strokeLinecap="round"
               strokeLinejoin="round"
               strokeWidth={2}
               viewBox="0 0 24 24"
            >
               <path d="m6 9 6 6 6-6" />
            </svg>
         </summary>
         <div className="px-5 pb-5">{children}</div>
      </details>
   );
}

/** One question to fill in while talking. */
export function Question({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
   return (
      <div aria-label={title} role="group">
         <p className="text-[15px] font-semibold leading-snug text-[#1c1530]">{title}</p>
         {hint ? <p className="text-[13px] leading-snug text-[#6b6280]">{hint}</p> : null}
         <div className="mt-1.5">{children}</div>
      </div>
   );
}

/** A row of choices where one can be picked; what a second tap does is up to the caller. */
export function Segments<T extends string | number>({
   options,
   value,
   onPick
}: {
   options: Array<{ value: T; label: ReactNode; name?: string; testId?: string }>;
   value: T | null | undefined;
   onPick: (value: T) => void;
}) {
   return (
      <div className="flex gap-2">
         {options.map((o) => {
            const on = value === o.value;
            return (
               <button
                  aria-label={o.name}
                  aria-pressed={on}
                  className={`min-h-10 flex-1 rounded-lg border px-2 text-[15px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6d3cff] ${
                     on ? 'border-[#6d3cff] bg-[#6d3cff] text-white' : 'border-[#d9d0f0] bg-white text-[#1c1530] hover:bg-[#f6f3fc]'
                  }`}
                  data-testid={o.testId}
                  key={o.value}
                  onClick={() => onPick(o.value)}
                  type="button"
               >
                  {o.label}
               </button>
            );
         })}
      </div>
   );
}

/** Something to cover on the call, ticked when done. Links and buttons that go with it sit under it, outside the tick. */
export function Tick({ on, onToggle, title, children }: { on: boolean; onToggle: () => void; title: ReactNode; children?: ReactNode }) {
   return (
      <div className="border-t border-[#e7e1f4] py-3 first:border-t-0 first:pt-0 last:pb-0">
         <button
            aria-checked={on}
            className="flex w-full items-start gap-3 rounded text-left text-[15px] font-medium leading-snug text-[#1c1530] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6d3cff]"
            onClick={onToggle}
            role="checkbox"
            type="button"
         >
            <span
               className={`mt-px grid size-5 shrink-0 place-items-center rounded-md border ${on ? 'border-[#6d3cff] bg-[#6d3cff] text-white' : 'border-[#8f82a6] bg-white'}`}
            >
               {on ? <Check aria-hidden="true" className="size-3.5" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0 flex-1">{title}</span>
         </button>
         {children ? <div className="mt-1.5 pl-8">{children}</div> : null}
      </div>
   );
}
