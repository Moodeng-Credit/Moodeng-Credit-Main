// "Just you": one card after "About you" (George 2026-12-02): they agree the account is only theirs (no mule accounts), that anyone they live with
// (partner, kids, family, friends) tells Moodeng before applying, and say whether someone they live with is already on Moodeng. Asked once the
// account exists (src/hooks/useFirstQuestions.ts) and saved at once (save_household_pledge).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type HouseholdPledge = { declared: boolean; who: string };

const PARK_KEY = 'md_household_pledge';

export const MAX_WHO = 120;

export const cleanWho = (who: string) => who.replace(/\s+/g, ' ').trim().slice(0, MAX_WHO);

export const validPledge = (p: Partial<HouseholdPledge> | null | undefined): p is HouseholdPledge =>
   Boolean(p && typeof p.declared === 'boolean' && typeof p.who === 'string' && (!p.declared || cleanWho(p.who).length >= 2));

/** Answered on the old sign-up and not on the account yet (the save failed, or is on its way). */
export const householdPledgeParked = (): boolean => {
   try {
      return window.localStorage.getItem(PARK_KEY) !== null;
   } catch {
      return false;
   }
};

/** Signed in: save now. Never throws — false when it didn't save. */
export async function saveHouseholdPledge(pledge: HouseholdPledge): Promise<boolean> {
   if (!validPledge(pledge)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_household_pledge', {
         p_declared: pledge.declared,
         p_who: pledge.declared ? cleanWho(pledge.who) : ''
      });
      return !error && data === true;
   } catch {
      return false;
   }
}

/** Sign-up asked this before the account existed (until 2027-01-01): save what still waits here, once. */
export async function saveParkedHouseholdPledge(): Promise<void> {
   let parked: (Partial<HouseholdPledge> & { at?: number }) | null = null;
   try {
      parked = JSON.parse(window.localStorage.getItem(PARK_KEY) ?? 'null');
   } catch {
      return;
   }
   if (!parked) return;
   const clear = () => {
      try {
         window.localStorage.removeItem(PARK_KEY);
      } catch {
         // Nothing to clear.
      }
   };
   // Older than 7 days: a different person may be on this phone now.
   if (!validPledge(parked) || !parked.at || Date.now() - parked.at > 7 * 86_400_000) return clear();
   if (await saveHouseholdPledge(parked)) clear();
}

/** Have they answered already (on any device)? Null = the server did not say, asked twice. */
export async function householdPledgeDoneOnAccount(): Promise<boolean | null> {
   for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('household_pledge_done');
         if (!error) return data === true;
      } catch {
         // No signal: once more, then unknown.
      }
   }
   return null;
}
