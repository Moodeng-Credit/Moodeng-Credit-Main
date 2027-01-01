// "Your family": who lives with a borrower, who else pays for the home, and what family costs each month (school, money
// sent to family somewhere else). Emma and George, 2026-12-29: without it the sum of what is left each month is wrong.
// Self-reported, pesos a month, for the team's sum only (householdBudget.ts): nothing here approves, rejects, grades or
// changes a limit. Switch family_people, off by default; when on it takes the place of the two-tap card (aboutYou.ts).
// Server: family_people_state() / save_family_people() (migration 20270103123000), which checks the same shape.
import { MAX_PESOS } from '@/lib/pesos';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const FAMILY_WHO = ['kids', 'partner', 'parents', 'others'] as const;
export type FamilyWho = (typeof FAMILY_WHO)[number];
/** The most of each that can be counted, at home and somewhere else. */
export const FAMILY_MAX: Record<FamilyWho, number> = { kids: 9, partner: 1, parents: 4, others: 9 };
export const HELPERS = ['partner', 'parents', 'others'] as const;
export type FamilyHelper = (typeof HELPERS)[number];
export const HELPER_SHARES = ['little', 'half', 'most'] as const;
export type HelperShare = (typeof HELPER_SHARES)[number];

export type FamilyPeople = {
   v: 1;
   /** Who lives with them and eats from the same food money. */
   home: Record<FamilyWho, number>;
   /** Who else pays for food and the home. null = only them, or nobody else at home. */
   helper: { who: FamilyHelper; share: HelperShare } | null;
   /** Family somewhere else who gets money, one entry a group. php null = not sure how much. */
   away: Array<{ who: FamilyWho; n: number; php: number | null }>;
   /** School costs of the kids at home. null = no kid at home, so not asked. php 0 = none, null = not sure. */
   school: { php: number | null } | null;
};

const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const only = (o: object, keys: readonly string[]) => Object.keys(o).length === keys.length && keys.every((k) => k in o);
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Pure: a whole answer that makes sense (the same checks as save_family_people on the server). */
export function validFamilyPeople(a: unknown): a is FamilyPeople {
   if (!isObj(a) || !only(a, ['v', 'home', 'helper', 'away', 'school']) || a.v !== 1) return false;
   const { home, helper, away, school } = a;
   if (!isObj(home) || !only(home, FAMILY_WHO) || !FAMILY_WHO.every((w) => int(home[w], 0, FAMILY_MAX[w]))) return false;
   const others = FAMILY_WHO.reduce((n, w) => n + (home[w] as number), 0);
   if (helper !== null) {
      if (!isObj(helper) || !only(helper, ['who', 'share']) || others === 0) return false;
      if (!HELPERS.includes(helper.who as FamilyHelper) || !HELPER_SHARES.includes(helper.share as HelperShare)) return false;
   }
   if (!Array.isArray(away) || new Set(away.map((x) => (isObj(x) ? x.who : null))).size !== away.length) return false;
   for (const x of away) {
      if (!isObj(x) || !only(x, ['who', 'n', 'php']) || !FAMILY_WHO.includes(x.who as FamilyWho)) return false;
      if (!int(x.n, 1, FAMILY_MAX[x.who as FamilyWho]) || !(x.php === null || int(x.php, 1, MAX_PESOS))) return false;
      if (x.who === 'partner' && home.partner !== 0) return false;
   }
   if (home.kids === 0) return school === null;
   return isObj(school) && only(school, ['php']) && (school.php === null || int(school.php, 0, MAX_PESOS));
}

/** Pure: a saved answer as the team's pages read it; null when it is missing or not a whole one. */
export const familyPeopleFrom = (v: unknown): FamilyPeople | null => (validFamilyPeople(v) ? v : null);

export type FamilyTotals = {
   /** Everybody at home, the borrower too. */
   home: number;
   awayPeople: number;
   /** The amounts they know, added up. */
   awayPhp: number;
   /** Groups they were not sure about. */
   awayUnsure: FamilyWho[];
   schoolPhp: number;
   schoolUnsure: boolean;
};
/** Pure. */
export function familyTotals(f: FamilyPeople): FamilyTotals {
   return {
      home: 1 + FAMILY_WHO.reduce((n, w) => n + f.home[w], 0),
      awayPeople: f.away.reduce((n, x) => n + x.n, 0),
      awayPhp: f.away.reduce((n, x) => n + (x.php ?? 0), 0),
      awayUnsure: f.away.filter((x) => x.php === null).map((x) => x.who),
      schoolPhp: f.school?.php ?? 0,
      schoolUnsure: f.school !== null && f.school.php === null
   };
}

export type FamilyPeopleState = {
   /** The switch: this card takes the place of the two-tap one. */
   on: boolean;
   /** On, and they have not answered it yet. */
   show: boolean;
   /** What we know already, so it opens with it picked. */
   kids: number | null;
   /** The other people who live on their money, from "About you". Kids 0 and this 0 = the card opens on "Just me". */
   others: number | null;
   /** How many of the kids are in school, from "About you"; null = not asked. The card says it back under its school question. */
   inSchool: number | null;
   /** Woman or Man from "About you", for the picture only; null = never said (or an older server). */
   gender: 'female' | 'male' | null;
   helper: FamilyHelper | null;
   sends: boolean;
   saved: FamilyPeople | null;
};
export const FAMILY_PEOPLE_OFF: FamilyPeopleState = {
   on: false,
   show: false,
   kids: null,
   others: null,
   inSchool: null,
   gender: null,
   helper: null,
   sends: false,
   saved: null
};

/** Pure: the server's answer as the card reads it; anything unexpected = off. */
export function familyPeopleStateFrom(data: unknown): FamilyPeopleState {
   if (!isObj(data) || data.on !== true) return FAMILY_PEOPLE_OFF;
   return {
      on: true,
      show: data.show === true,
      kids: int(data.kids, 0, 20) ? Math.min(data.kids, FAMILY_MAX.kids) : null,
      others: int(data.others, 0, 20) ? data.others : null,
      inSchool: int(data.in_school, 0, 20) ? data.in_school : null,
      gender: data.gender === 'female' || data.gender === 'male' ? data.gender : null,
      helper: HELPERS.includes(data.helper as FamilyHelper) ? (data.helper as FamilyHelper) : null,
      sends: data.sends === true,
      saved: familyPeopleFrom(data.saved)
   };
}

/** Signed in: the card and what we know. Any failure (offline, older server) = off, so the card before it still works. */
export async function familyPeopleState(): Promise<FamilyPeopleState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('family_people_state' as never);
      return error ? FAMILY_PEOPLE_OFF : familyPeopleStateFrom(data);
   } catch {
      return FAMILY_PEOPLE_OFF;
   }
}

/** Never throws: false when it didn't save. */
export async function saveFamilyPeople(family: FamilyPeople): Promise<boolean> {
   if (!validFamilyPeople(family)) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_family_people' as never, { p_family: family } as never);
      return !error && (data as unknown) === true;
   } catch {
      return false;
   }
}
