import { type ReactNode, useEffect, useState } from 'react';

import AppGuide, { GuidePick } from '@/components/papersGuide/AppGuide';

import { cantFault } from '@/lib/cantGet';
import type { GuideAt } from '@/lib/guideEvents';
import { trackGuide } from '@/lib/guideEvents';
import { type FaultPaper, paperApp, type PaperFault, quietDays } from '@/lib/paperFaults';
import { APP_GUIDE_COPY, guidePicks, type GuideWay, openGuide, saveGuidePick } from '@/lib/papersHowTo';
import { keepDates, type PapersLanguage, SAW_APPS } from '@/lib/papersStep';
import { type BeforeCard, beforeGuide } from '@/lib/payslipsBefore';
import { easierPdf, PDF_COPY, type SentAs } from '@/lib/pdfFirst';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';

/** A second way on inside a card: a link, never a second button. */
export const cardLink =
   '-my-1.5 min-h-[44px] self-start text-left text-[15px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]';

/**
 * What goes with a card on every door (the loan form, /documents, a send link, a proof link, Home): the way to the guide, the guide itself in
 * the card's place, and the two lines that can stand under a history. `row` = the paper as the card reads it, with the fault's code.
 * panel = the guide is open: it takes the card's place. lines = what stands between the card and its button, null while the guide is open.
 */
export function useFaultGuide({
   row,
   fault,
   before,
   language,
   place,
   person,
   preview = false,
   sentAs,
   off = false,
   saved = false,
   cant = false,
   asksPassword = fault?.action === 'password',
   onSend,
   onPassword
}: {
   row: FaultPaper;
   fault: PaperFault | null;
   before: BeforeCard | null;
   language: PapersLanguage;
   place: GuideAt['place'];
   person?: string;
   preview?: boolean;
   /** How the newest file was sent, when we know. */
   sentAs: SentAs | null;
   /** They picked files already: nothing of this now. */
   off?: boolean;
   /** The page keeps what they filled in. */
   saved?: boolean;
   /** They said they can't get it: the guide to that paper, from its start, also where no card stands. `show` opens it. */
   cant?: boolean;
   /** The password box is on the page now. */
   asksPassword?: boolean;
   /** The guide's one button. Synchronous: the phone's file picker only opens from the tap itself. */
   onSend: () => void;
   /** The guide was about the password: back to its box. */
   onPassword?: () => void;
}): { open: boolean; close: () => void; hasGuide: boolean; show: () => void; panel: ReactNode; lines: ReactNode } {
   // asking = which app or kind is still theirs to say.
   const [how, setHow] = useState<'closed' | 'open' | 'asking'>('closed');
   const [picks, setPicks] = useState(() => guidePicks(person));
   // The way in the guide, when they tapped one: the other way, or "Easier: get the PDF".
   const [way, setWay] = useState<GuideWay | 'easier' | undefined>(undefined);
   useEffect(() => {
      if (how === 'closed') setWay(undefined);
   }, [how]);
   const card = fault ?? before;
   const helps = cant && (!card || before?.variant === 'ask');
   const at: GuideAt | null = helps
      ? { place, paper: row.id, code: 'cant_get', variant: 'plain' }
      : card && { place, paper: row.id, code: card.code, variant: card.variant };
   const opens = off
      ? null
      : helps
        ? openGuide(row, cantFault(row.id), language, picks, undefined, way)
        : fault
          ? openGuide(row, fault, language, picks, undefined, way)
          : before
            ? beforeGuide(before, language, picks)
            : null;
   const howTo = how === 'closed' ? null : opens;
   const pick = howTo ? (howTo.pick ?? (how === 'asking' ? howTo.asked : null)) : null;
   const copy = APP_GUIDE_COPY[language] ?? APP_GUIDE_COPY.en;
   const twoWords = TWO_MONTHS_COPY[language] ?? TWO_MONTHS_COPY.en;
   const app = paperApp(row);

   const panel =
      pick && at ? (
         <GuidePick
            at={at}
            group={pick}
            language={language}
            onBack={() => setHow(howTo?.guide ? 'open' : 'closed')}
            onPick={(id) => {
               if (!preview) saveGuidePick(person, pick, id);
               setPicks((p) => ({ ...p, [pick]: id }));
               setHow('open');
            }}
         />
      ) : howTo?.guide && at ? (
         <AppGuide
            at={at}
            language={language}
            onBack={() => setHow('closed')}
            onButton={() => {
               if (howTo.guide.button === 'send') return onSend();
               onPassword?.();
               setHow('closed');
            }}
            onChange={howTo.asked ? () => setHow('asking') : undefined}
            onWay={setWay}
            saved={saved}
            spec={howTo.guide}
         />
      ) : null;

   const easier = fault && !off ? easierPdf(row, fault, sentAs) : null;
   const quiet = fault && !off ? quietDays(row, language) : null;
   const lines =
      off || howTo || !card || before?.variant === 'ask' ? null : (
         <>
            {quiet ? (
               <p
                  className="text-pretty text-[14px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]"
                  data-i18n-skip={language === 'fil' ? true : undefined}
                  data-testid="paper-quiet-days"
               >
                  {keepDates(quiet)}
               </p>
            ) : null}
            {easier && at ? (
               // The same guide, said as the reason to open it: one link, not two.
               <button
                  className={`${cardLink} text-pretty py-1.5 leading-[20px]`}
                  data-testid="paper-easier-pdf"
                  onClick={() => {
                     trackGuide('paper_easier_pdf', at, { guide: easier });
                     setWay('easier');
                     setHow('open');
                  }}
                  type="button"
               >
                  {(PDF_COPY[language] ?? PDF_COPY.en).easier(easier)}
               </button>
            ) : opens ? (
               <button className={cardLink} data-testid="paper-how" onClick={() => setHow('open')} type="button">
                  {fault && (opens.guide?.button === 'password' || (opens.pick && asksPassword))
                     ? copy.password
                     : fault && opens.guide?.kind === 'history' && opens.asked === null && app
                       ? copy.from(SAW_APPS[app])
                       : twoWords.how}
               </button>
            ) : null}
         </>
      );
   return { open: howTo !== null, close: () => setHow('closed'), hasGuide: opens !== null, show: () => setHow('open'), panel, lines };
}
