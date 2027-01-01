// The third look at an agent's history (agentSecondLook.ts): the rows a PDF's own text prints. No AI in it, so it can't make
// a row up. What it can't tell is which column a number stood in: the text has no columns.
//
// The admin page does not use this file. Pure.
import { clockOf, siteOf, type SiteRow } from './agentProof.ts';
import { moneyIn } from './balanceOrder.ts';
import { rowDayOf } from './textRowDays.ts';

/** "01:49 Payment to": the P of Payment is not the P of PM, and clockOf would read it as 13:49. A bar between them says so. */
const clockAlone = (line: string) => line.replace(/(:\d\d)\s*(?=[ap][a-z])(?![ap]m\b)/i, '$1 | ');

/**
 * The betting payments in these lines of text: a line that starts with a date, has an amount with cents and names a site.
 *
 * The last of several numbers is the running balance. It is never given as the amount: an AI that copied the balance by
 * mistake must not hear "yes, that is printed there" from us.
 *
 * Every payment comes out TWICE, once as money out and once as money in, because the text does not say which it was.
 * agreed() only lets one through that another look saw going the same way, so the direction is always the other look's. Pure.
 */
export const textLook = (lines: readonly string[], merchants: readonly string[], today: string): SiteRow[] =>
   lines.flatMap((line): SiteRow[] => {
      const day = rowDayOf(line, today);
      const who = day && siteOf(line, merchants);
      if (!day || !who) return [];
      const money = moneyIn(line).map(Number);
      const amounts = new Set((money.length > 1 ? money.slice(0, -1) : money).filter((n) => n > 0));
      const at = clockOf(clockAlone(line));
      return [...amounts].flatMap((php): SiteRow[] => [
         { php, who, day, at, way: 'out' },
         { php, who, day, at, way: 'in' }
      ]);
   });

/**
 * The text says yes to both directions. So when one look saw a payment going out and another saw the same one coming in, it
 * would make both of them sure. Those rows are left out: then only two looks that saw the same direction can agree. Pure.
 */
export const withoutMixedWays = (text: readonly SiteRow[], others: readonly SiteRow[]): SiteRow[] =>
   text.filter((t) => {
      const same = others.filter((o) => o.day === t.day && Math.abs(o.php - t.php) < 0.005 && (o.at === t.at || !o.at || !t.at));
      return !(same.some((o) => o.way === 'out') && same.some((o) => o.way === 'in'));
   });
