import { type ReactNode, useState } from 'react';

import { CircleCheck, TriangleAlert } from 'lucide-react';

import { FoldBox, FoldLink } from '@/app/admin/scorecard/FoldBox';
import { LINK_BTN } from '@/app/admin/scorecard/scorecardLook';
import { WEB_PAY_FIRST, type WebPayState, webPayView } from '@/app/admin/scorecard/webPayView';

// "Web Pay payments" on the person page, under "Where the money goes": who got each "Web Pay" payment of their GCash
// history, over all their papers together (webPayRead.ts). For the team only; it decides nothing. Red is only on a payment
// that was traced to a betting site, next to the name it was traced to.

const Bet = ({ children }: { children: ReactNode }) => <span className="font-bold text-[var(--bento-bad)]">{children}</span>;

/** A name a payment was traced to. */
const Name = ({ name, bet }: { name: string; bet: boolean }) => (bet ? <Bet>{name}, betting site</Bet> : name);

const SIGN = '-mt-0.5 mr-1 inline size-4';

/** Nothing at all when there is no Web Pay in their papers, and nothing while it is read. `saidAbove`: "What doesn't add up" has its Web Pay line. */
export function WebPayBlock({ state, saidAbove, onAgain }: { state: WebPayState; saidAbove: boolean; onAgain: () => void }) {
   const [all, setAll] = useState(false);
   if (state === null || state === 'loading') return null;
   if (state === 'failed' || state === 'retrying')
      return (
         <p className="mt-3 text-[13px] text-[#cfc6dd]" data-testid="web-pay-failed" role="alert">
            <span className="font-bold text-white">Web Pay: not checked.</span> The papers could not be read.
            <button className={LINK_BTN} disabled={state === 'retrying'} onClick={onAgain} type="button">
               {state === 'retrying' ? 'Trying again…' : 'Try again'}
            </button>
         </p>
      );
   const v = webPayView(state, saidAbove);
   const pays = all ? v.pays : v.pays.slice(0, WEB_PAY_FIRST);
   return (
      <FoldBox className="mt-3" name="web-pay" title="Web Pay payments">
         <div className="ev-tile ev-box ph-no-capture space-y-2.5 break-words" data-clarity-mask="true" data-testid="web-pay">
            <div className="space-y-1">
               {v.line ? (
                  <p className="max-w-[75ch]" data-part="line">
                     {v.tone === 'good' ? (
                        <CircleCheck aria-hidden="true" className={`${SIGN} text-[var(--bento-ok)]`} strokeWidth={2.6} />
                     ) : null}
                     {v.tone === 'ask' ? (
                        <span className="text-[var(--bento-warn)]">
                           <TriangleAlert aria-hidden="true" className={SIGN} strokeWidth={2.6} />
                           {v.line}
                        </span>
                     ) : (
                        v.line
                     )}
                  </p>
               ) : null}
               <p className="tabular-nums first-letter:uppercase" data-part="counts">
                  {v.counts.map((c, i) => (
                     <span key={c.key}>
                        {i ? ' · ' : ''}
                        {c.key === 'bet' ? <Bet>{c.text}</Bet> : c.text}
                     </span>
                  ))}
               </p>
               {v.week ? (
                  <p className="tabular-nums" data-part="week">
                     Busiest: {v.week}
                  </p>
               ) : null}
            </div>
            {v.names.length ? (
               <div data-part="names">
                  <h4 className="ev-box-title">Who got them</h4>
                  <ul>
                     {v.names.map((x) => (
                        <li key={x.name}>
                           <Name bet={x.bet} name={x.name} />
                           <span className="ev-quiet tabular-nums">
                              {' '}
                              · {x.times}, {x.php}
                           </span>
                        </li>
                     ))}
                  </ul>
               </div>
            ) : null}
            <div data-part="pays">
               <h4 className="ev-box-title">Each payment, newest first</h4>
               <table className="text-left tabular-nums">
                  <thead className="sr-only">
                     <tr>
                        <th scope="col">Day</th>
                        <th scope="col">Time</th>
                        <th scope="col">Pesos</th>
                        <th scope="col">Who got it</th>
                     </tr>
                  </thead>
                  <tbody>
                     {pays.map((p, i) => (
                        <tr className="align-top" key={i}>
                           <td className="whitespace-nowrap py-0.5 pl-0 pr-4">{p.day}</td>
                           <td className="ev-quiet whitespace-nowrap py-0.5 pr-4">{p.at}</td>
                           <td className="whitespace-nowrap py-0.5 pr-5 text-right font-bold">{p.php}</td>
                           <td className="py-0.5">
                              {p.name ? <Name bet={p.bet} name={p.name} /> : <span className="ev-quiet">name not found</span>}
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
               {v.pays.length > WEB_PAY_FIRST ? (
                  <div className="-ml-1 mt-1">
                     <FoldLink onClick={() => setAll((x) => !x)} open={all}>
                        {all ? 'Show fewer' : `Show all ${v.pays.length}`}
                     </FoldLink>
                  </div>
               ) : null}
            </div>
            {v.ask ? (
               <div data-part="ask">
                  <h4 className="ev-box-title">What would settle it</h4>
                  <p className="max-w-[75ch]">{v.ask}</p>
               </div>
            ) : null}
         </div>
      </FoldBox>
   );
}
