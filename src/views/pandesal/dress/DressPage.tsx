// The dressing room (/dress, switch `dress`): her Moodeng on a small wooden stage, seven places to dress, every piece on its
// own (a new top never changes the bottom), clothes of the Philippines, Thailand, Cambodia and Indonesia. A tap puts a piece of
// hers on, a second tap takes it off; a piece that is not hers yet can be tried on and is never saved. Points only.
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from 'react';

import { Link } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { PDL_ART, RollIcon } from '@/views/pandesal/art';
import Doll from '@/views/pandesal/dress/Doll';
import '@/views/pandesal/dress/dress.css';
import { LAYERS } from '@/views/pandesal/dress/layers';
import {
   boundsOf,
   capital,
   cleanName,
   DRESS_ART,
   howLine,
   lookOf,
   ownedCount,
   pieceName,
   shelfOf,
   slotOf,
   surprise,
   thumbOf
} from '@/views/pandesal/dress/model';
import { SlotIcon } from '@/views/pandesal/dress/SlotIcon';
import { dt } from '@/views/pandesal/dress/strings';
import { useDress, type Won } from '@/views/pandesal/dress/useDress';
import { WAIT_HUB_PATH } from '@/views/pandesal/entry';
import '@/views/pandesal/pandesal.css';
import { Bar, PurseButton } from '@/views/pandesal/Purse';
import { bt, ht, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import { DRESS_SLOTS, type DressPiece, type DressSlot, type DressState } from '@/views/pandesal/types';

const PEN = (
   <svg viewBox="0 0 20 20" aria-hidden="true">
      <path
         d="M4 16l.8-3.500L13.500 3.800l2.700 2.700L7.500 15.200 4 16Z"
         fill="none"
         stroke="currentColor"
         strokeWidth="1.8"
         strokeLinejoin="round"
      />
   </svg>
);

/** Her name over the stage; tapped, it becomes a field. */
function Name({
   lang,
   name,
   busy,
   failed,
   onSave
}: {
   lang: PdlLang;
   name: string | null;
   busy: boolean;
   failed: boolean;
   onSave: (raw: string) => Promise<true | false | 'bad' | undefined>;
}) {
   const [edit, setEdit] = useState<string | null>(null);
   const [bad, setBad] = useState(false);
   const open = useRef<HTMLButtonElement>(null);
   const close = () => {
      setEdit(null);
      setBad(false);
      window.setTimeout(() => open.current?.focus({ preventScroll: true }));
   };
   if (edit === null)
      return (
         <div className="drs-name">
            {/* (one long word gets smaller letters, so it never breaks) */}
            <h2 data-long={(name ?? '').split(' ').some((w) => w.length > 9) || undefined}>{name ?? dt(lang, 'yours')}</h2>
            <button ref={open} type="button" aria-label={dt(lang, 'nameHint')} onClick={() => setEdit(name ?? '')} data-testid="dress-name">
               {PEN}
            </button>
         </div>
      );
   const save = async (e: FormEvent) => {
      e.preventDefault();
      if (cleanName(edit) === (name ?? '')) return close();
      const r = await onSave(edit);
      setBad(r === 'bad');
      if (r === true) close();
   };
   return (
      <form className="drs-form" onSubmit={(e) => void save(e)} onKeyDown={(e) => e.key === 'Escape' && close()}>
         <label htmlFor="drs-n">{dt(lang, 'nameLabel')}</label>
         <div>
            <input
               id="drs-n"
               value={edit}
               maxLength={14}
               placeholder={dt(lang, 'nameHint')}
               autoFocus
               autoComplete="off"
               autoCapitalize="words"
               enterKeyHint="done"
               aria-invalid={bad || undefined}
               aria-describedby={bad || failed ? 'drs-ne' : undefined}
               onChange={(e) => setEdit(e.target.value)}
            />
            <button type="submit" disabled={busy} data-testid="dress-name-save">
               {dt(lang, 'save')}
            </button>
         </div>
         {bad || failed ? (
            <p id="drs-ne" role="alert">
               {dt(lang, bad ? 'nameBad' : 'notSaved')}
            </p>
         ) : null}
      </form>
   );
}

/** Cloth and crowns read well without her; what hangs in her paw, on her wrist or round her neck is shown on her. */
const ALONE: readonly DressSlot[] = ['head', 'top', 'bottom'];

/** One piece alone, as it comes out of its box. */
function Alone({ id }: { id: string }) {
   const b = boundsOf(id);
   return (
      <span className="drs-alone" style={{ aspectRatio: `${b.w} / ${b.h}`, ...(b.w > b.h ? { width: '100%' } : { height: '100%' }) }}>
         {[...(LAYERS[id] ?? [])]
            .sort((x, y) => x[1] - y[1])
            .map(([f, , x, y, w, h]) => (
               <img
                  key={f}
                  src={DRESS_ART(f)}
                  alt=""
                  draggable={false}
                  style={{
                     left: `${((x - b.x) / b.w) * 100}%`,
                     top: `${((y - b.y) / b.h) * 100}%`,
                     width: `${(w / b.w) * 100}%`,
                     height: `${(h / b.h) * 100}%`
                  }}
               />
            ))}
      </span>
   );
}

function Box({
   lang,
   still,
   waiting,
   won,
   busy,
   failed,
   onOpen,
   onWear
}: {
   lang: PdlLang;
   still: boolean;
   waiting: number;
   won: Won | null;
   busy: boolean;
   failed: boolean;
   onOpen: () => void;
   onWear: (id: string) => void;
}) {
   const piece = won && 'piece' in won ? won.piece : null;
   const card = useRef<HTMLElement>(null);
   // On a short phone the button under the prize would be below the edge.
   useEffect(() => {
      if (won) card.current?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
   }, [won, still]);
   return (
      <>
         {won ? (
            <section className="drs-won" data-testid="dress-won" key={piece ?? 'points'} ref={card}>
               <div className="drs-box" aria-hidden="true">
                  <span className="drs-rise">
                     {!piece ? (
                        <img src={PDL_ART('roll')} alt="" draggable={false} />
                     ) : ALONE.includes(slotOf(piece)) ? (
                        <Alone id={piece} />
                     ) : (
                        <i className="drs-card1">
                           <s style={thumbOf(piece)} />
                        </i>
                     )}
                  </span>
                  <img className="base" src={DRESS_ART('box-base')} alt="" draggable={false} />
                  <img className="lid" src={DRESS_ART('box-lid')} alt="" draggable={false} />
               </div>
               <p role="status">
                  {piece
                     ? dt(lang, 'boxWon', { thing: pieceName(lang, piece) })
                     : dt(lang, 'boxAll', { n: 'points' in won ? won.points : 0 })}
               </p>
               {piece ? (
                  <button type="button" className="go" onClick={() => onWear(piece)} data-testid="dress-won-wear">
                     {dt(lang, 'boxWear')}
                  </button>
               ) : null}
            </section>
         ) : null}
         {waiting > 0 ? (
            <section className="drs-gift" data-testid="dress-box">
               <span className="drs-box" aria-hidden="true">
                  <img className="base" src={DRESS_ART('box-base')} alt="" draggable={false} />
                  <img className="lid" src={DRESS_ART('box-lid')} alt="" draggable={false} />
               </span>
               <b>{dt(lang, 'boxWaits')}</b>
               <button
                  type="button"
                  className={won ? 'drs-soft' : 'drs-main'}
                  disabled={busy}
                  onClick={onOpen}
                  data-testid="dress-box-open"
               >
                  {busy ? bt(lang, 'busy') : dt(lang, 'boxOpen')}
               </button>
            </section>
         ) : null}
         {failed ? (
            <p className="drs-note" role="status">
               {bt(lang, 'failed')}
            </p>
         ) : null}
      </>
   );
}

/** "7 of 10" stays on one line. */
const together = (line: string) => line.replace(/(\d+) (\S+) (\d+)$/, '$1\u00A0$2\u00A0$3');

const GOLD_STEP = { 1: 'tro1', 3: 'tro3', 5: 'tro5', 10: 'tro10' } as const;

function Tile({ p, lang, on, trying, onTap }: { p: DressPiece; lang: PdlLang; on: boolean; trying: boolean; onTap: () => void }) {
   const name = capital(pieceName(lang, p.id));
   const step = GOLD_STEP[p.gold as keyof typeof GOLD_STEP];
   const say = on
      ? bt(lang, 'wWearing')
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
            aria-label={[name, say, on ? dt(lang, 'takeOff') : null].filter(Boolean).join('. ')}
            data-piece={p.id}
            data-state={on ? 'on' : trying ? 'try' : p.owned ? 'mine' : p.how}
            onClick={onTap}
         >
            <i>
               <s style={thumbOf(p.id)} />
            </i>
            <b>{name}</b>
            {on || trying ? (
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
            ) : null}
         </button>
      </li>
   );
}

