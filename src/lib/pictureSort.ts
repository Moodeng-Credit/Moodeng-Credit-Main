// All their papers at once, in any order: which picture goes with which paper we asked for, and which days are still open
// (George, 2026-12-31). The look at each picture comes from the server (functions/sort-pictures). Pure: no calls here.
// It only sorts. What counts is what the paper readers find once it is sent (my_papers_for).
import { daysInHand, stillMissing } from '@/lib/historyDays';
import { type Paper, type PaperId, paperTakesUpload, SAW_APPS, type SawApp } from '@/lib/papersStep';
import { type DayRange, isTwoMonths, MONTH_SPARE, twoMonthsFrom } from '@/lib/twoMonths';

export type PictureKind =
   | 'money_history'
   | 'payslip'
   | 'work_paper'
   | 'earnings'
   | 'electric_bill'
   | 'other_bill'
   | 'gscore'
   | 'receipt'
   | 'other'
   | 'unknown';
/** What the server says of one uploaded picture. have = the very same file is in a paper of theirs we already read. */
export type PictureLook = {
   path: string;
   name: string;
   mime: string;
   size: number;
   hash: string;
   kind: PictureKind;
   app: string | null;
   from: string | null;
   to: string | null;
   have: boolean;
};
export type Picture = {
   id: string;
   /** Gone after a reload: then only what the server kept is left. */
   file?: File;
   stage: 'waiting' | 'working' | 'looked' | 'failed';
   look?: PictureLook;
   /** They said "use these too": it goes along although we would have left it out. */
   keep?: true;
};

const KINDS: readonly PictureKind[] = [
   'money_history', 'payslip', 'work_paper', 'earnings', 'electric_bill', 'other_bill', 'gscore', 'receipt', 'other', 'unknown'
]; // prettier-ignore
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The server's row, or null when it is not one. Pure. */
export function parseLook(raw: unknown): PictureLook | null {
   const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
   if (!r || typeof r.path !== 'string' || typeof r.hash !== 'string') return null;
   const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : null);
   return {
      path: r.path,
      name: typeof r.name === 'string' ? r.name : 'photo',
      mime: typeof r.mime === 'string' ? r.mime : 'image/jpeg',
      size: typeof r.size === 'number' ? r.size : 0,
      hash: r.hash,
      kind: KINDS.find((k) => k === r.kind) ?? 'unknown',
      app: typeof r.app === 'string' ? r.app : null,
      from: day(r.from),
      to: day(r.to),
      have: r.have === true
   };
}

const PLACES: Record<PictureKind, readonly PaperId[]> = {
   money_history: ['papers_history', 'papers_pay_lands'],
   payslip: ['papers_payslips'],
   work_paper: ['papers_payslips'],
   earnings: ['papers_payslips'],
   electric_bill: ['papers_electric', 'papers_bill'],
   other_bill: ['papers_bill'],
   gscore: ['papers_gscore'],
   receipt: [],
   other: [],
   // Not sorted (the AI gave no answer, a locked PDF): never left out. Most of what people send is a history.
   unknown: ['papers_history', 'papers_pay_lands', 'papers_payslips']
};

export type Sorted = {
   piles: Partial<Record<PaperId, Picture[]>>;
   /** The same file twice, or one we already have. */
   doubles: Picture[];
   /** Nothing we asked for. */
   other: Picture[];
};

/** The account most days come from; `first` wins a draw. A picture without a name on it says nothing. Pure. */
export function mainApp(pictures: readonly Picture[], first?: string): string | null {
   const by = new Map<string, DayRange[]>();
   for (const { look } of pictures) {
      if (!look?.app) continue;
      const days = look.from && look.to ? [{ from: look.from, to: look.to }] : [];
      by.set(look.app, [...(by.get(look.app) ?? []), ...days]);
   }
   const size = (r: DayRange[]) => daysInHand([], r).reduce((n, x) => n + days(x), 0);
   const best = [...by].sort((a, b) => size(b[1]) - size(a[1]) || Number(b[0] === first) - Number(a[0] === first))[0];
   return best?.[0] ?? null;
}
const days = (r: DayRange) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;

/** Every looked-at picture onto its pile, oldest days first. Pure. */
export function sortPictures(pictures: readonly Picture[], papers: readonly Paper[], park?: boolean): Sorted {
   const open = papers.filter((p) => paperTakesUpload(p, park)).map((p) => p.id);
   const out: Sorted = { piles: {}, doubles: [], other: [] };
   const seen = new Set<string>();
   for (const p of pictures) {
      if (!p.look) continue;
      if (seen.has(p.look.hash) || (p.look.have && !p.keep)) {
         out.doubles.push(p);
         continue;
      }
      seen.add(p.look.hash);
      const place =
         PLACES[p.look.kind].find((id) => open.includes(id)) ??
         (p.keep ? (PLACES.unknown.find((id) => open.includes(id)) ?? open[0]) : undefined);
      if (place) (out.piles[place] ??= []).push(p);
      else out.other.push(p);
   }
   // Their pay goes into another account than the one they spend from: its pictures are for that row.
   const history = out.piles.papers_history;
   if (history && open.includes('papers_pay_lands')) {
      const main = mainApp(history, papers.find((p) => p.id === 'papers_history')?.window?.app);
      const else_ = history.filter((p) => p.look?.app && p.look.app !== main);
      if (else_.length) {
         out.piles.papers_history = history.filter((p) => !else_.includes(p));
         out.piles.papers_pay_lands = else_;
      }
   }
   for (const pile of Object.values(out.piles)) pile.sort((a, b) => (a.look?.from ?? '9').localeCompare(b.look?.from ?? '9'));
   return out;
}

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type HistoryNow = { window: DayRange; inHand: DayRange[]; missing: DayRange[]; app: string | null };
/**
 * The days of the history with these pictures counted in. The month ends where their list ends when that is at most 14 days ago
 * or in the last days of the month before (app_private.history_until): an account that was quiet since has nothing newer. Pure.
 */
export function historyNow(paper: Paper, pictures: readonly Picture[], now = new Date()): HistoryNow {
   const two = isTwoMonths(paper);
   const today = plus(twoMonthsFrom(now), 61);
   const app = mainApp(pictures, paper.window?.app) ?? paper.window?.app ?? null;
   const photos = pictures.flatMap(({ look }) =>
      look?.from && look.to && (!look.app || look.app === app) ? [{ from: look.from, to: look.to }] : []
   );
   // Days of another account do not fill the holes of this one.
   const seen = !paper.window?.app || !app || paper.window.app === app ? (paper.window?.seen ?? []) : [];
   const newest = [...photos, ...seen].reduce((max, r) => (r.to > max ? r.to : max), '');
   const good = [plus(`${today.slice(0, 7)}-01`, -1), plus(today, -14)].sort()[0];
   const to = newest && newest >= good && newest < today ? newest : today;
   const window = { from: plus(to, two ? -61 : -29), to };
   return { window, inHand: daysInHand(seen, photos), missing: stillMissing(window, seen, photos, two ? undefined : MONTH_SPARE), app };
}

export const appName = (app: string | null | undefined): string | null => (app && app in SAW_APPS ? SAW_APPS[app as SawApp] : null);
