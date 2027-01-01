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

// The strip on top of the page: who reads the papers (Claude in batches, or Gemini at once) and what waits for the
// next batch (admin_claude_line). The switch is admin_set_paper_reader: it changes telegram_bot_settings.paper_reader.
export type PaperReader = 'claude' | 'gemini';
export interface ClaudeLine {
   reader: PaperReader;
   questions_waiting: number;
   oldest_waiting: string | null;
   last_answer_at: string | null;
   answered_last_day: number;
   /** Of those, by the Claude API (the first backup). Missing before migration 20270101110000. */
   answered_by_api_last_day?: number;
   given_to_gemini_last_day: number;
   papers_waiting: Array<{ id: string; user_id: string; name: string; sent_at: string }>;
}

export async function loadClaudeLine(): Promise<ClaudeLine> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_claude_line' as never);
   if (error) throw new Error((error as { message: string }).message);
   return data as ClaudeLine;
}

export async function setPaperReader(reader: PaperReader): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc('admin_set_paper_reader' as never, { p_reader: reader } as never);
   if (error) throw new Error((error as { message: string }).message);
}
