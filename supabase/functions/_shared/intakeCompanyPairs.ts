// SIGN-UP PAYROLL PATH: the company pairs the team marked "Same company" on the pre-screening page (admin-only RPC
// public.intake_same_company, team-only table public.intake_company_pairs, migration 20261220190000). A pair counts
// only for sign-ups STARTED after it was made (review A1: made_at < pre_screenings.created_at), so it never re-decides
// a row that was already held when the team tapped, including the tapped one; a removed pair never counts. Never on
// the phone: the server's result wins.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { CompanyPair } from './intakeCards.ts';
import { companyKey } from './intakePayroll.ts';

export type CompanyPairRow = {
   said: string | null;
   seen: string | null;
   source_id: string | null;
   made_at?: string | null;
   removed_at?: string | null;
};

/**
 * The pairs as the rules compare them (companyKey of both names) for one sign-up row: only those made before the row
 * was created, never one removed, never the one made from this row. No creation time = no pairs. Pure.
 */
export const companyPairsOf = (
   rows: readonly CompanyPairRow[] | null | undefined,
   row: { id: string | null | undefined; created_at: string | null | undefined }
): CompanyPair[] => {
   const started = row.created_at ? Date.parse(row.created_at) : NaN;
   if (!Number.isFinite(started)) return [];
   const out: CompanyPair[] = [];
   for (const r of rows ?? []) {
      if (!r || r.removed_at || (row.id && r.source_id === row.id)) continue;
      const made = r.made_at ? Date.parse(r.made_at) : NaN;
      if (!Number.isFinite(made) || made >= started) continue;
      const said = companyKey(r.said);
      const seen = companyKey(r.seen);
      if (said && seen && said !== seen && !out.some((p) => p.said === said && p.seen === seen)) out.push({ said, seen });
   }
   return out;
};

const MAX_PAIRS = 2000;

/**
 * The pairs for one row's evaluation. Any error (the table not there yet, the database busy, the row not found) = no
 * pairs: then the rules work exactly as without this feature (a person looks), never the other way round.
 */
export const companyPairsFor = async (svc: SupabaseClient, rowId: string | null | undefined): Promise<CompanyPair[]> => {
   if (!rowId) return [];
   try {
      const { data: ps, error: e1 } = await svc.from('pre_screenings').select('created_at').eq('id', rowId).maybeSingle();
      const created = (ps as { created_at?: string | null } | null)?.created_at;
      if (e1 || !created) return [];
      const { data, error } = await svc
         .from('intake_company_pairs')
         .select('said, seen, source_id, made_at, removed_at')
         .is('removed_at', null)
         .lt('made_at', created)
         .limit(MAX_PAIRS);
      if (error) return [];
      return companyPairsOf(data as CompanyPairRow[], { id: rowId, created_at: created });
   } catch {
      return [];
   }
};
