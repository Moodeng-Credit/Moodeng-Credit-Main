// The dressing room's shelf: one piece with how it is got, and the bar at the bottom while she tries on what is not hers.
// The photo booth uses both for the poses.
import { useEffect, useRef } from 'react';

import { RollIcon } from '@/views/pandesal/art';
import { capital, DRESS_ART, howLine, pieceName, thumbOf } from '@/views/pandesal/dress/model';
import { dt } from '@/views/pandesal/dress/strings';
import { Bar } from '@/views/pandesal/Purse';
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import type { DressPiece } from '@/views/pandesal/types';

const GOLD_STEP = { 1: 'tro1', 3: 'tro3', 5: 'tro5', 10: 'tro10' } as const;

export function Tile({
   p,
   look,
   lang,
   on,
   trying,
   onTap
}: {
   p: DressPiece;
   /** The piece as she has it on, in its colour; only while it is on. */
   look?: string;
   lang: PdlLang;
   on: boolean;
   trying: boolean;
   onTap: () => void;
}) {
   const name = capital(pieceName(lang, p.id));
   const step = GOLD_STEP[p.gold as keyof typeof GOLD_STEP];
   // (a pose is not clothing: the ring round it, and aria-pressed, say that it is the one)
   const isPose = p.slot === 'pose';
   const say = on
      ? isPose
         ? null
         : bt(lang, 'wWearing')
      : trying
        ? dt(lang, 'trying')
        : p.owned
          ? howLine(p, lang)
          : (howLine(p, lang) ?? `${p.price} Pandesal`);
   return (
      <li>
         <button
            type="button"
            className="drs-p"
            aria-pressed={on}
            aria-label={[name, say, on && !isPose ? dt(lang, 'takeOff') : null].filter(Boolean).join('. ')}
            data-piece={p.id}
            data-state={on ? 'on' : trying ? 'try' : p.owned ? 'mine' : p.how}
            onClick={onTap}
         >
            <i>
               <s style={thumbOf(look ?? p.id)} />
            </i>
            <b>{name}</b>
            {(on && !isPose) || trying ? (
               <small>{on ? bt(lang, 'wWearing') : dt(lang, 'trying')}</small>
            ) : p.owned ? null : p.how === 'buy' ? (
               <small className="pr">
                  <RollIcon />
                  {p.price}
               </small>
            ) : p.how === 'box' ? (
               <small className="pr bx">
                  <img className="base" src={DRESS_ART('box-base')} alt="" draggable={false} />
                  <img className="lid" src={DRESS_ART('box-lid')} alt="" draggable={false} />
               </small>
            ) : step ? (
               <small>{ht(lang, step)}</small>
            ) : p.gold === 2 ? (
               <small>{dt(lang, 'gold2')}</small>
            ) : null}
         </button>
      </li>
   );
}

/** At the bottom while she tries on a piece that is not hers: how to get it, and the same question before it as in the bakery. */
export function TryBar({
   p,
   lang,
   have,
   ask,
   busy,
   failed,
   onAsk,
   onYes,
   onBack,
   onOff
}: {
   p: DressPiece;
   lang: PdlLang;
   have: number;
   ask: boolean;
   busy: boolean;
   failed: boolean;
   onAsk: () => void;
   onYes: () => void;
   onBack: () => void;
   onOff: () => void;
}) {
   const yes = useRef<HTMLButtonElement>(null);
   useEffect(() => {
      if (ask) yes.current?.focus({ preventScroll: true });
   }, [ask]);
   const more = (p.price ?? 0) - have;
   return (
      <div className="drs-bar" data-testid="dress-try" data-try={p.id}>
         {ask ? (
            <>
               <b>{bt(lang, 'wAsk', { name: pieceName(lang, p.id), n: p.price ?? 0 })}</b>
               <small>{bt(lang, 'wKeep')}</small>
               <div className="drs-ask">
                  <button ref={yes} type="button" className="drs-main" disabled={busy} onClick={onYes} data-testid="dress-yes">
                     {bt(lang, busy ? 'busy' : 'wYes')}
                  </button>
                  <button type="button" className="drs-lnk" disabled={busy} onClick={onBack}>
                     {ht(lang, 'back')}
                  </button>
               </div>
            </>
         ) : (
            <div className={`drs-try${p.how === 'buy' ? '' : ' tell'}`}>
               <div role="status">
                  <b>{capital(pieceName(lang, p.id))}</b>
                  <small>{dt(lang, 'trying')}</small>
               </div>
               {p.how === 'buy' && more <= 0 ? (
                  <button
                     type="button"
                     className="drs-main"
                     onClick={onAsk}
                     aria-label={`${ht(lang, 'roomGet')}: ${pieceName(lang, p.id)}, ${p.price} Pandesal`}
                     data-testid="dress-get"
                  >
                     {ht(lang, 'roomGet')}
                     <span>
                        <RollIcon />
                        {p.price}
                     </span>
                  </button>
               ) : (
                  <div className="drs-how">
                     {p.how === 'buy' ? (
                        <>
                           {bt(lang, 'more', { n: more })}
                           <Bar have={have} price={p.price ?? 1} />
                        </>
                     ) : (
                        howLine(p, lang)
                     )}
                  </div>
               )}
               <button type="button" className="drs-x" aria-label={dt(lang, 'takeOff')} onClick={onOff}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                     <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" />
                  </svg>
               </button>
            </div>
         )}
         {failed ? (
            <p className="drs-note" role="status">
               {bt(lang, 'failed')}
            </p>
         ) : null}
      </div>
   );
}
