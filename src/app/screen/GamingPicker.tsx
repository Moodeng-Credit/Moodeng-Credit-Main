// "Do you play games, bet, or work as an agent for a betting site?" as taps (George, 2026-12-26). Only somebody who taps
// "agent" or "bet" gets the few questions after it. Builds one plain answer (src/lib/gamingPick.ts), as the health map does.
import type { ReactNode } from 'react';

import { AGENT_JOBS, BET_MONTH, GAMING_CHOICES, type GamingPick, OWN_BETS, PLAYER_MONEY, toggleGaming } from '@/lib/gamingPick';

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

export default function GamingPicker({ value, onChange }: { value: GamingPick; onChange: (next: GamingPick) => void }) {
   const set = (part: Partial<GamingPick>) => onChange({ ...value, ...part });
   const one = (options: readonly string[], picked: string | null, onPick: (v: string) => void) => (
      <div className="flex flex-wrap gap-2" role="radiogroup">
         {options.map((o) => (
            <button aria-checked={picked === o} className={pill(picked === o)} key={o} onClick={() => onPick(o)} role="radio" type="button">
               {o}
            </button>
         ))}
      </div>
   );
   return (
      <div className="flex flex-col gap-5">
         <div className="flex flex-col gap-2">
            {GAMING_CHOICES.map((c) => {
               const on = value.picks.includes(c.id);
               return (
                  <button
                     aria-checked={on}
                     className={choiceClass(on)}
                     key={c.id}
                     onClick={() => onChange(toggleGaming(value, c.id))}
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
                     <span className="flex min-w-0 flex-col">
                        <span className="text-[16px] font-semibold">{c.label}</span>
                        {c.hint ? <span className="text-[14px] opacity-80">{c.hint}</span> : null}
                     </span>
                  </button>
               );
            })}
         </div>

         {value.picks.includes('bets') ? (
            <Block title="About how much do you bet in a month?">{one(BET_MONTH, value.betMonth, (betMonth) => set({ betMonth }))}</Block>
         ) : null}

         {value.picks.includes('agent') ? (
            <>
               <Block title="What do you do as an agent? Tap all that fit">
                  <div className="flex flex-wrap gap-2">
                     {AGENT_JOBS.map(([label]) => {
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
               <Block title="Which site or app is it?">
                  <input
                     aria-label="Which site or app is it?"
                     autoComplete="off"
                     className={inputClass}
                     maxLength={60}
                     onChange={(e) => set({ site: e.target.value })}
                     placeholder="Name of the site"
                     value={value.site}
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
               <Block title="Where does the players’ money go?">
                  {one(
                     PLAYER_MONEY.map(([l]) => l),
                     value.playerMoney,
                     (playerMoney) => set({ playerMoney })
                  )}
               </Block>
               <Block title="Do you also bet there yourself?">
                  {one(
                     OWN_BETS.map(([l]) => l),
                     value.ownBets,
                     (ownBets) => set({ ownBets })
                  )}
               </Block>
            </>
         ) : null}

         {value.picks.includes('other') ? (
            <Block title="What is it, and about how much a month?">
               <input
                  aria-label="What is it, and about how much a month?"
                  autoComplete="off"
                  className={inputClass}
                  maxLength={200}
                  onChange={(e) => set({ other: e.target.value })}
                  placeholder="Like selling clothes, ₱2,000"
                  value={value.other}
               />
            </Block>
         ) : null}
      </div>
   );
}
