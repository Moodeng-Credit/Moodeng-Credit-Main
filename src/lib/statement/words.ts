// Statement step: the sentences about dates ("I can see 12 Nov to 28 Nov." / "I still need 1 Nov to 11 Nov.")
// from the coverage the server sends back, and the "your last one is from 14 October" date. Manila days.
// Pure (src/test/statementStep.test.ts).
import { fill } from '@/app/screen/intake/interviewCards/strings';
import type { ILang } from '@/lib/intake/interview';
import type { TurnLine } from '@/lib/intake/typewriter';
import { type PageLang, STATEMENT_STRINGS, STATEMENT_WHOLE, type StatementKey } from '@/lib/statement/strings';

export type Range = { from: string; to: string };
export type CoverageView = { days: number; complete: boolean; all: boolean; seen: Range[]; need: Range[]; /** Enough by last month's full statement (missing on an older reader). */ month?: Range; /** The month ends on the newest day shown, not today. */ quiet?: Range };

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ISO = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * The page's own language when it is one the cards' lists do not have (they are English + Filipino, so `lang` is 'en'
 * there): the lines and dates the page translation cannot look up are then built in that language here.
 */
const pageLang = (lang: ILang): PageLang | null =>
   lang === 'en' && typeof document !== 'undefined' ? ((/^(id|th|vi)\b/.exec(document.documentElement.lang)?.[1] as PageLang | undefined) ?? null) : null;
// Vietnamese says months by number: "12/11", "tháng 11".
const PAGE_MONTHS: Record<PageLang, { short: string[]; long: string[] }> = {
   id: {
      short: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
      long: ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
   },
   th: {
      short: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
      long: ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
   },
   vi: { short: LONG.map((_, i) => `${i + 1}`), long: LONG.map((_, i) => `tháng ${i + 1}`) }
};

export const S = (k: StatementKey, lang: ILang, vars?: Record<string, string | number>) => {
   const page = pageLang(lang);
   return fill((page && STATEMENT_WHOLE[k]?.[page]) || STATEMENT_STRINGS[k][lang], vars);
};

/** "2026-11-12" → "12 Nov". */
export const dayWord = (iso: string, lang: ILang = 'en') => {
   const m = ISO.exec(iso);
   if (!m) return iso;
   const page = pageLang(lang);
   return `${Number(m[3])}${page === 'vi' ? '/' : ' '}${(page ? PAGE_MONTHS[page].short : SHORT)[Number(m[2]) - 1]}`;
};
/** A moment (timestamptz) → its Manila day as "14 October". */
export const longDayWord = (at: string | null | undefined, lang: ILang = 'en') => {
   const t = at ? Date.parse(at) : Number.NaN;
   if (!Number.isFinite(t)) return '';
   const d = new Date(t + 8 * 3_600_000);
   const page = pageLang(lang);
   return `${d.getUTCDate()} ${(page ? PAGE_MONTHS[page].long : LONG)[d.getUTCMonth()]}`;
};
/** "2026-11-01" → "November". */
export const monthWord = (iso: string, lang: ILang = 'en') => {
   const page = pageLang(lang);
   return (page ? PAGE_MONTHS[page].long : LONG)[Number(ISO.exec(iso)?.[2] ?? 0) - 1] ?? '';
};
const span = (r: Range) => Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000);
/** The two longest runs, in date order (a sentence names at most two). */
export const twoLongest = (list: Range[]) =>
   list.length <= 2
      ? list
      : [...list]
           .sort((a, b) => span(b) - span(a) || a.from.localeCompare(b.from))
           .slice(0, 2)
           .sort((a, b) => a.from.localeCompare(b.from));

/**
 * A one-day range reads as that one day: "**29 Nov** to **29 Nov**" → "**29 Nov**" (also "hanggang", "–", and the
 * same in Bahasa, Thai and Vietnamese, whose days read "29 Nov", "29 พ.ย.", "29/11").
 * Every sentence with a range goes through it; ranges of two or more days are left exactly as they were.
 */
const ONE_DAY =
   /(\*\*)?(\d{1,2}(?: [A-Z][a-z]{2}| [\u0E00-\u0E7F.]+|\/\d{1,2}))(\*\*)?(?: to | hanggang | sampai | ถึง | đến | – |–)\1\2\3(?!\d)/g;
