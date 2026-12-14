import { type HouseholdBudget, householdMoney, householdText, NEEDS_PER_PERSON_PHP } from '@/app/admin/scorecard/householdBudget';

// The scorecard's household line: who lives on their money, what basics cost, what the pay leaves after that, and
// the one flag (nobody else on the money, yet all of it goes out). Drawn from householdBudget.ts; display only.

export function HouseholdBlock({ household: h }: { household: HouseholdBudget }) {
   const who = householdText(h);
   const left = h.leftAfterNeeds;
   return (
      <div className="mt-3 border-t border-[#2a1453] pt-3" data-testid="scorecard-household">
         <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Household</p>
         <ul className="mt-1.5 space-y-1 text-xs">
            <li data-testid="household-who">
               <span className="font-black">Lives on this money</span>{' '}
               <span className="text-[#cfc6dd]">
                  {who ??
                     (h.kids != null
                        ? `${h.kids >= 5 ? '5 or more' : h.kids} kid${h.kids === 1 ? '' : 's'} · other people not asked yet`
                        : 'Family size not asked yet')}
               </span>
            </li>
            {h.needsPhp != null ? (
               <li data-testid="household-needs">
                  <span className="font-black">Basics</span>{' '}
                  <span className="text-[#cfc6dd]">
                     about {householdMoney(h.needsPhp)} a month
                     <span className="text-[#8c7fa3]"> · {householdMoney(NEEDS_PER_PERSON_PHP)} a person, our estimate</span>
                  </span>
               </li>
            ) : null}
            {left != null && h.payMonth != null ? (
               <li data-testid="household-left">
                  <span className="font-black">Left after basics</span>{' '}
                  <span className={left <= 0 ? 'font-black text-amber-500' : 'text-[#cfc6dd]'}>
                     {left <= 0 ? `Nothing (short by ${householdMoney(-left)})` : householdMoney(left)}
                  </span>
                  <span className="text-[#8c7fa3]">
                     {' '}
                     · from {householdMoney(h.payMonth)} pay after deductions a month, before rent and bills
                  </span>
               </li>
            ) : null}
         </ul>
         {h.flag ? (
            <p className="mt-2 rounded-lg bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-500" data-testid="household-flag">
               Review: {h.flag.text}
               {h.flag.known ? <span className="font-normal"> Already seen: {h.flag.known}.</span> : null}
            </p>
         ) : null}
      </div>
   );
}
