// The backup reader for gambling photos (George 2026-12-17: "Yes, build it"): what it saw, and the words for it.
//
// Gemini reads every photo for gambling. When it can't (Google out of credit, busy, or the photo will not read), the
// photo is read by DeepSeek's text reader (gamblingBackupRead.ts). That reader only copies words, so it finds names on
// the team's list and nothing else, and it can drop or misread a word. So:
//   - what it finds is a 🎰 line for the team. Never an automatic turn-down, and nothing is asked of the borrower;
//   - "it saw no name" is not "no gambling": there is still no automatic ✅, and Gemini reads the photo again later;
//   - a photo it can't read either still says "couldn't be checked".
//
// That is why it has its own place on the grade (grade.gambling_backup) and never touches grade.gambling, the only
// part that can turn somebody down by itself (preScreeningAsk.gamblingNotFit).
//
// The 30-day money history and proof of income have the same reader and the same rules (George 2026-12-17: "Yes, add
// it"). There a photo's read is a PhotoCheck and what this reader saw is its `backup` (backupOnly below): a "may be
// betting, please look" for the team, and the photo stays "couldn't be checked".
//
// Pure, no imports but types: the grade, the retry, the team card and the red flags use the same rules.
import type { LatePapers } from './latePapers.ts';
import type { LeftOut, LeftOutFile } from './leftOutPhotos.ts';

/** ok = every photo in it was read; names = on the team's list; tries = runs that started on it. */
export type BackupMark = { ok: boolean; names?: string[]; tries: number };
/** `history` = the history sent with the pre-screening; `files` = left-out photos and papers sent later, by path. */
export type GamblingBackup = { at: string; history?: BackupMark; files?: Record<string, BackupMark> };
export const BACKUP_MAX_TRIES = 3;

export type BackupBits = {
   gambling?: { count?: number; names?: Array<{ name: string }>; error?: string | null } | null;
   left_out_photos?: LeftOut | null;
   late_papers?: LatePapers | null;
   gambling_backup?: GamblingBackup | null;
};

/** Gemini could not read it and found nothing on it. One with a password is another story (they were asked for a copy). */
export const openMark = (f: LeftOutFile): boolean => !f.ok && !f.locked && !f.names?.length && !f.ai?.length;
export const openHistory = (g: BackupBits | null | undefined): boolean => Boolean(g?.gambling?.error) && !g?.gambling?.count;

export const HISTORY = 'history';
/** Everything Gemini could not read: 'history', then the paths of the single files. Pure. */
export const openParts = (g: BackupBits | null | undefined): string[] => [
   ...(openHistory(g) ? [HISTORY] : []),
   ...new Set([...(g?.left_out_photos?.files ?? []), ...(g?.late_papers?.files ?? [])].filter(openMark).map((f) => f.path))
];
export const markOf = (b: GamblingBackup | null | undefined, part: string): BackupMark | undefined =>
   part === HISTORY ? b?.history : b?.files?.[part];

/** What is left for the backup reader, fewest tries first. Done = read, or a name was found (the team has its answer). Pure. */
export const backupParts = (g: BackupBits | null | undefined): string[] => {
   const tries = (p: string) => markOf(g?.gambling_backup, p)?.tries ?? 0;
   return openParts(g)
      .filter((p) => {
         const m = markOf(g?.gambling_backup, p);
         return !m?.ok && !m?.names?.length && tries(p) < BACKUP_MAX_TRIES;
      })
      .sort((a, b) => tries(a) - tries(b));
};
/** Is there nothing left that neither of them has read? Pure. */
export const backupCovers = (g: BackupBits | null | undefined): boolean =>
   !g?.left_out_photos?.no_list &&
   openParts(g).every((p) => markOf(g?.gambling_backup, p)?.ok || markOf(g?.gambling_backup, p)?.names?.length);

