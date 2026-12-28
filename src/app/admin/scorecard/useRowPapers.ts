import { useEffect, useMemo, useState } from 'react';

import type { RowPaper } from '@/app/admin/requestPipeline';
import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import type { About } from '@/app/admin/user/files/FileViewer';
import { papersForRow, quotedSpot } from '@/app/admin/user/files/theatreModel';
import { useRequestFiles } from '@/app/admin/useRequestFiles';

// "See the paper" on the evidence card: the papers behind one row, in the big view. Their files are read on the first
// tap, or when the pointer reaches the button: the card is on every call sheet and most openings never look at a paper.

const NONE: RowPaper[] = [];
/** These say something was seen, so there may be a paper to look at. */
const SEEN: ReadonlySet<EvidenceRow['state']> = new Set(['covered', 'partly', 'ask', 'found']);
export const mayHavePaper = (r: EvidenceRow): boolean => SEEN.has(r.state);

export type RowPapers = {
   see: (r: EvidenceRow) => void;
   /** Starts reading their files, a tap is likely. Opens nothing. */
   warm?: () => void;
   /** The row whose papers are being opened. */
   opening: EvidenceRow['key'] | null;
   /** What to say under a row whose papers could not be shown. */
   say: { row: EvidenceRow['key']; text: string } | null;
};

export function useRowPapers(userId: string) {
   const [asked, setAsked] = useState(false);
   const [about, setAbout] = useState<About | null>(null);
   const files = useRequestFiles(userId, NONE, asked);
   useEffect(() => {
      setAsked(false);
      setAbout(null);
   }, [userId]);
   const items = useMemo(
      () => (about && files.ready ? papersForRow(files.items, about.row, about.quote?.paper) : []),
      [about, files.ready, files.items]
   );

   const { ready, open, onOpen } = files;
   const first = items[0]?.key;
   const spot = quotedSpot(items[0], about?.quote?.paper);
   const [shown, setShown] = useState<About | null>(null);
   useEffect(() => {
      // Once per tap: closing the view must not open it again.
      if (!about || !ready || shown === about || !first) return;
      setShown(about);
      onOpen(first, spot.file, spot.page);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [about, ready, shown, first]);

   const text = !about
      ? null
      : files.failed
        ? 'Could not load their papers. Tap to try again.'
        : ready && !first
          ? files.notLoaded.length
             ? `Could not load everything (${files.notLoaded.join(', ')}). Tap to try again.`
             : 'No paper here. This comes from what they told us, or the file is gone.'
          : null;
   const rows: RowPapers = {
      see: (r) => {
         // Files read before the first tap are shown even when some places failed, as on a tap without that.
         if (files.failed || (about && files.notLoaded.length)) files.again();
         setAsked(true);
         setAbout({ row: r.key, label: r.label, fact: r.fact, quote: r.quote });
      },
      warm: () => setAsked(true),
      opening: about && !ready && !files.failed ? about.row : null,
      say: about && text ? { row: about.row, text } : null
   };
   return { rows, about, order: items.map((i) => i.key), files, isOpen: Boolean(about && ready && open) };
}
