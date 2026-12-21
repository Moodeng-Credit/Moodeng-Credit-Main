// A message that names a weekday next to a date must name the right one. On 2026-12-03 a hand-written
// Messenger message told a borrower "due tomorrow, Thursday Dec 4" (Dec 4, 2026 was a Friday). The
// automatic messages format both from one date and can't disagree; typed ones can, so the typed send
// paths (admin-messenger, admin-send-email, admin-campaigns) refuse a message this check flags. Only a
// weekday written right beside a date with a month name counts ("Thursday Dec 4", "Huwebes, 4 Dec",
// "Dec 4 (Thu)"). English, Filipino and Indonesian names. Pure.

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS: Record<string, number> = {};
[
   ['sunday', 'sun', 'linggo', 'minggu'],
   ['monday', 'mon', 'lunes', 'senin'],
   ['tuesday', 'tues', 'tue', 'martes', 'selasa'],
   ['wednesday', 'wed', 'weds', 'miyerkules', 'rabu'],
   ['thursday', 'thurs', 'thur', 'thu', 'huwebes', 'kamis'],
   ['friday', 'fri', 'biyernes', 'jumat'],
   ['saturday', 'sat', 'sabado', 'sabtu']
].forEach((names, i) => names.forEach((n) => (DAYS[n] = i)));

const MONTHS: Record<string, number> = {};
[
   ['january', 'jan', 'enero', 'januari'],
   ['february', 'feb', 'pebrero', 'februari'],
   ['march', 'mar', 'marso', 'maret'],
   ['april', 'apr', 'abril'],
   ['may', 'mayo', 'mei'],
   ['june', 'jun', 'hunyo', 'juni'],
   ['july', 'jul', 'hulyo', 'juli'],
   ['august', 'aug', 'agosto', 'agustus'],
   ['september', 'sept', 'sep', 'setyembre'],
   ['october', 'oct', 'oktubre', 'oktober'],
   ['november', 'nov', 'nobyembre'],
   ['december', 'dec', 'disyembre', 'desember']
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i)));

const alt = (o: Record<string, number>) =>
   Object.keys(o)
      .sort((a, b) => b.length - a.length)
      .join('|');
const D = `(?<wd>${alt(DAYS)})\\b\\.?`;
const M = `(?<mon>${alt(MONTHS)})\\b\\.?`;
const N = `(?<day>\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])\\b`;
const Y = `(?:,?\\s+(?<year>20\\d\\d)\\b)?`;
const OF = `(?:\\s+(?:of|ng))?\\s+`;
const GAP = `[ \\t]*[,(–—-]?[ \\t]*(?:(?:the|ika-?)[ \\t]*)?`;
// The date is followed by its weekday: never when that weekday opens the next date ("Dec 3, Friday Dec 4").
const NOT_NEXT = `(?!${GAP}(?:(?:${alt(MONTHS)})\\b|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${alt(MONTHS)})\\b))`;

const PATTERNS = [
   `\\b${D}${GAP}${M}\\s+${N}${Y}`, // Thursday, Dec 4
   `\\b${D}${GAP}${N}${OF}${M}${Y}`, // Thu 4 Dec, Thursday the 4th of December
   `\\b${M}\\s+${N}${Y}[ \\t]*[,(–—-]?[ \\t]*${D}${NOT_NEXT}`, // Dec 4 (Thu)
   `\\b${N}${OF}${M}${Y}[ \\t]*[,(–—-]?[ \\t]*${D}${NOT_NEXT}` // 4 December, Thursday
];

const DAY_MS = 86_400_000;

/** The date meant: the year written, else the one that puts it nearest to today. Null = no such date. */
const resolve = (month: number, day: number, year: number | null, now: number): Date | null => {
   const thisYear = new Date(now).getUTCFullYear();
   const dates = (year ? [year] : [thisYear - 1, thisYear, thisYear + 1])
      .map((y) => new Date(Date.UTC(y, month, day)))
      .filter((d) => d.getUTCMonth() === month && d.getUTCDate() === day);
   return dates.sort((a, b) => Math.abs(a.getTime() - now) - Math.abs(b.getTime() - now))[0] ?? null;
};

export type WeekdayMistake = { said: string; correct: string };

/** Every weekday in the text that doesn't match the date beside it. Pure. */
export const findWeekdayMistakes = (text: string, now = Date.now()): WeekdayMistake[] => {
   const found = new Map<string, WeekdayMistake>();
   for (const source of PATTERNS) {
      for (const m of text.matchAll(new RegExp(source, 'gi'))) {
         const g = m.groups as Record<string, string | undefined>;
         // "may" in lower case is nearly always the verb ("Friday 5 may be late").
         if (g.mon === 'may') continue;
         const date = resolve(MONTHS[g.mon!.toLowerCase()], Number(g.day), g.year ? Number(g.year) : null, now + 7 * 3_600_000);
         if (!date) continue;
         // Six months away with no year written: too unsure which year they mean.
         if (!g.year && Math.abs(date.getTime() - now) > 170 * DAY_MS) continue;
         if (date.getUTCDay() !== DAYS[g.wd!.toLowerCase()]) {
            const said = m[0].trim();
            found.set(said, { said, correct: DAY_NAMES[date.getUTCDay()] });
         }
      }
   }
   return [...found.values()];
};

/** 'Wrong weekday: "Thursday Dec 4" is a Friday' or null when the text is fine. Pure. */
export const weekdayProblem = (texts: string | string[], now = Date.now()): string | null => {
   const [first] = (Array.isArray(texts) ? texts : [texts]).flatMap((t) => findWeekdayMistakes(t, now));
   return first ? `Wrong weekday: "${first.said}" is a ${first.correct}` : null;
};
