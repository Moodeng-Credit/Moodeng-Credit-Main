// The days a PDF statement's own text prints on its rows: no AI, every page. For a file some of whose pages the AI reader
// left out (statementRead.ts): its days are then not the days of the few rows that were read. Pure.
import { DAY, dayIn, moneyIn } from './balanceOrder.ts';
import { addDays } from './statementCoverage.ts';

/** A row this much older than today is a misprint or something else (a birthdate, "customer since"). */
export const TEXT_DAYS_BACK = 400;

const two = (n: string) => n.padStart(2, '0');
/** A date with slashes at the start of the line, written the way dayIn reads it. 12/04/2026 is month first. */
const plainStart = (line: string) =>
   line
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\b/, (_all, y, m, d) => `${y}-${two(m)}-${two(d)}`)
      .replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/, (_all, m, d, y) => `${y}-${two(m)}-${two(d)}`);

/**
 * The day (YYYY-MM-DD) of a line that is a row: it STARTS with a date and has an amount with cents after it. Null for any
 * other line, for a day after today and for a very old one. Pure.
 */
export const rowDayOf = (raw: string, today: string): string | null => {
   const line = plainStart(raw);
   if (DAY.exec(line)?.index !== 0 || !moneyIn(line).length) return null;
   const day = dayIn(line);
   return day && day >= addDays(today, -TEXT_DAYS_BACK) && day <= today ? day : null;
};

/**
 * The days (sorted, each once) of the lines that are rows. A heading or a "statement period" line has no amount, so it is
 * no row. Pure.
 */
export const rowDaysInLines = (lines: readonly string[], today: string): string[] =>
   [...new Set(lines.flatMap((line) => rowDayOf(line, today) ?? []))].sort();
