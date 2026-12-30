import { useEffect, useMemo, useState } from 'react';

import type { RowPaper } from '@/app/admin/requestPipeline';
import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import type { About } from '@/app/admin/user/files/FileViewer';
import { papersForRow, quotedItem, quotedSpot } from '@/app/admin/user/files/theatreModel';
import { useRequestFiles } from '@/app/admin/useRequestFiles';

// "See the paper" on the evidence card: the papers behind one row open in a window at the side (PaperWindow.tsx), on a small
// screen under the row (PaperInline.tsx), and "Open big" there opens one in the big view. Their files are read once the card is on screen and the browser has nothing else to do, so the
// tap does not wait; "Files they sent" on the same page needs the same read, and the two share it (filesApi.ts loadFiles).

const NONE: RowPaper[] = [];
/** The files are asked for this long after the card at the latest, however busy the browser is. */
const IDLE_MS = 2000;
/** Browsers without idle time to give (Safari). */
const NO_IDLE_MS = 300;
/** These say something was seen, so there may be a paper to look at. */
const SEEN: ReadonlySet<EvidenceRow['state']> = new Set(['covered', 'partly', 'ask', 'found']);
/** The family row is their own answers: there is no paper behind it. */
export const mayHavePaper = (r: EvidenceRow): boolean => r.key !== 'family' && SEEN.has(r.state);

/** The window's id: the row's button says that it opens it. */
export const PAPER_WINDOW_ID = 'paper-window';

export type RowPapers = {
   /** Shows the papers of this row; on the row that shows them already, puts them away. `byKey` = with the keyboard. */
   see: (r: EvidenceRow, byKey?: boolean) => void;
   /** They are in the window at the side, not under the row. */
   inWindow?: boolean;
   /** Starts reading their files, a tap is likely. Opens nothing. */
   warm?: () => void;
   /** The row whose papers are being opened. */
   opening: EvidenceRow['key'] | null;
   /** The row whose papers are on screen. */
   openRow: EvidenceRow['key'] | null;
   /** Its papers, the quoted one first. */
   items: SentItem[];
   /** Links to the photos and PDFs, by path; empty until they are made. */
   urls: Record<string, string>;
   /** Where in the quoted paper the row's number was read. */
   quoted: { key: string; file: number; page?: number } | null;
   /** Opens one of them in the big view. */
   big: (key: string, file: number, page?: number, here?: boolean) => void;
   close: () => void;
   /** What to say under a row whose papers could not be shown. */
   say: { row: EvidenceRow['key']; text: string } | null;
};

/** `cardReady` = the card is drawn, so their files can be read ahead of the first tap. */
export function useRowPapers(userId: string, opts: { cardReady?: boolean; evidenceLoad?: Promise<EvidenceLoad> } = {}) {
   const [asked, setAsked] = useState(false);
   const [about, setAbout] = useState<About | null>(null);
   const files = useRequestFiles(userId, NONE, asked, opts.evidenceLoad);
   useEffect(() => {
      setAsked(false);
      setAbout(null);
   }, [userId]);
   const cardReady = opts.cardReady === true;
   useEffect(() => {
      if (!cardReady) return undefined;
      const read = () => setAsked(true);
      if (typeof window.requestIdleCallback === 'function') {
         const id = window.requestIdleCallback(read, { timeout: IDLE_MS });
         return () => window.cancelIdleCallback(id);
      }
      const id = window.setTimeout(read, NO_IDLE_MS);
      return () => window.clearTimeout(id);
   }, [cardReady, userId]);

   const { ready, open, setOpen } = files;
   const items = useMemo(
      () => (about && ready ? papersForRow(files.items, about.row, about.quote?.paper) : []),
      [about, ready, files.items]
   );
   const quote = useMemo(() => {
      const item = quotedItem(items, about?.quote?.paper);
      return item ? { key: item.key, ...quotedSpot(item, about?.quote?.paper) } : null;
   }, [items, about]);
   const first = items.length > 0;
   const openRow = about && first ? about.row : null;

   const text = !about
      ? null
      : files.failed
        ? 'Could not load their papers. Tap to try again.'
        : ready && !first
          ? files.notLoaded.length
             ? `Could not load everything (${files.notLoaded.join(', ')}). Tap to try again.`
             : 'No paper here. This comes from what they told us, or the file is gone.'
          : null;
   const close = () => {
      setAbout(null);
      setOpen(null);
   };
   const rows: RowPapers = {
      see: (r) => {
         if (openRow === r.key) return close();
         // Files read before the first tap are shown even when some places failed, as on a tap without that. A second tap on
         // a row with nothing behind it looks again: the paper may have come in since.
         if (files.failed || (about && files.notLoaded.length) || (about?.row === r.key && text)) files.again();
         // They were made when the card was drawn, often long before this tap.
         else files.renewLinks();
         setAsked(true);
         setOpen(null);
         return setAbout({ row: r.key, label: r.label, fact: r.fact, quote: r.quote });
      },
      warm: () => setAsked(true),
      opening: about && !ready && !files.failed ? about.row : null,
      openRow,
      items,
      urls: files.urls,
      quoted: quote,
      big: files.onOpen,
      close,
      say: about && text ? { row: about.row, text } : null
   };
   return { rows, about, order: items.map((i) => i.key), files, isOpen: Boolean(about && ready && open) };
}
