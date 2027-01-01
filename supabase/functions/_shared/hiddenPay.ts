// The net pay a photo does not show (2026-12-31). A thumb lay over it, and the reader gave gross minus deductions as if it was printed.
// The reader is asked to name an amount it can't see, and to copy the printed words of the net pay (PAYSLIP rule in incomeDocs.ts SYSTEM).
// ONLY when it names the net pay as hidden is it taken off, and with unread_photo_blocks on the photo is asked for again. No copied words
// alone refuses nothing and asks nothing: another reader (Claude's batch) may not copy them, and a good payslip must never come back.
// The net pay then stays as read and the team gets one line. Never for the text of a PDF.
// Pure: no I/O.
import { imageInfo } from './fileForensics.ts';

/** What the reader says of one payslip: `hidden` = the amounts it could not see, `net_pay_text` = the words it copied the net pay from. */
export const netPayHidden = (raw: unknown): 'named' | 'no_words' | null => {
   const p = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   if (Array.isArray(p.hidden) && p.hidden.some((h) => typeof h === 'string' && /\bnet[ _]?pay\b/i.test(h))) return 'named';
   return typeof p.net_pay_text === 'string' && p.net_pay != null && !/\d/.test(p.net_pay_text) ? 'no_words' : null;
};
/** The payslip as read, without a net pay the reader says it can't see. */
export const withoutHidden = <T>(raw: T): T => (netPayHidden(raw) === 'named' ? { ...raw, net_pay: null } : raw);

/** The team's line when no words were copied for it. */
export const NO_WORDS_LINE = 'net pay: the reader copied no printed words for it.';
/** The team's words; the paper is refused like a photo nobody could read. */
export const NET_PAY_HIDDEN = 'the net pay on the payslip is covered or cut off';

/** Shorter side under this = a thumbnail or a picture saved again from a chat. A phone screenshot has 720 or more, a photo sent by Messenger too. */
const TINY = 480;
/** Is this picture too small to be the screenshot or photo itself? A strip or a file we can't measure = no. */
export const tinyPhoto = (bytes: Uint8Array): boolean => {
   const info = imageInfo(bytes);
   return !!info && Math.min(info.width, info.height) < TINY && Math.max(info.width, info.height) < TINY * 2.5;
};
