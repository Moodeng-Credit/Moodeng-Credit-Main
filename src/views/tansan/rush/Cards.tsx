// The card before a level that brings something new (how to play before level 1), and the card after a level.
import { useEffect, useRef, useState } from 'react';

import { Link } from 'react-router-dom';

import { WAIT_HUB_PATH } from '@/views/pandesal/entry';
import { NearestLine } from '@/views/pandesal/Purse';
import { pdlLang } from '@/views/pandesal/strings';
import { useTansanCopy } from '@/views/tansan/context';
import { Felt, FeltStill, Hand } from '@/views/tansan/Felt';
import type { RushResult, RushState } from '@/views/tansan/rush/api';
import { HowPic } from '@/views/tansan/rush/HowPic';
import { type News, resultOf } from '@/views/tansan/rush/model';
import { BITS } from '@/views/tansan/rush/more';
import { BreadPic, GuestPic, GuestPlay, StarPic } from '@/views/tansan/rush/Pic';
import type { Fate } from '@/views/tansan/rush/poses';
import { ADULTS, type Bread, BREADS, type Who } from '@/views/tansan/rush/sim';
import type { RushT } from '@/views/tansan/rush/strings';
import { useArrived } from '@/views/tansan/rush/useArrived';
import { tone } from '@/views/tansan/sound';
import { useVisualViewportFit } from '@/views/tansan/viewportFit';

const Guest = ({
   who,
   want,
   tall = 84,
   late = false,
   calm = false
}: {
   who: Who;
   want: Bread[];
   tall?: number;
   late?: boolean;
   calm?: boolean;
}) => (
   <span className={`nguest${late ? ' late' : ''}${calm ? ' calm' : ''}${who === 'pup' ? ' small' : ''}`}>
      <span className="nbub">
         {want.map((b, i) => (
            <BreadPic key={i} b={b} />
         ))}
      </span>
      <GuestPic who={who} tall={tall} />
   </span>
);

const NewsPic = ({ n, rm }: { n: News; rm: boolean }) => {
   if (n.pic === 'how') return <HowPic rm={rm} />;
   if (n.pic === 'two')
      return (
         <>
            <Guest who="kiko" want={['ensaymada']} calm />
            <Guest who="tala" want={['pandesal']} late />
         </>
      );
   if (n.pic === 'three') return (['cat', 'maya', 'gecko'] as const).map((w, i) => <Guest key={w} who={w} want={[BREADS[i]]} tall={74} />);
   if (n.pic === 'oven')
      return (
         <span className="pan demo bakes">
            {[10, 50].map((left) => (
               <BreadPic key={left} b="pandesal" style={{ left: `${left}%`, top: '12%' }} />
            ))}
            <Hand />
         </span>
      );
   if (n.pic === 'shark') return <Guest who="shark" want={['pandesal', 'pandesal', 'ube']} />;
   if (n.pic === 'child') return <Guest who="pup" want={['pandesal']} late />;
   if (n.pic === 'lola') return <Guest who="hen" want={['ensaymada']} calm />;
   return <BreadPic b={BREADS[n.bread ?? 0]} className="nbig" />;
};

export function NewsCard({
   news,
   title,
   t,
   rm,
   busy,
   onGo,
   onClose
}: {
   news: News[];
   title: string;
   t: RushT;
   rm: boolean;
   busy: boolean;
   onGo: () => void;
   onClose: () => void;
}) {
   const { t: tt } = useTansanCopy();
   const ref = useRef<HTMLDivElement>(null);
   useVisualViewportFit(ref);
   const how = news.some((n) => n.pic === 'how');
   return (
      <div
         ref={ref}
         className="howwrap"
         role="dialog"
         aria-modal="true"
         aria-labelledby="rush-news"
         data-news={news.map((n) => n.pic).join()}
         onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div className="howcard">
            <h2 className="h1" id="rush-news">
               {how ? tt('howH') : title}
            </h2>
            {news.map((n) => (
               <div key={n.key + (n.bread ?? '')} className="newsrow">
                  <div className="npic" aria-hidden="true">
                     <NewsPic n={n} rm={rm} />
                  </div>
                  <p className="line">{t(n.key, n.vars)}</p>
                  {n.pic === 'how' ? (
                     <>
                        <p className="line sm">{t('how2')}</p>
                        <p className="line sm">{t('how3')}</p>
                     </>
                  ) : null}
               </div>
            ))}
            <div className="ft">
               <button type="button" className="go gold" data-act="newsok" disabled={busy} onClick={onGo}>
                  {tt('howOk')}
               </button>
            </div>
         </div>
      </div>
   );
}

/** The row of customers on top of the card when it is not known who came: as many of the five smile as went home with their bread. */
const CROWD: readonly Who[] = [ADULTS[0], ADULTS[3], ADULTS[1], ADULTS[5], ADULTS[2]];

export type Ended = {
   level: number | 'daily';
   served: number;
   n: number;
   r: RushResult | 'saving' | 'lost' | 'refused';
   /** Who came to this level (crowdOf). */
   crowd?: Fate[];
   /** The thing for her room this level just gave (first star on it only). */
   gift?: { name: string; art: string } | null;
};

