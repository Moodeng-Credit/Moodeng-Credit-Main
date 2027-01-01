import { type ReactNode, useEffect, useRef, useState } from 'react';

import FaultCard from '@/components/papersGuide/FaultCard';
import { useFaultGuide } from '@/components/papersGuide/useFaultGuide';

import { type DoorCard, doorWords } from '@/lib/doorFault';
import type { GuideAt } from '@/lib/guideEvents';
import type { FaultPaper, PaperFault } from '@/lib/paperFaults';
import { fetchMyPapers } from '@/lib/papersApi';
import type { MyPapers, PapersLanguage } from '@/lib/papersStep';
import { paperSentAs, readSentAs, type SentAs } from '@/lib/pdfFirst';

/** Their own list, for a door they are signed in on. Null = not looked, no list for them, or it could not be read: the door as it was. A new `turn` = look again. */
export function useMyPapers(on: boolean, amount: number | null, preview?: MyPapers, turn = 0): MyPapers | null {
   const [papers, setPapers] = useState<MyPapers | null>(preview ?? null);
   useEffect(() => {
      if (!on || preview) return undefined;
      let alive = true;
      void fetchMyPapers('', amount).then((next) => alive && next && setPapers(next));
      return () => {
         alive = false;
      };
   }, [on, amount, preview, turn]);
   return on || preview ? papers : null;
}

/**
 * The loan form's fix card on another door: the picture, what we saw, the one thing to send, and the same ways to the guide. The button
 * belongs to the page (`children`), and goes away while the guide is open: that has its own. `row` null = a door that knows no paper:
 * the card alone.
 */
export default function DoorFault({
   card,
   language,
   place,
   person,
   preview = false,
   paperName = null,
   sentAs,
   onSend,
   onOpen,
   children
}: {
   card: DoorCard | { row: FaultPaper | null; fault: PaperFault; before?: undefined };
   language: PapersLanguage;
   place: GuideAt['place'];
   person?: string;
   preview?: boolean;
   /** For screen readers: the paper's own name. */
   paperName?: string | null;
   sentAs?: SentAs | null;
   /** The guide's button. Straight from the tap. */
   onSend: () => void;
   /** The guide took the card's place, or gave it back. */
   onOpen?: (open: boolean) => void;
   children?: ReactNode;
}) {
   const { row } = card;
   const guide = useFaultGuide({
      row: row ?? { id: 'papers_history', code: null, days: null },
      fault: card.fault ?? null,
      before: card.before ?? null,
      language,
      place,
      person,
      preview,
      sentAs: sentAs ?? (row ? paperSentAs(row, readSentAs(person, (row as { doc?: string | null }).doc ?? null)) : null),
      off: row === null,
      onSend
   });
   const tell = useRef(onOpen);
   tell.current = onOpen;
   useEffect(() => tell.current?.(guide.open), [guide.open]);
   return (
      <div
         className="flex flex-col gap-3"
         data-i18n-skip={language === 'fil' ? true : undefined}
         data-place={place}
         data-testid="door-fault"
         data-whole={row ? true : undefined}
      >
         {guide.panel ?? <FaultCard fault={doorWords(card as DoorCard)} paperName={paperName} skipTranslate={language === 'fil'} />}
         {guide.lines}
         {guide.open ? null : children}
      </div>
   );
}
