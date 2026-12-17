import { bestKyc } from '@/app/admin/user/personFacts';
import { yearsSince } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Users: everyone's age for the list. The age on their ID wins (the same ID check the person page shows);
// the age they typed at sign-up is used only when no ID gave a birth date, and the row says so. The AI's guess from
// a photo is never shown here. Team only, and nothing decides from it.

export interface ListAge {
   years: number;
   /** 'id' = birth date on their ID, 'said' = what they typed at sign-up. */
   from: 'id' | 'said';
}

export interface IdAgeRow {
   user_id: string;
   session_status: string | null;
   full_name: string | null;
   date_of_birth: string | null;
}

export interface SaidAgeRow {
   id: string;
   about_age: number | string | null;
}

const PAGE = 1000;
const usable = (n: number | null): n is number => n != null && Number.isFinite(n) && n > 0 && n < 120;

/** One age per person. `ids` must be newest first. Pure. */
export function agesByPerson(ids: IdAgeRow[], said: SaidAgeRow[], now: number): Map<string, ListAge> {
   const out = new Map<string, ListAge>();
   for (const s of said) {
      const years = s.about_age == null || s.about_age === '' ? null : Number(s.about_age);
      if (usable(years)) out.set(s.id, { years, from: 'said' });
   }
   const checks = new Map<string, IdAgeRow[]>();
   for (const row of ids) checks.set(row.user_id, [...(checks.get(row.user_id) ?? []), row]);
   for (const [userId, rows] of checks) {
      const dob = bestKyc(rows)?.date_of_birth;
      const years = dob ? yearsSince(dob, now) : null;
      if (usable(years)) out.set(userId, { years, from: 'id' });
   }
   return out;
}

/** The small text beside a name ("34", "27, they said") and its tooltip. Pure. */
export function ageText(age: ListAge): { text: string; title: string } {
   return age.from === 'id'
      ? { text: String(age.years), title: `Age ${age.years}, from the birth date on their ID` }
      : { text: `${age.years}, they said`, title: `Age ${age.years}, typed at sign-up. No birth date from an ID yet` };
}

type Page = PromiseLike<{ data: unknown; error: unknown }>;

/** All rows of one read, 1000 at a time. Empty when any page failed (the list must still work). */
async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
   const out: T[] = [];
   try {
      for (let from = 0; from < 1_000_000; from += PAGE) {
         const { data, error } = await page(from, from + PAGE - 1);
         if (error) return [];
         const rows = (data ?? []) as T[];
         out.push(...rows);
         if (rows.length < PAGE) break;
      }
      return out;
   } catch {
      return [];
   }
}

/** Everyone's age by person id. Never throws; a failed read leaves those ages out. */
export async function listAges(): Promise<Map<string, ListAge>> {
   const [ids, said] = await Promise.all([
      readAll<IdAgeRow>((from, to) =>
         getSupabaseBrowserClient()
            .from('kyc_identities' as never)
            .select('user_id, session_status, full_name, date_of_birth')
            .not('user_id' as never, 'is', null)
            .order('session_created_at' as never, { ascending: false, nullsFirst: false })
            .order('session_id' as never, { ascending: true })
            .range(from, to)
      ),
      readAll<SaidAgeRow>((from, to) =>
         getSupabaseBrowserClient()
            .from('users')
            .select('id, about_age' as never)
            .not('about_age' as never, 'is', null)
            .order('id', { ascending: true })
            .range(from, to)
      )
   ]);
   return agesByPerson(ids, said, Date.now());
}
