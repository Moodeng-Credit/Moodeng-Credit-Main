// "Does money for other people pass through your GCash or bank?" as taps (George, 2026-12-27). A yes gets the few questions
// after it. Builds one plain answer (src/lib/gamingPick.ts), as GamingPicker and the health map do.
import type { ReactNode } from 'react';

import { PASS_ACCOUNT, PASS_CHOICES, PASS_JOBS, passesMoney, type PassPick, togglePass } from '@/lib/gamingPick';

const choiceClass = (on: boolean) =>
   `flex w-full items-start gap-3 rounded-[14px] border-2 px-4 py-3 text-left ${
      on
         ? 'border-[#7661f9] bg-[#f4f1fb] text-[#3b2f4a] dark:bg-[#2a2140] dark:text-[#f5f0ff]'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;
const pill = (on: boolean) =>
   `min-h-[44px] rounded-full border-2 px-4 py-2 text-[15px] font-semibold ${
      on
         ? 'border-[#7661f9] bg-[#7661f9] text-white'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;
const inputClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
   <div className="flex flex-col gap-2">
      <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">{title}</p>
      {children}
   </div>
);

export default function MoneyPicker({ value, onChange }: { value: PassPick; onChange: (next: PassPick) => void }) {
   const set = (part: Partial<PassPick>) => onChange({ ...value, ...part });
   return (
      <div className="flex flex-col gap-5">
         <div className="flex flex-col gap-2">
            {PASS_CHOICES.map((c) => {
               const on = value.picks.includes(c.id);
               return (
                  <button
                     aria-checked={on}
                     className={choiceClass(on)}
                     key={c.id}
                     onClick={() => onChange(togglePass(value, c.id))}
                     role="checkbox"
                     type="button"
                  >
                     <span
                        aria-hidden
                        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[6px] border-2 text-[13px] font-bold ${
                           on ? 'border-[#7661f9] bg-[#7661f9] text-white' : 'border-[#cfc6e0] dark:border-[#5a4b75]'
                        }`}
                     >
                        {on ? '✓' : ''}
                     </span>
                     <span className="min-w-0 text-[16px] font-semibold">{c.label}</span>
                  </button>
               );
            })}
         </div>

         {passesMoney(value) ? (
            <>
               {value.picks.includes('app') ? (
                  <Block title="What do you do there? Tap all that fit">
                     <div className="flex flex-wrap gap-2">
                        {PASS_JOBS.map(([label]) => {
                           const on = value.jobs.includes(label);
                           return (
                              <button
                                 aria-pressed={on}
                                 className={pill(on)}
                                 key={label}
                                 onClick={() => set({ jobs: on ? value.jobs.filter((j) => j !== label) : [...value.jobs, label] })}
                                 type="button"
                              >
                                 {label}
                              </button>
                           );
                        })}
                     </div>
                  </Block>
               ) : null}
               <Block title="Which app, site or business?">
                  <input
                     aria-label="Which app, site or business?"
                     autoComplete="off"
                     className={inputClass}
                     maxLength={80}
                     onChange={(e) => set({ name: e.target.value })}
                     placeholder="Type its name"
                     value={value.name}
                  />
               </Block>
               <Block title="About how much do you earn from it in a month?">
                  <input
                     aria-label="About how much do you earn from it in a month?"
                     autoComplete="off"
                     className={inputClass}
                     inputMode="numeric"
                     maxLength={12}
                     onChange={(e) => set({ earns: e.target.value })}
                     placeholder="₱3,000"
                     value={value.earns}
                  />
               </Block>
               <Block title="Whose account does the money go through?">
                  <div className="flex flex-wrap gap-2" role="radiogroup">
                     {PASS_ACCOUNT.map(([label]) => (
                        <button
                           aria-checked={value.account === label}
                           className={pill(value.account === label)}
                           key={label}
                           onClick={() => set({ account: label })}
                           role="radio"
                           type="button"
                        >
                           {label}
                        </button>
                     ))}
                  </div>
               </Block>
            </>
         ) : null}
      </div>
   );
}
