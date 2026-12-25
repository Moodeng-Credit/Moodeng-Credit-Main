import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Notes the team keeps on an account (public.team_notes). One is written by itself when somebody is approved with
// something still open, one while an old loan the Mahjid program closed still has to be repaid ('old_loan'), and one
// with their answers on Messenger to our questions ('chat'); an admin can type one too. The borrower never sees them.

export type TeamNote = {
   id: string;
   source: 'approved' | 'person' | 'old_loan' | 'chat';
   lines: Array<{ key: string; text: string }>;
   /** Why it was OK anyway, in the words of who approved. */
   reason: string | null;
   at: string;
   by: string | null;
   /** The day (YYYY-MM-DD, Bangkok) it comes back on Home. */
   remindOn?: string | null;
};

/** A note in the list of everyone's: also whose it is. */
export type OpenTeamNote = TeamNote & { userId: string; name: string | null; username: string | null };

type Fn = 'admin_team_notes' | 'admin_team_note_add' | 'admin_team_note_done' | 'admin_open_team_notes' | 'admin_team_note_remind';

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
/** The day it comes back on Home; null takes the day off. */
export const remindTeamNote = (id: string, on: string | null) => call('admin_team_note_remind', { p_id: id, p_on: on });
export const finishTeamNote = (id: string) => call('admin_team_note_done', { p_id: id });

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

const TITLES: Partial<Record<TeamNote['source'], string>> = {
   approved: 'Approved with this still open',
   chat: 'Their answers on Messenger'
};
/** "Approved with this still open, 23 Dec, George" / "Their answers on Messenger, 25 Dec" / "Note, 23 Dec, George" */
export const noteTitle = (n: TeamNote): string => [TITLES[n.source] ?? 'Note', day(n.at), n.by].filter(Boolean).join(', ');

/** Today in Bangkok, YYYY-MM-DD. */
export const noteToday = (now: number = Date.now()): string => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
/** Its day came: today, or earlier and still open. */
export const isNoteDue = (note: Pick<TeamNote, 'remindOn'>, today: string): boolean => Boolean(note.remindOn && note.remindOn <= today);
/** "Reminder today" / "Reminder on 2 Jan" / "Reminder was 2 Jan" */
export const reminderWords = (on: string, today: string): string =>
   on === today ? 'Reminder today' : `Reminder ${on > today ? 'on' : 'was'} ${day(`${on}T12:00:00+07:00`)}`;
