// SIGN-UP PAYROLL PATH: the company pairs the team marked "Same company" on the pre-screening page (admin-only RPC
// public.intake_same_company, team-only table public.intake_company_pairs, migration 20261220140000). The server
// reads them for NEW evaluations so the next person is not held for the same two names; the row a pair was made from
// never counts it (that row is decided by hand). Never on the phone: the server's result wins.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { CompanyPair } from './intakeCards.ts';
import { companyKey } from './intakePayroll.ts';

export type CompanyPairRow = { said: string | null; seen: string | null; source_id: string | null };

/** The pairs as the rules compare them (companyKey of both names), leaving out the one made from this row. Pure. */
export const companyPairsOf = (rows: readonly CompanyPairRow[] | null | undefined, rowId: string | null | undefined): CompanyPair[] => {
   const out: CompanyPair[] = [];
   for (const r of rows ?? []) {
      if (!r || (rowId && r.source_id === rowId)) continue;
      const said = companyKey(r.said);
      const seen = companyKey(r.seen);
      if (said && seen && said !== seen && !out.some((p) => p.said === said && p.seen === seen)) out.push({ said, seen });
   }
   return out;
};

const MAX_PAIRS = 2000;

/**
 * The pairs for one row's evaluation. Any error (the table not there yet, the database busy) = no pairs: then the
 * rules work exactly as without this feature (a person looks), never the other way round.
 */
export const companyPairsFor = async (svc: SupabaseClient, rowId: string | null | undefined): Promise<CompanyPair[]> => {
   try {
      const { data, error } = await svc.from('intake_company_pairs').select('said, seen, source_id').limit(MAX_PAIRS);
      if (error) return [];
      return companyPairsOf(data as CompanyPairRow[], rowId);
   } catch {
      return [];
   }
};
