// "About you" — one card on sign-up (/sign-up) and pre-screening (/screen): gender, age, kids, and the other
// people who live on their money (Jimmy 2026-12-14: family size, so money left can be read against it)
// (George 2026-11-24). Self-reported, for Growth (who signs up / drops off); Didit's ID read stays the
// checked source. Before there's an account the answers wait here and are saved right after sign-up
// (App.tsx → saveParkedAboutYou); a signed-in person's answers are saved at once (save_about_you).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type AboutGender = 'female' | 'male';
/** others = people besides kids who live on their money (partner, parents, siblings). Missing = not asked (an older parked answer). */
export type AboutYouAnswers = { gender: AboutGender; age: number; kids: number; others?: number };

const PARK_KEY = 'md_about_you';
const DONE_KEY = 'md_about_you_done';

export const MIN_AGE = 18;
export const MAX_AGE = 99;
export const MAX_PEOPLE = 20;

const validCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_PEOPLE;

export const validAboutYou = (a: Partial<AboutYouAnswers> | null | undefined): a is AboutYouAnswers =>
   Boolean(
      a &&
      (a.gender === 'female' || a.gender === 'male') &&
      Number.isInteger(a.age) &&
      (a.age as number) >= MIN_AGE &&
      (a.age as number) <= MAX_AGE &&
      validCount(a.kids) &&
      (a.others === undefined || validCount(a.others))
   );

const markDone = () => {
   try {
      window.localStorage.setItem(DONE_KEY, String(Date.now()));
   } catch {
      // Storage blocked: they may see the card once more.
   }
};

/** This browser already answered (parked or saved). */
export const aboutYouDoneHere = () => {
   try {
      return Boolean(window.localStorage.getItem(DONE_KEY) || window.localStorage.getItem(PARK_KEY));
   } catch {
      return false;
   }
};

/** Signed out: keep the answers until the account exists. */
export function parkAboutYou(answers: AboutYouAnswers): void {
   try {
      window.localStorage.setItem(PARK_KEY, JSON.stringify({ ...answers, at: Date.now() }));
   } catch {
      // Storage blocked: the answers are lost; the card shows again in pre-screening.
   }
   markDone();
}

/** Signed in: save now. Never throws — false when it didn't save. */
export async function saveAboutYou(answers: AboutYouAnswers): Promise<boolean> {
   if (!validAboutYou(answers)) return false;
   try {
      const base = { p_gender: answers.gender, p_age: answers.age, p_kids: answers.kids };
      const supabase = getSupabaseBrowserClient();
      let { data, error } = await supabase.rpc(
         'save_about_you' as never,
         (answers.others === undefined ? base : { ...base, p_others: answers.others }) as never
      );
      // An older server has no p_others yet: the rest of the card is still saved, and the family card asks again later.
      if (error && answers.others !== undefined) ({ data, error } = await supabase.rpc('save_about_you' as never, base as never));
      if (error || data !== true) return false;
      markDone();
      return true;
   } catch {
      return false;
   }
}

/** Right after sign-up: save what was answered before the account existed (once). */
export async function saveParkedAboutYou(): Promise<void> {
   let parked: (Partial<AboutYouAnswers> & { at?: number }) | null = null;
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
   if (!validAboutYou(parked) || !parked.at || Date.now() - parked.at > 7 * 86_400_000) return clear();
   if (await saveAboutYou(parked)) clear();
}

/** Signed in: have they answered already (on any device)? Unknown (offline) counts as answered. */
export async function aboutYouDoneOnAccount(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('about_you_done');
      if (error) return true;
      return data === true;
   } catch {
      return true;
   }
}

// ── Family size for people who signed up before the card asked it ("returning users") ─────────────────────────────
// One card when they open the loan request form (switch family_card, default off): kids and the other people who
// live on their money. Server: family_card_state() / save_family().

export type FamilyAnswers = { kids: number; others: number };
export type FamilyCardState = { show: boolean; kids: number | null };

export const validFamily = (a: Partial<FamilyAnswers> | null | undefined): a is FamilyAnswers =>
   Boolean(a && validCount(a.kids) && validCount(a.others));

/** Pure: the server's answer as the card reads it; anything unexpected = don't show. */
export const familyCardStateFrom = (data: unknown): FamilyCardState => {
   const o = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
   return { show: o.show === true, kids: validCount(o.kids) ? o.kids : null };
};

/** Signed in: should the family card show? Any failure (offline, older server) = no. */
export async function familyCardState(): Promise<FamilyCardState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('family_card_state' as never);
      return error ? { show: false, kids: null } : familyCardStateFrom(data);
   } catch {
      return { show: false, kids: null };
   }
}

/** Never throws — false when it didn't save. */
export async function saveFamily(answers: FamilyAnswers): Promise<boolean> {
   if (!validFamily(answers)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'save_family' as never,
         { p_kids: answers.kids, p_others: answers.others } as never
      );
      return !error && data === true;
   } catch {
      return false;
   }
}
