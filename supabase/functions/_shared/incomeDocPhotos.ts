// Proof of income: the photos of a money history, read line by line for betting (2026-12-16).
//
// incomeDocs.gamblingInSend looks at the ROWS the amount reader (DeepSeek) copied. On photos that reader can drop or
// misread a name, so a listed betting site printed on a screenshot could pass as "No gambling ✅". Now the photos in a
// send also get the Gemini line read pre-screening uses (statementGambling.checkPhotosForGambling). This file turns
// what came back into the send's flags:
//   a listed name on a photo  → the same red 'gambling' flag as one in the rows, so the same rule runs on it
//                               (incomeDocGambling.ts: turned down automatically);
//   only the AI calls it betting, or only a general word is printed ("casino": it can be a shop or a surname)
//                             → 'gambling_maybe': the team looks, no automatic reject and no automatic approval;
//   the photos could not be read → 'gambling_not_checked': said to the team, and no automatic approval.
// The two orange ones are not the borrower's doing (or not known yet), so they take no points off the score.
// Pure: incomeDocs.ts imports it.
import type { CheckSection, Flag } from './incomeDocs.ts';
import { GAMBLING_GENERIC } from './intakeInterviewSignals.ts';
import type { PhotoCheck } from './statementGambling.ts';

export const GAMBLING_MAYBE_FLAG = 'gambling_maybe';
export const GAMBLING_UNCHECKED_FLAG = 'gambling_not_checked';
/** Orange, for a person to look at; never a point off the score. */
export const GAMBLING_HOLD_FLAGS: ReadonlySet<string> = new Set([GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG]);
/** On the team's post when the borrower answered our questions and the photos are still open. */
export const PHOTOS_OPEN_LINE = 'The photos weren’t checked for gambling, or may show some. Please look at them before you approve.';
/** Does one of them hold this send from approving itself? Pure. */
export const gamblingHeld = (flags: ReadonlyArray<Pick<Flag, 'code'>> | null | undefined): boolean =>
   (flags ?? []).some((f) => GAMBLING_HOLD_FLAGS.has(f.code));

/**
 * The rows' flag (or null) and the photo read, together. Pure.
 *   red    = the one 'gambling' flag for the send, or null;
 *   hold   = the orange flags;
 *   photos = were the photos checked? null = there were none to check, or this is not a money history.
 * `history`: the amount reader saw a money history. When it did not (a payslip) but this read copied betting lines from
 * a photo, one of the two is wrong about what the photo is: that is for the team, never an automatic reject.
 * `rowsFromPhotos`: rows the amount reader found when every file was a photo. Rows there but not one line in this read
 * means it saw nothing, so that is not a check.
 */
export const photoFindings = (
   rows: Flag | null,
   photo: PhotoCheck | null,
   o: { redCode: string; history: boolean; rowsFromPhotos: number }
): { red: Flag | null; hold: Flag[]; photos: 'checked' | 'not_checked' | null } => {
   if (!photo) return { red: rows, hold: [], photos: null };
   if (!o.history) {
      const seen = [...photo.listed.map((n) => n.name), ...photo.ai].slice(0, 3);
      return {
         red: rows,
         hold: seen.length ? [{ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: `🎰 A photo in this send may show betting: ${seen.join(', ')}. Please look at it.` }] : [],
         photos: null
      };
   }
   const ok = photo.ok && !(o.rowsFromPhotos > 0 && photo.lines === 0);
   // A name already in the rows' line is not said twice. A general word alone never turns anyone down.
   const unsaid = photo.listed.filter((n) => !rows?.detail.includes(n.name));
   const general = (n: { name: string }) => GAMBLING_GENERIC.includes(n.name.toLowerCase());
   const extra = unsaid.filter((n) => !general(n));
   const maybe = [...unsaid.filter(general).map((n) => `“${n.name}”`), ...photo.ai];
   const names = extra
      .slice(0, 3)
      .map((n) => `${n.name} ${n.count}`)
      .join(', ');
   const count = extra.reduce((s, n) => s + n.count, 0);
   const red: Flag | null = !extra.length
      ? rows
      : rows
        ? { ...rows, detail: `${rows.detail} Also read on the photos: ${names}.` }
        : { code: o.redCode, severity: 'red', detail: `🎰 Gambling in the history: ${count} line${count === 1 ? '' : 's'} read on the photos (${names}${extra.length > 3 ? ', …' : ''}).` };
   const hold: Flag[] = [];
   if (maybe.length)
      hold.push({ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: `🎰 May be betting, not on our list: ${maybe.slice(0, 3).join(', ')}. Please look at the photos.` });
   // Betting was found anyway: that decides, whatever was left unread.
   if (!ok && !red)
      hold.push({
         code: GAMBLING_UNCHECKED_FLAG,
         severity: 'orange',
         detail: 'The photos couldn’t be checked for gambling (our check failed, nothing the borrower did). Please look at them yourself.'
      });
   return { red, hold, photos: ok ? 'checked' : 'not_checked' };
};

/** The photos part of the "No gambling" check: a ✅ only when they were read. Pure. */
export const withPhotoNotes = (check: CheckSection, f: { hold: Flag[]; photos: 'checked' | 'not_checked' | null }): CheckSection => {
   if (!f.photos) return check;
   const notes = [...check.notes, ...f.hold.map((x) => x.detail)];
   return { ...check, status: check.status === 'pass' && f.hold.length ? 'warn' : check.status, notes, photos: f.photos };
};

/**
 * A saved history send whose photos were never read line by line (sent before this check, or the read failed). Pure.
 */
export const photosLeftUnchecked = (
   files: ReadonlyArray<{ mime?: string | null; name?: string | null; path?: string | null }> | null | undefined,
   checks: ReadonlyArray<Pick<CheckSection, 'key' | 'photos'>> | null | undefined,
   key: string
): boolean =>
   (files ?? []).some((f) => /^image\//i.test(f.mime ?? '') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.path ?? f.name ?? '')) &&
   (checks ?? []).find((c) => c.key === key)?.photos !== 'checked';

/** What `p` gives, or null when it takes longer than `ms`. `p` must never reject. */
export const within = async <T>(p: Promise<T>, ms: number): Promise<T | null> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
   });
   const got = await Promise.race([p, late]);
   clearTimeout(timer);
   return got;
};
