// Her purse: the number of Pandesal to spend, wherever it stands, is a button that opens "What you can get", and carries a
// thin ring that fills toward her goal. Under every payout one line says what it brings nearer (NearestLine). The sheet
// shows what the page already knows at once (the number) and fills in the rest from my_wardrobe, which the page has asked.
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';

import { usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { RollIcon } from '@/views/pandesal/art';
import { BAKERY_PATH, EARN_HASH, WAIT_HUB_PATH } from '@/views/pandesal/entry';
import { useGoal } from '@/views/pandesal/goal';
import '@/views/pandesal/purse.css';
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import { getView, goalThing, nearestLine, nearestThing, type Thing, type ThingId } from '@/views/pandesal/things';
import type { WardrobeId } from '@/views/pandesal/types';
import { useBuyThing, useThings } from '@/views/pandesal/useThings';
import { rushText } from '@/views/tansan/rush/strings';

/** "Make this my goal", or "Your goal" (tapped again, it is none). */
export function GoalButton({ thing, lang }: { thing: Thing; lang: PdlLang }) {
   const goal = useGoal();
   const mine = goal.id === thing.id;
   return (
      <button
         type="button"
         className="purse-goal"
         aria-pressed={mine}
         aria-label={`${bt(lang, mine ? 'goalMine' : 'goalSet')}: ${thing.title}`}
         data-goal-set={thing.id}
         onClick={() => goal.set(mine ? null : thing.id)}
      >
         <svg viewBox="0 0 20 20" aria-hidden="true">
            <path
               d="M5 18V3M5 4h10l-2.6 3.5L15 11H5"
               fill="none"
               stroke="currentColor"
               strokeWidth="2.2"
               strokeLinecap="round"
               strokeLinejoin="round"
            />
         </svg>
         {bt(lang, mine ? 'goalMine' : 'goalSet')}
      </button>
   );
}

/** How far she is: have / price. */
export const Bar = ({ have, price }: { have: number; price: number }) => (
   <span className="purse-bar" aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.round((Math.max(0, have) / Math.max(1, price)) * 100))}%` }} />
   </span>
);

function Row({
   t,
   have,
   lang,
   b,
   onRoom
}: {
   t: Thing;
   have: number;
   lang: PdlLang;
   b: ReturnType<typeof useBuyThing>;
   /** To her room, where the thing just bought arrives. */
   onRoom: () => void;
}) {
   const yes = useRef<HTMLButtonElement>(null);
   const asked = b.ask === t.id && !t.owned;
   useEffect(() => {
      if (asked) yes.current?.focus({ preventScroll: true });
   }, [asked]);
   const more = t.price - have;
   return (
      <li data-thing={t.id} data-state={t.gift && !t.owned ? 'gift' : t.owned ? 'owned' : more > 0 ? 'short' : 'buy'}>
         <span className="wyg-art">
            <img src={t.art} alt="" draggable={false} />
         </span>
         {asked ? (
            <div className="wyg-ask">
               <b>{bt(lang, 'wAsk', { name: t.name, n: t.price })}</b>
               <div>
                  <button
                     ref={yes}
                     type="button"
                     className="wyg-yes"
                     disabled={b.busy}
                     onClick={() => void b.buy(t)}
                     data-testid="sheet-yes"
                  >
                     {bt(lang, b.busy ? 'busy' : 'wYes')}
                  </button>
                  <button type="button" className="wyg-no" disabled={b.busy} onClick={b.back}>
                     {ht(lang, 'back')}
                  </button>
               </div>
               {b.failed ? (
                  <p role="status" className="wyg-note">
                     {bt(lang, 'failed')}
                  </p>
               ) : null}
            </div>
         ) : (
            <>
               <div className="wyg-w">
                  <b>{t.title}</b>
                  {t.gift ? (
                     <small>{t.gift}</small>
                  ) : t.owned ? null : (
                     <span className="wyg-p">
                        <RollIcon />
                        {t.price}
                     </span>
                  )}
                  {t.only && !t.owned ? <small>{t.only}</small> : null}
                  {!t.owned && !t.gift && more > 0 ? (
                     <>
                        <Bar have={have} price={t.price} />
                        <small>{bt(lang, 'more', { n: more })}</small>
                        <GoalButton thing={t} lang={lang} />
                     </>
                  ) : null}
               </div>
               {t.owned ? (
                  t.kind === 'hat' && !t.worn ? (
                     <button type="button" className="wyg-get" disabled={b.busy} onClick={() => void b.wear(t.id as WardrobeId)}>
                        {bt(lang, 'wWearNow')}
                     </button>
                  ) : (
                     <span className="wyg-mine">
                        {t.kind === 'hat' ? bt(lang, 'wWearing') : ht(lang, 'roomIn')}
                        {t.kind === 'room' && b.bought === t.id ? (
                           <button type="button" className="wyg-see" onClick={onRoom} data-testid="sheet-room">
                              {rushText(lang, 'giftSee')}
                           </button>
                        ) : null}
                     </span>
                  )
               ) : !t.gift && more <= 0 ? (
                  <button
                     type="button"
                     className="wyg-get"
                     disabled={b.busy}
                     aria-label={`${ht(lang, 'roomGet')}: ${t.title}`}
                     onClick={() => b.pick(t)}
                  >
                     {ht(lang, 'roomGet')}
                  </button>
               ) : null}
            </>
         )}
      </li>
   );
}

const FOCUSABLE = 'button:not([disabled]),a[href]';

function GetSheet({ have, lang, onSpend, onClose }: { have: number; lang: PdlLang; onSpend?: (n: number) => void; onClose: () => void }) {
   const still = useStill();
   const navigate = useNavigate();
   const here = useLocation().pathname;
   const known = useThings(lang);
   // The sheet and the number are on the screen first, the long list a frame later: a slow phone answers the tap at once.
   const [painted, setPainted] = useState(false);
   useEffect(() => {
      const id = window.requestAnimationFrame(() => setPainted(true));
      return () => window.cancelAnimationFrame(id);
   }, []);
   const pending = known.pending || !painted;
   const things = painted ? known.things : null;
   const goal = useGoal();
   const b = useBuyThing(lang, onSpend);
   const box = useRef<HTMLDivElement>(null);
   // Held while the sheet is open: the row of a thing just bought stays where it was.
   const held = useRef<ThingId[] | null>(null);
   const v = things ? getView(things, have, goal.id) : null;
   if (v && !held.current) held.current = v.now.map((t) => t.id);
   const now = things && held.current ? things.filter((t) => held.current?.includes(t.id)) : [];
   // Something she could afford a moment ago is not said twice.
   const next = v?.next && !held.current?.includes(v.next.thing.id) ? v.next : null;

   useEffect(() => {
      const before = document.activeElement as HTMLElement | null;
      const el = document.documentElement;
      const was = el.style.overflow;
      el.style.overflow = 'hidden';
      box.current?.focus({ preventScroll: true });
      return () => {
         el.style.overflow = was;
         before?.focus?.({ preventScroll: true });
      };
   }, []);
   const onKey = (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
         e.stopPropagation();
         onClose();
      }
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey ? at === all[0] || at === box.current : at === last) {
         e.preventDefault();
         (e.shiftKey ? last : all[0])?.focus();
      }
   };
   /** Leaves for another page: the sheet's own step in the history is used up by it, so "back" comes to the page under it. */
   const leave = (to: string) => navigate(to, { replace: Boolean((window.history.state as { sheet?: boolean } | null)?.sheet) });
   const toRoom = () => (here === WAIT_HUB_PATH ? onClose() : leave(WAIT_HUB_PATH));
   const how = () => {
      if (here !== BAKERY_PATH) return leave(`${BAKERY_PATH}#${EARN_HASH}`);
      onClose();
      window.setTimeout(() => document.getElementById(EARN_HASH)?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth' }), 80);
   };

   return (
      <div
         className={`wyg${still ? ' still' : ''}`}
         lang={lang}
         data-i18n-skip=""
         data-testid="get-sheet"
         onKeyDown={onKey}
         onClick={(e) => {
            e.stopPropagation(); // (a portal's events still climb to the card the line stands in)
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div ref={box} className="wyg-box" role="dialog" aria-modal="true" aria-labelledby="wyg-t" tabIndex={-1}>
            <header>
               <h2 id="wyg-t">{bt(lang, 'getT')}</h2>
               <button type="button" className="wyg-x" aria-label={bt(lang, 'close')} onClick={onClose} data-testid="sheet-close">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                     <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                  </svg>
               </button>
            </header>
            <p className="wyg-have" data-have={have}>
               <RollIcon />
               <b>{have}</b>
               <span>{bt(lang, 'spend')}</span>
            </p>
            {b.note ? (
               <p className="wyg-note" role="status">
                  {b.note}
               </p>
            ) : null}
            {pending ? <div className="wyg-wait" aria-busy="true" /> : null}
            {v ? (
               <>
                  {now.length ? (
                     <section data-get="now">
                        <h3>{bt(lang, 'getNow')}</h3>
                        <ul>
                           {now.map((t) => (
                              <Row key={t.id} t={t} have={have} lang={lang} b={b} onRoom={toRoom} />
                           ))}
                        </ul>
                     </section>
                  ) : v.next ? (
                     <p className="wyg-none">{bt(lang, 'getNone', { n: v.next.more, thing: v.next.thing.name })}</p>
                  ) : v.complete ? (
                     <p className="wyg-none">{ht(lang, 'roomFull')}</p>
                  ) : null}
                  {next ? (
                     <section data-get="next">
                        <h3>{bt(lang, next.goal ? 'goalMine' : 'getNext')}</h3>
                        <ul>
                           <Row t={next.thing} have={have} lang={lang} b={b} onRoom={toRoom} />
                        </ul>
                     </section>
                  ) : null}
                  {v.gifts.length ? (
                     <ul data-get="gifts">
                        {v.gifts.map((t) => (
                           <Row key={t.id} t={t} have={have} lang={lang} b={b} onRoom={toRoom} />
                        ))}
                     </ul>
                  ) : null}
               </>
            ) : null}
            <footer>
               <button type="button" className="wyg-lnk" onClick={how} data-testid="sheet-how">
                  {bt(lang, 'getHow')}
               </button>
               {here === BAKERY_PATH ? null : (
                  <button type="button" className="wyg-lnk" onClick={() => leave(BAKERY_PATH)} data-testid="sheet-bakery">
                     {bt(lang, 'goBakery')}
                  </button>
               )}
            </footer>
         </div>
      </div>
   );
}

/** The sheet, closed: `open()` from a tap. The phone's back gesture closes it (it has its own step in the history). */
export const useGetSheet = ({ have, lang, onSpend }: { have: number; lang: PdlLang; onSpend?: (n: number) => void }) => {
   const api = usePandesalApi();
   const [up, setUp] = useState(false);
   useEffect(() => {
      if (!up) return;
      const gone = () => setUp(false);
      window.addEventListener('popstate', gone);
      return () => window.removeEventListener('popstate', gone);
   }, [up]);
   const open = () => {
      api.event('sheet_open', { count: have });
      // the router's own marks stay on the step, so going back is no move for it
      window.history.pushState({ ...(window.history.state as object | null), sheet: true }, '');
      setUp(true);
   };
   const close = useCallback(() => {
      setUp(false);
      if ((window.history.state as { sheet?: boolean } | null)?.sheet) window.history.back();
   }, []);
   const sheet =
      up && typeof document !== 'undefined'
         ? createPortal(<GetSheet have={have} lang={lang} onSpend={onSpend} onClose={close} />, document.body)
         : null;
   return { open, sheet };
};

/** The number itself. `children` = how it looks on this page; the ring goes round it. */
export function PurseButton({
   have,
   lang,
   className = '',
   onSpend,
   children
}: {
   have: number;
   lang: PdlLang;
   className?: string;
   onSpend?: (n: number) => void;
   children: ReactNode;
}) {
   const { things } = useThings(lang);
   const goal = useGoal();
   const { open, sheet } = useGetSheet({ have, lang, onSpend });
   const thing = things ? goalThing(things, goal.id) : null;
   const pct = thing ? Math.min(100, Math.round((Math.max(0, have) / thing.price) * 100)) : null;
   const full = pct === 100;
   const [hop, setHop] = useState(false);
   const { hopDone, hopped } = goal;
   useEffect(() => {
      if (!full || hopDone) return;
      setHop(true);
      hopped();
   }, [full, hopDone, hopped]);
   const label =
      thing && !full
         ? bt(lang, 'goalAria', { n: have, m: thing.price - have, thing: thing.name })
         : `${ht(lang, 'panBal', { n: have })}${thing ? `. ${bt(lang, 'canGet', { thing: thing.name })}` : ''}`;
   return (
      <>
         <button
            type="button"
            className={`purse-b ${className}${hop ? ' hop' : ''}`}
            aria-label={label}
            aria-haspopup="dialog"
            data-purse=""
            data-ring={pct ?? undefined}
            style={pct === null ? undefined : ({ '--goal': `${pct}%` } as React.CSSProperties)}
            onAnimationEnd={() => setHop(false)}
            onClick={open}
         >
            <span className="purse-in">{children}</span>
         </button>
         {sheet}
      </>
   );
}

/** After a payout: "3 more for the wall clock", or "You can get the wall clock now" and See it. Nothing when she has everything. */
export function NearestLine({ have, lang, onSpend }: { have: number; lang: PdlLang; onSpend?: (n: number) => void }) {
   const { things } = useThings(lang);
   const goal = useGoal();
   const { open, sheet } = useGetSheet({ have, lang, onSpend });
   const n = things ? nearestThing(things, have, goal.id) : null;
   if (!n) return sheet;
   return (
      <>
         <p className="purse-near" data-near={n.more}>
            {nearestLine(n, lang)}
            {n.more > 0 ? null : (
               <button type="button" onClick={open} data-testid="near-see">
                  {bt(lang, 'seeIt')}
               </button>
            )}
         </p>
         {sheet}
      </>
   );
}
