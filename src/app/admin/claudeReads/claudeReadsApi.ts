import type { ClaudeRead, Outcome } from '@/app/admin/claudeReads/claudeReadsModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → All tools → Claude's answers: the saved suggestions (admin_claude_reads) and "was it right?"
// (admin_judge_claude_read). Neither sends anything or decides about anyone.

/** Every suggestion of the last 30 days. Throws when it could not be read: an empty list must mean "none". */
export async function loadClaudeReads(): Promise<ClaudeRead[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_claude_reads' as never, { p_days: 30 } as never);
   if (error) throw new Error((error as { message: string }).message);
   return (data ?? []) as ClaudeRead[];
}

export interface Judgement {
   judged: 'right' | 'wrong' | null;
   rightOutcome?: Outcome | null;
   note?: string;
}

export async function judgeClaudeRead(id: string, j: Judgement): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc(
      'admin_judge_claude_read' as never,
      { p_id: id, p_judged: j.judged, p_right_outcome: j.rightOutcome ?? null, p_note: j.note ?? null } as never
   );
   if (error) throw new Error((error as { message: string }).message);
}
