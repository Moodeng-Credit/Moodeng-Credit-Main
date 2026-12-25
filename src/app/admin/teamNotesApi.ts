import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Notes the team keeps on an account (public.team_notes). One is written by itself when somebody is approved with
// something still open, and one while an old loan the Mahjid program closed still has to be repaid ('old_loan'); an
// admin can type one too. The borrower never sees them.

export type TeamNote = {
   id: string;
   source: 'approved' | 'person' | 'old_loan';
   lines: Array<{ key: string; text: string }>;
   /** Why it was OK anyway, in the words of who approved. */
   reason: string | null;
   at: string;
   by: string | null;
};

/** A note in the list of everyone's: also whose it is. */
export type OpenTeamNote = TeamNote & { userId: string; name: string | null; username: string | null };

type Fn = 'admin_team_notes' | 'admin_team_note_add' | 'admin_team_note_done' | 'admin_open_team_notes';

/** The open notes, newest first. Throws when it could not be read or saved: an empty list must mean "no notes". */
async function call(fn: Fn, args: Record<string, unknown>): Promise<TeamNote[]> {
   const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
   if (error) throw new Error((error as { message: string }).message);
   return Array.isArray(data) ? (data as TeamNote[]) : [];
}

/** Every open note of every account, newest first. */
export const loadOpenTeamNotes = async () => (await call('admin_open_team_notes', {})) as OpenTeamNote[];
export const loadTeamNotes = (userId: string) => call('admin_team_notes', { p_user: userId });
export const addTeamNote = (userId: string, text: string) => call('admin_team_note_add', { p_user: userId, p_text: text });
export const finishTeamNote = (id: string) => call('admin_team_note_done', { p_id: id });

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

/** "Approved with this still open, 23 Dec, George" / "Note, 23 Dec, George" */
export const noteTitle = (n: TeamNote): string =>
   [n.source === 'approved' ? 'Approved with this still open' : 'Note', day(n.at), n.by].filter(Boolean).join(', ');
