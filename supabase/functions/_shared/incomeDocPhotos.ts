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
// A photo Gemini could not read also goes to the backup reader (gamblingBackupRead.photoBackup). What that one finds is
// 'gambling_maybe' NEXT TO 'gambling_not_checked': never red, so it can turn nobody down, and "it saw nothing" is never
// "checked". The AI opinion is not told about it either (flagsForOpinion): its questions go to the borrower.
// The two orange ones are not the borrower's doing (or not known yet), so they take no points off the score.
// Pure: incomeDocs.ts imports it.
import { backupOnly } from './gamblingBackup.ts';
import type { CheckSection, Flag } from './incomeDocs.ts';
import { GAMBLING_GENERIC } from './intakeInterviewSignals.ts';
import { biggestBet } from './betSize.ts';
import { betNamedIn } from './freetimeGambling.ts';
import type { PhotoCheck } from './statementGambling.ts';
import { GCASH_LIST_GAPS } from './balanceOrder.ts';
import { NOT_LOOKED } from './notLooked.ts';
import { MADE_UP_FLAG } from './paperFake.ts';
import { isWebPayFind } from './webPays.ts';

export const GAMBLING_MAYBE_FLAG = 'gambling_maybe';
export const GAMBLING_UNCHECKED_FLAG = 'gambling_not_checked';
/** Orange, for a person to look at; never a point off the score. */
export const GAMBLING_HOLD_FLAGS: ReadonlySet<string> = new Set([GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG]);
const NOT_CHECKED = 'The photos couldn’t be checked for gambling (our check failed, nothing the borrower did). Please look at them yourself.';
/** The backup reader read them all and saw no name: still not checked, it only knows the names on our list. */
const NOT_CHECKED_BACKUP_CLEAN =
   'The photos couldn’t be checked for gambling by our main AI (nothing the borrower did). Our backup reader saw no name from our list on them, but it can’t spot other sites. Please look at them yourself.';
const BACKUP_SAW = '🎰 Our backup reader saw ';
/** Is this flag a find of the backup reader? Pure. */
export const isBackupFind = (f: Pick<Flag, 'code' | 'detail'>): boolean => f.code === GAMBLING_MAYBE_FLAG && f.detail.startsWith(BACKUP_SAW);
// samplePaper.ts SAMPLE_LOOK_FLAG, by its word: that file loads the readers, and this one is imported by them.
const SAMPLE_LOOK = 'sample_paper_look';
// changedNumbers.ts NUMBERS_MARK, for the same reason.
const NUMBERS_LOOK = 'A number looks changed: ';
/**
 * The flags as the AI opinion gets them: without anything from the backup reader, so exactly as if there were none. What
 * the opinion asks is sent to the borrower, and a word this reader may have misread is for the team only. The same for
 * “Web Pay” paid again and again (webPays.ts), for a date or address that can't be real (paperFake.ts), for
 * words that may say it is a sample, for a look that got no answer (notLooked.ts), and for what GCash's own list leaves out (balanceOrder.ts): nothing about those is asked of the borrower. Pure.
 */
export const flagsForOpinion = <T extends Flag[] | null | undefined>(flags: T): T =>
   (flags ? flags.filter((f) => !isBackupFind(f) && !isWebPayFind(f) && f.code !== MADE_UP_FLAG && f.code !== SAMPLE_LOOK && !NOT_LOOKED.has(f.code) && f.code !== GCASH_LIST_GAPS && !f.detail.startsWith(NUMBERS_LOOK)).map((f) => (f.code === GAMBLING_UNCHECKED_FLAG ? { ...f, detail: NOT_CHECKED } : f)) : flags) as T;
/**
 * The same photos checked again: a name the backup reader saw the first time, or one they told us themselves, stays, also when Gemini now finds nothing
 * (a person looks at it). Not when betting is found for certain: that decides. Pure.
 */
