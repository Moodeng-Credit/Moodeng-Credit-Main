// /play (fiesta ground) and /play/cap (peel your cap): the tansan caps and the fiesta games (Bamboo Munch, Big Bite,
// Tug of War + the Shark Chomp tile; Bangka Race is out of the picker since 2026-12-01, see PLAY_IDS).
// Signed-in borrowers only (ProtectedRoute in App.tsx), its own lazy chunk. Every surface shows only when its
// server switch is on (my_pandesal().on); with both off the route goes back to the dashboard.
// The server decides everything that is won: the cap's value (peel_cap), the entry and plays left
// (game_start), place, rivals' scores and payout (game_finish). This page only animates and shows answers.
import { useCallback, useEffect, useRef, useState } from 'react';

import { Link, useNavigate } from 'react-router-dom';

import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { WAIT_HUB_PATH } from '@/views/pandesal/entry';
import { NearestLine, PurseButton } from '@/views/pandesal/Purse';
import { ht, pdlLang, type PdlLang } from '@/views/pandesal/strings';
import ShareWinButton from '@/views/shareWins/ShareWinButton';
import { Album, CapStage, type Opened } from '@/views/tansan/CapScreen';
import { ASSET, type GameId, PLAY_IDS, RACES, RIVAL_IDS, type RivalId, RIVALS } from '@/views/tansan/config';
import { useReducedMotion, useTansanApi, useTansanCopy } from '@/views/tansan/context';
import { costLine } from '@/views/tansan/cost';
import { type Cup, cupEarned, type CupId, cupNext, cupOf, cupUrl, cupWon } from '@/views/tansan/cups';
import { Felt, FeltLoop, FeltStill, Head, StallLoop } from '@/views/tansan/Felt';
import GameLayer, { type FinishCard, type RaceOutcome } from '@/views/tansan/GameLayer';
import HowDemo from '@/views/tansan/HowDemo';
import { practiceStart } from '@/views/tansan/practice';
import { preload } from '@/views/tansan/render/draw';
import type { SheetId } from '@/views/tansan/render/felt';
import { openRace, WINS } from '@/views/tansan/render/games';
import { playsLine, resultView } from '@/views/tansan/result';
import { useRushOn } from '@/views/tansan/rush/api';
import { rushT } from '@/views/tansan/rush/strings';
import { RUSH_PATH, RushTile } from '@/views/tansan/rush/Tile';
import { FINAL_EASE_MS } from '@/views/tansan/sims/race';
import { tone } from '@/views/tansan/sound';
import { SoundButton } from '@/views/tansan/SoundButton';
import { COACH, GAME_TITLE, type TansanKey, type TansanT, UNIT_KEY, UNIT_ONE_KEY } from '@/views/tansan/strings';
import { useVisualViewportFit } from '@/views/tansan/viewportFit';
import type { CapRow, GameResult, GamesInfo, GameStart, MyCaps, PeelResult, RaceRecords } from '@/views/tansan/types';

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
   | { v: 'practice'; start: Started }
   | { v: 'saving'; game: GameId }
   | { v: 'result'; r: GameResult; play: string }
   | { v: 'notSaved'; line: 'notSaved' | 'notCounted' | 'savedCheck' }
   | { v: 'returned'; entry: number | null };

/** The entry each game asked last time (the contract gives it only on game_start). Memory only. */
const ENTRY_SEEN = new Map<GameId, number>();

/** How to play: she plays it for a moment, then what to do, how to win, what it costs. Shown before the first 2 races of each game,
 *  then behind "How to play". These are the lines of what to do. */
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

/** "bite" or "bites". */
const unitOf = (t: TansanT, g: GameId, n: number) => t(n === 1 ? UNIT_ONE_KEY[RACES[g].unit] : UNIT_KEY[RACES[g].unit]);

/** A card at the bottom of the screen, on the visual viewport (a zoomed-in page must still show its buttons). */
function Sheet({ label, onClose, children, ...data }: { label: string; onClose: () => void; children: React.ReactNode } & Record<`data-${string}`, string>) {
   const ref = useRef<HTMLDivElement>(null);
   useVisualViewportFit(ref);
   return (
      <div
         ref={ref}
         className="howwrap"
         {...data}
         role="dialog"
         aria-modal="true"
         aria-labelledby={label}
         // a tap outside the card closes it (nothing is running)
         onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div className="howcard">{children}</div>
      </div>
   );
}

