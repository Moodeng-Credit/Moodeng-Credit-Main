import type { ReactNode } from 'react';

import DoorFault, { useMyPapers } from '@/components/papersGuide/DoorFault';

import { rowCard, rowOfLabel } from '@/lib/doorFault';
import type { InfoNeeded } from '@/lib/infoNeeded';
import { type MyPapers, type PapersLanguage, paperText } from '@/lib/papersStep';

type Item = InfoNeeded['items'][number];

/**
 * Home's "We need …" list: what was wrong with the paper they sent, where their list has it; else the plain line. In a file of its own, loaded
 * only when something is asked: the guides are big, and most visits to Home need none of them.
 */
export default function HomeFaults({
   info,
   language,
   papers,
   onSend,
   plain
}: {
   info: InfoNeeded;
   language: PapersLanguage;
   /** Preview: their list. */
   papers?: MyPapers;
   onSend: () => void;
   plain: (item: Item) => ReactNode;
}) {
   const mine = useMyPapers(true, info.amount, papers);
   return (
      <>
         {info.items.map((item) => {
            const card = item.kind === 'question' ? null : rowCard(rowOfLabel(mine, item.label), language);
            return card ? (
               <DoorFault
                  card={card}
                  key={item.label}
                  language={language}
                  onSend={onSend}
                  paperName={paperText(item.label, language)}
                  place="home"
                  preview={Boolean(papers)}
               />
            ) : (
               plain(item)
            );
         })}
      </>
   );
}
