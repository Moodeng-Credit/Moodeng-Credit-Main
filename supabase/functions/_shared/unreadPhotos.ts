// A photo we can't read blocks the whole send (George, 2026-12-22: "never skip photos... sometimes people send us
// unreadable photos on purpose, if it is unreadable it should block it and say send again").
//
// Before: the photos of one send were read one by one and an unreadable one was left out without a word, so one good photo
// of two passed as the whole paper. The same for a scanned PDF or a photo type we can't open next to good files.
//
//   switch   telegram_bot_settings.unread_photo_blocks = 'on'. Anything else, or no row = off = as before.
//   on       a photo the reader can't read is read once more; still unreadable = the whole send is refused and asked for
//            again (resend_reason 'unreadable'). A PDF or a photo type we can't open is refused the same way.
//            A clear photo that is not proof of income (a home screen, an ID) or shows only part of a paper refuses
//            nothing: the team gets a line, and part of a paper never gets an automatic yes.
//
// Why a switch: one wrong "can't read it" refuses a whole send, so papers are tried first with kyc-cross-check
// {"income_doc_read_dry": …} (incomeDocDry.ts), which says what it would do to each photo.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export const UNREAD_PHOTOS_KEY = 'unread_photo_blocks';
export const unreadPhotosOn = (rows: unknown): boolean =>
   String(
      (Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === UNREAD_PHOTOS_KEY)?.value ??
         ''
   )
      .trim()
      .toLowerCase() === 'on';
/** The reader's option from the setting itself, for a caller that has no settings loaded. Unreadable setting = off. Never throws. */
export const refuseUnreadFor = async (svc: Pick<SupabaseClient, 'from'>): Promise<{ refuseUnread?: true }> => {
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('key, value').in('key', [UNREAD_PHOTOS_KEY]);
      return !error && unreadPhotosOn(data) ? { refuseUnread: true } : {};
   } catch {
      return {};
   }
};

/** The reader's own words for a picture it could not make out. */
const CANT_READ =
   /blur|out of focus|pixelat|illegible|unreadable|unclear|glare|too (dark|small|faint|bright|low)|low[- ]?(quality|resolution|res\b)|(not|in)[- ]?(legible|readable|clear enough)|(can ?not|can['’]?t|could not|couldn['’]?t|unable to|impossible to) (be |clearly |reliably )*(read|made? out)/i;
const NOTHING_ON_IT = /\bblank\b|\bempty (image|photo|picture|page)\b|(all|completely|entirely|fully|solid) (black|white|dark)/i;

/** The statement step's own words for a page it did read (statementRead STATEMENT_NOTE); a page with no dates has its own rule there. */
const NO_DATES = /^\s*nodate\s*:/i;
const NAMED = /^\s*(home|receipt|qr|id|payslip|bill|other)\s*:/i;

/** The first words about a photo that is no paper, without what they say of something behind it ("an unreadable certificate in the background"). */
const ofThePhoto = (why: string): string =>
   why
      .replace(NAMED, '')
      .split(/[;.\n]/)[0]
      .split(/,|\band\b|\bwith\b/i)
      .filter((part) => !/\bbackground\b|\bon the wall\b/i.test(part))
      .join(',');

type Read = { readable: boolean; unreadable_reason: string | null; doc_type: string };
/**
 * Could this picture not be read, as opposed to read and found not to be proof, or showing only part of a paper? The
 * reader's words decide. For a photo that is no paper only its first words count: a shop photo with a permit "too small
 * to read" on the wall is a clear photo (two real sends would have been refused wrongly, tried 2026-12-22).
 * `pdfPage`: a blank page in a scanned PDF is normal. Pure.
 */
export const photoUnread = (doc: Read, pdfPage = false): boolean => {
   if (doc.readable) return false;
   const why = (doc.unreadable_reason ?? '').trim();
   if (NOTHING_ON_IT.test(why)) return !pdfPage;
   if (NO_DATES.test(why)) return false;
   return !why || CANT_READ.test(doc.doc_type === 'other' ? ofThePhoto(why) : why);
};
/** The team's reason. "cannot be read" also makes the statement step call it unreadable (statementRead BLUR). Pure. */
export const unreadReason = (page: number, pages: number, why: string | null): string =>
   `${pages > 1 ? `photo ${page} of ${pages}` : 'the photo'} cannot be read${why ? ` (${why.slice(0, 160)})` : ''}. Nothing was counted: ask for it again.`;
/** A clear photo that was not counted. `paper`: part of a real paper (half a payslip), so a person looks before any yes. */
export type LeftOut = { page: number; what: string; paper?: true };
/** The team's line about them. Pure. */
export const leftOutLine = (left: ReadonlyArray<LeftOut>): string =>
   `Not counted: ${left.map((l) => `photo ${l.page} (${l.what.slice(0, 120)})`).join('; ')}.`;
