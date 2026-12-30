import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import { hasAmount, type PaperRef, type Quote } from '@/app/admin/scorecard/paperRef';
import { notSaved, type SentFile, type SentItem } from '@/app/admin/user/files/filesModel';
import { evidenceBucketOf } from '@/lib/evidence/teamView';

import type { MarkBox, MarkKind, PaperMark } from '../../../../../supabase/functions/_shared/paperMarkKinds';

// The big view of a paper (FileViewer.tsx): which papers belong to an evidence row, what each mark is called, and the
// sums for zooming. Display only. Pure: no I/O, no clock.

// ── Marks ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Four colours, one meaning each: money they earn, money they owe, betting, and who or when. */
export type MarkTone = 'pay' | 'owe' | 'bet' | 'info';
export const MARK_LOOK: Record<MarkKind, { name: string; tone: MarkTone }> = {
   pay_in: { name: 'Pay comes in', tone: 'pay' },
   net_pay: { name: 'Pay received', tone: 'pay' },
   gross_pay: { name: 'Pay before deductions', tone: 'pay' },
   deductions: { name: 'Taken off pay', tone: 'owe' },
   big_in: { name: 'Money in', tone: 'pay' },
   big_out: { name: 'Sent out, no name', tone: 'info' },
   loan: { name: 'Loan', tone: 'owe' },
   late: { name: 'Late or penalty', tone: 'owe' },
   bill_total: { name: 'Amount to pay', tone: 'owe' },
   bill_month: { name: 'This month', tone: 'info' },
   bill_before: { name: 'Not paid before', tone: 'owe' },
   due_date: { name: 'Due date', tone: 'owe' },
   betting: { name: 'Betting', tone: 'bet' },
   employer: { name: 'Employer', tone: 'info' },
   name: { name: 'Name', tone: 'info' },
   period: { name: 'Dates', tone: 'info' },
   balance: { name: 'Balance or total', tone: 'info' },
   score: { name: 'Score', tone: 'info' }
};

/** What a mark is called on this paper: on a bill, the company is who they pay, not who pays them. Pure. */
export const markName = (kind: MarkKind, group: SentItem['group'] | undefined): string =>
   kind === 'employer' && group === 'bill' ? 'Company' : MARK_LOOK[kind].name;

/** What an evidence row is about: the papers behind it, the marks that answer it, and what to say when there are none. */
export const ROW_LOOK: Record<EvidenceKey, { groups: Array<SentItem['group']>; kinds: MarkKind[]; none: string }> = {
   payslip: {
      groups: ['pay'],
      kinds: ['net_pay', 'gross_pay', 'deductions', 'loan', 'employer', 'name', 'period'],
      none: 'No pay marked on this page.'
   },
   // A payment with no name is asked about here and in the money left; in the gambling row it would look like betting.
   history: {
      groups: ['history'],
      kinds: ['name', 'period', 'balance', 'late', 'big_out', 'score'],
      none: 'No name, dates or totals marked on this page.'
   },
   landing: { groups: ['history'], kinds: ['pay_in', 'big_in'], none: 'No pay marked on this page.' },
   route: { groups: ['history', 'pay'], kinds: ['pay_in', 'employer', 'net_pay'], none: 'No pay marked on this page.' },
   payday: { groups: ['history', 'pay'], kinds: ['pay_in', 'period'], none: 'No pay marked on this page.' },
   bills: {
      groups: ['bill'],
      kinds: ['bill_total', 'bill_month', 'bill_before', 'late', 'due_date', 'name'],
      none: 'No amount marked on this page.'
   },
   gambling: { groups: ['history'], kinds: ['betting'], none: 'No betting marked on this page.' },
   // Their own answers: the row has no paper to open (useRowPapers.ts).
   family: { groups: [], kinds: [], none: 'Nothing about family marked on this page.' },
   left: {
      groups: ['pay', 'bill', 'history'],
      kinds: ['net_pay', 'deductions', 'pay_in', 'bill_total', 'bill_month', 'loan', 'late', 'big_out'],
      none: 'Nothing for the sum marked on this page.'
   }
};