type How = { g: GameId; start: boolean };
function HowSheet({ how, t, rm, busy, cost, onClose, onStart, onTry }: { how: How; t: TansanT; rm: boolean; busy: boolean; cost: string | null; onClose: () => void; onStart: () => void; onTry: () => void }) {
   return (
      <Sheet label="tsn-howh" data-how={how.g} onClose={onClose}>
         <h2 className="h1" id="tsn-howh">
            {t('howH')}: {t(GAME_TITLE[how.g])}
         </h2>
         {how.g !== 'bangka' ? <HowDemo key={how.g} game={how.g} rm={rm} /> : null}
         <p className="line">
            {t(HOW[how.g][0])} {t(HOW[how.g][1])}
         </p>
         <p className="line sm">{t('howWin')}</p>
         {cost ? (
            <p className="line sm" data-cost="">
               {cost}
            </p>
         ) : null}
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
            <button type="button" className="quiet" data-act="try" disabled={busy} onClick={onTry}>
               {t('tryFirst')}
            </button>
         </div>
      </Sheet>
   );
}

/** After a practice: nothing happened to her Pandesal, and the real race is one tap away. */
type Tried = { g: GameId; score: number };
function TriedSheet({ tried, t, busy, entry, onClose, onStart, onTry }: { tried: Tried; t: TansanT; busy: boolean; entry: number | undefined; onClose: () => void; onStart: () => void; onTry: () => void }) {
   return (
      <Sheet label="tsn-tried" data-tried={tried.g} onClose={onClose}>
         <Felt className="flagpic" name="felt/flag.webp" />
         <p className="bigtry">
            {tried.score} <small>{unitOf(t, tried.g, tried.score)}</small>
         </p>
         <h2 className="h1" id="tsn-tried">
            {t('practiceEnd')}
         </h2>
         <div className="ft">
            <button type="button" className="go" data-act="trystart" disabled={busy} onClick={onStart}>
               <span>{t('howStart')}</span>
               {entry ? (
                  <>
                     <Roll />
                     {entry}
                  </>
               ) : null}
            </button>
            <button type="button" className="quiet" data-act="tryagain" disabled={busy} onClick={onTry}>
               {t('tryAgain')}
            </button>
         </div>
         <button type="button" className="lnk" data-act="tryclose" onClick={onClose}>
            {t('backFi')}
         </button>
      </Sheet>
   );
}

/** The cup this race is about: the one just won lands where the last one stood; else the one she has, and what the next one takes. */
function CupRow({ g, wins, won, t }: { g: GameId; wins: number; won: Cup | null; t: TansanT }) {
   const has = cupOf(wins);
   const next = cupNext(t, wins);
   useEffect(() => {
      if (!won) return;
      const id = window.setTimeout(() => tone('gold'), CUP_LANDS_MS);
      return () => window.clearTimeout(id);
   }, [won]);
   return (
      <div className={`cuprow${won ? ' won' : ''}`} data-cup={has ?? ''} data-cupwon={won?.id}>
         <span className="cupbox" aria-hidden="true">
            {won ? <Felt className="was" name={cupUrl(cupOf(wins - 1))} /> : null}
            <Felt className="cup" name={cupUrl(has)} />
            {won ? <i style={{ WebkitMaskImage: `url(${ASSET(cupUrl(has))})`, maskImage: `url(${ASSET(cupUrl(has))})` }} /> : null}
         </span>
         <span className="cuptx" role="status">
            {won ? <b>{cupWon(t, won, g)}</b> : null}
            {next ? <span>{next}</span> : null}
         </span>
      </div>
   );
}
/** When the cup touches down (tansan.css, tsn-cup): its chime belongs to that moment. */
const CUP_LANDS_MS = 1250;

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
const STALL: Record<StallId, { src: string; hue: number; plays?: SheetId }> = {
   munch: { src: ASSET('felt/bamboo-1.webp'), hue: 45, plays: 'munch' },
   bite: { src: ASSET('h-open.webp'), hue: 0, plays: 'bite' },
   tug: { src: ASSET('felt/shark-1.webp'), hue: 215, plays: 'shark' },
   chomp: { src: '/chomp/chomp-open.webp', hue: 150 }
};
/** `on`: this is the chosen one, so whoever stands in it moves. */
const StallPic = ({ g, on = false }: { g: StallId; on?: boolean }) => {
   const { src, hue, plays } = STALL[g];
   return (
      <span className={`pic st-${g}`}>
         <Felt className="s" name="stall.webp" />
         <Felt className="s awning" name="stall.webp" style={{ filter: `hue-rotate(${hue}deg)` }} />
         {plays ? <StallLoop id={plays} on={on} still={src} /> : <img className="p" src={src} alt="" draggable={false} />}
         <Felt className="s counter" name="stall.webp" />
         <Felt className="s cloth" name="stall.webp" style={{ filter: `hue-rotate(${hue}deg)` }} />
      </span>
   );
};
/** The cup of a race, small, on its stall. */
const CUP_NAME: Record<CupId, TansanKey> = { bronze: 'cupBronze', silver: 'cupSilver', gold: 'cupGold' };
const StallCup = ({ wins, t }: { wins: number; t: TansanT }) => {
   const id = cupOf(wins);
   return (
      <span className="stcup" data-stallcup={id ?? ''}>
         <Felt name={cupUrl(id)} />
         {id ? <span className="vh">{t(CUP_NAME[id])}</span> : null}
      </span>
   );
};

