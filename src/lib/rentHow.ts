// "How do you pay it?" under the rent (switch rent_how, default off; migration 20261215270000). Asked where a borrower
// says they pay or share rent: "Your money now" on the loan form and the rent question at sign-up. Optional on both: it
// never holds a screen back, and a call that fails changes nothing they see. The answer is one row of its own on the
// server (borrower_evidence bills:rent_via), whichever screen it was on. For the team only (answerChecks.ts).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type RentVia = 'bank' | 'cash';
/** on = ask; via = what they said before; paper = a receipt or agreement of theirs was read. */
export type RentHowState = { on: boolean; via: RentVia | null; paper: boolean };
export const RENT_HOW_OFF: RentHowState = Object.freeze({ on: false, via: null, paper: false });

const t = (en: string, fil: string) => ({ en, fil });
export const RENT_HOW_COPY = {
   ask: t('How do you pay it?', 'Paano mo binabayaran?'), // FIL: native check
   bank: t('GCash or bank', 'GCash o bank'), // FIL: native check
   cash: t('Cash', 'Cash'), // FIL: native check
   add: t('Add a rent receipt or agreement', 'Mag-add ng resibo o kontrata ng renta'), // FIL: native check
   none: t('I don’t have one', 'Wala ako nito'), // FIL: native check
   got: t('Got it, thank you.', 'Nakuha ko na, salamat.'), // FIL: native check
   okay: t('That’s okay. You can go on.', 'Okay lang. Puwede ka nang magpatuloy.'), // FIL: native check
   failed: t('It didn’t send. Try again.', 'Hindi naipadala. Subukan ulit.') // FIL: native check
} as const;

/** The server's answer; anything odd = off. Pure. */
export function parseRentHow(raw: unknown): RentHowState {
   const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   if (o.on !== true) return RENT_HOW_OFF;
   return { on: true, via: o.via === 'bank' || o.via === 'cash' ? o.via : null, paper: o.paper === true };
}

/** Signed in and the switch on? Any failure (signed out, offline, older server) = off: the screen is as before. */
export async function fetchRentHow(): Promise<RentHowState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('rent_how' as never);
      return error ? RENT_HOW_OFF : parseRentHow(data);
   } catch {
      return RENT_HOW_OFF;
   }
}

/** Never throws. One retry; a tap that could not be saved is simply not known to the team. */
export async function saveRentHow(via: RentVia): Promise<boolean> {
   for (let i = 0; i < 2; i += 1) {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('save_rent_how' as never, { p_via: via } as never);
         if (!error) return data === true;
      } catch {
         // once more
      }
   }
   return false;
}