/** The entry that holds the paper a fact was read from; null = not in the list (a file that is gone). Pure. */
export function quotedItem(items: SentItem[], ref: PaperRef | undefined): SentItem | null {
   if (!ref) return null;
   const has = items.filter((i) => i.files.length);
   return (
      (ref.docId && has.find((i) => i.docId === ref.docId)) ||
      has.find((i) => i.files.some((f) => ref.paths.includes(f.path))) ||
      // Sent again later: the list shows the newest send of the two.
      has.find((i) => i.docId && ref.at && (i.at === ref.at || i.again.includes(ref.at))) ||
      null
   );
}
/** Where in that entry to start: the photo or PDF page the reader named, else its first file. Pure. */
export function quotedSpot(item: SentItem | undefined, ref: PaperRef | undefined): { file: number; page?: number } {
   if (!item || !ref) return { file: 0 };
   // Pages count photos only when every file is one photo; next to a PDF nobody can tell which file a page is in.
   const photos = ref.paths.length > 1 && item.files.every((f) => f.kind === 'photo' || f.kind === 'heic');
   const path = photos && ref.page ? ref.paths[ref.page - 1] : undefined;
   const at = item.files.findIndex((f) => (path ? f.path === path : ref.paths.includes(f.path)));
   const file = Math.max(at, 0);
   return ref.page && ref.paths.length === 1 && item.files[file]?.kind === 'pdf' ? { file, page: ref.page } : { file };
}

type Spot = { key: string; file: number; page: number };
/**
 * The amount a row quotes, looked for in the AI's marks: `on` = the first page that shows it, the quoted paper's own pages
 * first; `gone` = every page of the quoted payslip has a take-home pay marked and none is this one, so the read behind the
 * row mixed something up. Never "gone" for anything else: the AI can miss a line. Pure.
 */
export function quotedAmount(
   pages: Array<{ key: string; file: number; marks: PaperMark[] | null }>,
   quote: Quote | undefined,
   paper: string | undefined,
   kinds: MarkKind[]
): { on: Spot | null; gone: boolean } {
   const amount = quote?.amount;
   if (amount == null) return { on: null, gone: false };
   const own = pages.filter((p) => p.key === paper);
   const spots = [...own, ...pages.filter((p) => p.key !== paper)].flatMap((p) => {
      const hit = p.marks?.find((m) => kinds.includes(m.kind) && hasAmount(m.text, amount));
      return hit ? [{ key: p.key, file: p.file, page: hit.page }] : [];
   });
   const gone =
      !spots.length &&
      kinds.includes('net_pay') &&
      own.length > 0 &&
      own.every((p) => p.marks?.some((m) => m.kind === 'net_pay' && /\d/.test(m.text)));
   return { on: spots[0] ?? null, gone };
}

/** The papers behind one row: the one the row quotes, then its main kind, newest first; one nobody could read goes last. Pure. */
export function papersForRow(items: SentItem[], row: EvidenceKey, ref?: PaperRef): SentItem[] {
   const quoted = quotedItem(items, ref);
   const { groups } = ROW_LOOK[row];
   const rank = (i: SentItem) => groups.indexOf(i.group) + (i.read === 'failed' || i.help === 'unusable' ? groups.length : 0);
   const rest = items.filter((i) => i !== quoted && i.files.length && groups.includes(i.group)).sort((a, b) => rank(a) - rank(b));
   return quoted ? [quoted, ...rest] : rest;
}

/** The marks of one page in the order the list shows them: the row's own first. Pure. */
export function splitMarks(marks: PaperMark[], page: number, focus: MarkKind[] | null): { main: PaperMark[]; rest: PaperMark[] } {
   const here = marks.filter((m) => m.page === page).sort((a, b) => a.y - b.y || a.x - b.x);
   if (!focus) return { main: here, rest: [] };
   return { main: here.filter((m) => focus.includes(m.kind)), rest: here.filter((m) => !focus.includes(m.kind)) };
}

