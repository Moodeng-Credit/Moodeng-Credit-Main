// /play (fiesta ground) and /play/cap (peel your cap): the tansan caps and the four fiesta races.
// Signed-in borrowers only (ProtectedRoute in App.tsx), its own lazy chunk. Every surface shows only when its
// server switch is on (my_pandesal().on); with both off the route goes back to the dashboard.
// The server decides everything that is won: the cap's value (peel_cap), the entry and plays left
// (game_start), place, rivals' scores and payout (game_finish). This page only animates and shows answers.
import { useCallback, useEffect, useRef, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import ShareWinButton from '@/views/shareWins/ShareWinButton';
import { Album, CapStage, type Opened } from '@/views/tansan/CapScreen';
import { ASSET, GAME_IDS, type GameId, RIVAL_IDS, RIVALS } from '@/views/tansan/config';
import { useReducedMotion, useTansanApi, useTansanCopy } from '@/views/tansan/context';
import GameLayer, { type RaceOutcome } from '@/views/tansan/GameLayer';
import { playsLine, resultView } from '@/views/tansan/result';
import { FINAL_EASE_MS } from '@/views/tansan/sims/race';
import { tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { GAME_TITLE, type TansanT } from '@/views/tansan/strings';
import type { CapRow, GameResult, GamesInfo, GameStart, MyCaps, PeelResult } from '@/views/tansan/types';

import './tansan.css';

export const BAKERY_PATH = '/bakery';
export const CHOMP_PATH = '/chomp';
const CHOMP_ART = '/chomp/chomp-open.webp';
export const DASHBOARD_PATH = '/dashboard';

type Started = Extract<GameStart, { ok: true }>;
type View =
   | { v: 'loading' }
   | { v: 'cap'; cap: CapRow; opened: PeelResult | null; claimed: number | null; claimFailed: boolean }
   | { v: 'nocap' }
   | { v: 'fiesta' }
   | { v: 'game'; start: Started; finals: { id: string; score: number }[] | null }
   | { v: 'saving'; game: GameId }
   | { v: 'result'; r: GameResult }
   | { v: 'notSaved'; line: 'notSaved' | 'notCounted' | 'savedCheck' }
   | { v: 'returned'; entry: number | null };

/** The entry each game asked last time (the contract gives it only on game_start). Memory only. */
const ENTRY_SEEN = new Map<GameId, number>();
const STALL_ART: Record<GameId, [string, number]> = {
   munch: ['munch-a.webp', 0],
   bite: ['h-open.webp', 40],
   tug: ['shark.webp', 200],
   bangka: ['h-bangka.webp', 265]
};
const RP = [
   [8, 20],
   [36, 24],
   [62, 20],
   [20, 8],
   [50, 8],
   [34, -4],
   [4, 6],
   [66, 6]
];

const Edge = () => (
   <svg className="edge" viewBox="0 0 370 20" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 20V9c40-9 85-9 125-3s85 9 125 3 85-9 120-3v14z" />
   </svg>
);
const Say = ({ a, b }: { a: string; b?: string }) => (
   <div className="say" data-say="">
      <b>{a}</b>
      {b ? <small>{b}</small> : null}
   </div>
);
function Basket({ pts, t }: { pts: number; t: TansanT }) {
   const n = pts <= 0 ? 0 : Math.min(8, Math.ceil(pts / 8));
   return (
      <div className="bsk" data-bsk="">
         <div className="rolls">
            {RP.slice(0, n).map(([l, tp], i) => (
               <i key={i} style={{ left: l, top: tp + 14 }} />
            ))}
         </div>
         <img src={ASSET('basket-empty.webp')} alt="" />
         <span className="cnt">
            <span data-pts="">{pts}</span>
            <small>{t('pandesal')}</small>
         </span>
      </div>
   );
}

export default function TansanPage({ startAt = 'fiesta' }: { startAt?: 'fiesta' | 'cap' }) {
   const api = useTansanApi();
   const { t } = useTansanCopy();
   const rm = useReducedMotion();
   const navigate = useNavigate();
   const [view, setView] = useState<View>({ v: 'loading' });
   const [on, setOn] = useState({ caps: false, games: false });
   const [caps, setCaps] = useState<MyCaps | null>(null);
   const [toSpend, setToSpend] = useState(0);
   const [playsLeft, setPlaysLeft] = useState<number | null>(null);
   const [games, setGames] = useState<GamesInfo | null>(null);
   const [sel, setSel] = useState<GameId>('munch');
   const [need, setNeed] = useState<number | null>(null);
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const playing = useRef<{ start: Started; tapVersion: boolean } | null>(null);

   const refresh = useCallback(
      async (game: GameId) => {
         const [p, c, b] = await Promise.all([api.myPandesal(), api.myCaps(), api.gameBoard(game)]);
         const next = { caps: Boolean(p?.capsOn) && c.enabled, games: Boolean(p?.gamesOn) };
         setOn(next);
         setCaps(c.enabled ? c : null);
         if (p?.toSpend != null) setToSpend(p.toSpend);
         else if (c.toSpend != null) setToSpend(c.toSpend);
         if (p?.games) {
            setGames(p.games);
            setPlaysLeft(p.games.playsLeft);
         }
         if (b?.playsLeft != null) setPlaysLeft(b.playsLeft);
         return { next, c };
      },
      [api]
   );

   // first load: which surfaces are on, the basket, the caps, plays left
   useEffect(() => {
      let live = true;
      void refresh('munch').then(({ next, c }) => {
         if (!live) return;
         if (!next.caps && !next.games) {
            navigate(DASHBOARD_PATH, { replace: true });
            return;
         }
         if (startAt === 'cap' && next.caps && c.unpeeled.length)
            setView({ v: 'cap', cap: c.unpeeled[0], opened: null, claimed: null, claimFailed: false });
         else if (next.games) setView({ v: 'fiesta' });
         else setView({ v: 'nocap' });
      });
      return () => {
         live = false;
      };
   }, [navigate, refresh, startAt]);

   // leaving in the middle of a race: the server gives the entry back (game_abandon, #18); fire and forget
   useEffect(
      () => () => {
         const p = playing.current;
         if (!p) return;
         playing.current = null;
         api.event('abandon', { game: p.start.game, session: p.start.playId, why: 'left' });
         void api.gameAbandon(p.start.playId);
      },
      [api]
   );

   /** The tab stayed hidden too long: give the race back and say so (plays left is the server's). */
   const giveBack = async () => {
      const p = playing.current;
      if (!p) return;
      playing.current = null;
      api.event('abandon', { game: p.start.game, session: p.start.playId, why: 'hidden' });
      setView({ v: 'saving', game: p.start.game });
      const a = await api.gameAbandon(p.start.playId);
      if (a.ok) {
         if (a.toSpend != null) setToSpend(a.toSpend);
         if (a.playsLeft != null) setPlaysLeft(a.playsLeft);
         setView({ v: 'returned', entry: a.entryRefunded ? p.start.entry : null });
      } else {
         setView({ v: 'notSaved', line: 'notCounted' });
         void refresh(p.start.game);
      }
   };

   const toFiesta = () => {
      setNote(null);
      if (on.games) {
         setView({ v: 'fiesta' });
         void refresh(sel);
      } else navigate(DASHBOARD_PATH);
   };

   const play = async () => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      const s = await api.gameStart(sel);
      setBusy(false);
      if (s.ok) {
         if (!s.dailyFull) ENTRY_SEEN.set(sel, s.entry);
         if (s.dailyFull) setGames((g) => (g ? { ...g, dailyFull: true } : g));
         setToSpend(s.toSpend);
         setPlaysLeft(s.playsLeft);
         setNeed(null);
         playing.current = { start: s, tapVersion: false };
         setView({ v: 'game', start: s, finals: null });
         return;
      }
      if (s.reason === 'short') setNeed(s.need ?? null);
      else if (s.reason === 'no_plays') setPlaysLeft(0);
      else if (s.reason === 'off') {
         setOn((o) => ({ ...o, games: false }));
         navigate(DASHBOARD_PATH, { replace: true });
      } else setNote(t('startFailed'));
   };

   const finish = async (o: RaceOutcome) => {
      const p = playing.current;
      if (!p) return;
      const { start } = p;
      const r = await api.gameFinish({
         playId: start.playId,
         game: start.game,
         score: o.score,
         perSecond: o.perSecond,
         bite: o.bite,
         pay: start.pay,
         trace: o.trace,
         tapMode: o.tapMode
      });
      playing.current = null;
      if (!r.ok) {
         tone('low');
         let line: 'notSaved' | 'notCounted' | 'savedCheck' = r.entryRefunded ? 'notSaved' : 'notCounted';
         if (r.entryRefunded == null) {
            // no answer at all: never send game_finish again (#14). game_abandon settles it: the entry comes
            // back if the finish never arrived, or 'replayed' if it did (then the basket is read fresh).
            const a = await api.gameAbandon(start.playId);
            line = a.ok ? (a.entryRefunded ? 'notSaved' : 'notCounted') : a.reason === 'replayed' ? 'savedCheck' : 'notCounted';
         }
         setView({ v: 'notSaved', line });
         void refresh(start.game);
         return;
      }
      // photo finish (#33): the rival counters ease to the server's totals, then the result (server numbers only)
      setView({ v: 'game', start, finals: r.rivals });
      await new Promise((res) => setTimeout(res, rm ? 0 : FINAL_EASE_MS + 250));
      setToSpend(r.balance);
      setPlaysLeft(r.playsLeft);
      tone(r.place <= 1 && r.score > 0 ? 'win' : r.score > 0 ? 'grab' : 'low');
      setView({ v: 'result', r });
   };

   const opened = (o: Opened) => {
      if (view.v !== 'cap') return;
      api.event('peel', { cap: o.result.capId, how: o.how, result: o.result.kind }); // (`kind` is the event's own name)
      if (o.result.toSpend != null) setToSpend(o.result.toSpend);
      setCaps((c) =>
         c
            ? {
                 ...c,
                 unpeeled: c.unpeeled.filter((u) => u.id !== o.result.capId),
                 designs: c.designs.includes(o.result.design) ? c.designs : [...c.designs, o.result.design]
              }
            : c
      );
      setView({ ...view, opened: o.result, claimed: o.result.golden?.newLimit ?? null });
   };

   const claim = async () => {
      if (view.v !== 'cap' || !view.opened?.golden?.claimId || busy) return;
      setBusy(true);
      const n = await api.claimLimit(view.opened.golden.claimId);
      setBusy(false);
      if (n != null) tone('win');
      setView({ ...view, claimed: n, claimFailed: n == null });
   };

   const nextCap = caps?.unpeeled[0] ?? null;

   let body: React.ReactNode = null;
   if (view.v === 'loading') body = <div className="ph t-fiesta" aria-busy="true" style={{ minHeight: 320 }} />;
   else if (view.v === 'nocap')
      body = (
         <div className="ph t-cap">
            <div className="body">
               <p className="line">{t('noCaps')}</p>
               <div className="ft">
                  <button type="button" className="go" onClick={() => navigate(DASHBOARD_PATH)}>
                     {t('backFi')}
                  </button>
               </div>
            </div>
         </div>
      );
   else if (view.v === 'cap') {
      const r = view.opened;
      const gold = r?.kind === 'gold';
      body = (
         <div className="ph t-cap" data-capkind={r?.kind ?? ''} data-state={r ? 'open' : 'closed'}>
            <CapStage key={view.cap.id} cap={view.cap} api={api} t={t} rm={rm} opened={r} onOpened={opened} />
            {r ? (
               <div className="body">
                  {gold ? (
                     <>
                        <h2 className="h1" data-got="">
                           {view.claimed != null ? t('clH', { n: view.claimed }) : t('goldH')}
                        </h2>
                        <p className="line">{view.claimed != null ? t('clSay') : view.claimFailed ? t('claimFailed') : t('goldL')}</p>
                     </>
                  ) : (
                     <>
                        <h2 className="h1" data-got="">
                           {t('got', { n: r.pts })}
                        </h2>
                        <p className="line">{t(r.kind === 'big' ? 'gotBig' : 'gotSmall')}</p>
                     </>
                  )}
                  {caps ? <Album designs={caps.designs} albumSize={caps.albumSize} fresh={r.design} t={t} /> : null}
                  <div className="ft">
                     {gold && view.claimed == null && r.golden?.claimId ? (
                        <button type="button" className="go" data-act="claim" disabled={busy} onClick={() => void claim()}>
                           {t('claim')}
                        </button>
                     ) : nextCap ? (
                        <button
                           type="button"
                           className="go"
                           data-act="nextcap"
                           onClick={() => setView({ v: 'cap', cap: nextCap, opened: null, claimed: null, claimFailed: false })}
                        >
                           {t('seeCap')}
                        </button>
                     ) : (
                        <button type="button" className="go" data-act="fiesta" onClick={toFiesta}>
                           {on.games ? t('use') : t('nice')}
                        </button>
                     )}
                  </div>
                  {gold && view.claimed == null && r.golden?.claimId ? (
                     <button type="button" className="lnk" data-act="fiesta" onClick={toFiesta}>
                        {on.games ? t('backFi') : t('nice')}
                     </button>
                  ) : null}
               </div>
            ) : null}
         </div>
      );
   } else if (view.v === 'fiesta') {
      const dailyFull = Boolean(games?.dailyFull);
      const ent = dailyFull ? 0 : (games?.entry ?? ENTRY_SEEN.get(sel));
      const noPlays = playsLeft === 0;
      const short = !noPlays && (need != null || (ent != null && toSpend < ent));
      const shortBy = need ?? (ent != null ? ent - toSpend : null);
      const canPlay = !noPlays && !short;
      body = (
         <div className="ph t-fiesta fi">
            <div className="scene" style={{ backgroundImage: `url(${ASSET('bg-fiesta.webp')})` }}>
               <Say a={t('fiSay')} b={t('fiSub')} />
               <Basket pts={toSpend} t={t} />
               <img className="hip" src={ASSET('hop-1.webp')} alt="" />
               <Edge />
            </div>
            <div className="body">
               {playsLeft != null ? (
                  <div className="plays" data-plays="">
                     <span className="pips" aria-hidden="true">
                        {Array.from({ length: Math.min(9, Math.max(playsLeft, games?.playsPerDay ?? 0)) }, (_, i) => (
                           <i key={i} className={i < playsLeft ? 'f' : undefined} />
                        ))}
                     </span>
                     <span>{playsLine(t, playsLeft)}</span>
                  </div>
               ) : null}
               {dailyFull ? (
                  <p className="line sm" data-dailyfull="">
                     {t('dailyFull')}
                  </p>
               ) : games && games.pay.length >= 4 ? (
                  <p className="line sm" data-paytable="">
                     {t('payTable', { a: games.pay[0], b: games.pay[1], c: games.pay[2], d: games.pay[3] })}
                  </p>
               ) : null}
               <div className="stalls">
                  {GAME_IDS.map((g) => {
                     const c = games?.dailyFull ? null : (games?.entry ?? ENTRY_SEEN.get(g));
                     const dim = c != null && toSpend < c;
                     return (
                        <button
                           key={g}
                           type="button"
                           className={`stall${dim ? ' dim' : ''}`}
                           data-stall={g}
                           aria-pressed={sel === g}
                           onClick={() => {
                              setSel(g);
                              setNeed(null);
                              void api.gameBoard(g).then((b) => b?.playsLeft != null && setPlaysLeft(b.playsLeft));
                           }}
                        >
                           <span className="pic">
                              <img className="s" src={ASSET('stall.webp')} alt="" style={{ filter: `hue-rotate(${STALL_ART[g][1]}deg)` }} />
                              <img className="p" src={ASSET(STALL_ART[g][0])} alt="" />
                           </span>
                           <b>{t(GAME_TITLE[g])}</b>
                           {c != null ? (
                              <span className="cost">
                                 <img src={ASSET('roll.webp')} alt="" />
                                 {c}
                              </span>
                           ) : null}
                        </button>
                     );
                  })}
                  {/* The fifth game (2026-12-01): Shark Chomp, free to play; its levels pay Pandesal inside today's cap. */}
                  <a className="stall chomp" href={CHOMP_PATH} data-chomp="">
                     <span className="pic">
                        <img className="s" src={ASSET('stall.webp')} alt="" style={{ filter: 'hue-rotate(150deg)' }} />
                        <img className="p" src={CHOMP_ART} alt="" />
                     </span>
                     <b>{t('gChomp')}</b>
                     <span className="cost free">{t('free')}</span>
                  </a>
               </div>
               {note ? (
                  <p className="notice" role="alert">
                     {note}
                  </p>
               ) : null}
               {canPlay ? (
                  <>
                     <div className="ft">
                        <button type="button" className="go" data-act="play" disabled={busy} onClick={() => void play()}>
                           <span>{t('play', { g: t(GAME_TITLE[sel]) })}</span>
                           {ent != null && ent > 0 ? (
                              <>
                                 <img src={ASSET('roll.webp')} alt="" />
                                 {ent}
                              </>
                           ) : null}
                        </button>
                     </div>
                     <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                        {t('goBakery')}
                     </button>
                  </>
               ) : (
                  <>
                     {short && shortBy != null && shortBy > 0 ? (
                        <p className="line sm" data-need="">
                           {t('need', { n: shortBy })}. {t('shortL')}
                        </p>
                     ) : null}
                     <div className="ft">
                        <button type="button" className="go" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                           {t('toBakery')}
                        </button>
                     </div>
                  </>
               )}
               {/* Below the main button (fix round U0): the rivals, the cap. (Shark Chomp is a stall above since 2026-12-01.) */}
               <div className="rivs">
                  <h3>{t('rivalsH')}</h3>
                  {RIVAL_IDS.map((id) => (
                     <div key={id} className="riv">
                        <img src={ASSET(RIVALS[id].img)} alt="" />
                        <span>
                           <b>{RIVALS[id].name}</b> · {t(RIVALS[id].line)}
                        </span>
                     </div>
                  ))}
               </div>
               {on.caps && nextCap ? (
                  <button
                     type="button"
                     className="chip"
                     data-act="tocap"
                     onClick={() => setView({ v: 'cap', cap: nextCap, opened: null, claimed: null, claimFailed: false })}
                  >
                     <img src={ASSET('cap-gold.webp')} alt="" />
                     {t('seeCap')}
                  </button>
               ) : null}
            </div>
         </div>
      );
   } else if (view.v === 'saving' || view.v === 'notSaved' || view.v === 'returned') {
      body = (
         <div className="ph t-res" data-result={view.v}>
            <div className="scene" style={{ height: 176, backgroundImage: `url(${ASSET('bg-fiesta.webp')})` }}>
               <img className="hip" src={ASSET(view.v === 'saving' ? 'hop-1.webp' : 'h-think.webp')} alt="" />
               <Edge />
            </div>
            <div className="body">
               <p className="line" role={view.v === 'notSaved' ? 'alert' : 'status'} data-notsaved={view.v === 'notSaved' ? '' : undefined}>
                  {view.v === 'saving' ? t('saving') : view.v === 'returned' ? t('stoppedH') : t(view.line)}
               </p>
               {view.v === 'returned' ? (
                  <>
                     {view.entry != null ? (
                        <p className="line sm" data-returned="">
                           {t('cameBack', { n: view.entry })}
                        </p>
                     ) : null}
                     {playsLeft != null ? (
                        <div className="plays">
                           <span>{playsLine(t, playsLeft)}</span>
                        </div>
                     ) : null}
                  </>
               ) : null}
               {view.v !== 'saving' ? (
                  <div className="ft">
                     <button type="button" className="go" data-act="fiesta" onClick={toFiesta}>
                        {t('backFi')}
                     </button>
                  </div>
               ) : null}
            </div>
         </div>
      );
   } else if (view.v === 'result') {
      const rv = resultView(view.r, t);
      body = (
         <div
            className="ph t-res"
            data-won={view.r.pay}
            data-place={view.r.place + 1}
            data-score={view.r.score}
            data-testid="tansan-result"
         >
            <div className="scene" style={{ height: 176, backgroundImage: `url(${ASSET('bg-fiesta.webp')})` }}>
               <div className="podium" style={{ position: 'absolute', left: 0, right: 0, bottom: 14 }}>
                  {rv.podium.map((p) => (
                     <div key={p.id} className={`pod p${p.place}${p.me ? ' me' : ''}`}>
                        <img src={ASSET(p.img)} alt="" />
                        <i>{p.place}</i>
                     </div>
                  ))}
               </div>
               <Edge />
            </div>
            <div className="body">
               <h2 className="h1" data-res="">
                  {rv.headline}
               </h2>
               {rv.big != null ? (
                  <div className="big" aria-hidden="true">
                     <img src={ASSET('roll.webp')} alt="" />+{rv.big}
                  </div>
               ) : null}
               <p className="line" data-pay="">
                  {rv.payLine}
               </p>
               {rv.extraLine ? <p className="line sm">{rv.extraLine}</p> : null}
               {rv.dailyLine ? (
                  <p className="line sm" data-dailyfull="">
                     {rv.dailyLine}
                  </p>
               ) : null}
               {rv.beatLine ? (
                  <p className="line sm" data-beat="">
                     {rv.beatLine}
                  </p>
               ) : null}
               <div className="board" data-board="">
                  <h3>
                     <span>{t('board')}</span>
                     <small>{rv.unit}</small>
                  </h3>
                  {rv.board.map((b) => (
                     <div key={b.id} className={`brow${b.me ? ' me' : b.ghost ? ' gh' : ''}`} data-row={b.id}>
                        <span className="rk">{b.rank != null ? `#${b.rank}` : ''}</span>
                        {b.img ? <img src={ASSET(b.img)} alt="" /> : null}
                        <span className="nm">
                           {b.name}
                           {b.tag ? <span className="tag">{b.tag}</span> : null}
                        </span>
                        <span className="sc">{b.score}</span>
                     </div>
                  ))}
               </div>
               {rv.fasterLine ? (
                  <p className="line sm" data-faster="">
                     {rv.fasterLine}
                  </p>
               ) : null}
               <div className="plays">
                  <span>{rv.playsLine}</span>
               </div>
               <div className="ft">
                  <button type="button" className="go" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                     {t('toBakery')}
                  </button>
               </div>
               {rv.canRaceAgain ? (
                  <button type="button" className="lnk" data-act="fiesta" onClick={toFiesta}>
                     {t('again')}
                  </button>
               ) : null}
               {/* share_wins: "Share my win" for this round (place only, never Pandesal); nothing when off. */}
               <ShareWinButton moment={{ kind: 'game', game: view.r.game, place: view.r.place }} className="lnk" />
            </div>
         </div>
      );
   }

   return (
      <main className={`tsn${rm ? ' still' : ''}`} data-i18n-skip="" data-view={view.v}>
         <div className="topbar">
            <SoundButton t={t} onToggle={(s) => api.event('sound', { on: s })} />
         </div>
         <div className="cell">{body}</div>
         {view.v === 'game' ? (
            <GameLayer
               key={view.start.playId}
               start={view.start}
               t={t}
               rm={rm}
               onDone={(o) => void finish(o)}
               onHiddenTooLong={() => void giveBack()}
               finals={view.finals}
               onTapVersion={() => {
                  if (playing.current) playing.current.tapVersion = true;
                  api.event('tap_version', { game: view.start.game, session: view.start.playId });
               }}
            />
         ) : null}
      </main>
   );
}
