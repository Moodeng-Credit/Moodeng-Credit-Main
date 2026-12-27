// The betting rows a late read keeps, and what they add up to (George 2026-12-27: "Yes, find out").
//
// A borrower's page can say a little betting where the photos show many times that: a late read kept only the names it saw,
// never the amounts, and it left alone every paper on which some betting had been found. Now each photo's mark keeps its
// betting rows (names on our list only) and the paper's total is counted over all its photos. Screenshots overlap, so the
// same row on two of them counts once (statementGambling.oncePerRow).
//
// For the team to look at. It decides nothing (latePaperPhotos.ts says why).
import { type BetSize, cameIn, sizeOfLines } from './betSize.ts';
import type { PhotoBet, PhotoMark } from './photoGambling.ts';
import { clockIn, daySigns, type GamblingHit, oncePerRow } from './statementGambling.ts';

/** A full phone screenshot of a history holds 70 rows. */
const ROWS_MAX = 150;
/** From this much more than the paper says it is news (the same amount as "new betting" in incomeDocGambling.ts). */
export const NEWS_FROM = 500;

/** The betting rows of one photo, as its mark keeps them. Pure. */
export const betRows = (hits: readonly GamblingHit[] | null | undefined): PhotoBet[] =>
   (hits ?? [])
      .filter((h) => !h.ai_only)
      .slice(0, ROWS_MAX)
      .map((h) => ({
         n: h.name.slice(0, 40),
         a: typeof h.amount === 'number' && Number.isFinite(h.amount) ? Math.abs(h.amount) : null,
         ...(h.dir === 'in' || (h.dir !== 'out' && cameIn(h.line)) ? { in: true as const } : {}),
         ...(h.when ? { w: h.when.slice(0, 40) } : {})
      }));

export type LateBet = BetSize & { names: string[] };
/** What the rows on all photos of a paper add up to; null = no betting row was kept. Pure. */
export const lateBetOf = (marks: ReadonlyArray<PhotoMark | null | undefined>): LateBet | null => {
   const hits = marks.flatMap((m, page) =>
      (Array.isArray(m?.bets) ? m.bets : []).map((b): GamblingHit => ({ name: b.n, line: b.n, from: 'ai_read', amount: b.a, dir: b.in ? 'in' : 'out', when: b.w ?? null, page }))
   );
   const rows = oncePerRow(hits, (h) => ({ ...daySigns(h.when ?? ''), clock: clockIn(h.when) }));
   if (!rows.length) return null;
   // The rows are single ones by now, so sizeOfLines must not take two bets of the same minute for one.
   const { php, open } = sizeOfLines(rows.map(({ when: _when, ...h }) => h));
   const by = new Map<string, number>();
   for (const r of rows) if (r.dir === 'out') by.set(r.name, (by.get(r.name) ?? 0) + (r.amount ?? 0));
   return { php, open, names: [...by].sort((a, b) => b[1] - a[1]).map(([n]) => n) };
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** The amount for the team's post, or null when it is not much more than the paper already says. Pure. */
export const lateBetWords = (bet: BetSize | null, counted: number | null | undefined, left = 0): string | null => {
   const before = Math.max(0, Number(counted) || 0);
   if (!bet || bet.php < before + NEWS_FROM) return null;
   const more = bet.open || left ? ' or more' : '';
   return `${peso(bet.php)}${more} went to betting on these photos${before ? `. Our first read said ${peso(before)}` : ''}.`;
};
