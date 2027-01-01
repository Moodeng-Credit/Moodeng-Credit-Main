// "About you": one card, gender, age, kids and the other people who live on their money (Jimmy 2026-12-14: family size, so money left can be read
// against it) (George 2026-11-24). Self-reported, for Growth (who signs up / drops off); Didit's ID read stays the checked source. Asked once the
// account exists (src/hooks/useFirstQuestions.ts) and saved at once (save_about_you).
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type AboutGender = 'female' | 'male';
/** others = people besides kids who live on their money (partner, parents, siblings). Missing = not asked (an older parked answer). */
/** kidsInSchool = how many of the kids; missing = not asked, or left open. */
export type AboutYouAnswers = { gender: AboutGender; age: number; kids: number; others?: number; kidsInSchool?: number };

const PARK_KEY = 'md_about_you';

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
      (a.others === undefined || validCount(a.others)) &&
      (a.kidsInSchool === undefined || (validCount(a.kidsInSchool) && a.kidsInSchool <= (a.kids as number)))
   );

/** Answered on the old sign-up and not on the account yet (the save failed, or is on its way). */
export const aboutYouParked = (): boolean => {
   try {
      return window.localStorage.getItem(PARK_KEY) !== null;
   } catch {
      return false;
   }
};

/** Signed in: save now. Never throws — false when it didn't save. */
export async function saveAboutYou(answers: AboutYouAnswers): Promise<boolean> {
   if (!validAboutYou(answers)) return false;
   try {
      const base = { p_gender: answers.gender, p_age: answers.age, p_kids: answers.kids };
      const supabase = getSupabaseBrowserClient();
      const family = answers.others === undefined ? base : { ...base, p_others: answers.others };
      let { data, error } = await supabase.rpc(
         'save_about_you' as never,
         (answers.kidsInSchool === undefined ? family : { ...family, p_kids_in_school: answers.kidsInSchool }) as never
      );
      // A server from before 2027-01-02 does not know p_kids_in_school: everything else is still saved.
      if (error && answers.kidsInSchool !== undefined) ({ data, error } = await supabase.rpc('save_about_you' as never, family as never));
      // An older server has no p_others yet: the rest of the card is still saved, and the family card asks again later.
      if (error && answers.others !== undefined) ({ data, error } = await supabase.rpc('save_about_you' as never, base as never));
      return !error && data === true;
   } catch {
      return false;
   }
}

/** Sign-up asked this before the account existed (until 2027-01-01): save what still waits here, once. */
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

/** Have they answered already (on any device)? Null = the server did not say, asked twice. */
export async function aboutYouDoneOnAccount(): Promise<boolean | null> {
   for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('about_you_done');
         if (!error) return data === true;
      } catch {
         // No signal: once more, then unknown.
      }
   }
   return null;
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
