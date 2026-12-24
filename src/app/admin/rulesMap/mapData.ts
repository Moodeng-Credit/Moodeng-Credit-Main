import type { SignupLine } from '@/app/admin/rulesMap/mapPeople';
import type { Switches } from '@/app/admin/rulesMap/rulesCatalog';
import type { DeclineRow, DocRow, SignupRow } from '@/app/admin/rulesMap/rulesMatch';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** The live switches, and the requests of these people a rule turned down (public.admin_rules_map). */
export async function loadRules(userIds: string[]): Promise<{ switches: Switches; declines: DeclineRow[] }> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_rules_map' as never, { p_users: userIds } as never);
   if (error) throw error;
   const got = data as { switches?: Switches; declines?: DeclineRow[] } | null;
   return { switches: got?.switches ?? {}, declines: got?.declines ?? [] };
}

/** The newest sign-ups that were sent in, for the list of names. The same ones as in Pre-screening. */
export async function loadSignups(): Promise<SignupLine[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('pre_screenings')
      .select('id, name, score, team_decision')
      .neq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(100);
   if (error) throw error;
   return (data ?? []) as unknown as SignupLine[];
}

/** One sign-up with every mark the rules left on it. */
export async function loadSignup(id: string): Promise<SignupRow> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('pre_screenings')
      .select(
         'name, score, questions, answers, income_files, grade, auto_check, intake_result, followup_answers, team_decision, team_decided_by, team_reason'
      )
      .eq('id', id)
      .single();
   if (error) throw error;
   return data as unknown as SignupRow;
}

/** Their income papers of the last 90 days, newest first, with what our checks found. */
export async function loadPapers(userId: string): Promise<DocRow[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('income_documents')
      .select('id, doc_type, created_at, decision, decided_by, score, flags, doc_checks')
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(8);
   if (error) throw error;
   return (data ?? []) as unknown as DocRow[];
}