/** Counts up from nothing to n while the stars land. With motion off it is simply there. */
function Count({ n, rm, children }: { n: number; rm: boolean; children: (n: number) => string }) {
   const [at, setAt] = useState(rm ? n : 0);
   useEffect(() => {
      if (rm) {
         setAt(n);
         return;
      }
      const step = Math.min(150, 900 / n);
      const ids = Array.from({ length: n }, (_, i) => window.setTimeout(() => setAt(i + 1), 650 + i * step));
      return () => ids.forEach((id) => window.clearTimeout(id));
   }, [n, rm]);
   return <>{children(at)}</>;
}

export function ResultCard({
   e,
   state,
   t,
   rm,
   busy,
   onNext,
   onAgain,
   onAll,
   onSpend
}: {
   e: Ended;
   state: RushState;
   t: RushT;
   rm: boolean;
   busy: boolean;
   onNext: () => void;
   onAgain: () => void;
   onAll: () => void;
   onSpend?: (toSpend: number) => void;
}) {
   const { lang } = useTansanCopy();
   const ref = useRef<HTMLDivElement>(null);
   useVisualViewportFit(ref);
   const r = typeof e.r === 'object' ? e.r : null;
   const stars = r?.stars ?? 0;
   const [landed, setLanded] = useState(0);
   useEffect(() => {
      if (!r) return;
      if (rm) {
         setLanded(stars);
         if (stars) tone('win');
         return;
      }
      // one by one, each with its sound
      const ids = Array.from({ length: stars }, (_, i) =>
         window.setTimeout(
            () => {
               setLanded(i + 1);
               tone(i + 1 === stars && stars === 3 ? 'win' : 'grab');
            },
            350 + i * 420
         )
      );
      if (!stars) tone('low');
      return () => ids.forEach((id) => window.clearTimeout(id));
   }, [r, rm, stars]);
   const view = r ? resultOf(state, e.level, r) : null;
   const failed = e.r === 'lost' || e.r === 'refused';
   const smiling = Math.round((CROWD.length * e.served) / e.n);
   const crowd = e.crowd?.length ? e.crowd : CROWD.map((who, i) => ({ who, happy: i < smiling }));
   const sparks = useArrived(BITS) && !rm;
   const main = failed ? 'again' : view?.main;
   const act = { next: onNext, again: onAgain, all: onAll };
   return (
      <div
         ref={ref}
         className="gfin rfin"
         data-testid="rush-result"
         data-stars={r ? stars : undefined}
         role="dialog"
         aria-modal="true"
         aria-labelledby="rush-res"
      >
         <div className="rcard">
            {failed ? (
               <FeltStill id="baker" className="alone" />
            ) : (
               <div className="crowd" aria-hidden="true">
                  {crowd.map((c, i) => (
                     <GuestPlay key={c.who} who={c.who} tall={70} happy={c.happy} turn={i} />
                  ))}
               </div>
            )}
            <div className="card">
               {failed ? null : (
                  <div className="bigstars" role="img" aria-label={r ? t('stars', { n: stars }) : undefined}>
                     {[1, 2, 3].map((i) => (
                        <span key={i}>
                           <StarPic on={false} />
                           {i <= landed ? <StarPic on className="land" /> : null}
                           {i <= landed && sparks ? [0, 1, 2].map((k) => <i key={k} className="bit spark" />) : null}
                        </span>
                     ))}
                  </div>
               )}
               <h2 className="h1" id="rush-res" role={failed ? 'alert' : undefined}>
                  {failed ? t(e.r === 'lost' ? 'saveFailed' : 'notSaved') : view ? t(view.title) : ' '}
               </h2>
               {failed ? null : (
                  <p className="line" data-served="">
                     {t('served', { n: e.served, m: e.n })}
                  </p>
               )}
               {r && r.paid > 0 ? (
                  <p className="pay" data-paid={r.paid}>
                     <Felt className="roll" name="roll.webp" />
                     <Count n={r.paid} rm={rm}>
                        {(n) => t('paid', { n })}
                     </Count>
                  </p>
               ) : null}
               {r && r.paid > 0 ? <NearestLine have={state.toSpend} lang={pdlLang(lang)} onSpend={onSpend} /> : null}
               {view?.lines.map((l) => (
                  <p key={l.id} className="line sm" data-line={l.id}>
                     {t(l.key, l.vars)}
                  </p>
               ))}
               {e.gift && r ? (
                  <div className="rgift" data-gift="">
                     <img src={e.gift.art} alt="" draggable={false} />
                     <div>
                        <b>{t('giftGot', { thing: e.gift.name })}</b>
                        <Link className="lnk" to={WAIT_HUB_PATH} data-act="seeroom">
                           {t('giftSee')}
                        </Link>
                     </div>
                  </div>
               ) : null}
               {main ? (
                  <div className="ft">
                     <button type="button" className="go gold" data-act={main} disabled={busy} onClick={act[main]}>
                        {t(main)}
                     </button>
                     {main !== 'again' && view?.again ? (
                        <button type="button" className="go quiet" data-act="again" disabled={busy} onClick={onAgain}>
                           {t('again')}
                        </button>
                     ) : null}
                     {main !== 'all' ? (
                        <button type="button" className="lnk" data-act="all" onClick={onAll}>
                           {t('all')}
                        </button>
                     ) : null}
                  </div>
               ) : (
                  <span className="rdots" aria-hidden="true">
                     <i />
                     <i />
                     <i />
                  </span>
               )}
            </div>
         </div>
      </div>
   );
}
