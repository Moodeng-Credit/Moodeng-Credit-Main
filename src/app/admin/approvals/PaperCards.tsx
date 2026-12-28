import { Children, type ReactNode } from 'react';

/** The cards, with the line above the first older one. `olderAt` = its place in the list, -1 when there is none. */
export default function PaperCards({ children, olderAt }: { children: ReactNode; olderAt: number }) {
   const cards = Children.toArray(children);
   return (
      <ul className="space-y-3">
         {olderAt < 0 ? (
            cards
         ) : (
            <>
               {cards.slice(0, olderAt)}
               <li className="pt-3" data-testid="older-papers">
                  <h3 className="text-lg font-black text-white">
                     Older than a week, still undecided <span className="text-[#a89bb8]">{cards.length - olderAt}</span>
                  </h3>
                  <p className="text-sm text-[#a89bb8]">They still wait for a yes or no from us. They are not in the count on Home.</p>
               </li>
               {cards.slice(olderAt)}
            </>
         )}
      </ul>
   );
}
