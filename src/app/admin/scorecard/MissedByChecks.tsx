import { useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "We missed something" on the person page (George, 2026-12-24): what a person found on the papers and no check did. It goes
// in the Monday AI brain post, where the AI proposes what to check from now on (_shared/checkMisses.ts). Changes nothing for
// this borrower.
export function MissedByChecks({ userId }: { userId: string }) {
   const [open, setOpen] = useState(false);
   const [note, setNote] = useState('');
   const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
   const ready = note.trim().length >= 5 && state !== 'saving';
   const save = async () => {
      if (!ready) return;
      setState('saving');
      try {
         const { error } = await getSupabaseBrowserClient().rpc(
            'record_check_miss' as never,
            { p_user: userId, p_note: note.trim() } as never
         );
         if (error) throw error;
         setNote('');
         setOpen(false);
         setState('saved');
      } catch {
         setState('failed');
      }
   };
   if (!open) {
      return (
         <p className="mb-5 text-[13px] text-[#cfc6dd]" data-testid="missed-by-checks">
            {state === 'saved' ? 'Saved. It goes in Monday’s AI brain post. ' : null}
            <button
               className="font-semibold text-[#c9a8ff] underline underline-offset-2"
               onClick={() => {
                  setOpen(true);
                  setState('idle');
               }}
               type="button"
            >
               {state === 'saved' ? 'Add another' : 'Did the AI miss something?'}
            </button>
         </p>
      );
   }
   return (
      <div className="mb-5" data-testid="missed-by-checks">
         <label className="block text-[13px] font-semibold text-white" htmlFor="missed-note">
            What did the AI miss on their papers?
         </label>
         <textarea
            className="mt-1.5 w-full rounded-xl border border-[#2a1453] bg-[#140630] p-3 text-sm text-white"
            id="missed-note"
            maxLength={400}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example: the payslip takes a loan, and they said they have none. Leave names out."
            rows={2}
            value={note}
         />
         {state === 'failed' ? <p className="mt-1 text-[13px] text-[#ffb4b4]">Could not save. Try again.</p> : null}
         <div className="mt-2 flex gap-2">
            <button
               className="min-h-11 rounded-full bg-[#8336f0] px-4 text-sm font-bold text-white disabled:opacity-50"
               disabled={!ready}
               onClick={() => void save()}
               type="button"
            >
               {state === 'saving' ? 'Saving…' : 'Save'}
            </button>
            <button className="min-h-11 rounded-full px-4 text-sm font-bold text-[#cfc6dd]" onClick={() => setOpen(false)} type="button">
               Cancel
            </button>
         </div>
      </div>
   );
}
