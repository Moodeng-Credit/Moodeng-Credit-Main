// "Just you" — one card after "About you" on sign-up (/sign-up) and pre-screening (/screen) (George
// 2026-12-02): they agree the account is only theirs (no mule accounts), that anyone they live with
// (partner, kids, family, friends) tells Moodeng before applying, and say whether someone they live with is
// already on Moodeng. Before there's an account the answer waits here and is saved right after sign-up
// (App.tsx → saveParkedHouseholdPledge); a signed-in person's answer is saved at once (save_household_pledge).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type HouseholdPledge = { declared: boolean; who: string };

const PARK_KEY = 'md_household_pledge';
const DONE_KEY = 'md_household_pledge_done';

export const MAX_WHO = 120;

export const cleanWho = (who: string) => who.replace(/\s+/g, ' ').trim().slice(0, MAX_WHO);

export const validPledge = (p: Partial<HouseholdPledge> | null | undefined): p is HouseholdPledge =>
   Boolean(p && typeof p.declared === 'boolean' && typeof p.who === 'string' && (!p.declared || cleanWho(p.who).length >= 2));

const markDone = () => {
   try {
      window.localStorage.setItem(DONE_KEY, String(Date.now()));
   } catch {
      // Storage blocked: they may see the card once more.
   }
};

/** This browser already answered (parked or saved). */
export const householdPledgeDoneHere = () => {
   try {
      return Boolean(window.localStorage.getItem(DONE_KEY) || window.localStorage.getItem(PARK_KEY));
   } catch {
      return false;
   }
};

/** Signed out: keep the answer until the account exists. */
export function parkHouseholdPledge(pledge: HouseholdPledge): void {
   try {
      window.localStorage.setItem(PARK_KEY, JSON.stringify({ ...pledge, who: cleanWho(pledge.who), at: Date.now() }));
   } catch {
      // Storage blocked: the answer is lost; the card shows again in pre-screening.
   }
   markDone();
}

/** Signed in: save now. Never throws — false when it didn't save. */
export async function saveHouseholdPledge(pledge: HouseholdPledge): Promise<boolean> {
   if (!validPledge(pledge)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_household_pledge', {
         p_declared: pledge.declared,
         p_who: pledge.declared ? cleanWho(pledge.who) : ''
      });
      if (error || data !== true) return false;
      markDone();
      return true;
   } catch {
      return false;
   }
}

/** Right after sign-up: save what was answered before the account existed (once). */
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

/** Signed in: have they answered already (on any device)? Unknown (offline) counts as answered. */
export async function householdPledgeDoneOnAccount(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('household_pledge_done');
      if (error) return true;
      return data === true;
   } catch {
      return true;
   }
}
