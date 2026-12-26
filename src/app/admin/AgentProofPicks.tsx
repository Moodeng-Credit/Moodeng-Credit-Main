'use client';

import { useState } from 'react';

import { X } from 'lucide-react';

import { INPUT, QUIET_BUTTON } from '@/app/admin/call/callParts';

import { paymentWords, type Picked, type PickedPayment } from '../../../supabase/functions/_shared/agentProof';

// "Proof they are an agent" in the "Ask for proof" box: the casino payments we picked from their history, only the ones that
// came out the same in two looks at the picture. The team can leave one out, or add one they saw themselves. The rules are in
// supabase/functions/_shared/agentProof.ts and agentSecondLook.ts.

type Way = keyof Picked;
/** The database keeps 5 under each ask. */
const MOST = 5;
const EMPTY = { php: '', who: '', day: '', at: '' };

export default function AgentProofPicks({
   picked,
   sites,
   unsure = false,
   onChange
}: {
   picked: Picked;
   /** Our list of betting names, to choose from when typing. */
   sites: string[];
   /** There are casino payments in their history, but none that we could read for sure. */
   unsure?: boolean;
   onChange: (picked: Picked) => void;
}) {
   const [adding, setAdding] = useState<Way | null>(null);
   const [draft, setDraft] = useState(EMPTY);
   const php = Number(draft.php.replace(/[₱,\s]/g, ''));
   const ready = php > 0 && draft.who.trim() !== '' && draft.day !== '';
   const add = () => {
      if (!adding || !ready) return;
      const one: PickedPayment = { php, who: draft.who.trim(), day: draft.day, at: draft.at || null };
      const list = [...picked[adding], one].sort((a, b) => `${a.day} ${a.at ?? ''}`.localeCompare(`${b.day} ${b.at ?? ''}`));
      onChange({ ...picked, [adding]: list });
      setAdding(null);
      setDraft(EMPTY);
   };
   const part = (way: Way, title: string, none: string) => (
      <div>
         <p className="text-[13px] font-semibold text-[#1c1530]">{title}</p>
         {picked[way].length ? (
            <ul className="mt-1 space-y-1">
               {picked[way].map((p, i) => (
                  <li
                     className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1 text-sm"
                     key={`${i}-${p.day}-${p.at}-${p.php}`}
                  >
                     <span className="min-w-0">{paymentWords(p, way)}</span>
                     <button
                        aria-label={`Leave out ${paymentWords(p, way)}`}
                        className="grid size-8 shrink-0 place-items-center rounded-lg text-[#6b6280] hover:bg-[#f6f3fc]"
                        onClick={() => onChange({ ...picked, [way]: picked[way].filter((_, n) => n !== i) })}
                        type="button"
                     >
                        <X aria-hidden="true" className="size-4" />
                     </button>
                  </li>
               ))}
            </ul>
         ) : (
            <p className="mt-0.5 text-[13px] text-[#6b6280]">{none}</p>
         )}
      </div>
   );
   return (
      <div className="mt-1.5 space-y-2.5 rounded-md border border-[#d9d2ff] bg-[#f7f5ff] p-3" data-testid="agent-picks">
         {unsure ? (
            <p className="rounded-md bg-[#fff4d6] px-2.5 py-1.5 text-[13px] text-[#5b4300]">
               There are casino payments in their history, but the print is too hard to read for us to be sure of one. Open the history and
               add the payments you can see.
            </p>
         ) : null}
         {part(
            'paid',
            'They show which player sent the money for:',
            unsure ? 'None that we are sure about.' : 'No payment to a betting site found in the histories we have.'
         )}
         {part(
            'back',
            'They show they passed this on to a player:',
            unsure ? 'None that we are sure about.' : 'No money back from a betting site found.'
         )}
         {adding ? (
            <div className="space-y-1.5">
               <p className="text-[13px] font-semibold">
                  {adding === 'paid' ? 'A payment to the site, from their history' : 'Money from the site, from their history'}
               </p>
               <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <input
                     aria-label="Amount in pesos"
                     className={INPUT}
                     inputMode="decimal"
                     onChange={(e) => setDraft({ ...draft, php: e.target.value })}
                     placeholder="₱500"
                     value={draft.php}
                  />
                  <input
                     aria-label="Betting site"
                     className={INPUT}
                     list="agent-proof-sites"
                     maxLength={40}
                     onChange={(e) => setDraft({ ...draft, who: e.target.value })}
                     placeholder="Site"
                     value={draft.who}
                  />
                  <input
                     aria-label="Date"
                     className={INPUT}
                     onChange={(e) => setDraft({ ...draft, day: e.target.value })}
                     type="date"
                     value={draft.day}
                  />
                  <input
                     aria-label="Time, if the history shows it"
                     className={INPUT}
                     onChange={(e) => setDraft({ ...draft, at: e.target.value })}
                     type="time"
                     value={draft.at}
                  />
               </div>
               <datalist id="agent-proof-sites">
                  {sites.map((s) => (
                     <option key={s} value={s} />
                  ))}
               </datalist>
               <div className="flex gap-2">
                  <button className={QUIET_BUTTON} disabled={!ready} onClick={add} type="button">
                     Add it
                  </button>
                  <button className={QUIET_BUTTON} onClick={() => setAdding(null)} type="button">
                     Cancel
                  </button>
               </div>
            </div>
         ) : (
            <div className="flex flex-wrap gap-2">
               {picked.paid.length < MOST ? (
                  <button className={QUIET_BUTTON} onClick={() => setAdding('paid')} type="button">
                     Add a payment
                  </button>
               ) : null}
               {picked.back.length < MOST ? (
                  <button className={QUIET_BUTTON} onClick={() => setAdding('back')} type="button">
                     Add money back
                  </button>
               ) : null}
            </div>
         )}
         <p className="text-[13px] text-[#6b6280]">
            {picked.paid.length || picked.back.length
               ? 'Plus their agent page and their account on the site. Our AI compares the receipts with their history. You decide.'
               : 'Add at least one payment, or ask for their GCash history first.'}
         </p>
      </div>
   );
}