export const oneDayRanges = (text: string) => text.replace(ONE_DAY, '$1$2$3');

/** What she says after a file is read. `old`: the file lies wholly before the window. */
export const coverageLines = (c: CoverageView, lang: ILang, opts: { old?: boolean } = {}): TurnLine[] =>
   coverageLinesRaw(c, lang, opts).map((l) => ({ ...l, text: oneDayRanges(l.text) }));
const coverageLinesRaw = (c: CoverageView, lang: ILang, opts: { old?: boolean } = {}): TurnLine[] => {
   if (c.all) return [{ text: S('u_full', lang) }];
   if (c.month) return [{ text: S('u_month', lang, { m: monthWord(c.month.from, lang) }) }];
   // The days after the last page (up to today). An account that went quiet has nothing to show for them, so:
   // enough days already → they are not asked for; not enough → she says what to do when there is nothing more.
   const lastSeen = c.seen.length ? c.seen[c.seen.length - 1].to : null;
   const tail = lastSeen && c.need.length && c.need[c.need.length - 1].from > lastSeen ? c.need[c.need.length - 1] : null;
   // The same when the month ends on the newest day shown: enough is enough.
   const need = twoLongest(c.quiet && c.complete ? [] : tail && c.complete ? c.need.slice(0, -1) : c.need);
   const quietLine = tail && !c.complete && tail.from !== tail.to ? [{ text: S('u_quiet', lang, { a: dayWord(lastSeen as string, lang) }) }] : [];
   const needLine =
      need.length === 0
         ? null
         : need.length === 1
           ? need[0].from === need[0].to
              ? S('u_need1', lang, { a: dayWord(need[0].from, lang) })
              : S('u_need', lang, { a: dayWord(need[0].from, lang), b: dayWord(need[0].to, lang) })
           : S('u_need2', lang, { a: dayWord(need[0].from, lang), b: dayWord(need[0].to, lang), c: dayWord(need[1].from, lang), d: dayWord(need[1].to, lang) });
   if (!c.seen.length) {
      if (opts.old && need.length === 1) return [{ text: S('u_old', lang, { a: dayWord(need[0].from, lang), b: dayWord(need[0].to, lang) }) }];
      return needLine ? [{ text: needLine }] : [];
   }
   const seen = twoLongest(c.seen);
   const seeLine =
      seen.length === 1
         ? S('u_see', lang, { a: dayWord(seen[0].from, lang), b: dayWord(seen[0].to, lang) })
         : S('u_see2', lang, { a: dayWord(seen[0].from, lang), b: dayWord(seen[0].to, lang), c: dayWord(seen[1].from, lang), d: dayWord(seen[1].to, lang) });
   return [{ text: seeLine }, ...(needLine ? [{ text: needLine }] : []), ...quietLine];
};

/** The small label under the page count ("Seen: 12 Nov to 28 Nov"), so both stay visible. */
export const seenLabel = (c: CoverageView | null, lang: ILang) => {
   if (!c || !c.seen.length) return S('u_none', lang);
   if (c.all) return S('u_seen_all', lang);
   if (c.month) return S('u_seen_month', lang, { m: monthWord(c.month.from, lang) });
   const s = twoLongest(c.seen);
   return oneDayRanges(s.length === 1
      ? S('u_seen_lab', lang, { a: dayWord(s[0].from, lang), b: dayWord(s[0].to, lang) })
      : S('u_seen_lab2', lang, { a: dayWord(s[0].from, lang), b: dayWord(s[0].to, lang), c: dayWord(s[1].from, lang), d: dayWord(s[1].to, lang) }));
};

/** The coverage bar: each covered run as its own segment (left %, width %) over the 30-day window. */
export const barSegments = (c: CoverageView | null, windowFrom: string, windowDays = 30) =>
   c?.month ? [{ left: 0, width: 100 }] : (c?.seen ?? []).map((r) => {
      const a = Math.max(0, Math.round((Date.parse(`${r.from}T00:00:00Z`) - Date.parse(`${windowFrom}T00:00:00Z`)) / 86_400_000));
      const n = span(r) + 1;
      return { left: (a / windowDays) * 100, width: (Math.min(n, windowDays - a) / windowDays) * 100 };
   });

/** Pesos as she says them: "11,800". */
export const pesoWords = (n: number | null | undefined) => Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US');
