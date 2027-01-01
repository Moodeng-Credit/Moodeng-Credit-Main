// /play (fiesta ground) and /play/cap (peel your cap): the tansan caps and the fiesta games (Bamboo Munch, Big Bite,
// Tug of War + the Shark Chomp tile; Bangka Race is out of the picker since 2026-12-01, see PLAY_IDS).
// Signed-in borrowers only (ProtectedRoute in App.tsx), its own lazy chunk. Every surface shows only when its
// server switch is on (my_pandesal().on); with both off the route goes back to the dashboard.
// The server decides everything that is won: the cap's value (peel_cap), the entry and plays left
// (game_start), place, rivals' scores and payout (game_finish). This page only animates and shows answers.
import { useCallback, useEffect, useRef, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { NearestLine, PurseButton } from '@/views/pandesal/Purse';
import { pdlLang, type PdlLang } from '@/views/pandesal/strings';
import ShareWinButton from '@/views/shareWins/ShareWinButton';
import { Album, CapStage, type Opened } from '@/views/tansan/CapScreen';
import { ASSET, type GameId, PLAY_IDS, RIVAL_IDS, type RivalId, RIVALS } from '@/views/tansan/config';
import { useReducedMotion, useTansanApi, useTansanCopy } from '@/views/tansan/context';
import { Felt, FeltLoop, FeltStill, Hand, Head } from '@/views/tansan/Felt';
import GameLayer, { type FinishCard, type RaceOutcome } from '@/views/tansan/GameLayer';
import type { SheetId } from '@/views/tansan/render/felt';
import { openRace } from '@/views/tansan/render/games';
import { playsLine, resultView } from '@/views/tansan/result';
import { useRushOn } from '@/views/tansan/rush/api';
import { rushT } from '@/views/tansan/rush/strings';
import { RUSH_PATH, RushTile } from '@/views/tansan/rush/Tile';
import { FINAL_EASE_MS } from '@/views/tansan/sims/race';
import { tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { GAME_TITLE, type TansanKey, type TansanT } from '@/views/tansan/strings';
import { useVisualViewportFit } from '@/views/tansan/viewportFit';
import type { CapRow, GameResult, GamesInfo, GameStart, MyCaps, PeelResult } from '@/views/tansan/types';

import './tansan.css';

export const BAKERY_PATH = '/bakery';
export const CHOMP_PATH = '/chomp';
export const DASHBOARD_PATH = '/dashboard';

type Started = Extract<GameStart, { ok: true }>;
type View =
   | { v: 'loading' }
   | { v: 'cap'; cap: CapRow; opened: PeelResult | null; claimed: number | null; claimFailed: boolean }
   | { v: 'nocap' }
   | { v: 'fiesta' }
   | { v: 'game'; start: Started; finals: { id: string; score: number }[] | null; fin?: FinishCard | null }
   | { v: 'saving'; game: GameId }
   | { v: 'result'; r: GameResult }
   | { v: 'notSaved'; line: 'notSaved' | 'notCounted' | 'savedCheck' }
   | { v: 'returned'; entry: number | null };

/** The entry each game asked last time (the contract gives it only on game_start). Memory only. */
const ENTRY_SEEN = new Map<GameId, number>();

/** How to play: one picture and two lines, shown before the first 2 races of each game, then behind "?". */
const HOW: Record<GameId, [TansanKey, TansanKey]> = {
   munch: ['howMunch1', 'howMunch2'],
   bite: ['howBite1', 'howBite2'],
   tug: ['howTug1', 'howTug2'],
   bangka: ['howBangka1', 'howBangka2']
};
const HOW_TIMES = 2;
const howKey = (g: GameId) => `tsn-howto-${g}`;
function howSeen(g: GameId): number {
   try {
      return Number(window.localStorage.getItem(howKey(g))) || 0;
   } catch {
      return 0;
   }
}
function howMark(g: GameId) {
   try {
      window.localStorage.setItem(howKey(g), String(howSeen(g) + 1));
   } catch {
      // private mode: the card just shows again next time
   }
}

/** Today's races on this phone (Manila day), only for the "that's your plays for today" card. */
type TodayRow = { g: GameId; place: number; pay: number; at: number };
const TODAY_KEY = 'tsn-today';
const MANILA_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const manilaDay = (now = Date.now()) => new Date(now + MANILA_MS).toISOString().slice(0, 10);
function readToday(): TodayRow[] {
   try {
      const o = JSON.parse(window.localStorage.getItem(TODAY_KEY) || 'null') as { d?: string; rows?: TodayRow[] } | null;
      return o?.d === manilaDay() && Array.isArray(o.rows) ? o.rows.filter((r) => PLAY_IDS.includes(r.g)).slice(-12) : [];
   } catch {
      return [];
   }
}
function addToday(row: TodayRow) {
   try {
      window.localStorage.setItem(TODAY_KEY, JSON.stringify({ d: manilaDay(), rows: [...readToday(), row] }));
   } catch {
      // fine: the card then shows no list
   }
}
/** Hours and minutes until midnight in Manila (when the server's daily plays reset). */
function untilManilaMidnight(now = Date.now()) {
   const left = DAY_MS - ((now + MANILA_MS) % DAY_MS);
   const mins = Math.max(1, Math.ceil(left / 60000));
   return { h: Math.floor(mins / 60), m: mins % 60 };
}

/** The how-to picture: the race's own place and characters, plus the gesture. */
const HOW_BG: Partial<Record<GameId, string>> = { munch: 'felt/bg-grove.webp', bite: 'felt/bg-market.webp', tug: 'felt/bg-river.webp' };
function HowPic({ g, t }: { g: GameId; t: TansanT }) {
   const bg = HOW_BG[g];
   return (
      <div className={`howpic hp-${g}`} aria-hidden="true" style={bg ? { backgroundImage: `url(${ASSET(bg)})` } : undefined}>
         {g === 'munch' ? <FeltStill className="a" id="munch" /> : null}
         {g === 'bite' ? (
            <>
               <Felt className="food" name="f-loaf.webp" />
               <Felt className="a" name="h-open.webp" />
            </>
         ) : null}
         {g === 'tug' ? (
            <div className="duel">
               <FeltStill className="sh" id="shark" />
               <svg className="rope" viewBox="0 0 260 132">
                  <path d="M92 111L174 79" stroke="#8d6636" strokeWidth="5" strokeLinecap="round" />
                  <path d="M92 110.5L174 78.5" stroke="#dcb983" strokeWidth="3" strokeLinecap="round" strokeDasharray="3 1.5" />
               </svg>
               <FeltStill className="mo" id="tug" />
            </div>
         ) : null}
         {g === 'bangka' ? (
            <>
               <img className="a" src={ASSET('h-bangka.webp')} alt="" />
               <span className="mp l">{t('left')}</span>
               <span className="mp r">{t('right')}</span>
            </>
         ) : null}
         {g !== 'bangka' ? <Hand /> : null}
      </div>
   );
}

/** The how-to card, on the visual viewport (a zoomed-in page must still show its Start button). */
function HowSheet({ how, t, busy, onClose, onStart }: { how: { g: GameId; start: boolean }; t: TansanT; busy: boolean; onClose: () => void; onStart: () => void }) {
   const ref = useRef<HTMLDivElement>(null);
   useVisualViewportFit(ref);
   return (
      <div
         ref={ref}
         className="howwrap"
         data-how={how.g}
         role="dialog"
         aria-modal="true"
         aria-labelledby="tsn-howh"
         // a tap outside the card closes it (nothing has started yet)
         onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div className="howcard">
            <h2 className="h1" id="tsn-howh">
               {t('howH')}: {t(GAME_TITLE[how.g])}
            </h2>
            <HowPic g={how.g} t={t} />
            <p className="line">{t(HOW[how.g][0])}</p>
            <p className="line sm">{t(HOW[how.g][1])}</p>
            <div className="ft">
               {how.start ? (
                  <button type="button" className="go" data-act="howstart" disabled={busy} onClick={onStart}>
                     {t('howStart')}
                  </button>
               ) : (
                  <button type="button" className="go" data-act="howok" onClick={onClose}>
                     {t('howOk')}
                  </button>
               )}
            </div>
         </div>
      </div>
   );
}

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
/** The fiesta ground behind the picker and the podium. */
const Scene = ({ children }: { children: React.ReactNode }) => (
   <div className="scene" style={{ backgroundImage: `url(${ASSET('bg-fiesta.webp')})` }}>
      {children}
      <Edge />
   </div>
);
const Roll = () => <Felt className="roll" name="roll.webp" />;
/** Where the rolls lie in the basket (left, top in px), the first ones first. */
const ROLLS: readonly [number, number][] = [[10, 20], [38, 24], [64, 20], [24, 9], [51, 9], [37, -2], [4, 9], [70, 8]];
function Basket({ pts, t, lang, onSpend }: { pts: number; t: TansanT; lang: PdlLang; onSpend: (n: number) => void }) {
   const n = pts <= 0 ? 0 : Math.min(8, Math.ceil(pts / 8));
   return (
      <div className="bsk" data-bsk="">
         <div className="rolls">
            {ROLLS.slice(0, n).map(([left, top]) => (
               <Felt key={`${left},${top}`} name="roll.webp" style={{ left, top }} />
            ))}
         </div>
         <Felt name="basket-empty.webp" />
         <PurseButton have={pts} lang={lang} className="cnt-b" onSpend={onSpend}>
            {/* keyed by the number: a new count mounts again, so its small pop plays */}
            <span key={pts} data-pts="">
               {pts}
            </span>
            <small>{t('pandesal')}</small>
         </PurseButton>
      </div>
   );
}

/** Who stands behind each stall's counter, and the colour of its cloth (a turn of the yellow one). */
type StallId = Exclude<GameId, 'bangka'> | 'chomp';
const STALL: Record<StallId, { src: string; hue: number }> = {
   munch: { src: ASSET('felt/bamboo-1.webp'), hue: 45 },
   bite: { src: ASSET('h-open.webp'), hue: 0 },
   tug: { src: ASSET('felt/shark-1.webp'), hue: 215 },
   chomp: { src: '/chomp/chomp-open.webp', hue: 150 }
};
const StallPic = ({ g }: { g: StallId }) => (
   <span className={`pic st-${g}`}>
      <Felt className="s" name="stall.webp" />
      <Felt className="s awning" name="stall.webp" style={{ filter: `hue-rotate(${STALL[g].hue}deg)` }} />
      <img className="p" src={STALL[g].src} alt="" draggable={false} />
      <Felt className="s counter" name="stall.webp" />
      <Felt className="s cloth" name="stall.webp" style={{ filter: `hue-rotate(${STALL[g].hue}deg)` }} />
   </span>
);

/** On the podium: the winner plays their own frames, the others stand. Moodeng eats what the race was about. */
const WINS: Record<GameId, SheetId> = { munch: 'munch', bite: 'bite', tug: 'munch', bangka: 'munch' };
const Podium = ({ id, place, game, rm }: { id: 'you' | RivalId; place: number; game: GameId; rm: boolean }) => {
   if (place === 1) return <FeltLoop id={id === 'you' ? WINS[game] : id} tall={82} secs={id === 'pio' ? 1.9 : id === 'tala' ? 1.1 : 1.4} rm={rm} />;
   return id === 'you' ? <FeltStill id="bite" style={{ height: 68 }} /> : <FeltStill id={id} style={{ height: 58 }} />;
};

export default function TansanPage({ startAt = 'fiesta' }: { startAt?: 'fiesta' | 'cap' }) {
   const api = useTansanApi();
   const { t, lang } = useTansanCopy();
   const rm = useReducedMotion();
   const navigate = useNavigate();
   const [view, setView] = useState<View>({ v: 'loading' });
   const hideAmount = useRaiseAmountHidden();
   const [on, setOn] = useState({ caps: false, games: false });
   const [caps, setCaps] = useState<MyCaps | null>(null);
   const [toSpend, setToSpend] = useState(0);
   const [playsLeft, setPlaysLeft] = useState<number | null>(null);
   const [games, setGames] = useState<GamesInfo | null>(null);
   const [sel, setSel] = useState<GameId>('munch');
   const [need, setNeed] = useState<number | null>(null);
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   // Morning Rush (its own switch): its tile and its link, or the page exactly as without it
   const rushOn = useRushOn(on.games);
   const playing = useRef<{ start: Started; tapVersion: boolean } | null>(null);
   const [how, setHow] = useState<{ g: GameId; start: boolean } | null>(null);
   const [today, setToday] = useState<TodayRow[]>(readToday);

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

   // the first 2 races of each game open the how-to card first (before game_start: nothing is running yet)
   const play = () => {
      if (busy) return;
      if (howSeen(sel) < HOW_TIMES) {
         setHow({ g: sel, start: true });
         return;
      }
      void startRace();
   };

   const startRace = async () => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      // the race opens: its pictures come along while the server answers
      openRace(sel, rm);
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
      // photo finish (#33): the rival counters ease to the server's totals and the finish card shows the
      // server's place + Pandesal, then the result board (server numbers only)
      addToday({ g: start.game, place: r.place, pay: r.pay, at: Date.now() });
      setToday(readToday());
      setView({ v: 'game', start, finals: r.rivals, fin: { place: r.place, pay: r.pay, dailyFull: r.dailyFull } });
      await new Promise((res) => setTimeout(res, rm ? 1600 : Math.max(FINAL_EASE_MS + 250, 2200)));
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
                        <p className="line">{view.claimed != null ? t('clSay') : view.claimFailed ? t('claimFailed') : t(hideAmount ? 'hGoldL' : 'goldL')}</p>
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
                           {t(hideAmount ? 'hClaim' : 'claim')}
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
      const perDay = games?.playsPerDay ?? 0;
      // the entry for the short card: the stall's price, else what game_start said was missing
      const entry = ent != null && ent > 0 ? ent : need != null ? toSpend + need : null;
      body = (
         // data-going: Play was tapped and game_start is on its way (the picked stall gets ready, the others step back)
         <div className="ph t-fiesta fi" data-going={busy ? '' : undefined}>
            <Scene>
               <Say a={t('fiSay')} b={t('fiSub')} />
               <Basket pts={toSpend} t={t} lang={pdlLang(lang)} onSpend={setToSpend} />
               <Felt className="hip" name="hop-1.webp" />
            </Scene>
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
               {/* out of plays / short of Pandesal: said first, above the stalls */}
               {canPlay ? null : noPlays ? (
                  // out of plays: say so plainly, never send them to the bakery (a quiet link only)
                  <div className="outcard" data-out="">
                     <Felt name="hop-1.webp" />
                     <h2 className="h1">{perDay > 1 ? t('outH', { n: perDay }) : t('outH1')}</h2>
                     <p className="line">{t('outL')}</p>
                     <p className="line sm" data-reset="">
                        {t('outReset', untilManilaMidnight())}
                     </p>
                     {today.length ? (
                        <div className="board" data-today="">
                           <h3>
                              <span>{t('outToday')}</span>
                           </h3>
                           {today.map((r) => (
                              <div key={r.at} className="brow">
                                 <span className="rk">#{r.place + 1}</span>
                                 <span className="nm">{t(GAME_TITLE[r.g])}</span>
                                 <span className="sc">{r.pay > 0 ? t('got', { n: r.pay }) : '·'}</span>
                              </div>
                           ))}
                        </div>
                     ) : null}
                     <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                        {t('outVisit')}
                     </button>
                  </div>
               ) : (
                  // not enough Pandesal to enter: the numbers, and how to get more
                  <div className="outcard" data-short="">
                     <Felt name="h-think.webp" />
                     {entry != null ? (
                        <h2 className="h1" data-need="">
                           {t('shortH', { n: entry, m: toSpend })}
                        </h2>
                     ) : short && shortBy != null && shortBy > 0 ? (
                        <h2 className="h1" data-need="">
                           {t('need', { n: shortBy })}
                        </h2>
                     ) : null}
                     <p className="line sm">{t('shortEarn')}</p>
                     <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                        {t('outVisit')}
                     </button>
                  </div>
               )}
               {rushOn ? <RushTile t={rushT(lang)} /> : null}
               <div className="stalls">
                  {PLAY_IDS.map((g) => {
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
                           {g !== 'bangka' ? <StallPic g={g} /> : null}
                           <b>{t(GAME_TITLE[g])}</b>
                           {c != null ? (
                              <span className="cost">
                                 <Roll />
                                 {c}
                              </span>
                           ) : null}
                        </button>
                     );
                  })}
                  {/* The fourth tile (2026-12-01, in Bangka's old slot): Shark Chomp, free to play; its levels pay Pandesal inside today's cap. */}
                  <a className="stall chomp" href={CHOMP_PATH} data-chomp="">
                     <StallPic g="chomp" />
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
                     <div className="ft playrow">
                        <button type="button" className="go" data-act="play" disabled={busy} onClick={play}>
                           <span>{t('play', { g: t(GAME_TITLE[sel]) })}</span>
                           {ent != null && ent > 0 ? (
                              <>
                                 <Roll />
                                 {ent}
                              </>
                           ) : null}
                        </button>
                        <button type="button" className="howq" data-act="howto" aria-label={t('howH')} onClick={() => setHow({ g: sel, start: false })}>
                           ?
                        </button>
                     </div>
                     <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                        {t('goBakery')}
                     </button>
                  </>
               ) : null}
               {/* Below the main button (fix round U0): the rivals, the cap. (Shark Chomp is a stall above since 2026-12-01;
                   short of Pandesal is the card above the stalls since the games phone fix.) */}
               <div className="rivs">
                  <h3>{t('rivalsH')}</h3>
                  {RIVAL_IDS.map((id) => (
                     <div key={id} className="riv">
                        <Head className="face" id={id} tall={34} />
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
            <Scene>
               <Felt className="hip" name={view.v === 'saving' ? 'hop-1.webp' : 'h-think.webp'} />
            </Scene>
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
            <Scene>
               <div className="podium" style={{ position: 'absolute', left: 0, right: 0, bottom: 14 }}>
                  {rv.podium.map((p) => (
                     <div key={p.id} className={`pod p${p.place}${p.me ? ' me' : ''}`}>
                        <Podium id={p.id} place={p.place} game={view.r.game} rm={rm} />
                        <i>{p.place}</i>
                     </div>
                  ))}
               </div>
            </Scene>
            <div className="body">
               <h2 className="h1" data-res="">
                  {rv.headline}
               </h2>
               {rv.big != null ? (
                  <div className="big" aria-hidden="true">
                     <Roll />+{rv.big}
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
               {view.r.pay > 0 ? <NearestLine have={toSpend} lang={pdlLang(lang)} onSpend={setToSpend} /> : null}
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
                        {b.id === 'best' ? null : <Head className="face" id={b.id} tall={28} />}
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
               {/* plays left: race again; none left: back to the fiesta, which explains the day's limit. The
                   bakery is always a quiet link, never the main button (owner: "it took me to the shop?"). */}
               <div className="ft">
                  <button type="button" className="go" data-act="fiesta" onClick={toFiesta}>
                     {rv.canRaceAgain ? t('again') : t('backFi')}
                  </button>
               </div>
               <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                  {t('goBakery')}
               </button>
               {rushOn ? (
                  <button type="button" className="lnk" data-act="rush" onClick={() => navigate(RUSH_PATH)}>
                     {rushT(lang)('tryIt')}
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
               finish={view.fin ?? null}
               onTapVersion={() => {
                  if (playing.current) playing.current.tapVersion = true;
                  api.event('tap_version', { game: view.start.game, session: view.start.playId });
               }}
            />
         ) : null}
         {how ? (
            <HowSheet
               how={how}
               t={t}
               busy={busy}
               onClose={() => setHow(null)}
               onStart={() => {
                  howMark(how.g);
                  setHow(null);
                  void startRace();
               }}
            />
         ) : null}
      </main>
   );
}
