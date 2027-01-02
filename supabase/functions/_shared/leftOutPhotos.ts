// Photos sent during the sign-up questions that are NOT in the final send (2026-12-16).
//
// The grade reads the files of the final answers. A photo that was sent and then replaced by another one, or whose card
// was saved as skipped afterwards, stays in the person's folder and was never looked at for gambling: someone could send
// a history with betting on it, be asked about it, and swap it for a clean one. Now the grade looks in the folder too,
// and reads what was left out with the same line-by-line check (statementGambling.ts).
//
// What a find does: a 🎰 line for the team and no automatic ✅. Never an automatic turn-down: a photo that was taken out
// again may be somebody else's account, sent by mistake, so a person looks at it. The borrower is told nothing.
//
// The reading itself is in leftOutRead.ts. Pure, no imports: the grade, the team card and the admin page use the same words.
//
// Not looked at: files of the 30-day history step (same folder, read and marked when they are sent:
// statementRead.ts), bills, and the same picture sent twice.

/** The cards that take a history or a pay paper (intakeRead.ts); a bill is never a history. */
const CARDS = /^intake-(proof|gcash|extra)-/;
/** At most this many files and bytes next to a grade (its videos are in memory too). What is past it is said to be unread. */
export const LEFT_OUT_MAX_FILES = 8;
export const LEFT_OUT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * One left-out file's mark: ok = every line was read; names = on the team's list; ai = names only the AI calls betting;
 * locked = a PDF with a password (they were asked for another copy at the time: nothing to say about it);
 * waits = it waits for Claude's batch (claudeLine.ts), so nothing is known yet: never saved, the whole run waits with it.
 */
export type LeftOutFile = { path: string; ok: boolean; names?: string[]; ai?: string[]; locked?: true; waits?: true };
/** `unread` = left-out files past the limit below; `no_list` = their folder could not be opened, so nobody knows whether there are any. */
export type LeftOut = { files: LeftOutFile[]; unread: number; no_list?: true };

export type StoredFile = { name: string; created_at?: string | null; metadata?: { size?: number; mimetype?: string; eTag?: string } | null };

/**
 * Which files of the folder were left out, newest first: sent on a history / pay card, not in `known` (the final send and
 * the 30-day history step), and not a second copy of a file already counted, nor the copy we saved ourselves of a PDF we
 * opened (lockedPdfs.openPathOf): the PDF itself is read. Pure.
 */
export const leftOutOf = (folder: readonly StoredFile[], token: string, known: ReadonlySet<string>): { read: StoredFile[]; unread: number } => {
   const print = (f: StoredFile) => (f.metadata?.eTag ? `${f.metadata.eTag}:${f.metadata.size ?? ''}` : null);
   const seen = new Set(folder.filter((f) => known.has(`${token}/${f.name}`)).map(print));
   const left: StoredFile[] = [];
   const here = new Set(folder.map((f) => f.name.toLowerCase()));
   const ourCopy = (name: string) => {
      const of = name.toLowerCase().replace(/\.open\.pdf$/, '');
      return of !== name.toLowerCase() && (here.has(`${of}.pdf`) || here.has(of));
   };
   for (const f of [...folder].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))) {
      if (!CARDS.test(f.name) || known.has(`${token}/${f.name}`) || ourCopy(f.name)) continue;
      const p = print(f);
      if (p && seen.has(p)) continue;
      seen.add(p);
      left.push(f);
   }
   const read: StoredFile[] = [];
   let bytes = 0;
   for (const f of left) {
      const size = f.metadata?.size ?? 0;
      if (read.length >= LEFT_OUT_MAX_FILES || bytes + size > LEFT_OUT_MAX_BYTES) continue;
      bytes += size;
      read.push(f);
   }
   return { read, unread: left.length - read.length };
};

const uniq = (v: string[]) => [...new Set(v)];

/**
 * A new mark over an earlier one for the same file: what was found once stays found, also when this read failed or saw
 * less. Pure.
 */
export const mergeLeftOut = (now: LeftOutFile, earlier: LeftOutFile | undefined): LeftOutFile => {
   const names = uniq([...(now.names ?? []), ...(earlier?.names ?? [])]);
   const ai = uniq([...(now.ai ?? []), ...(earlier?.ai ?? [])]).filter((n) => !names.includes(n));
   return { path: now.path, ok: now.ok, ...(names.length ? { names } : {}), ...(ai.length ? { ai } : {}), ...(now.locked ? { locked: true as const } : {}), ...(now.waits ? { waits: true as const } : {}) };
};

/** What the team reads, without the emoji: what was found, else what could not be checked; null = nothing to say. Pure. */
export const leftOutWords = (l: LeftOut | null | undefined): string | null => {
   if (!l) return null;
   const names = uniq(l.files.flatMap((f) => f.names ?? []));
   const ai = uniq(l.files.flatMap((f) => f.ai ?? [])).filter((n) => !names.includes(n));
   const where = 'a photo they sent during sign-up and then left out';
   if (names.length) return `Gambling on ${where}: ${names.slice(0, 3).join(', ')}. Open it in their files and decide`;
   if (ai.length) return `May be betting on ${where}: ${ai.slice(0, 3).join(', ')}. Open it in their files and look`;
   const open = l.files.filter((f) => !f.ok && !f.locked).length + l.unread;
   if (!open) return l.no_list ? 'Couldn’t check whether they left out a photo they sent during sign-up' : null;
   return `${open === 1 ? 'A photo' : `${open} photos`} they sent during sign-up and then left out couldn’t be checked for gambling`;
};
/** The same as a flag on the grade: it stops the automatic ✅ (plainRedFlags). Pure. */
export const leftOutFlag = (l: LeftOut | null | undefined): string | null => {
   const words = leftOutWords(l);
   return words ? `🎰 ${words}` : null;
};
