// Moodeng's Panaderya (/bakery): trade "Pandesal to spend" for +$1 on the limit, a spin, a lucky try or a fee
// coupon (spec 6n/6o/6p). Ported from the approved prototype (scratchpad panaderya/): one painted stall, three
// moments (shelf, counter, done), the hold-to-trade button with a tap-twice fallback, rolls that hop into the
// tray, and the "Claim N Pandesal" card whose rolls fly into the basket. Every price and amount is the server's
// (bakery_shelf / bakery_trade / my_pandesal); one purple button per card; gold only for rewards; nothing red.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { newTradeKey } from '@/views/pandesal/api';
import { PANDESAL_KEYS, useAfterLimitChange, useOnce, usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { ItemArt, LimitSign, PDL_ART, RollIcon } from '@/views/pandesal/art';
import {
   canPick,
   type CardView,
   counterView,
   type DoneView,
   doneView,
   earnRows,
   HOLD_MS,
   itemArtLabel,
   refusalSay,
   rewardSay,
   rollSprites,
   shelfCards,
   stallSay
} from '@/views/pandesal/bakeryModel';
import { EARN_HASH } from '@/views/pandesal/entry';
import '@/views/pandesal/pandesal.css';
import { PurseButton } from '@/views/pandesal/Purse';
import { bt, money, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import { ThingShelf } from '@/views/pandesal/ThingShelf';
import type { BakeryState, ItemId, PandesalClaim } from '@/views/pandesal/types';
import { useThings } from '@/views/pandesal/useThings';

type View = 'stall' | 'counter' | 'done';

// Where each roll sits in the basket (the prototype's layout) and in the claim tray.
const RP: [number, number][] = [
   [6, 12],
   [30, 15],
   [54, 15],
   [78, 12],
   [18, 0],
   [44, 2],
   [68, 0],
   [42, -13]
];
const TR: [number, number][] = [
   [2, -17],
   [27, -19],
   [53, -17],
   [14, -33],
   [40, -33]
];

function Stage({
   s,
   lang,
   pose,
   hops,
   onSpend
}: {
   s: BakeryState;
   lang: PdlLang;
   pose: string;
   hops?: Record<number, string>;
   /** Given = the number is her purse: a tap opens "What you can get". */
   onSpend?: (spend: number) => void;
}) {
   const n = rollSprites(s.spend);
   const count = (
      <>
         <b data-spend>{s.spend}</b>
         <small>{bt(lang, 'spend')}</small>
      </>
   );
   return (
      <>
         {/* The trophy stays as part of the stall; "earned" is a small line under the scene (bakery clarity):
             "to spend" on the basket is the one big number, the one the shelf uses. */}
         <div className="tro">
            <img src={PDL_ART('trophy-shelf')} alt="" draggable={false} />
         </div>
         <img className="hip" src={PDL_ART(pose)} alt={bt(lang, 'altMoodeng')} draggable={false} />
         <div className="front" />
         <div className="bsk" data-bsk>
            <img src={PDL_ART('basket-empty')} alt="" draggable={false} />
            <div className="rolls" data-rolls>
               {Array.from({ length: n }, (_, i) => (
                  <i
                     key={i}
                     className={`roll${hops?.[i] ? ' hop' : ''}`}
                     data-roll={i}
                     style={{ left: RP[i][0], top: RP[i][1], transform: hops?.[i] }}
                  />
               ))}
            </div>
            <img className="rim" src={PDL_ART('basket-empty')} alt="" draggable={false} />
            {onSpend ? (
               <PurseButton have={s.spend} lang={lang} className="btag-b" onSpend={onSpend}>
                  {count}
               </PurseButton>
            ) : (
               <span className="btag">{count}</span>
            )}
         </div>
      </>
   );
}

/** The trail from $0 to their top, with Moodeng's pin walking to the new limit. */
function Trail({ at, top, lang }: { at: number; top: number; lang: PdlLang }) {
   const ref = useRef<HTMLDivElement>(null);
   const [w, setW] = useState(0);
   useLayoutEffect(() => {
      const el = ref.current;
      if (!el) return;
      const set = () => setW(el.clientWidth);
      set();
      window.addEventListener('resize', set);
      return () => window.removeEventListener('resize', set);
   }, []);
   const p = top > 0 ? Math.max(0, Math.min(1, at / top)) : 0;
   const x = 10 + p * Math.max(0, w - 106);
   return (
      <div className="trail" data-trail ref={ref}>
         <div className="tr-ln" />
         <div className="tr-dn" style={{ width: Math.max(0, x - 10) }} />
         <div className="tr-pin" style={{ left: x }}>
            <img src={PDL_ART('pin')} alt="" draggable={false} />
         </div>
         <div className="tr-flag">
            <svg viewBox="0 0 30 40" aria-hidden="true">
               <path d="M4 3v35" stroke="#5a3a1a" strokeWidth="3" strokeLinecap="round" />
               <path d="M5 4h20l-5 7 5 7H5z" fill="#6b55f7" />
            </svg>
            <div className="tr-top">
               <small>{bt(lang, 'yourTop')}</small>
               <b>${money(top)}</b>
            </div>
         </div>
      </div>
   );
}

/**
 * Hold to trade; a short tap (or Enter / Space) arms it and the second tap trades. Calls `onConfirm` once:
 * the parent's synchronous lock makes a second call a no-op anyway.
 */
function HoldButton({
   label,
   still,
   disabled,
   onArmed,
   onProgress,
   onConfirm
}: {
   label: string;
   still: boolean;
   disabled: boolean;
   onArmed: () => void;
   onProgress: (f: number) => void;
   onConfirm: () => void;
}) {
   const fill = useRef<HTMLElement>(null);
   const t0 = useRef(0);
   const raf = useRef(0);
   const done = useRef(false);
   const held = useRef(false);
   const [armed, setArmed] = useState(false);
   const setFill = (f: number) => {
      if (fill.current) fill.current.style.width = `${f * 100}%`;
   };
   const finish = () => {
      if (done.current) return;
      done.current = true;
      cancelAnimationFrame(raf.current);
      setFill(1);
      onProgress(1);
      if (still) onConfirm();
      else window.setTimeout(onConfirm, 260);
   };
   const tick = () => {
      const f = Math.min(1, (Date.now() - t0.current) / HOLD_MS);
      setFill(f);
      onProgress(f);
      if (f >= 1) {
         held.current = true;
         finish();
      } else raf.current = requestAnimationFrame(tick);
   };
   const stop = () => {
      cancelAnimationFrame(raf.current);
      if (done.current) return;
      setFill(0);
      onProgress(0);
   };
   useEffect(() => () => cancelAnimationFrame(raf.current), []);
   return (
      <button
         type="button"
         className="go"
         data-hold
         data-testid="bakery-trade"
         data-armed={armed ? '' : undefined}
         disabled={disabled}
         onPointerDown={(e) => {
            if (done.current || disabled || e.button > 0) return;
            t0.current = Date.now();
            held.current = false;
            cancelAnimationFrame(raf.current);
            raf.current = requestAnimationFrame(tick);
         }}
         onPointerUp={stop}
         onPointerLeave={stop}
         onPointerCancel={stop}
         onContextMenu={(e) => e.preventDefault()}
         onClick={() => {
            if (done.current || held.current || disabled) return;
            if (armed) {
               finish();
               return;
            }
            setArmed(true);
            onArmed();
         }}
      >
         <i ref={fill} data-fill />
         <span>{label}</span>
      </button>
   );
}

/**
 * One featured shelf card (bakery clarity): art, name, what it does, price, and either ONE purple "Trade" button
 * (the whole card answers a tap too) or one plain line saying why not / how far to go.
 */
function ShelfCard({ c, lang, onTrade }: { c: CardView; lang: PdlLang; onTrade: () => void }) {
   return (
      <div
         className={`plank hero card${c.dim ? ' dim' : ''}${c.tradable ? ' can' : ''}`}
         data-item={c.id}
         data-state={c.state}
         onClick={c.tradable ? onTrade : undefined}
      >
         <div className="hero-r">
            <ItemArt id={c.id} label={c.art} />
            <div className="hero-t">
               <div className="nm">{c.name}</div>
               {c.explain ? (
                  <div className="x" data-explain>
                     {c.explain}
                  </div>
               ) : null}
               {c.monthLine ? (
                  <div className="mo" data-month>
                     {c.monthLine}
                  </div>
               ) : null}
               {c.pips ? (
                  <div className="pips" aria-hidden="true">
                     {Array.from({ length: c.pips.total }, (_, i) => (
                        <i key={i} className={i < (c.pips?.filled ?? 0) ? 'f' : undefined} />
                     ))}
                  </div>
               ) : null}
               {c.price !== null ? (
                  <span className="price" data-price={c.id}>
                     <RollIcon />
                     {c.price}
                  </span>
               ) : null}
            </div>
         </div>
         {c.gap ? (
            <div className="gap" data-gap={c.id}>
               <div className="gap-t">{c.gap.line}</div>
               <div className="gbar" aria-hidden="true">
                  <i style={{ width: `${Math.round((c.gap.have / Math.max(1, c.gap.price)) * 100)}%` }} />
               </div>
            </div>
         ) : null}
         {c.reachLine ? (
            <div className="reach" data-reach>
               {c.reachLine}
            </div>
         ) : null}
         {c.status ? (
            <div className={`note${c.state === 'soon' ? ' soon' : ''}`} data-note={c.id}>
               {c.status}
            </div>
         ) : null}
         {c.tradable ? (
            <button
               type="button"
               className="go"
               data-testid="bakery-get"
               data-get={c.id}
               onClick={(e) => {
                  e.stopPropagation();
                  onTrade();
               }}
            >
               <span>{bt(lang, 'tradeBtn')}</span>
            </button>
         ) : null}
      </div>
   );
}

/** "Claim N Pandesal": a reward that arrives as Pandesal (spec 6o). The rolls fly into the basket. */
function ClaimCard({
   s,
   claim,
   lang,
   still,
   onClaimed,
   onVisit
}: {
   s: BakeryState;
   claim: PandesalClaim;
   lang: PdlLang;
   still: boolean;
   onClaimed: (spend: number, earned: number) => void;
   onVisit: () => void;
}) {
   const api = usePandesalApi();
   const once = useOnce();
   const card = useRef<HTMLDivElement>(null);
   const [flying, setFlying] = useState<Record<number, string>>({});
   const [claimed, setClaimed] = useState<number | null>(null);
   const [failed, setFailed] = useState(false);
   // claim_pandesal may answer not_now (the account cannot take it right now): the reward waits; say so plainly.
   const [waits, setWaits] = useState(false);
   const [shown, setShown] = useState(s);
   const tap = () =>
      void once.run(async () => {
         setFailed(false);
         const res = await api.claimPandesal(claim.id);
         if (!res.ok) {
            if (res.reason === 'not_now') setWaits(true);
            else setFailed(true);
            return;
         }
         api.event('bakery_claim', { item: claim.kind, amount: res.claimed });
         const fin = () => {
            setClaimed(res.claimed || claim.amount);
            setShown({ ...shown, spend: res.spend, earned: res.earned });
            onClaimed(res.spend, res.earned);
         };
         const el = card.current;
         const bk = el?.querySelector('[data-bsk]')?.getBoundingClientRect();
         if (still || !el || !bk) {
            fin();
            return;
         }
         const next: Record<number, string> = {};
         el.querySelectorAll<HTMLElement>('[data-ctray] .roll').forEach((r, i) => {
            const a = r.getBoundingClientRect();
            next[i] = `translate(${bk.left + 18 + (i % 3) * 24 - a.left}px,${bk.top + 4 - (i > 2 ? 12 : 0) - a.top}px)`;
         });
         setFlying(next);
         await new Promise((r) => window.setTimeout(r, 1050));
         fin();
      });
   const done = claimed !== null;
   return (
      <div className="ph" data-claim data-claimed={done ? '' : undefined} ref={card}>
         <div className="scene">
            <div className="say" aria-live="polite">
               {done ? bt(lang, 'claimed', { n: claimed }) : rewardSay(claim, lang)}
            </div>
            <Stage s={shown} lang={lang} pose={done ? 'baker-clap' : 'baker'} />
            <div className="tray on" data-ctray>
               {done
                  ? null
                  : TR.map((p, i) => (
                       <i key={i} className={`roll${flying[i] ? ' hop' : ''}`} style={{ left: p[0], top: p[1], transform: flying[i] }} />
                    ))}
            </div>
         </div>
         <div className="body">
            {done ? (
               <>
                  <p className="line" style={{ marginTop: 2 }}>
                     {bt(lang, 'bake')}
                  </p>
                  <button type="button" className="lnk" onClick={onVisit} data-testid="bakery-visit">
                     {bt(lang, 'visit')}
                  </button>
               </>
            ) : (
               <>
                  <button type="button" className="go" disabled={once.busy} onClick={tap} data-testid="bakery-claim">
                     <span>{once.busy ? bt(lang, 'busy') : bt(lang, 'claim', { n: claim.amount })}</span>
                  </button>
                  {failed || waits ? (
                     <p className="fail" role="status">
                        {bt(lang, waits ? 'notNow' : 'failed')}
                     </p>
                  ) : null}
               </>
            )}
         </div>
      </div>
   );
}

export function BakeryView() {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const hideAmount = useRaiseAmountHidden();
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const afterLimit = useAfterLimitChange();
   const still = useStill();
   const once = useOnce();
   const shelfQ = useQuery({
      queryKey: PANDESAL_KEYS.shelf,
      queryFn: () => api.bakery(),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false
   });
   const summaryQ = useQuery({
      queryKey: PANDESAL_KEYS.summary,
      queryFn: () => api.summary(),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false
   });
   const [view, setView] = useState<View>('stall');
   const [sel, setSel] = useState<ItemId | null>(null);
   const [tip, setTip] = useState<string | null>(null);
   const [armed, setArmed] = useState(false);
   const [done, setDone] = useState<DoneView | null>(null);
   const [settled, setSettled] = useState(false);
   const [failed, setFailed] = useState(false);
   const [hops, setHops] = useState<Record<number, string>>({});
   const [dismissed, setDismissed] = useState<string[]>([]);
   // The reward being claimed stays on screen (its 'claimed' moment) after the fresh read no longer lists it.
   const [heldClaim, setHeldClaim] = useState<PandesalClaim | null>(null);
   const tradeKey = useRef<{ item: ItemId; key: string } | null>(null);
   // Remounts the hold button after a lost answer, so the next hold / tap can send again.
   const [counterKey, setCounterKey] = useState(0);
   const [limitClaimed, setLimitClaimed] = useState<number | null>(null);
   const hopDeltas = useRef<Record<number, string>>({});
   const nHop = useRef(1);
   const scene = useRef<HTMLDivElement>(null);
   const s = shelfQ.data ?? null;
   // Everything her Pandesal can get besides the old shelf (my_wardrobe). Off or failed: the page is the one without it.
   const { pending: thingsPending, things } = useThings(lang);
   const claim = heldClaim ?? summaryQ.data?.claims.find((c) => !dismissed.includes(c.id)) ?? null;
   // A Moo-Spin bought here and never spun was refunded when the wheel was retired (spec 6s): say so kindly.
   const spinBack = summaryQ.data?.notice?.kind === 'moo_spin_refund' ? summaryQ.data.notice.amount : null;

   const setShelf = useCallback(
      (patch: Partial<BakeryState>) =>
         queryClient.setQueryData<BakeryState | null>(PANDESAL_KEYS.shelf, (old) => (old ? { ...old, ...patch } : old)),
      [queryClient]
   );
   const refresh = useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.shelf });
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.summary });
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
   }, [queryClient]);

   // Measurement (screen_event, CHANGES 31): the bakery opened, each moment, each pick / trade / claim.
   useEffect(() => {
      api.event('bakery_open', { lang });
   }, [api, lang]);
   const go = (v: View) => {
      api.event('bakery_view', { view: v });
      setView(v);
      setArmed(false);
      setTip(null);
      setFailed(false);
      setHops({});
      if (scene.current && scene.current.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
   };

   // The counter: work out where the last rolls hop to (the tray), once the counter is on screen.
   useLayoutEffect(() => {
      if (view !== 'counter' || !s || !sel) return;
      const price = s.items.find((it) => it.id === sel)?.price ?? 0;
      nHop.current = Math.max(1, rollSprites(s.spend) - rollSprites(s.spend - price));
      const root = scene.current;
      const tray = root?.querySelector('[data-tray]')?.getBoundingClientRect();
      const rolls = Array.from(root?.querySelectorAll<HTMLElement>('[data-rolls] .roll') ?? [])
         .reverse()
         .slice(0, nHop.current);
      const deltas: Record<number, string> = {};
      rolls.forEach((r, i) => {
         if (!tray) return;
         const a = r.getBoundingClientRect();
         deltas[Number(r.dataset.roll)] =
            `translate(${tray.left + 12 + (i % 3) * 22 - a.left}px,${tray.top - 14 - Math.floor(i / 3) * 8 - a.top}px)`;
      });
      hopDeltas.current = deltas;
   }, [view, sel, s]);

   // The done screen: the sign's number steps up and the pin walks a moment after it opens.
   useEffect(() => {
      if (view !== 'done') return;
      if (still) {
         setSettled(true);
         return;
      }
      setSettled(false);
      const t = window.setTimeout(() => setSettled(true), 450);
      return () => window.clearTimeout(t);
   }, [view, still, done]);

   const onProgress = (f: number) => {
      const k = Math.ceil(f * nHop.current);
      const keys = Object.keys(hopDeltas.current)
         .map(Number)
         .sort((a, b) => b - a);
      const next: Record<number, string> = {};
      keys.slice(0, k).forEach((key) => {
         next[key] = hopDeltas.current[key];
      });
      setHops((old) => (Object.keys(old).length === Object.keys(next).length ? old : next));
   };

   const pick = (id: ItemId) => {
      if (!s) return;
      const c = canPick(s, id);
      if (!c.ok) {
         // "N more to go": the bubble says it kindly; nothing else happens.
         setTip(refusalSay(lang, c.reason, c.need));
         if (scene.current && scene.current.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
         return;
      }
      // One key per intended trade (CHANGES 26): kept across a retry of the same item, so a second send after a
      // lost answer can never trade twice.
      if (!tradeKey.current || tradeKey.current.item !== id) tradeKey.current = { item: id, key: newTradeKey() };
      api.event('bakery_pick', { item: id });
      setSel(id);
      setDone(null);
      go('counter');
   };

   const confirm = () =>
      void once.run(async () => {
         if (!s || !sel) return;
         const before = s;
         if (!tradeKey.current || tradeKey.current.item !== sel) tradeKey.current = { item: sel, key: newTradeKey() };
         const res = await api.trade(sel, tradeKey.current.key);
         if (!res.ok && (res.reason === 'error' || res.reason === 'too_fast')) {
            // No answer: stay at the counter. The same key goes again on the next try, so it can't trade twice.
            setFailed(true);
            setCounterKey((k) => k + 1);
            return;
         }
         tradeKey.current = null;
         api.event('bakery_trade', { item: sel, ok: res.ok, reason: res.ok ? null : res.reason, repeat: res.ok ? res.repeat : false });
         if (!res.ok) {
            setSel(null);
            go('stall');
            setTip(refusalSay(lang, res.reason, res.need));
            refresh();
            return;
         }
         setShelf({
            spend: res.spend,
            earned: res.earned,
            ...(res.result?.item === 'limit' ? { limit: res.result.newLimit, month: res.result.month ?? before.month } : {})
         });
         setDone(doneView(res, before, lang, hideAmount));
         setLimitClaimed(null);
         go('done');
         if (res.item === 'limit') afterLimit();
         refresh();
      });

   const claimLimit = () =>
      void once.run(async () => {
         const r = await api.claimLimit();
         if (r.ok) {
            setLimitClaimed(r.newLimit);
            setShelf({ limit: r.newLimit });
            afterLimit();
         } else setFailed(true);
      });

   // Opened at the ways to earn ("How to get more Pandesal").
   const shown = Boolean(s) && !thingsPending;
   useEffect(() => {
      if (shown && window.location.hash === `#${EARN_HASH}`) document.getElementById(EARN_HASH)?.scrollIntoView?.();
   }, [shown]);

   const cards = useMemo(() => (s ? shelfCards(s, lang, hideAmount) : []), [s, lang, hideAmount]);

   if (shelfQ.isLoading) return <div className="pdl-cell" aria-busy="true" style={{ height: 420 }} />;
   if (!s) {
      return (
         <div className="pdl-cell">
            <div className="ph">
               <div className="body">
                  <p className="line">{bt(lang, 'closed')}</p>
                  <div style={{ marginTop: 12 }}>
                     <Link to="/dashboard" className="go" style={{ textAlign: 'center', lineHeight: '40px', textDecoration: 'none' }}>
                        <span>{bt(lang, 'home')}</span>
                     </Link>
                  </div>
               </div>
            </div>
         </div>
      );
   }

   if (claim && !dismissed.includes(claim.id)) {
      return (
         <div className="pdl-cell" data-claimcell>
            <ClaimCard
               key={claim.id}
               s={s}
               claim={claim}
               lang={lang}
               still={still}
               onClaimed={(spend, earned) => {
                  setHeldClaim(claim);
                  setShelf({ spend, earned });
                  refresh();
               }}
               onVisit={() => {
                  setDismissed((d) => [...d, claim.id]);
                  setHeldClaim(null);
               }}
            />
         </div>
      );
   }

   const counter = view === 'counter' && sel ? counterView(s, sel, armed, lang, hideAmount) : null;
   const pose = view === 'counter' ? 'baker-slide' : view === 'done' ? 'baker-clap' : 'baker';
   const say = view === 'counter' ? bt(lang, 'here') : view === 'done' && done ? done.say : stallSay(s, lang, tip);
   const res = done?.kind === 'limit' ? 'limit' : (done?.kind ?? '');
   const shownSel =
      view === 'done' && done
         ? done.kind === 'fee'
            ? 'fee'
            : done.kind === 'spin'
              ? 'spin'
              : done.kind.startsWith('lucky')
                ? 'lucky'
                : null
         : sel;
   const signTo = done?.kind === 'limit' ? done.to : limitClaimed;
   const signFrom = done?.kind === 'limit' ? done.from : limitClaimed !== null ? limitClaimed - 1 : null;

   // A closed thing stands last and must not look reachable: no "need 6 more", no bar.
   const shut = (c: CardView) => c.state === 'soon' || c.state === 'blocked';
   const shelfCard = (c: CardView) => <ShelfCard key={c.id} c={c} lang={lang} onTrade={() => pick(c.id)} />;
   const openCards = cards.filter((c) => !shut(c));
   const shutCards = cards.filter(shut);
   const spent = (spend: number) => setShelf({ spend });

   return (
      <div className="pdl-cell">
         <div className={`ph${settled && view === 'done' ? ' on' : ''}`} data-ph data-view={view} data-res={res}>
            <div className="scene" data-scene ref={scene}>
               <div className="say" data-say aria-live="polite">
                  {say}
               </div>
               <Stage
                  s={s}
                  lang={lang}
                  pose={pose}
                  hops={view === 'counter' ? hops : undefined}
                  onSpend={things && view === 'stall' ? spent : undefined}
               />
               <div className="tray" data-tray />
               {shownSel && view !== 'stall' ? (
                  <div className="obj" data-obj>
                     <ItemArt id={shownSel} label={done?.kind === 'fee' ? done.art : itemArtLabel(shownSel, undefined, hideAmount)} />
                  </div>
               ) : null}
               {signTo !== null && signTo !== undefined ? (
                  <LimitSign label={bt(lang, 'yourLimit')} from={signFrom ?? null} to={signTo} />
               ) : null}
            </div>
            <div className="body">
               {view === 'stall' ? (
                  <>
                     {spinBack ? (
                        <div className="note" role="status" data-testid="bakery-spin-refund">
                           {bt(lang, 'spinBack', { n: spinBack })}
                        </div>
                     ) : null}
                     <p className="intro" data-intro>
                        {bt(lang, 'intro')}
                     </p>
                     <p className="earned" data-earned-line>
                        {bt(lang, 'earnedLine', { n: s.earned })}
                     </p>
                     {things ? (
                        <ThingShelf lang={lang} things={things} have={s.spend} onSpend={spent}>
                           {openCards.length ? (
                              <div data-things="shelf">
                                 <h2 className="w-h">{bt(lang, 'shelf')}</h2>
                                 {openCards.map(shelfCard)}
                              </div>
                           ) : null}
                        </ThingShelf>
                     ) : thingsPending ? (
                        <div className="w-wait" aria-busy="true" />
                     ) : (
                        <>
                           <div className="sh-t">{bt(lang, 'shelf')}</div>
                           {cards.map(shelfCard)}
                        </>
                     )}
                     <div className="earn" data-earn {...(things ? { id: EARN_HASH } : {})}>
                        <div className="sh-t">{bt(lang, 'how')}</div>
                        <ul>
                           {earnRows(s, lang).map((r) => {
                              const inner = (
                                 <>
                                    <span>{r.label}</span>
                                    {r.amount !== null ? (
                                       <b>
                                          +{r.amount}
                                          <RollIcon />
                                       </b>
                                    ) : (
                                       <b className="chev" aria-hidden="true">
                                          ›
                                       </b>
                                    )}
                                 </>
                              );
                              return (
                                 <li key={r.key} data-earn-row={r.key}>
                                    {r.to ? (
                                       <Link to={r.to} className="row" data-testid={`bakery-earn-${r.key}`}>
                                          {inner}
                                       </Link>
                                    ) : (
                                       inner
                                    )}
                                 </li>
                              );
                           })}
                        </ul>
                     </div>
                     {things && shutCards.length ? (
                        <div className="w-shut" data-things="shut">
                           <h2 className="w-h">{bt(lang, 'notOpen')}</h2>
                           {shutCards.map((c) => shelfCard({ ...c, gap: null }))}
                        </div>
                     ) : null}
                     {failed ? (
                        <p className="fail" role="status">
                           {bt(lang, 'failed')}
                        </p>
                     ) : null}
                  </>
               ) : null}
               {view === 'counter' && counter && sel ? (
                  <>
                     {/* The confirm step: "Trade 30 Pandesal for +$1 on your limit?" */}
                     <div className="sum" data-ask>
                        {counter.title}
                     </div>
                     <HoldButton
                        key={`${sel}-${counterKey}`}
                        label={once.busy ? bt(lang, 'busy') : counter.button}
                        still={still}
                        disabled={once.busy}
                        onArmed={() => setArmed(true)}
                        onProgress={onProgress}
                        onConfirm={confirm}
                     />
                     <p className="hint" data-hint aria-live="polite">
                        {failed ? bt(lang, 'failed') : counter.hint}
                     </p>
                     <p className="line sm">{counter.left}</p>
                     <button
                        type="button"
                        className="lnk"
                        onClick={() => {
                           setSel(null);
                           go('stall');
                        }}
                     >
                        {bt(lang, 'back')}
                     </button>
                  </>
               ) : null}
               {view === 'done' && done ? (
                  <>
                     {done.kind === 'limit' ? (
                        <>
                           {done.of ? (
                              <p className="line" data-of>
                                 {done.of}
                              </p>
                           ) : null}
                           {done.top !== null ? <Trail at={settled ? done.to : done.from} top={done.top} lang={lang} /> : null}
                        </>
                     ) : null}
                     {done.kind === 'lucky_claim' && limitClaimed !== null ? (
                        <p className="line" data-of>
                           {bt(lang, 'yourLimit')}: ${money(limitClaimed)}
                        </p>
                     ) : null}
                     <p className="line">{bt(lang, 'bake')}</p>
                     <div style={{ marginTop: 12 }}>
                        {done.kind === 'lucky_claim' && limitClaimed === null ? (
                           <>
                              <button
                                 type="button"
                                 className="go"
                                 disabled={once.busy}
                                 onClick={claimLimit}
                                 data-testid="bakery-claim-limit"
                              >
                                 <span>{once.busy ? bt(lang, 'busy') : done.button}</span>
                              </button>
                              <button
                                 type="button"
                                 className="lnk"
                                 onClick={() => {
                                    setSel(null);
                                    setDone(null);
                                    go('stall');
                                 }}
                              >
                                 {bt(lang, 'back')}
                              </button>
                           </>
                        ) : (
                           <button
                              type="button"
                              className="go"
                              data-testid="bakery-back"
                              onClick={() => {
                                 setSel(null);
                                 setDone(null);
                                 go('stall');
                              }}
                           >
                              <span>{bt(lang, 'back')}</span>
                           </button>
                        )}
                        {failed ? (
                           <p className="fail" role="status">
                              {bt(lang, 'failed')}
                           </p>
                        ) : null}
                     </div>
                  </>
               ) : null}
            </div>
         </div>
      </div>
   );
}

/** The /bakery route: the stall plus a way home. */
export default function BakeryPage() {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   return (
      <main className="pdl-bak" lang={lang === 'fil' ? 'fil' : 'en'}>
         <div className="top-bar">
            <Link to="/dashboard">← {bt(lang, 'home')}</Link>
         </div>
         <BakeryView />
      </main>
   );
}
