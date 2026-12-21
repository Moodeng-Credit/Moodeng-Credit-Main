// The second read of a name (George, 2026-12-18: our reader wrote LIMA S VELLAR for a payslip that says LINA S VILLAR).
// When the name on a photo is not the name on their ID, DeepSeek's text reader copies the words off the same photo and the
// code below looks for the name in them. Nobody is asked whose paper it is on one read.
import { readPhotoText, type PhotoReader, photosIn } from './gamblingBackupRead.ts';
import { isName, nameLevel } from './nameLevel.ts';
import { nameWords } from './ownName.ts';
import type { NameRead } from './paperChecks.ts';
import type { GamblingFile } from './statementGambling.ts';

const LABEL = /\b(?:employee(?:'s)?\s+name|name\s+of\s+employee|account\s+name|account\s+holder|customer\s+name|full\s+name|payee|pangalan|nama|name)\b\s*[:\-–]?\s*/i;
/** Where the next box on the line starts. */
const NEXT_BOX = /[:;|\d]|\b(?:employee|emp|id|no|position|designation|department|dept|division|station|period|date|account|acct|tin|sss|branch|address|salary|month)\b/i;
/** A name printed for someone else: whoever signed or paid. */
const NOT_THEIRS = /\b(?:company|employer|bank|branch|school|station|prepared|approved|certified|checked|noted|signed|file|user)\b/i;

/** The names printed next to a "Name" label, in order. Pure. */
export const labelledNames = (lines: readonly string[]): string[] =>
   lines.flatMap((line, i) => {
      const m = LABEL.exec(line);
      if (!m || NOT_THEIRS.test(line.slice(0, m.index + m[0].length))) return [];
      const after = line.slice(m.index + m[0].length);
      const box = (s: string) => s.split(NEXT_BOX)[0].trim();
      const name = box(after) || (after.trim() ? '' : box(lines[i + 1] ?? ''));
      return isName(name) && nameWords(name).length <= 7 ? [name] : [];
   });

/** Is this name on any line, spelled right? Two of its words at least, next to each other. */
const printed = (lines: readonly string[], name: string): string | null => {
   for (const line of lines) {
      if (NOT_THEIRS.test(line)) continue;
      const w = line.split(/\s+/).filter((x) => /\p{L}/u.test(x));
      for (let size = 4; size >= 2; size--)
         for (let i = 0; i + size <= w.length; i++) {
            const part = w.slice(i, i + size).join(' ');
            const whole = nameWords(part);
            if (whole.length >= 2 && whole.every((x) => !x.masked && nameWords(name).some((o) => o.letters === x.letters)) && nameLevel(part, name) === 'same') return part;
         }
   }
   return null;
};

/** What the second read says about the name the first one saw. Pure. */
export const settleName = (lines: readonly string[], first: string, idName: string): NameRead => {
   const labelled = labelledNames(lines);
   const own = labelled.find((n) => nameLevel(n, idName) === 'same');
   if (own) return { first, second: own, says: 'theirs' };
   const other = labelled.find((n) => nameLevel(n, idName) === 'different' && ['same', 'close'].includes(nameLevel(n, first) ?? ''));
   if (other) return { first, second: other, says: 'other' };
   if (labelled.length) return { first, second: labelled[0], says: 'unsure' };
   const theirs = printed(lines, idName);
   const holder = printed(lines, first);
   if (theirs && !holder) return { first, second: theirs, says: 'theirs' };
   if (holder && !theirs && nameLevel(first, idName) === 'different') return { first, second: holder, says: 'other' };
   return { first, second: null, says: 'unsure' };
};

/** The longest one second look may take, and the most photos it reads. */
export const SECOND_NAME_MS = 30_000;
const PHOTOS = 3;
/**
 * Reads the name again. Null = no second look: the name already matches, there is nothing to compare, or the paper is a
 * PDF with real text in it (its letters were copied, not read off a photo). Never throws.
 */
export async function readNameAgain(
   o: { holder: string | null | undefined; docType: string | null; idName: string | null | undefined; files: readonly GamblingFile[]; passwords?: Record<string, string> | null },
   reader: Omit<PhotoReader, 'deadline'> & { deadline?: number }
): Promise<NameRead | null> {
   const level = nameLevel(o.holder, o.idName);
   if (!o.holder || !o.idName || !level || level === 'same' || o.docType === 'business_permit' || o.docType === 'other') return null;
   const unsure: NameRead = { first: o.holder, second: null, says: 'unsure' };
   try {
      const deadline = reader.deadline ?? Date.now() + SECOND_NAME_MS;
      const { photos } = await photosIn(o.files, o.passwords);
      if (!photos.length) return null;
      let last = unsure;
      for (const photo of photos.slice(0, PHOTOS)) {
         const text = await readPhotoText(photo, { ...reader, deadline });
         const said = settleName(text.lines, o.holder, o.idName);
         if (said.says !== 'unsure') return said;
         if (said.second) last = said;
      }
      return last;
   } catch (err) {
      console.warn('second name read failed', err instanceof Error ? err.message : String(err));
      return unsure;
   }
}

/** The read with the name put right, when the second look says it is theirs after all. Pure. */
export const withSecondName = <D extends { holder_name: string | null }>(doc: D, read: NameRead | null): D & { name_read?: NameRead } =>
   read ? { ...doc, ...(read.says === 'theirs' && read.second ? { holder_name: read.second } : {}), name_read: read } : doc;
