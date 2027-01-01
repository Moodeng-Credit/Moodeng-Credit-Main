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

/** What a picture shows when it is no paper at all: somebody, a place, a thing. app_private.read_kind has the same two lists (its 'photo'). */
const A_PICTURE_OF =
   /\b(selfies?|persons?|people|man|woman|men|women|boy|girl|child|children|baby|faces?|portrait|avatar|silhouette|cartoon|drawing|rooms?|bedroom|shops?|stores?|kitchen|house|building|street|landscape|scenery|sky|floor|ceiling|wall|objects?|furniture|food|meal|dogs?|cats?|pets?|animals?|plants?|flowers?|cars?|motorcycles?|vehicles?)\b/i;
const A_PAPER_OR_SCREEN =
   /\b(pay ?slips?|statements?|histor(y|ies)|receipts?|bills?|invoices?|cards?|ids?|certificates?|documents?|papers?|permits?|contracts?|letters?|forms?|notebooks?|lists?|tables?|records?|registration|slips?|licen[cs]e|passport|cheques?|checks?|money|cash|screens?|screen ?shots?|apps?|chats?|gcash|maya|wallets?|banks?|numbers?|figures|amounts?|text|(hand)?writing)\b/i;
/**
 * The reader says what the picture IS, first (its instructions ask for that), and it is a person, a room, a thing: a clear answer, however
 * blurry it is. "Send a clearer one" would get a better selfie (2026-12-31). A paper anywhere in it, also in the background = not this. Pure.
 */
export const pictureOfNoPaper = (why: string): boolean => {
   const said = why.replace(NAMED, '').replace(/\b(no|not an?|not|without( an?)?)\b[^,;.()]*/gi, '');
   return A_PICTURE_OF.test(said.split(/[,;:.(\n]/)[0]) && !A_PAPER_OR_SCREEN.test(said);
};
/** Said first, before what it is. The same two as app_private.read_kind (20270101230000). */
const NOT_PROOF = /^\s*(not ((a )?(valid )?proof of income|an? (financial |money |pay )?(document|paper))\s*[:;,.–—-]+\s*)+/i;
const NO_PAPER = /^\s*not (a )?(valid )?proof of income\b|\bnot an? (financial |money |pay )?(document|paper)\b/i;
const NOT_SURE = /\b(maybe|perhaps|possibly|probably|may be|might|could be|seems?|looks like)\b/i;
/** What may be their paper after all, too blurry to say. */
const MAYBE_THEIRS = /\b(pay ?slips?|statements?|histor(y|ies)|documents?|papers?|text|numbers?|figures|amounts?|tables?|lists?|forms?|pages?|(?<!home )screens?|(hand)?writing)\b/i;
/** Words that only say how bad the picture is, not what is on it. */
const HOW_BAD = /\b(too|very|so|blurr\w*|dark|small|faint|bright|low|quality|resolution|unreadable|illegible|unclear|clear\w*|pixelat\w*|out|of|focus|glare|image|photo|picture|file|screenshot|the|an?|is|are|was|to|be|read|see|seen|and|or|with|in|on|it|this|can|not|cannot|completely|mostly|extremely|heavily|contents?|anything|nothing|details?)\b/gi;
/**
 * The reader says itself that it is no paper of theirs ("Not proof of income: blurry avatar or abstract graphic, not a financial document") and what it is.
 * A clearer one would not help (2027-01-01). Not when it says no more than that it is blurry, is not sure, or it may be a paper of theirs. Pure.
 */
export const saidNoPaper = (why: string): boolean => {
   if (!NO_PAPER.test(why) || NOT_SURE.test(why)) return false;
   const is = why.replace(NOT_PROOF, '').replace(/\b(no|not an?|not|without( an?)?)\b[^,;.()]*/gi, '');
   return !MAYBE_THEIRS.test(is) && /[a-z]{2}/i.test(is.replace(HOW_BAD, ''));
};
/** Blank, and the only picture: a wrong paper too. */
const blankPicture = (why: string): boolean => NOTHING_ON_IT.test(why) && !A_PAPER_OR_SCREEN.test(why.replace(/\b(no|not an?|not|without( an?)?)\b[^,;.()]*/gi, ''));

type Read = { readable: boolean; unreadable_reason: string | null; doc_type: string };
/**
 * Could this picture not be read, as opposed to read and found not to be proof, or showing only part of a paper? The
 * reader's words decide. For a photo that is no paper only its first words count: a shop photo with a permit "too small
 * to read" on the wall is a clear photo (two real sends would have been refused wrongly, tried 2026-12-22).
 * `pdfPage`: a blank page in a scanned PDF is normal. `alone`: the only picture of the send. Next to other pages a blank one may be a
 * page of the paper, so it still stops the send. Pure.
 */
export const photoUnread = (doc: Read, pdfPage = false, alone = false): boolean => {
   if (doc.readable) return false;
   const why = (doc.unreadable_reason ?? '').trim();
   if (doc.doc_type === 'other' && (pictureOfNoPaper(why) || saidNoPaper(why) || (alone && blankPicture(why)))) return false;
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
