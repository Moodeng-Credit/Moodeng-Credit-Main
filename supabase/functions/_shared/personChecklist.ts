// One checklist per person (George 2026-12-25), worked out in the database (public.admin_person_checklist) and read here
// for the Telegram card. The admin person page reads the same one, so both always say the same. Facts only: nothing here
// decides anything.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type ChecklistLine = { key: string; label: string; state: 'done' | 'missing' | 'checking' | 'person' | 'seen' | 'later' | 'none'; text: string };
export type PersonChecklist = { answer: string; lines: ChecklistLine[]; missing: string[] };

/** null = no account, the database does not have it yet, or it could not be read: the card keeps its older lines. Never throws. */
export const loadChecklist = async (svc: Pick<SupabaseClient, 'rpc'>, userId: string | null): Promise<PersonChecklist | null> => {
   if (!userId) return null;
   try {
      const { data, error } = await svc.rpc('admin_person_checklist', { p_user: userId });
      if (error) throw new Error(error.message);
      const c = data as Partial<PersonChecklist> | null;
      if (!c || !Array.isArray(c.lines) || !c.lines.length) return null;
      return { answer: String(c.answer ?? ''), lines: c.lines, missing: Array.isArray(c.missing) ? c.missing : [] };
   } catch (err) {
      console.warn('checklist: not read', err instanceof Error ? err.message : String(err));
      return null;
   }
};

/** The step they stand on and whose move it is (docs/STUCK_PEOPLE.md), as Home shows it. null = could not be read. Never throws. */
export const loadStage = async (svc: Pick<SupabaseClient, 'rpc'>, userId: string): Promise<{ stage: string; whose: string } | null> => {
   try {
      const { data, error } = await svc.rpc('admin_person_checklist', { p_user: userId });
      if (error) throw new Error(error.message);
      const s = data as { stage?: unknown; whose?: unknown } | null;
      return typeof s?.stage === 'string' ? { stage: s.stage, whose: String(s.whose ?? '') } : null;
   } catch (err) {
      console.warn('stage: not read', err instanceof Error ? err.message : String(err));
      return null;
   }
};

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/**
 * The card's one line: "Have: ID, job. Missing: your electric bill. Being checked: pay. Look yourself: betting." `gaps` =
 * what else is missing inside a paper they did send; `unseen` = what our AI could not look at. Pure.
 */
export const checklistFact = (c: PersonChecklist | null, gaps: string[] = [], unseen: string[] = []): string | null => {
   if (!c) return null;
   const of = (state: ChecklistLine['state']) => c.lines.filter((l) => l.state === state).map((l) => lower(l.label));
   const look = [...c.lines.filter((l) => l.state === 'person' && l.key !== 'other').map((l) => lower(l.label)), ...unseen];
   return (
      [
         ['Have', of('done')],
         ['Missing', [...c.missing, ...gaps]],
         ['Being checked', of('checking')],
         ['Look yourself', look]
      ] as Array<[string, string[]]>
   )
      .filter(([, what]) => what.length)
      .map(([head, what]) => `${head}: ${[...new Set(what)].join(', ')}.`)
      .join(' ') || null;
};

/** Is this gap of proofGaps.ts inside a paper the checklist already calls missing? `keys` = its missing lines. Pure. */
export const gapInPaper = (keys: string[], code: string): boolean =>
   code === 'payslip_other_half' ? keys.includes('pay') : ['too_old', 'history_dates', 'history_hole'].includes(code) && (keys.includes('history') || keys.includes('pay'));
