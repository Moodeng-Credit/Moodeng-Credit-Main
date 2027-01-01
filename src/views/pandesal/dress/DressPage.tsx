// The dressing room (/dress, switch `dress`): her Moodeng on a small wooden stage, seven places to dress, every piece on its
// own (a new top never changes the bottom), clothes of the Philippines, Thailand, Cambodia and Indonesia. A tap puts a piece of
// hers on, a second tap takes it off; a piece that is not hers yet can be tried on and is never saved. Points only.
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from 'react';

import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { PDL_ART, RollIcon } from '@/views/pandesal/art';
import Booth from '@/views/pandesal/dress/Booth';
import { OWN_DOT } from '@/views/pandesal/dress/colours';
import Doll from '@/views/pandesal/dress/Doll';
import '@/views/pandesal/dress/dress.css';
import {
   boundsOf,
   cleanName,
   DRESS_ART,
   inColour,
   layersOf,
   lookOf,
   ownedCount,
   pieceName,
   pieceOf,
   shelfOf,
   slotOf,
   surprise,
   thumbOf
} from '@/views/pandesal/dress/model';
import { Tile, TryBar } from '@/views/pandesal/dress/parts';
import { SlotIcon } from '@/views/pandesal/dress/SlotIcon';
import { type DressKey, dt } from '@/views/pandesal/dress/strings';
import { useDress, type Won } from '@/views/pandesal/dress/useDress';
import { DRESS_PATH, WAIT_HUB_PATH } from '@/views/pandesal/entry';
import '@/views/pandesal/pandesal.css';
import { PurseButton } from '@/views/pandesal/Purse';
import { bt, ht, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import { DRESS_SLOTS, type DressPiece, type DressPlace, type DressSlot, type DressState } from '@/views/pandesal/types';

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
         {[...layersOf(id)]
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

/** The colours a cloth piece comes in, as the dots show them. */
const DOT: Record<string, string> = {
   rose: '#e58fa6',
   blue: '#4a8ccf',
   green: '#45955a',
   purple: '#8659c2',
   yellow: '#ecc954',
   red: '#b02a2c'
};
/** The picture first, then the change, so she never stands bare in between. A slow line does not hold it back for long. */
const ready = (file: string): Promise<unknown> => {
   const img = new Image();
   if (!img.decode) return Promise.resolve();
   img.src = DRESS_ART(file);
   return Promise.race([img.decode().catch(() => undefined), new Promise((r) => window.setTimeout(r, 1200))]);
};

/** The colours of what she has on in this place (or tries on): its own first. A tap is all it takes. */
function Dots({ lang, id, colors, onPick }: { lang: PdlLang; id: string; colors: string[]; onPick: (id: string) => void }) {
   const [soon, setSoon] = useState<string | null>(null);
   const last = useRef('');
   useEffect(() => setSoon(null), [id]);
   const pick = (next: string) => {
      last.current = next;
      setSoon(next);
      void ready(next).then(() => last.current === next && onPick(next));
   };
   return (
      <div className="drs-dots" role="group" aria-label={pieceName(lang, id)}>
         {[null, ...colors].map((c) => {
            const as = inColour(id, c);
            return (
               <button
                  key={c ?? 'own'}
                  type="button"
                  aria-pressed={(soon ?? id) === as}
                  aria-label={dt(lang, `col_${c ?? 'own'}` as DressKey)}
                  data-colour={c ?? 'own'}
                  onClick={() => (soon ?? id) !== as && pick(as)}
               >
                  <i style={{ background: c ? DOT[c] : OWN_DOT[pieceOf(id)] }} />
               </button>
            );
         })}
      </div>
   );
}

const CAMERA = (
   <svg viewBox="0 0 28 28" aria-hidden="true">
      <path
         d="M4 10.500C4 9.100 5.100 8 6.500 8h2.700L11 5.500h6L18.800 8h2.700c1.400 0 2.500 1.100 2.500 2.500v9c0 1.400-1.100 2.500-2.500 2.500h-15A2.500 2.500 0 0 1 4 19.500v-9ZM14 18.800a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"
         fill="none"
         stroke="currentColor"
         strokeWidth="1.9"
         strokeLinejoin="round"
      />
   </svg>
);

function Room({
   d,
   s,
   lang,
   still,
   onPhoto
}: {
   d: ReturnType<typeof useDress>;
   s: DressState;
   lang: PdlLang;
   still: boolean;
   onPhoto: () => void;
}) {
   const api = usePandesalApi();
   const [tab, setTab] = useState<DressPlace>('top');
   const [trying, setTrying] = useState<string | null>(null);
   const [ask, setAsk] = useState(false);
   const [won, setWon] = useState<Won | null>(null);
   const tabs = useRef<HTMLDivElement>(null);
   const top = useRef<HTMLDivElement>(null);
   const shelf = useRef<HTMLDivElement>(null);
   /** What she tries on, in the colour she tries it in. */
   const tried = trying ? s.pieces.find((p) => p.id === pieceOf(trying) && !p.owned) : undefined;
   const end = () => {
      setTrying(null);
      setAsk(false);
      d.clear();
   };
   const go = (slot: DressPlace) => {
      setTab(slot);
      // a shelf opened from far down starts at its top
      const at = shelf.current?.getBoundingClientRect().top ?? 0;
      const under = top.current?.getBoundingClientRect().bottom ?? 0;
      if (at < under) window.scrollBy?.({ top: at - under });
   };
   const tap = (p: DressPiece) => {
      setWon(null);
      end();
      if (p.owned) return d.wear(p.slot, s.worn[p.slot] && pieceOf(s.worn[p.slot] as string) === p.id ? null : p.id);
      if (trying && pieceOf(trying) === p.id) return;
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
   const look = lookOf(s.worn, tried ? trying : null);
   const shown = look[tab];
   const colors = (shown && s.pieces.find((p) => p.id === pieceOf(shown))?.colors) || [];
   const wornNames = DRESS_SLOTS.flatMap((x) => (look[x] ? [pieceName(lang, look[x] as string)] : []));
   const label = [s.name ?? dt(lang, 'yours'), ...wornNames].join(', ');
   return (
      <div className="pdl-cell">
         <div className="ph drs-card" data-trying={tried?.id}>
            <div className="drs-top" ref={top}>
               <div className="drs-stage">
                  <Name lang={lang} name={s.name} busy={d.busy.name} failed={d.failed === 'name'} onSave={d.rename} />
                  <div className="drs-wood" aria-hidden="true" />
                  <div className="drs-sway">
                     <div className="drs-breath">
                        <Doll worn={look} label={label} live />
                     </div>
                  </div>
               </div>
               <div className="drs-places">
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
                  {s.pieces.some((p) => p.slot === 'pose') ? (
                     <button type="button" className="drs-photo" onClick={onPhoto} data-testid="dress-photo">
                        {CAMERA}
                        {dt(lang, 'photo')}
                     </button>
                  ) : null}
               </div>
               {shown !== undefined && colors.length > 0 ? (
                  <Dots
                     lang={lang}
                     id={shown}
                     colors={colors}
                     onPick={(id) => {
                        if (tried?.slot === tab) setTrying(id);
                        else d.wear(tab, id);
                        api.event('dress_colour', { item: id });
                     }}
                  />
               ) : null}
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
                     const slot = slotOf(id);
                     setWon(null);
                     d.wear(slot, id);
                     if (slot === 'pose') onPhoto();
                     else go(slot);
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
                     {s.worn[tab] && tried?.slot !== tab ? (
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
                                 look={shown && pieceOf(shown) === p.id ? shown : undefined}
                                 on={Boolean(shown) && pieceOf(shown as string) === p.id && p.owned}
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
               onYes={() => void d.buy(tried, trying ?? undefined).then((ok) => ok && end())}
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

/** The number in her purse: what is spent is gone at once, what she gets counts up. */
function Rising({ n, still }: { n: number; still: boolean }) {
   const [at, setAt] = useState(n);
   useEffect(() => {
      if (still || n <= at) return setAt(n);
      const id = window.setTimeout(() => setAt(at + Math.max(1, Math.ceil((n - at) / 8))), 110);
      return () => window.clearTimeout(id);
   }, [n, at, still]);
   return <span data-topspend>{at}</span>;
}

/** The /dress route; /dress?photo=1 is the photo booth, so that the phone's own back button closes it. */
export default function DressPage() {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const still = useStill();
   const d = useDress();
   const navigate = useNavigate();
   const [params] = useSearchParams();
   const photo = params.get('photo') === '1' && Boolean(d.s?.pieces.some((p) => p.slot === 'pose'));
   const fromRoom = useRef(false);
   const seen = useRef(photo);
   useEffect(() => {
      if (seen.current === photo) return;
      seen.current = photo;
      window.scrollTo?.(0, 0);
   }, [photo]);
   const toRoom = () => (fromRoom.current ? navigate(-1) : navigate(DRESS_PATH, { replace: true }));
   return (
      <main
         className={`pdl-hub drs${still ? ' still' : ''}`}
         lang={lang}
         style={{ '--thumbs': `url(${DRESS_ART('thumbs')})` } as CSSProperties}
      >
         <div className="top-bar">
            {photo ? (
               <>
                  <button type="button" className="drs-back" onClick={toRoom} data-testid="booth-back">
                     ‹ {dt(lang, 'title')}
                  </button>
                  <h1 className="sr-only">{dt(lang, 'photo')}</h1>
               </>
            ) : (
               <>
                  <Link to={WAIT_HUB_PATH}>← {ht(lang, 'back')}</Link>
                  <h1>{dt(lang, 'title')}</h1>
               </>
            )}
            {d.s ? (
               <PurseButton have={d.s.spend} lang={lang} className="rl-purse tb-purse" onSpend={d.setSpend}>
                  <RollIcon />
                  <Rising n={d.s.spend} still={still} />
               </PurseButton>
            ) : null}
         </div>
         {d.s && photo ? (
            <Booth d={d} s={d.s} lang={lang} still={still} />
         ) : d.s ? (
            <Room
               d={d}
               s={d.s}
               lang={lang}
               still={still}
               onPhoto={() => {
                  fromRoom.current = true;
                  navigate(`${DRESS_PATH}?photo=1`);
               }}
            />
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
