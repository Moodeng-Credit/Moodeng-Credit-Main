// The bakery's things, in the order of what is open to her (2027-01-02): what she can have now, outfits and things for her
// room together; then what is still to save for, cheapest first, each with how far to go and "Make this my goal", the gifts
// of Morning Rush last; then what is hers (outfits: wear / wearing; the rest stands in her room). Bought once, kept for
// good, and never the limit (the question says so). Draws only when my_wardrobe answered: BakeryPage keeps the old page else.
import { type ReactNode, useEffect, useRef } from 'react';

import { useNavigate } from 'react-router-dom';

import { RollIcon } from '@/views/pandesal/art';
import { WAIT_HUB_PATH, WARDROBE_HASH } from '@/views/pandesal/entry';
import { GoalButton } from '@/views/pandesal/Purse';
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import { bakeryView, getView, type Thing } from '@/views/pandesal/things';
import type { WardrobeId } from '@/views/pandesal/types';
import { useBuyThing } from '@/views/pandesal/useThings';
import { rushText } from '@/views/tansan/rush/strings';

export function ThingShelf({
   lang,
   things,
   have,
   onSpend,
   children
}: {
   lang: PdlLang;
   things: Thing[];
   have: number;
   onSpend: (spend: number) => void;
   /** The shelf of before (limit, lucky try), between what she can have now and what is still to save for. */
   children?: ReactNode;
}) {
   const navigate = useNavigate();
   const b = useBuyThing(lang, onSpend);
   const top = useRef<HTMLElement>(null);
   const hats = useRef<HTMLDivElement>(null);
   // Opened from her place ("Moodeng's wardrobe"): start at her outfits, or at the things when she has none yet.
   useEffect(() => {
      if (window.location.hash === `#${WARDROBE_HASH}`) (hats.current ?? top.current)?.scrollIntoView?.();
   }, []);
   // The question stands at the top of the things: it is brought into view from wherever it was asked.
   useEffect(() => {
      if (b.ask && top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView();
   }, [b.ask]);
   const v = bakeryView(things, have);
   const next = getView(things, have, null).next;
   const asked = b.ask ? things.find((t) => t.id === b.ask) : undefined;
   const fail = b.failed ? (
      <p className="fail" role="status">
         {bt(lang, 'failed')}
      </p>
   ) : null;

   if (asked)
      return (
         <section className="ward" data-wardrobe ref={top}>
            <div className="plank w-ask" data-wask={asked.id} data-done={b.bought ? '' : undefined}>
               <img className="w-big" src={asked.art} alt={asked.alt} draggable={false} />
               {b.bought ? (
                  <>
                     <div className="sum">{bt(lang, 'wMine')}</div>
                     {asked.kind === 'hat' ? (
                        <button
                           type="button"
                           className="go"
                           disabled={b.busy}
                           onClick={() => void b.wear(asked.id as WardrobeId)}
                           data-testid="wardrobe-wear-now"
                        >
                           <span>{bt(lang, b.busy ? 'busy' : 'wWearNow')}</span>
                        </button>
                     ) : (
                        <>
                           <p className="w-keep">{ht(lang, 'roomIn')}</p>
                           <button type="button" className="go" onClick={() => navigate(WAIT_HUB_PATH)} data-testid="thing-visit">
                              <span>{rushText(lang, 'giftSee')}</span>
                           </button>
                        </>
                     )}
                  </>
               ) : (
                  <>
                     <div className="sum" data-wq>
                        {bt(lang, 'wAsk', { name: asked.name, n: asked.price })}
                     </div>
                     <p className="w-keep">{bt(lang, 'wKeep')}</p>
                     <button type="button" className="go" disabled={b.busy} onClick={() => void b.buy(asked)} data-testid="wardrobe-yes">
                        <span>{bt(lang, b.busy ? 'busy' : 'wYes')}</span>
                     </button>
                  </>
               )}
               {fail}
               <button type="button" className="lnk" onClick={b.back}>
                  {bt(lang, 'back')}
               </button>
            </div>
         </section>
      );

   const card = (t: Thing) => {
      const more = t.price - have;
      const state = t.owned ? (t.worn ? 'worn' : 'wear') : t.gift ? 'gift' : more > 0 ? 'short' : 'buy';
      return (
         <div key={t.id} className={`plank w-card ${state}`} data-ward={t.id} data-state={state}>
            <img className="w-art" src={t.art} alt={t.alt} draggable={false} loading="lazy" />
            <div className="nm">{t.title}</div>
            {state === 'buy' || state === 'short' ? (
               <span className="price">
                  <RollIcon />
                  {t.price}
               </span>
            ) : null}
            {t.only && !t.owned ? <div className="w-only">{t.only}</div> : null}
            {state === 'short' ? (
               <>
                  <div className="w-note">{bt(lang, 'more', { n: more })}</div>
                  <div className="gbar" aria-hidden="true">
                     <i style={{ width: `${Math.round((Math.max(0, have) / t.price) * 100)}%` }} />
                  </div>
                  <GoalButton thing={t} lang={lang} />
               </>
            ) : null}
            {state === 'gift' ? <div className="w-note">{t.gift}</div> : null}
            {state === 'worn' ? <div className="w-note">{bt(lang, 'wWearing')}</div> : null}
            {state === 'buy' || state === 'wear' ? (
               <button
                  type="button"
                  className="go"
                  disabled={b.busy}
                  data-wbtn={state}
                  aria-label={`${state === 'buy' ? ht(lang, 'roomGet') : bt(lang, 'wWear')}: ${t.title}`}
                  onClick={() => (state === 'buy' ? b.pick(t) : void b.wear(t.id as WardrobeId))}
               >
                  <span>{state === 'buy' ? ht(lang, 'roomGet') : bt(lang, 'wWear')}</span>
               </button>
            ) : null}
         </div>
      );
   };
   return (
      <section className="ward" data-wardrobe ref={top}>
         {b.note ? (
            <div className="note" role="status" data-wnote>
               {b.note}
            </div>
         ) : null}
         {v.now.length ? (
            <div data-things="now">
               <h2 className="w-h">{bt(lang, 'getNow')}</h2>
               <div className="w-grid">{v.now.map(card)}</div>
            </div>
         ) : next ? (
            <p className="w-none">{bt(lang, 'getNone', { n: next.more, thing: next.thing.name })}</p>
         ) : null}
         {children}
         {v.later.length ? (
            <div className="w-grid" data-things="later">
               {v.later.map(card)}
            </div>
         ) : null}
         {v.hats.length ? (
            <div data-things="hats" ref={hats}>
               <h2 className="w-h">{bt(lang, 'wTitle')}</h2>
               <p className="w-line">{bt(lang, 'wLine')}</p>
               <div className="w-grid">{v.hats.map(card)}</div>
               {v.hats.some((t) => t.worn) ? (
                  <button type="button" className="lnk" disabled={b.busy} onClick={() => void b.wear(null)} data-testid="wardrobe-none">
                     {bt(lang, 'wNone')}
                  </button>
               ) : null}
            </div>
         ) : null}
         {v.room.length ? (
            <div data-things="room">
               <h2 className="w-h">{ht(lang, 'roomIn')}</h2>
               <ul className="w-own">
                  {v.room.map((t) => (
                     <li key={t.id} data-own={t.id}>
                        <span>
                           <img src={t.art} alt="" draggable={false} loading="lazy" />
                        </span>
                        {t.title}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
         {fail}
      </section>
   );
}