export const keepBackupFinds = <T extends { red: Flag | null; hold: Flag[] }>(now: T, before: readonly Flag[]): T =>
   now.red ? now : { ...now, hold: [...now.hold, ...before.filter((f) => (isBackupFind(f) || isSaidBet(f) || isWebPayFind(f)) && !now.hold.some((h) => h.detail === f.detail))] };
/** Their own answer names a betting site (freetimeGambling.betNamedIn): a mark for the team that a second look at the photos
 *  never takes away. */
export const SAID_BET = '🎰 They told us a betting site themselves:';
export const isSaidBet = (f: Pick<Flag, 'code' | 'detail'>): boolean => f.code === GAMBLING_MAYBE_FLAG && f.detail.startsWith(SAID_BET);
/** The mark for the first answer that names one, or null. Orange: no automatic yes, and never an automatic no. Pure. */
export const saidBetFlag = (answers: ReadonlyArray<string | null | undefined>, merchants: readonly string[]): Flag | null => {
   for (const answer of answers) {
      const name = betNamedIn(answer, merchants);
      if (name) return { code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: `${SAID_BET} ${name}. They wrote “${String(answer).replace(/\s+/g, ' ').trim().slice(0, 160)}”. Please ask how much and how often.` };
   }
   return null;
};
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
   // The rows and the photo read are the same history twice: the bigger amount counts (betSize.ts).
   const bet = biggestBet([rows?.bet, extra.length || rows ? photo.bet : null]);
   const seen: Flag | null = !extra.length
      ? rows && bet
         ? { ...rows, bet }
         : rows
      : rows
        ? { ...rows, ...(bet ? { bet } : {}), detail: `${rows.detail} Also read on the photos: ${names}.` }
        : { code: o.redCode, severity: 'red', ...(bet ? { bet } : {}), detail: `🎰 Gambling in the history: ${count} line${count === 1 ? '' : 's'} read on the photos (${names}${extra.length > 3 ? ', …' : ''}).` };
   // Found, but not on every photo: the amount is not all there is, and the late read (latePaperPhotos.ts) counts again.
   const red: Flag | null = seen && !ok ? { ...seen, detail: `${seen.detail} Not every photo could be read, so it can be more.` } : seen;
   const hold: Flag[] = [];
   if (maybe.length)
      hold.push({ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: `🎰 May be betting, not on our list: ${maybe.slice(0, 3).join(', ')}. Please look at the photos.` });
   // Betting was found anyway: that decides, whatever was left unread.
   if (!ok && !red) {
      const saw = backupOnly(photo);
      if (saw.length)
         hold.push({ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: `${BACKUP_SAW}${saw.slice(0, 3).join(', ')} on the photos. It can misread a word: please open them and look.` });
      hold.push({ code: GAMBLING_UNCHECKED_FLAG, severity: 'orange', detail: photo.backup?.ok && !saw.length ? NOT_CHECKED_BACKUP_CLEAN : NOT_CHECKED });
   }
   return { red, hold, photos: ok ? 'checked' : 'not_checked' };
};

/** The photos part of the "No gambling" check: a ✅ only when they were read. Pure. */
export const withPhotoNotes = (check: CheckSection, f: { hold: Flag[]; photos: 'checked' | 'not_checked' | null }): CheckSection => {
   if (!f.photos) return check;
   const notes = [...check.notes, ...f.hold.map((x) => x.detail)];
   return { ...check, status: check.status === 'pass' && f.hold.length ? 'warn' : check.status, notes, photos: f.photos };
};

/** The “No gambling” check next to “Web Pay” paid again and again (webPays.ts): its line is there, and never a ✅. Pure. */
export const withWebPayNote = (check: CheckSection, flags: ReadonlyArray<Pick<Flag, 'code' | 'detail'>>): CheckSection => {
   const web = flags.find(isWebPayFind);
   if (!web || check.notes.includes(web.detail)) return check;
   return { ...check, status: check.status === 'pass' ? 'warn' : check.status, notes: [...check.notes, web.detail] };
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