/** Where the server finds this file; null = nothing to mark (a video, or a chat picture that was not saved). Pure. */
export function markFileOf(f: SentFile): { bucket: string; path: string } | null {
   if ((f.kind !== 'photo' && f.kind !== 'pdf') || notSaved(f)) return null;
   return { bucket: f.url ? 'messenger-attachments' : evidenceBucketOf(f.path, f.origin), path: f.path };
}
export const markKey = (f: { bucket: string; path: string }): string => `${f.bucket}/${f.path}`;

// ── Zoom ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type Size = { w: number; h: number };
/** The page on the stage: its top left corner and its size, in pixels. */
export type View = { x: number; y: number; w: number; h: number };
/** Room kept beside the page for the names of the marks, when the stage is wide enough. */
export const TAG_ROOM = 196;
const EDGE = 20;
const MAX_ZOOM = 8;

/** The whole page, as large as it goes. Pure. */
export function fitView(stage: Size, page: Size, tags: boolean): View {
   const room = tags && stage.w >= 720 ? TAG_ROOM : 0;
   const s = Math.min((stage.w - room - EDGE * 2) / page.w, (stage.h - EDGE * 2) / page.h);
   const w = Math.max(1, page.w * s);
   const h = Math.max(1, page.h * s);
   return { x: (stage.w - room - w) / 2, y: (stage.h - h) / 2, w, h };
}

/** Wider than this a page is no easier to read; a phone screenshot is drawn about as large as a phone held close. */
const WIDEST = 1500;
const WIDEST_PHONE = 620;
/** How it opens: as wide as the stage, from the top, so the print can be read; it goes on below. Pure. */
export function startView(stage: Size, page: Size, tags: boolean): View {
   const fit = fitView(stage, page, tags);
   const room = tags && stage.w >= 720 ? TAG_ROOM : 0;
   const w = Math.min(stage.w - room - EDGE * 2, page.h / page.w > 1.7 ? WIDEST_PHONE : WIDEST);
   if (w <= fit.w) return fit;
   const h = (page.h / page.w) * w;
   return { x: (stage.w - room - w) / 2, y: h <= stage.h ? (stage.h - h) / 2 : EDGE / 2, w, h };
}

/** Never lost: a page larger than the stage covers it, a smaller one stays inside. Pure. */
export function keepIn(v: View, stage: Size): View {
   const side = (at: number, size: number, room: number) =>
      size <= room ? Math.min(Math.max(at, 0), room - size) : Math.min(Math.max(at, room - size - EDGE * 3), EDGE * 3);
   return { ...v, x: side(v.x, v.w, stage.w), y: side(v.y, v.h, stage.h) };
}

/** Closer or further, with the spot under the finger staying where it is. Pure. */
export function zoomAt(v: View, by: number, at: { x: number; y: number }, stage: Size, fit: View): View {
   const w = Math.min(Math.max(v.w * by, fit.w), fit.w * MAX_ZOOM);
   const k = w / v.w;
   return w === fit.w ? fit : keepIn({ x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k, w, h: v.h * k }, stage);
}

/** Right up to one mark, with enough around it to read the line it is on. Pure. */
export function viewOf(m: MarkBox, stage: Size, fit: View): View {
   const bw = (m.w / 1000) * fit.w;
   const bh = (m.h / 1000) * fit.h;
   const k = Math.min(Math.max(Math.min((stage.w * 0.72) / bw, (stage.h * 0.16) / bh), 1), MAX_ZOOM);
   const w = fit.w * k;
   const h = fit.h * k;
   return keepIn({ x: stage.w / 2 - ((m.x + m.w / 2) / 1000) * w, y: stage.h / 2 - ((m.y + m.h / 2) / 1000) * h, w, h }, stage);
}

/** Name tags beside the page: each next to its mark, pushed down when two would touch. Pure. */
export function spreadTags(ys: number[], gap: number, height: number): number[] {
   const out: number[] = [];
   for (const y of ys) out.push(Math.max(y, out.length ? out[out.length - 1] + gap : gap / 2));
   const over = out.length ? out[out.length - 1] - (height - gap / 2) : 0;
   if (over > 0) for (let i = out.length - 1, limit = height - gap / 2; i >= 0; i -= 1, limit -= gap) out[i] = Math.min(out[i], limit);
   return out;
}
