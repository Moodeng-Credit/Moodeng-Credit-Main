import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Claude's rules: the files of the skill (admin_claude_skill). Their text is private: it is uploaded from the
// owner's computer into the database and never stands in this repo.

export interface ClaudeSkillFile {
   path: string;
   body: string;
   updated_at: string;
}
export interface ClaudeSkill {
   files: ClaudeSkillFile[];
   updated_at: string | null;
}

/** Throws when it could not be read: an empty list must mean "not uploaded yet". */
export async function loadClaudeSkill(): Promise<ClaudeSkill> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_claude_skill' as never);
   if (error) throw new Error((error as { message: string }).message);
   return data as ClaudeSkill;
}