/** At the bottom while she tries on a piece that is not hers: how to get it, and the same question before it as in the bakery. */
function TryBar({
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

function Room({ d, s, lang, still }: { d: ReturnType<typeof useDress>; s: DressState; lang: PdlLang; still: boolean }) {
   const api = usePandesalApi();
   const [tab, setTab] = useState<DressSlot>('top');
   const [trying, setTrying] = useState<string | null>(null);
   const [ask, setAsk] = useState(false);
   const [won, setWon] = useState<Won | null>(null);
   const tabs = useRef<HTMLDivElement>(null);
   const shelf = useRef<HTMLDivElement>(null);
   const tried = trying ? s.pieces.find((p) => p.id === trying && !p.owned) : undefined;
   const end = () => {
      setTrying(null);
      setAsk(false);
      d.clear();
   };
   const go = (slot: DressSlot) => {
      setTab(slot);
      const el = tabs.current?.querySelector<HTMLElement>(`[data-tab=${slot}]`);
      const row = tabs.current;
      if (el && row) row.scrollTo?.({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' });
      // a shelf opened from far down starts at its top
      const top = shelf.current?.getBoundingClientRect().top ?? 0;
      const under = tabs.current?.getBoundingClientRect().bottom ?? 0;
      if (top < under) window.scrollBy?.({ top: top - under });
   };
   const tap = (p: DressPiece) => {
      setWon(null);
      end();
      if (p.owned) return d.wear(p.slot, s.worn[p.slot] === p.id ? null : p.id);
      if (trying === p.id) return;
      setTrying(p.id);
      api.event('dress_try', { item: p.id });
   };
   const onKey = (e: React.KeyboardEvent) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = DRESS_SLOTS[(DRESS_SLOTS.indexOf(tab) + step + DRESS_SLOTS.length) % DRESS_SLOTS.length];
      go(next);
      tabs.current?.querySelector<HTMLElement>(`[data-tab=${next}]`)?.focus({ preventScroll: true });
   };
   const look = lookOf(s.worn, tried?.id ?? null);
   const wornNames = DRESS_SLOTS.flatMap((x) => (look[x] ? [pieceName(lang, look[x] as string)] : []));
   const label = [s.name ?? dt(lang, 'yours'), ...wornNames].join(', ');
   return (
      <div className="pdl-cell">
         <div className="ph drs-card" data-trying={tried?.id}>
            <div className="drs-top">
               <div className="drs-stage">
                  <Name lang={lang} name={s.name} busy={d.busy.name} failed={d.failed === 'name'} onSave={d.rename} />
                  <div className="drs-wood" aria-hidden="true" />
                  <div className="drs-sway">
                     <div className="drs-breath">
                        <Doll worn={look} label={label} live />
                     </div>
                  </div>
               </div>
               <div className="drs-tabs" role="tablist" aria-label={dt(lang, 'title')} ref={tabs} onKeyDown={onKey}>
                  {DRESS_SLOTS.map((x) => (
                     <button
                        key={x}
                        type="button"
                        role="tab"
                        id={`drs-t-${x}`}
                        aria-selected={tab === x}
                        aria-controls="drs-shelf"
                        tabIndex={tab === x ? 0 : -1}
                        data-tab={x}
                        onClick={() => go(x)}
                     >
                        <SlotIcon slot={x} />
                        {dt(lang, `s_${x}`)}
                     </button>
                  ))}
               </div>
            </div>
            <div className="body">
               <Box
                  lang={lang}
                  still={still}
                  waiting={s.boxes.waiting}
                  won={won}
                  busy={d.busy.box}
                  failed={d.failed === 'box'}
                  onOpen={() => {
                     end();
                     setWon(null);
                     void d.openBox().then((w) => w && setWon(w));
                  }}
                  onWear={(id) => {
                     setWon(null);
                     d.wear(slotOf(id), id);
                     go(slotOf(id));
                  }}
               />
               {d.failed === 'wear' ? (
                  <p className="drs-note" role="status">
                     {dt(lang, 'notSaved')}
                  </p>
               ) : null}
               <div id="drs-shelf" role="tabpanel" aria-labelledby={`drs-t-${tab}`} ref={shelf}>
                  <div className="drs-row">
                     {ownedCount(s.pieces) >= 3 ? (
                        <button
                           type="button"
                           className="drs-lnk"
                           onClick={() => {
                              setWon(null);
                              end();
                              d.want(surprise(s.pieces, s.worn));
                              api.event('dress_surprise');
                           }}
                           data-testid="dress-surprise"
                        >
                           {dt(lang, 'surprise')}
                        </button>
                     ) : null}
                     {s.worn[tab] && !(tried && tried.slot === tab) ? (
                        <button type="button" className="drs-lnk" onClick={() => d.wear(tab, null)} data-testid="dress-off">
                           {dt(lang, 'takeOff')}
                        </button>
                     ) : null}
                  </div>
                  {shelfOf(s.pieces, tab).map((g) => (
                     <section key={g.country} className="drs-g">
                        <h3>{dt(lang, `c_${g.country}`)}</h3>
                        <ul>
                           {g.pieces.map((p) => (
                              <Tile
                                 key={p.id}
                                 p={p}
                                 lang={lang}
                                 on={look[p.slot] === p.id && p.owned}
                                 trying={tried?.id === p.id}
                                 onTap={() => tap(p)}
                              />
                           ))}
                        </ul>
                     </section>
                  ))}
               </div>
               {s.boxes.stars || s.boxes.week ? (
                  <div className="drs-ways">
                     {s.boxes.stars ? <p>{together(dt(lang, 'howStars', s.boxes.stars))}</p> : null}
                     {s.boxes.week ? <p>{together(dt(lang, 'howWeek', s.boxes.week))}</p> : null}
                  </div>
               ) : null}
            </div>
         </div>
         {tried ? (
            <TryBar
               p={tried}
               lang={lang}
               have={s.spend}
               ask={ask}
               busy={d.busy.buy}
               failed={d.failed === 'buy'}
               onAsk={() => {
                  setAsk(true);
                  api.event('dress_pick', { item: tried.id });
               }}
               onYes={() => void d.buy(tried).then((ok) => ok && end())}
               onBack={() => {
                  setAsk(false);
                  d.clear();
               }}
               onOff={end}
            />
         ) : null}
      </div>
   );
}

/** The /dress route. */
export default function DressPage() {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const still = useStill();
   const d = useDress();
   return (
      <main
         className={`pdl-hub drs${still ? ' still' : ''}`}
         lang={lang}
         style={{ '--thumbs': `url(${DRESS_ART('thumbs')})` } as CSSProperties}
      >
         <div className="top-bar">
            <Link to={WAIT_HUB_PATH}>← {ht(lang, 'back')}</Link>
            <h1>{dt(lang, 'title')}</h1>
            {d.s ? (
               <PurseButton have={d.s.spend} lang={lang} className="rl-purse tb-purse" onSpend={d.setSpend}>
                  <RollIcon />
                  <span data-topspend>{d.s.spend}</span>
               </PurseButton>
            ) : null}
         </div>
         {d.s ? (
            <Room d={d} s={d.s} lang={lang} still={still} />
         ) : (
            <div className="pdl-cell" aria-busy={d.pending || undefined}>
               <div className="ph drs-card">
                  {d.pending ? (
                     <div className="drs-stage">
                        <div className="drs-wood" aria-hidden="true" />
                        <Doll worn={{}} label="" />
                     </div>
                  ) : (
                     <div className="body" data-testid="dress-closed">
                        <p className="line">{ht(lang, 'closed')}</p>
                     </div>
                  )}
               </div>
            </div>
         )}
      </main>
   );
}
