// Admin → Home, "Who is close to a loan": the calls to the close-people function. Only that function reads and sends;
// the words and the types are shared with it (supabase/functions/_shared/closePeople.ts).
import { refusedWords } from '@/app/admin/stuck/UpdateBox';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { AskAnswer, AskTurn, CloseBoard } from '../../../../supabase/functions/_shared/closePeople';

/** board = null: nobody looked yet. folder = where Claude works on this admin's own computer, null = no Claude button. */
export type BoardLoad = { board: CloseBoard | null; folder: string | null };
export type Did = { ok: boolean; words?: string; at?: string | null };

async function call<T>(body: Record<string, unknown>): Promise<T> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('close-people', { body });
   if (error) {
      const said = await (error as { context?: Response }).context?.json?.().catch(() => null);
      throw new Error((said as { error?: string } | null)?.error ?? (error as Error).message);
   }
   return data as T;
}
const isBoard = (b: unknown): b is CloseBoard => !!b && Array.isArray((b as CloseBoard).people) && typeof (b as CloseBoard).readAt === 'string';

/** What the last look found, at once. */
export async function loadBoard(): Promise<BoardLoad> {
   const got = await call<{ board?: unknown; folder?: unknown }>({ action: 'board' });
   return { board: isBoard(got?.board) ? got.board : null, folder: typeof got?.folder === 'string' && got.folder ? got.folder : null };
}
/** Looks at everybody again. Anything but a list is a fault: it must not read as "nobody is close". */
export async function checkNow(): Promise<CloseBoard> {
   const got = await call<{ board?: unknown }>({ action: 'check' });
   if (!isBoard(got?.board)) throw new Error('The check sent no list.');
   return got.board;
}
type Said = Did & { reason?: string; papers?: string[] };
/** Nothing went out: why, in the words of "Send an update". */
const told = (r: Said): Did =>
   r.ok
      ? r
      : r.reason === 'moved_on'
        ? { ok: false, words: 'They did something in the meantime. Press "Check now" to see what is left.' }
        : { ok: false, words: refusedWords({ ...r, reason: r.reason ?? '' }) };

/** Sends the words they saw on the card, and the AI follows up. `everyone` = one press for many: the server leaves out who heard from us lately. */
export const startAi = async (userId: string, text: string, everyone = false) =>
   told(await call<Said>({ action: 'start', userId, text, ...(everyone ? { everyone } : {}) }));
export const stopAi = (userId: string) => call<Did>({ action: 'stop', userId });
/** Sends nothing to the person. */
export const askAi = (userId: string, turns: AskTurn[]) => call<AskAnswer>({ action: 'ask', userId, turns });
export const sendWords = async (userId: string, text: string) => told(await call<Said>({ action: 'send', userId, text }));

/** The same folder for the pages that do not show the list. Asked once while the admin is open; a failed ask is not kept. */
let folderAsked: Promise<string | null> | null = null;
export function claudeFolder(): Promise<string | null> {
   folderAsked ??= loadBoard().then(
      (got) => got.folder,
      () => {
         folderAsked = null;
         return null;
      }
   );
   return folderAsked;
}

/** The next look is due: ask for it instead of showing an old list. */
export const isOld = (board: CloseBoard, now: number) => !(Date.parse(board.nextAt) + 10 * 60_000 > now);

/**
 * Opens Claude on this admin's own computer with the job typed in; they press send. The link carries the person's
 * number in our database and nothing else about them: a link can end up in a history. How to do it stands in a file on
 * that computer.
 */
export const claudeLink = (folder: string, userId: string) =>
   `claude://code/new?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(
      `Get this person unstuck: https://moodeng.app/admin/user/${userId} (user id ${userId}). ` +
         `Follow ${folder}/.claude/skills/get-unstuck/SKILL.md step by step. ` +
         'Find out what holds them up, check their papers, and write the message that tells them what is going on and asks for what is missing. ' +
         'Do all of it without asking me on the way. Only show me the message before it goes out, and send it when I say yes.'
   )}`;

/** The same for everybody. How to do it stands in a file on that computer, so the link holds no name and no number of a person. */
export const claudeAllLink = (folder: string) =>
   `claude://code/new?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(
      'Get everyone on our list "Who is close to a loan" to finish. ' +
         `Follow ${folder}/.claude/skills/finish-everyone/SKILL.md step by step. ` +
         'Read each person first, write to each one in your own words, and show me all the messages in one list. ' +
         'Send nothing before I say yes.'
   )}`;
