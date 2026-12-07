// EVIDENCE business branch (switch evidence_business, phase 3a): the small read of ONE business photo at sign-up
// (check-loan-input kind prescreen_intake_read, cards biz0..biz3 / bizp / bizc; the call itself is in intakeRead.ts).
// What each photo should show and which numbers to look for come from the one table (intakeBusiness.ts).
// Pure: no I/O, so the phone's tests can load it too (src/test/evidenceBusiness.test.ts).
//
// The reader returns ONLY {matches_ask, what_it_shows, numbers}. Nothing here is shown to the borrower except whether
// the photo was what the card asked for (and, for online selling, the orders figure in the next question). The server
// writes the facts to public.borrower_evidence (business:photo:<slot>) for the team. No rule, limit or decision reads it.
import {
   BIZ_NUMBERS,
   type BizNumber,
   type BizPhoto,
   BIZ_MAX_VIDEO_BYTES as MAX_VIDEO,
   BIZ_VIDEO_TYPES as VIDEO_TYPES
} from './intakeBusiness.ts';

/** The one file a business card takes. Photos: images only. The "Something else" video: no AI read, a person looks. */
export const BIZ_MAX_FILES = 1;
export const BIZ_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const BIZ_VIDEO_TYPES = new Set(VIDEO_TYPES);
/** A 20-second phone video: the pre-screenings bucket's own limit; the phone checks it first. */
export const BIZ_MAX_VIDEO_BYTES = MAX_VIDEO;
export const BIZ_WHAT_MAX = 120;

const NUMBER_HELP: Record<BizNumber, string> = {
   prices: '"prices": every price shown, in pesos, as a list of numbers (at most 30); null when none are readable',
   orders_total: '"orders_total": the total peso value of orders or sales shown for this month, digits only; null when not shown',
   earnings_total: '"earnings_total": the total earnings shown, in pesos, digits only; null when not shown',
   receipt_date: '"receipt_date": the date printed on the receipt or slip, as YYYY-MM-DD; null when not readable',
   receipt_total: '"receipt_total": the total on the receipt or slip, in pesos, digits only; null when not readable',
   plate_seen: '"plate_seen": true when a vehicle plate number is visible (never copy the plate), false when not'
};

/** The prompt for one photo (deepseekJson wraps it with today's date). Only the photo's own numbers are asked for. */
export const bizSystem = (photo: Pick<BizPhoto, 'look' | 'numbers'>): string => {
   const numbers = photo.numbers.length
      ? `"numbers": {${photo.numbers.map((n) => `"${n}": ...`).join(', ')}}\n${photo.numbers.map((n) => `- ${NUMBER_HELP[n]}.`).join('\n')}`
      : '"numbers": {}';
   return `You look at ONE photo or phone screenshot sent by a small business owner in the Philippines who is applying for a small loan. It should show: ${photo.look}.
Reply in json with exactly these keys:
{"matches_ask": boolean, "what_it_shows": string, ${numbers.split('\n')[0]}}
- matches_ask: true only when the picture really shows what it should (a real photo or screenshot of it). A different thing, a blank, blurred or dark picture, a drawing, a picture of a screen showing someone else's photo, or a picture copied from the internet: false.
- what_it_shows: at most 15 plain words saying what is in the picture. Never copy names, ID numbers, plate numbers, phone numbers or addresses.
${numbers.split('\n').slice(1).join('\n')}
Never guess a number you cannot read. Reply in json.`.replace(/\n\n+/g, '\n');
};

const int = (v: unknown, lo: number, hi: number): number | null => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[₱,\s]/g, '')) : NaN;
   return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null;
};
const isoDay = (v: unknown): string | null => {
   if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return null;
   const d = new Date(`${v.trim()}T00:00:00Z`);
   return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v.trim() ? null : v.trim();
};
const clean = (v: unknown, max: number): string | null => {
   if (typeof v !== 'string') return null;
   const s = v.replace(/\s+/g, ' ').trim();
   return s ? s.slice(0, max) : null;
};

export type BizRead = {
   matches_ask: boolean;
   what_it_shows: string | null;
   numbers: Partial<Record<BizNumber, number | string | number[] | boolean | null>>;
};