const uniq = (v: string[]) => [...new Set(v)];
/** A new mark over the earlier one: what was found stays found. Pure. */
export const mergeBackup = (
   before: GamblingBackup | null | undefined,
   now: Record<string, { ok: boolean; names: string[] }>,
   at: string
): GamblingBackup => {
   const out: GamblingBackup = { ...(before ?? {}), at };
   for (const [part, r] of Object.entries(now)) {
      const was = markOf(before, part);
      const names = uniq([...(was?.names ?? []), ...r.names]).slice(0, 5);
      const mark: BackupMark = { ok: r.ok || Boolean(was?.ok), ...(names.length ? { names } : {}), tries: (was?.tries ?? 0) + 1 };
      if (part === HISTORY) out.history = mark;
      else out.files = { ...(out.files ?? {}), [part]: mark };
   }
   return out;
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The same for the photos of a money history or a proof of income (statementGambling.PhotoCheck). Pure. */
export const backupOnly = (c: { listed: ReadonlyArray<{ name: string }>; ai: readonly string[]; backup?: { names: string[] } | null }): string[] => {
   const known = new Set([...c.listed.map((n) => n.name), ...c.ai].map(key));
   return uniq(c.backup?.names ?? []).filter((n) => !known.has(key(n)));
};
/** Listed names the backup reader saw that Gemini has not found itself. Pure. */
export const backupNames = (g: BackupBits | null | undefined): string[] => {
   const b = g?.gambling_backup;
   if (!b) return [];
   const files = [...(g?.left_out_photos?.files ?? []), ...(g?.late_papers?.files ?? [])];
   const known = new Set(
      [...(g?.gambling?.names ?? []).map((n) => n.name), ...files.flatMap((f) => [...(f.names ?? []), ...(f.ai ?? [])])].map(key)
   );
   return uniq([b.history, ...Object.values(b.files ?? {})].flatMap((m) => m?.names ?? [])).filter((n) => !known.has(key(n)));
};

/** The marks with the files the backup reader has read taken out of "couldn't be checked". Pure. */
export const withoutBackupRead = <T extends { files: LeftOutFile[] }>(
   l: T | null | undefined,
   b: GamblingBackup | null | undefined
): T | null => (l ? { ...l, files: l.files.map((f) => (openMark(f) && b?.files?.[f.path]?.ok ? { ...f, ok: true } : f)) } : null);
/** The history's result, without its "not read" when the backup reader has read it. Pure. */
export const historyAfterBackup = <T extends NonNullable<BackupBits['gambling']>>(
   g: T | null | undefined,
   b: GamblingBackup | null | undefined
): T | null | undefined => (g && openHistory({ gambling: g }) && b?.history?.ok ? { ...g, error: null } : g);

/**
 * What the team reads, without the emoji; null = it read nothing that matters now. The second one says "couldn’t" on
 * purpose: the admin scorecard takes a 🎰 line with that word as "not fully checked", not as a find. Pure.
 */
export const backupWords = (g: BackupBits | null | undefined): string | null => {
   const names = backupNames(g);
   if (names.length) return `Our backup reader saw ${names.slice(0, 4).join(', ')} on their photos. Open the photos and look`;
   if (!openParts(g).some((p) => markOf(g?.gambling_backup, p)?.ok)) return null;
   return 'Our main AI couldn’t read their photos. The backup reader did, and saw no name from our betting list. It can’t spot a site that isn’t on the list, so look before you say yes';
};
/** The same as a flag on the grade: it stops the automatic ✅ (plainRedFlags). Pure. */
export const backupFlag = (g: BackupBits | null | undefined): string | null => {
   const words = backupWords(g);
   return words ? `🎰 ${words}` : null;
};

/**
 * The one post after the backup reader ran: a find, or everything is read now. Null = nothing new to say (the card
 * already says what couldn't be checked). Pure.
 */
export const backupText = (name: string, before: BackupBits, now: BackupBits): string | null => {
   const had = new Set(backupNames(before).map(key));
   const found = backupNames(now).filter((n) => !had.has(key(n)));
   const end = 'The score did not change and nothing was decided. Your call: ✅ or ❌ on the card.';
   if (found.length)
      return [
         `🎰 ${name}: our main AI could not read all their photos, so the backup reader did. It saw ${found.slice(0, 4).join(', ')} on them.`,
         'It can misread a word. Open the photos in Admin and look.',
         end
      ].join('\n');
   if (!openParts(now).length || !backupCovers(now) || backupCovers(before) || backupNames(now).length) return null;
   return [
      `🔎 ${name}: our main AI could not read all their photos, so the backup reader did. It saw no name from our betting list.`,
      'It can’t spot a betting site that isn’t on the list, so look at the photos before you say yes. Our main AI reads them again when it can.',
      end
   ].join('\n');
};
