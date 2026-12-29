import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// What our own code found in the papers of a proof link (proof_requests.ai_read.checks). Read by the borrower review
// (borrowerAiReview.ts) and the risk check (riskVerdict.ts). Its own small file: the risk check is in functions that
// have none of the paper code.

export type ProofPapers = { sent: string | null; checked: string[]; warnings: string[]; seen: string[] };

/** A proof request's saved read → what the review gets. Null when our checks said nothing about it. Pure. */
export const proofPapersOf = (row: { submitted_at: string | null; ai_read: unknown }): ProofPapers | null => {
   const read = (row.ai_read && typeof row.ai_read === 'object' ? row.ai_read : {}) as { lines?: unknown; checks?: unknown };
   const checks = (Array.isArray(read.checks) ? read.checks : []).filter((c): c is { tone: string; text: string } => typeof c?.text === 'string');
   if (!checks.length) return null;
   return {
      sent: row.submitted_at?.slice(0, 10) ?? null,
      checked: checks.filter((c) => c.tone === 'good').map((c) => c.text),
      warnings: checks.filter((c) => c.tone === 'warn').map((c) => c.text),
      seen: (Array.isArray(read.lines) ? read.lines : []).filter((l): l is string => typeof l === 'string').slice(0, 6)
   };
};

/** Their latest proof-link papers that the team hasn't marked "Looks good". A failed read = none. */
export const loadProofPapers = async (svc: SupabaseClient, userId: string): Promise<ProofPapers[]> => {
   const { data, error } = await svc
      .from('proof_requests')
      .select('submitted_at, ai_read')
      .eq('user_id', userId)
      .not('ai_read', 'is', null)
      .or('review.is.null,review.neq.ok')
      .gte('submitted_at', new Date(Date.now() - 60 * 86_400_000).toISOString())
      .order('submitted_at', { ascending: false })
      .limit(2);
   if (error) console.warn('proof papers not loaded for the review', error.message);
   return ((data ?? []) as Array<{ submitted_at: string | null; ai_read: unknown }>).flatMap((r) => proofPapersOf(r) ?? []);
};