/** No races left, or too few Pandesal: two games that cost nothing. */
const FreeGames = ({ rush, t, lang }: { rush: boolean; t: TansanT; lang: string }) => (
   <div className="freeg">
      {rush ? (
         <Link className="quiet" to={RUSH_PATH} data-act="freerush">
            {rushT(lang as Parameters<typeof rushT>[0])('name')}
         </Link>
      ) : null}
      <a className="quiet" href={CHOMP_PATH} data-act="freechomp">
         {t('gChomp')}
      </a>
   </div>
);

/** On the podium: the winner plays their own frames, the others stand. */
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
   const [on, setOn] = useState({ caps: false, games: false, hub: false });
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
   const [how, setHow] = useState<How | null>(null);
   const [tried, setTried] = useState<Tried | null>(null);
   // her wins and best in each race (null until known, and on an older server: then no cup is shown), and the best the board knows
   const [records, setRecords] = useState<RaceRecords | null>(null);
   const [winsNow, setWinsNow] = useState<{ play: string; n: number } | null>(null);
   const [bests, setBests] = useState<Partial<Record<GameId, number | null>>>({});
   const [today, setToday] = useState<TodayRow[]>(readToday);

   const refresh = useCallback(
      async (game: GameId) => {
         const [p, c, b] = await Promise.all([api.myPandesal(), api.myCaps(), api.gameBoard(game)]);
         const next = { caps: Boolean(p?.capsOn) && c.enabled, games: Boolean(p?.gamesOn), hub: Boolean(p?.hubOn) };
         setOn(next);
         setCaps(c.enabled ? c : null);
         if (p?.toSpend != null) setToSpend(p.toSpend);
         else if (c.toSpend != null) setToSpend(c.toSpend);
         if (p?.games) {
            setGames(p.games);
            setPlaysLeft(p.games.playsLeft);
         }
         if (b?.playsLeft != null) setPlaysLeft(b.playsLeft);
         if (b) setBests((old) => ({ ...old, [game]: b.best }));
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

   const readRecords = useCallback(async () => {
      const x = await api.raceRecords();
      if (x) setRecords(x);
      return x;
   }, [api]);
   useEffect(() => {
      if (on.games) void readRecords();
   }, [on.games, readRecords]);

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

   /** The same race on the phone only: nothing is asked of the server, nothing is kept. */
   const practise = (g: GameId) => {
      if (busy) return;
      setHow(null);
      setTried(null);
      setNote(null);
      openRace(g, rm);
      setView({ v: 'practice', start: practiceStart(g, Math.floor(Math.random() * 2147483646)) });
   };

   const startRace = async () => {
      if (busy) return;
      setTried(null);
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
      // read again now that this race is in it: only these wins can say that it brought a cup
      setWinsNow(null);
      void readRecords().then((x) => {
         if (!x) return;
         const n = x[start.game]?.wins ?? 0;
         preload([cupUrl(cupOf(n))]);
         setWinsNow({ play: start.playId, n });
      });
      setView({ v: 'game', start, finals: r.rivals, fin: { place: r.place, pay: r.pay, dailyFull: r.dailyFull } });
      await new Promise((res) => setTimeout(res, rm ? 1600 : Math.max(FINAL_EASE_MS + 250, 2200)));
      setToSpend(r.balance);
      setPlaysLeft(r.playsLeft);
      tone(r.place <= 1 && r.score > 0 ? 'win' : r.score > 0 ? 'grab' : 'low');
      setView({ v: 'result', r, play: start.playId });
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
      const missing = entry != null ? entry - toSpend : shortBy;
      const best = records?.[sel]?.best ?? bests[sel] ?? 0;
      // (not said before it is known: a null from the board means she has no result yet)
      const neverRaced = records ? !records[sel] : bests[sel] === null;
      const cost = games && !dailyFull ? costLine(t, games.pay, games.entry, 'page') : null;
      body = (
         // data-going: Play was tapped and game_start is on its way (the picked stall gets ready, the others step back)
         <div className="ph t-fiesta fi" data-going={busy ? '' : undefined}>
            <Scene>
               <Say a={t('fiSay')} b={t('fiSub')} />
               <Basket pts={toSpend} t={t} lang={pdlLang(lang)} onSpend={setToSpend} />
               <Felt className="hip" name="hop-1.webp" />
            </Scene>
            <div className="body">
               {/* (none left: the card below says it, once) */}
               {playsLeft != null && !(noPlays && rushOn) ? (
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
               ) : cost && !noPlays ? (
                  <p className="line sm" data-paytable="">
                     {cost}
                  </p>
               ) : null}
               {/* out of plays / short of Pandesal: said first, above the stalls */}
               {canPlay ? null : noPlays ? (
                  // out of plays: say so plainly, never send them to the bakery (a quiet link only)
                  <div className="outcard" data-out="">
                     <Felt name="hop-1.webp" />
                     {rushOn ? (
                        <h2 className="h1">{t('outFree')}</h2>
                     ) : (
                        <>
                           <h2 className="h1">{perDay > 1 ? t('outH', { n: perDay }) : t('outH1')}</h2>
                           <p className="line">{t('outL')}</p>
                        </>
                     )}
                     <FreeGames rush={rushOn} t={t} lang={lang} />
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
                     {rushOn && missing != null && missing > 0 ? (
                        <h2 className="h1" data-need="">
                           {t('shortMore', { n: missing })}
                        </h2>
                     ) : (
                        <>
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
                        </>
                     )}
                     <FreeGames rush={rushOn} t={t} lang={lang} />
                     {on.hub ? (
                        // where she spins and feeds
                        <Link className="lnk" to={WAIT_HUB_PATH} data-act="earn">
                           {ht(pdlLang(lang), 'title')}
                        </Link>
                     ) : (
                        <button type="button" className="lnk" data-act="bakery" onClick={() => navigate(BAKERY_PATH)}>
                           {t('outVisit')}
                        </button>
                     )}
                  </div>
               )}
               {rushOn && canPlay ? <RushTile t={rushT(lang)} /> : null}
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
                              void api.gameBoard(g).then((b) => {
                                 if (b?.playsLeft != null) setPlaysLeft(b.playsLeft);
                                 if (b) setBests((old) => ({ ...old, [g]: b.best }));
                              });
                           }}
                        >
                           {g !== 'bangka' ? <StallPic g={g} on={sel === g && !rm} /> : null}
                           {records ? <StallCup wins={records[g]?.wins ?? 0} t={t} /> : null}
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
               {canPlay ? (
                  <p className="line about" data-about={sel}>
                     <span>{t(COACH[sel])}</span>
                     {best > 0 ? (
                        <span data-best={best}>
                           {t('yourBest')}: {best} {unitOf(t, sel, best)}
                        </span>
                     ) : null}
                  </p>
               ) : null}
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
                     </div>
                     <div className="quiets">
                        <button type="button" className="quiet" data-act="howto" onClick={() => setHow({ g: sel, start: false })}>
                           {t('howH')}
                        </button>
                        {neverRaced ? (
                           <button type="button" className="quiet" data-act="tryfirst" disabled={busy} onClick={() => practise(sel)}>
                              {t('tryFirst')}
                           </button>
                        ) : null}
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
      const wins = winsNow?.play === view.play ? winsNow.n : null;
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
               {wins != null ? <CupRow g={view.r.game} wins={wins} won={cupEarned(wins, view.r.place === 0 && view.r.score > 0)} t={t} /> : null}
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
            {on.hub ? (
               <Link className="home" to={WAIT_HUB_PATH} data-act="home">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                     <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {ht(pdlLang(lang), 'title')}
               </Link>
            ) : null}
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
         {view.v === 'practice' ? (
            <GameLayer
               key={view.start.playId}
               start={view.start}
               t={t}
               rm={rm}
               onDone={(o) => {
                  setTried({ g: view.start.game, score: o.score });
                  setView({ v: 'fiesta' });
               }}
               onHiddenTooLong={() => setView({ v: 'fiesta' })}
               onLeave={() => setView({ v: 'fiesta' })}
            />
         ) : null}
         {tried && view.v === 'fiesta' ? (
            <TriedSheet tried={tried} t={t} busy={busy} entry={games?.dailyFull ? undefined : games?.entry} onClose={() => setTried(null)} onStart={() => void startRace()} onTry={() => practise(tried.g)} />
         ) : null}
         {how ? (
            <HowSheet
               how={how}
               t={t}
               rm={rm}
               busy={busy}
               cost={!games ? null : games.dailyFull ? t('dailyFull') : costLine(t, games.pay, games.entry, 'card')}
               onTry={() => practise(how.g)}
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