/** The model's json, cleaned: unknown keys dropped, only this photo's numbers, each checked. Pure. */
export const normalizeBiz = (raw: unknown, photo: Pick<BizPhoto, 'numbers'>): BizRead => {
   const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   const given = o.numbers && typeof o.numbers === 'object' && !Array.isArray(o.numbers) ? (o.numbers as Record<string, unknown>) : {};
   const matches = o.matches_ask === true;
   const numbers: BizRead['numbers'] = {};
   if (matches)
      for (const key of photo.numbers) {
         if (!(BIZ_NUMBERS as readonly string[]).includes(key)) continue;
         const v = given[key];
         if (key === 'prices') {
            const list = (Array.isArray(v) ? v : [])
               .map((x) => int(x, 1, 100_000))
               .filter((x): x is number => x != null)
               .slice(0, 30);
            numbers.prices = list.length ? list : null;
         } else if (key === 'receipt_date') numbers.receipt_date = isoDay(v);
         else if (key === 'plate_seen') numbers.plate_seen = v === true ? true : v === false ? false : null;
         else numbers[key] = int(v, 0, 10_000_000);
      }
   return { matches_ask: matches, what_it_shows: clean(o.what_it_shows, BIZ_WHAT_MAX), numbers };
};

/**
 * The read as the sign-up questions keep it (pre_screenings.intake_reads.<card>, via public.intake_save_read): the usual
 * envelope with the business facts inside. readable = the card is done (the photo was what it asked for, or the
 * video was received). Pure.
 */
export const bizIntakeRead = (
   path: string,
   photoId: string,
   b: BizRead | null,
   opts: { failed?: boolean; video?: boolean; warnings?: string[] } = {}
) => {
   const done = Boolean(opts.video || b?.matches_ask);
   return {
      path,
      status: opts.failed ? ('failed' as const) : done ? ('read' as const) : ('unreadable' as const),
      readable: !opts.failed && done,
      doc_type: 'business',
      monthly_php: null,
      period_days: null,
      currency: null,
      warnings: (opts.warnings ?? []).slice(0, 5),
      biz: { photo: photoId, matches_ask: Boolean(b?.matches_ask), what_it_shows: b?.what_it_shows ?? null, numbers: b?.numbers ?? {} }
   };
};

/**
 * The evidence row value for one business photo (business:photo:<slot>, claim business, source system). Written by the
 * server, never the phone. A video, a failed read or a photo that was not what the card asked for is marked for a
 * person (shown_in_call_needed). Pure.
 */
export const bizEvidenceValue = (input: {
   type: string;
   photo: string;
   path: string;
   read: BizRead | null;
   video?: boolean;
   failed?: boolean;
   warnings: string[];
   readOn: string;
   sha256: string | null;
   model: string | null;
}): Record<string, unknown> => {
   const status = input.video ? 'sent' : input.failed || !input.read ? 'failed' : input.read.matches_ask ? 'read' : 'not_it';
   return {
      type: input.type,
      photo: input.photo,
      status,
      matches_ask: status === 'read',
      what_it_shows: input.read?.what_it_shows ?? null,
      numbers: input.read?.numbers ?? {},
      warnings: input.warnings.slice(0, 5),
      read_on: input.readOn,
      path: input.path.slice(0, 200),
      sha256: input.sha256,
      model: input.video ? null : input.model,
      ...(status === 'read' ? {} : { shown_in_call_needed: true })
   };
};

/**
 * Fake-photo checks the server can run on the file itself (no AI; fileForensics.ts): an "AI-made" label or generator
 * tag, a photo editor, a standard AI-image size, and the same file already sent by someone else. Team-only lines. Pure.
 */
export const bizWarnings = (f: {
   aiLabel: string | null;
   generator: string | null;
   editor: string | null;
   aiSize: { width: number; height: number } | null;
   sameFileElsewhere: boolean;
}): string[] => {
   const out: string[] = [];
   if (f.aiLabel) out.push(`Photo is ${f.aiLabel}`);
   if (f.generator) out.push(`Photo carries a ${f.generator} tag (made with an AI image tool)`);
   if (f.editor) out.push(`Photo was saved by ${f.editor}, not straight from the phone`);
   if (f.aiSize) out.push(`Photo is ${f.aiSize.width}×${f.aiSize.height}, a standard AI-image size`);
   if (f.sameFileElsewhere) out.push('The same photo file was sent by another person');
   return out;
};
