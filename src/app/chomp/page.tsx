import {
   type ComponentType,
   type ReactNode,
   type PointerEvent as ReactPointerEvent,
   useCallback,
   useEffect,
   useRef,
   useState
} from 'react';

import { Video } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';

import { BackLink } from '@/app/chomp/BackLink';
import { heroAt, overAt, snackIcon } from '@/app/chomp/cardArt';
import { housePixels } from '@/app/chomp/guardArt';
import { HouseScene, MooGuard } from '@/app/chomp/HouseScene';
import { createLagoon, type Fx, type Glide, glideAt, type Lagoon, type LagoonView } from '@/app/chomp/lagoon';
import { Shore } from '@/app/chomp/Shore';
import { PixelActor } from '@/games/pixel/PixelActor';
import { useLocalization } from '@/i18n';
import { clarityEvent } from '@/lib/analytics/clarity';
import {
   type ChompPandesal,
   claimLevelReward,
   fetchGameLuck,
   type GameLuck,
   type LevelReward,
   luckyTryLine,
   PROOF_GAP_MS,
   startChompSession
} from '@/lib/chompRewards';
import { keepaliveRpc, onPageLeft, readyKeepalive } from '@/lib/keepaliveRpc';
import { loadWithRetry } from '@/lib/lazyPage';
import { completeChompQuest, freeAfterQuest, type PaceCompleteResult, paceCopy } from '@/lib/pace';
import {
   aimAt,
   applySnack,
   callStatus,
   chomp,
   type ChompState,
   COLS,
   type Dir,
   type Food,
   FOOD_LIST,
   FOODS,
   guidedWave,
   guideStep,
   guideSwim,
   guideWeed,
   lessonFor,
   moveHippo,
   newWave,
   nextLevel,
   ROWS,
   sharkStepMs,
   SHOP,
   spinWheel,
   stepSharks,
   stepToward,
   WHEEL,
   WHEEL_TOTAL,
   wheelDueAfter
} from '@/lib/sharkChomp';
import { earnGameSpin, GAME_SPIN_TEXT } from '@/lib/spinWheel';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { PaceResultCard } from '@/views/pace/PaceCards';
import { useRewardsArePandesal } from '@/views/pandesal/entry';
import { Hand } from '@/views/tansan/Hand';
import { tansanLangOf, tansanT, tansanText } from '@/views/tansan/strings';

// moodeng.app/chomp — Shark Chomp, a little game for while they wait for their call. Public (the
// 30 / 15-minute reminders open it from Messenger, often signed out). Optional query:
//   ?at=ISO     the call's start → its day + time, a countdown + Join in the last hour, and a
//               "Join or keep playing" popup at start time (callStatus in sharkChomp.ts)
//   ?join=URL   the call's Zoom link for that Join button (only zoom.us links are used)
//
// The rules are tile-based (src/lib/sharkChomp.ts); everything on screen glides between tiles, so
// Moodeng and the sharks move smoothly instead of jumping. Built for phones: full screen, no scrolling
// or zooming while playing. Touch (2026-11-28, was a joystick + CHOMP button): put a finger on the
// lagoon and move it around, she swims after it; a quick tap chomps toward where you tapped.
// Desktop: arrows / WASD + space, or the same with the mouse.

// Everything on this page is drawn by code: the lagoon (lagoon.ts), what lies round it (Shore.tsx), the cards
// (cardArt.ts), Moodeng's House (HouseScene.tsx). These older pictures are only asked for where a browser cannot draw
// (no canvas), so nothing of them is downloaded ahead.
const SPRITES = {
   pandesal: '/chomp/food-pandesal.webp',
   mango: '/chomp/food-mango.webp',
   halohalo: '/chomp/food-halohalo.webp',
   turon: '/chomp/food-turon.webp',
   guardWave: '/chomp/guard-wave.webp',
   guardThumbs: '/chomp/guard-thumbs.webp',
   room: '/chomp/room.webp'
};
const BEST_KEY = 'md_chomp_best';
// One tile of swimming. Held input repeats on exactly this beat, so a held direction is one continuous glide.
const MOVE_MS = 165;
// A finger that moves this far (px), or stays down this long (ms), is steering, not tapping.
const DRAG_PX = 12;
const HOLD_MS = 220;

const readBest = (): number => {
   try {
      return Number(window.localStorage.getItem(BEST_KEY) ?? 0) || 0;
   } catch {
      return 0;
   }
};
const saveBest = (n: number) => {
   try {
      window.localStorage.setItem(BEST_KEY, String(n));
   } catch {
      /* private mode: the best score just isn't kept */
   }
};

// The guide of the first run has been seen (or level 1 was cleared without it): never again on this phone.
const TAUGHT_KEY = 'md_chomp_taught';
const isTaught = (): boolean => {
   try {
      return window.localStorage.getItem(TAUGHT_KEY) === '1';
   } catch {
      return true;
   }
};
const markTaught = () => {
   try {
      window.localStorage.setItem(TAUGHT_KEY, '1');
   } catch {
      /* private mode */
   }
};
/** "Now bite the sharks" stays this long after they have started. */
const SHARKS_LINE_MS = 4000;
type Guide = { swum: number; bit: boolean; heldMs: number; last: number; step: 1 | 2 | 3; since: number };

// The short link's code (moodeng.app/game/CODE, George 2026-11-28: "the link is super long"): the call's start
// time in seconds, base 36 (videoCall.ts buildWaitGameUrl). Anything else → no call.
export const callAtFromCode = (code: string | undefined): string | null => {
   if (!code || !/^[0-9a-z]{5,8}$/i.test(code)) return null;
   const seconds = parseInt(code, 36);
   const at = new Date(seconds * 1000);
   return Number.isFinite(seconds) && at.getUTCFullYear() >= 2026 && at.getUTCFullYear() < 2100 ? at.toISOString() : null;
};

const safeJoinUrl = (raw: string | null): string | null => {
   if (!raw) return null;
   try {
      const u = new URL(raw);
      return u.protocol === 'https:' && (u.hostname === 'zoom.us' || u.hostname.endsWith('.zoom.us')) ? u.toString() : null;
   } catch {
      return null;
   }
};

const buzz = (ms: number) => {
   try {
      navigator.vibrate?.(ms);
   } catch {
      /* no haptics */
   }
};

// intro = the one-tap Play card; playing; house = Moodeng's House between levels (lesson, shop, wheel); over.
type Phase = 'intro' | 'playing' | 'house' | 'over';

const FOOD_FX: Record<Food, string> = {
   pandesal: 'Pandesal! Faster 💨',
   mango: 'Mango! Longer bite',
   halohalo: 'Halo-halo! Shield ✨',
   turon: 'Turon! +1 ❤️'
};
const FAST_MOVE_MS = 105;

// Draw Moo-Guard and the snacks while the start card is up, so the house opens without a hitch.
const usePreload = () => {
   useEffect(() => {
      const t = window.setTimeout(() => {
         housePixels();
         FOOD_LIST.forEach(snackIcon);
      }, 900);
      return () => window.clearTimeout(t);
   }, []);
};

/** A snack as it looks in the lagoon. */
const snackPic = (f: Food) => {
   const src = snackIcon(f);
   return src ? { src, style: { imageRendering: 'pixelated' as const } } : { src: SPRITES[f] };
};

const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const NO_PARAMS = new URLSearchParams();

/** embedded: inside the "Play while you wait" window (WaitGameHost). It fills its box, and the address belongs to the page
 *  behind it, so no call bar and no quest are read from it. Same game, same rewards from the server. */
export default function SharkChompPage({ embedded = false }: { embedded?: boolean }) {
   const [pageParams] = useSearchParams();
   const params = embedded ? NO_PARAMS : pageParams;
   const { code } = useParams();
   const callAt = embedded ? null : (params.get('at') ?? callAtFromCode(code));
   // ?quest=1: opened from the "Do one thing, earn a higher limit" card (spec 6f). Clearing level 3 in a
   // checked session completes the quest on the server (pace_complete_chomp) and shows the result card.
   const questMode = params.get('quest') === '1';
   const { locale } = useLocalization();
   const t = tansanT(tansanLangOf(locale));
   const questLanguage = locale === 'fil' ? 'fil' : 'en';
   const [questResult, setQuestResult] = useState<PaceCompleteResult | null>(null);
   const [questFree, setQuestFree] = useState<number | null>(null);
   // Settled = the server gave a final answer (done, or this quest is not open). A "not proven" (signed out,
   // the session failed) leaves it open, so the next level cleared in this run tries again.
   const questSettled = useRef(false);
   // The short link has no Zoom link in it: signed in, their own call's Join link is read from their account
   // (signed out, the call screen points them to the Zoom link in Messenger).
   const [ownJoin, setOwnJoin] = useState<string | null>(null);
   const joinUrl = safeJoinUrl(params.get('join')) ?? ownJoin;
   useEffect(() => {
      if (params.get('join') || !callAt || !isSupabaseBrowserConfigured()) return;
      let gone = false;
      void (async () => {
         const client = getSupabaseBrowserClient();
         const uid = (await client.auth.getSession()).data.session?.user.id;
         if (!uid) return;
         const { data } = await client.from('users').select('video_call_join_url').eq('id', uid).maybeSingle();
         const url = safeJoinUrl((data as { video_call_join_url?: string | null } | null)?.video_call_join_url ?? null);
         if (!gone && url) setOwnJoin(url);
      })();
      return () => {
         gone = true;
      };
   }, [params, callAt]);

   const canvasRef = useRef<HTMLCanvasElement | null>(null);
   const boardRef = useRef<HTMLDivElement | null>(null);
   const stateRef = useRef<ChompState>(newWave(1, Math.random));
   usePreload();
   const lagoon = useRef<Lagoon | null>(null);
   const lagoonView = useRef<LagoonView | null>(null);

   const lastSharkStep = useRef(0);
   const hippoGlide = useRef<Glide>({ from: { x: 1, y: 1 }, to: { x: 1, y: 1 }, start: 0, dur: MOVE_MS });
   const sharkGlides = useRef(new Map<number, Glide>());
   const faceLeft = useRef(false);
   const lungeAt = useRef(0);
   const fx = useRef<Fx[]>([]);
   const heldDir = useRef<Dir | null>(null);
   const nextMoveAt = useRef(0);
   // The finger on the lagoon: where it went down, and the spot (in tiles) it's on now.
   const finger = useRef<{ id: number; x: number; y: number; at: number; steering: boolean; target: { x: number; y: number } } | null>(
      null
   );

   const [phase, setPhase] = useState<Phase>('intro');
   const [powers, setPowers] = useState({ fast: 0, shield: 0 });
   const [coins, setCoins] = useState(0);
   // Moodeng's House: power-ups bought (or won) for the next level, and the wheel.
   const [pending, setPending] = useState<Food[]>([]);
   const [wheel, setWheel] = useState<{ due: boolean; spun: number | null; angle: number }>({ due: false, spun: null, angle: 0 });
   // Real rewards for the level just cleared (Pandesal point, the day's lucky try), shown in the house.
   const [levelReward, setLevelReward] = useState<LevelReward | null>(null);
   // The luck meter (public.my_game_luck): a level 1-3 and their own two inputs. Never a percentage.
   const [gameLuck, setGameLuck] = useState<GameLuck | null>(null);
   useEffect(() => {
      void fetchGameLuck().then(setGameLuck);
   }, []);
   // This run's proof-of-play session (chomp_start), as a promise so a quick first level still waits for it.
   // A new run (Play / Play again) starts a new one. Resolves to null when signed out or it failed: points only.
   const runSession = useRef<Promise<string | null> | null>(null);
   // When the server may take this run's next level (it wants a little time between the start and a level, and between two).
   const nextClaimAt = useRef(0);
   // How this run goes, for the one report at its end (chomp_run_end). `open`: it has begun and has not ended.
   const run = useRef({ id: null as string | null, open: false, at: 0, bitten: 0, lost: 0, guided: false });
   const tellEnd = useRef((_how: 'over' | 'left') => {});
   tellEnd.current = (how) => {
      const r = run.current;
      if (!r.open) return;
      if (how === 'over') r.open = false;
      const p = {
         end_how: how,
         end_wave: stateRef.current.wave,
         end_seconds: Math.round((Date.now() - r.at) / 1000),
         sharks_bitten: r.bitten,
         hearts_lost: r.lost,
         guided: r.guided
      };
      const mine = runSession.current;
      const send = (session: string | null) => void (session && keepaliveRpc('chomp_run_end', { p_session: session, p }));
      // known already: at once, the page may be gone in a moment
      if (r.id) send(r.id);
      else void mine?.then(send);
   };
   useEffect(() => {
      readyKeepalive();
      const stop = onPageLeft(() => tellEnd.current('left'));
      return () => stop(true);
   }, []);
   // The first run on this phone: what has been done so far, and which line is shown (0 = the usual one).
   const guide = useRef<Guide | null>(null);
   const guideHand = useRef<HTMLSpanElement | null>(null);
   const [guideLine, setGuideLine] = useState<0 | 1 | 2 | 3>(0);
   // "How to play", fetched when it is opened (never the page loader: that one may reload the page, and this can be a window over an upload).
   const [howSheet, setHowSheet] = useState<ComponentType<{ t: typeof t; rm: boolean; onClose: () => void }> | null>(null);
   const HowSheet = howSheet;
   const openHow = () =>
      void loadWithRetry(() => import('@/app/chomp/ChompHow')).then(
         (m) => setHowSheet(() => m.default),
         () => {}
      );
   const [hud, setHud] = useState({ score: 0, hearts: 3, wave: 1, reach: 2 });
   const [best, setBest] = useState(0);
   const [now, setNow] = useState(() => Date.now());
   const [tile, setTile] = useState(30);
   const [callDismissed, setCallDismissed] = useState(false);
   const [hidden, setHidden] = useState(false);

   // Local dev only: lets the screenshot script jump to a state (never in a production build).
   useEffect(() => {
      if (import.meta.env.DEV) (window as unknown as { __chomp?: unknown }).__chomp = { stateRef };
   }, []);

   const call = callStatus(callAt, now);
   const callLabel = call.label;
   // Join only makes sense close to the call, not a day ahead.
   const joinNow = call.kind === 'soon' || call.kind === 'now' ? joinUrl : null;
   // At start time: a popup to join, or keep playing (then the bar keeps the Join button).
   const showCallScreen = call.kind === 'now' && !callDismissed;
   const active = phase === 'playing' && !showCallScreen && !hidden;

   useEffect(() => {
      setBest(readBest());
      const t = window.setInterval(() => setNow(Date.now()), 15_000);
      const onVis = () => setHidden(document.hidden);
      document.addEventListener('visibilitychange', onVis);
      return () => {
         window.clearInterval(t);
         document.removeEventListener('visibilitychange', onVis);
      };
   }, []);

   // The page is a full-screen game: no scrolling, rubber-banding or pull-to-refresh behind it.
   useEffect(() => {
      const html = document.documentElement;
      const prev = { overflow: html.style.overflow, overscroll: html.style.overscrollBehavior, bodyOverflow: document.body.style.overflow };
      html.style.overflow = 'hidden';
      html.style.overscrollBehavior = 'none';
      document.body.style.overflow = 'hidden';
      return () => {
         html.style.overflow = prev.overflow;
         html.style.overscrollBehavior = prev.overscroll;
         document.body.style.overflow = prev.bodyOverflow;
      };
   }, []);

   // The lagoon takes whatever room is left between the bars and the controls.
   useEffect(() => {
      const el = boardRef.current;
      if (!el) return;
      const fit = () => setTile(Math.max(16, Math.floor(Math.min(el.clientWidth / COLS, el.clientHeight / ROWS))));
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      return () => ro.disconnect();
   }, []);

   const sync = useCallback(() => {
      const s = stateRef.current;
      setHud({ score: s.score, hearts: s.hearts, wave: s.wave, reach: s.reach });
      setPowers({ fast: s.fastUntil, shield: s.shieldUntil });
      setCoins(s.coins);
      if (s.over) {
         tellEnd.current('over');
         guide.current = null;
         setGuideLine(0);
         setPhase('over');
         heldDir.current = null;
         if (s.score > readBest()) {
            saveBest(s.score);
            setBest(s.score);
         }
         clarityEvent('chomp_game_over');
      }
   }, []);

   // New board (start or next wave): everyone appears where they are, no glide in from elsewhere.
   const snapAll = useCallback((s: ChompState, at: number) => {
      hippoGlide.current = { from: s.hippo, to: s.hippo, start: at, dur: MOVE_MS };
      sharkGlides.current = new Map(s.sharks.map((k) => [k.id, { from: { x: k.x, y: k.y }, to: { x: k.x, y: k.y }, start: at, dur: 1 }]));
      faceLeft.current = false;
   }, []);

   // Everything that follows a change of state, wherever it came from (a swim, a chomp, the sharks):
   // snack pop-ups, the hit ring, poofs for eaten sharks, and the lesson card when a level is cleared.
   const afterUpdate = useCallback(
      (before: ChompState, next: ChompState, at: number) => {
         if (next === before) return;
         stateRef.current = next;
         const where = next.hippo;
         if (next.hearts < before.hearts) {
            run.current.lost += before.hearts - next.hearts;
            fx.current.push({ kind: 'hit', at: next.hippo, start: at });
            buzz(70);
         }
         // Which snack did she just eat? (Compare what each one changes.)
         const ate: Food | null =
            next.fastUntil > before.fastUntil
               ? 'pandesal'
               : next.shieldUntil > before.shieldUntil
                 ? 'halohalo'
                 : next.reach > before.reach
                   ? 'mango'
                   : next.hearts > before.hearts
                     ? 'turon'
                     : null;
         if (ate) {
            fx.current.push({ kind: 'pickup', at: where, start: at, text: FOOD_FX[ate] });
            buzz(12);
         }
         const left = new Set(next.sharks.map((k) => k.id));
         for (const k of before.sharks) {
            if (left.has(k.id)) continue;
            run.current.bitten++;
            const g = sharkGlides.current.get(k.id);
            fx.current.push({ kind: 'poof', at: g ? glideAt(g, at) : k, start: at, text: '+100', flip: g ? g.to.x > g.from.x : false });
         }
         if (!before.portal && next.portal) {
            clarityEvent('chomp_wave_cleared');
            if (before.wave === 1) markTaught();
            fx.current.push({ kind: 'pickup', at: next.portal, start: at, text: 'Door open! 🚪' });
            buzz(40);
         }
         if (!before.inHouse && next.inHouse) {
            heldDir.current = null;
            finger.current = null;
            setLevelReward(null);
            const level = before.wave;
            void (runSession.current ?? Promise.resolve(null))
               .then(async (session) => {
                  // A quick level: the server would not count it yet. The house is shown meanwhile; only the answer comes a moment later.
                  const early = session ? nextClaimAt.current - Date.now() : 0;
                  if (early > 0) await new Promise((go) => window.setTimeout(go, early));
                  const r = await claimLevelReward(level, session);
                  nextClaimAt.current = Date.now() + PROOF_GAP_MS;
                  return { r, session };
               })
               .then(({ r, session }) => {
                  setLevelReward(r);
                  if (r?.lucky) {
                     clarityEvent(r.lucky.won ? 'chomp_lucky_win' : 'chomp_lucky_try');
                     void fetchGameLuck().then(setGameLuck);
                  }
                  // The quest: only after chomp_level_reward has saved this level on the session (it is what
                  // pace_complete_chomp checks), so never in parallel with it.
                  if (questMode && level >= 3 && !questSettled.current) {
                     const done: Promise<PaceCompleteResult> = session
                        ? completeChompQuest(session)
                        : Promise.resolve({ ok: false, reason: 'not_proven' });
                     void done.then(async (result) => {
                        if (result.ok || (result.reason !== 'not_proven' && result.reason !== 'error')) questSettled.current = true;
                        setQuestFree(result.ok && result.earned > 0 ? await freeAfterQuest(result) : null);
                        setQuestResult(result);
                        clarityEvent(result.ok ? 'chomp_pace_quest_done' : 'chomp_pace_quest_not_done');
                     });
                  }
               });
            window.setTimeout(() => {
               setWheel({ due: wheelDueAfter(stateRef.current.wave), spun: null, angle: 0 });
               setPending([]);
               setPhase('house');
            }, 350);
         }
         sync();
      },
      [sync, questMode]
   );

   const applyMove = useCallback(
      (dir: Dir, at: number) => {
         const before = stateRef.current;
         const next = moveHippo(before, dir, at);
         if (dir === 'left') faceLeft.current = true;
         if (dir === 'right') faceLeft.current = false;
         if (next.wave === before.wave && (next.hippo.x !== before.hippo.x || next.hippo.y !== before.hippo.y)) {
            hippoGlide.current = {
               from: glideAt(hippoGlide.current, at),
               to: next.hippo,
               start: at,
               dur: at < before.fastUntil ? FAST_MOVE_MS : MOVE_MS
            };
            if (guide.current) guide.current.swum++;
         }
         afterUpdate(before, next, at);
      },
      [afterUpdate]
   );

   const bite = useCallback(() => {
      if (!active) return;
      const at = Date.now();
      const before = stateRef.current;
      const next = chomp(before, at, Math.random);
      if (next === before) return;
      if (guide.current) guide.current.bit = true;
      lungeAt.current = at;
      const cleared = false;
      // The dash: a quick glide to where the bite landed.
      if (!cleared && (next.hippo.x !== before.hippo.x || next.hippo.y !== before.hippo.y)) {
         const tilesGone = Math.abs(next.hippo.x - before.hippo.x) + Math.abs(next.hippo.y - before.hippo.y);
         hippoGlide.current = { from: glideAt(hippoGlide.current, at), to: next.hippo, start: at, dur: 70 * tilesGone };
         nextMoveAt.current = at + 70 * tilesGone;
      }
      buzz(18);
      const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[before.facing];
      // The nom where she lands after the dash (or just in front of her if a rock stopped her).
      const dashed = !cleared && (next.hippo.x !== before.hippo.x || next.hippo.y !== before.hippo.y);
      const ahead = dashed
         ? { x: next.hippo.x + d[0] * 0.35, y: next.hippo.y + d[1] * 0.35 }
         : { x: before.hippo.x + d[0] * 0.6, y: before.hippo.y + d[1] * 0.6 };
      fx.current.push({ kind: 'chomp', at: ahead, start: at });
      afterUpdate(before, next, at);
   }, [active, afterUpdate]);

   const start = () => {
      const at = Date.now();
      const guided = !isTaught();
      stateRef.current = guided ? guidedWave(Math.random) : newWave(1, Math.random);
      guide.current = guided ? { swum: 0, bit: false, heldMs: 0, last: at, step: 1, since: at } : null;
      setGuideLine(guided ? 1 : 0);
      const mine = { id: null as string | null, open: true, at, bitten: 0, lost: 0, guided };
      run.current = mine;
      runSession.current = startChompSession().then((id) => {
         // the server's own clock started before this answer, so counting from here is always late enough
         nextClaimAt.current = Date.now() + PROOF_GAP_MS;
         mine.id = id;
         return id;
      });
      snapAll(stateRef.current, at);
      fx.current = [];
      lastSharkStep.current = at + 900; // a breath before the sharks start swimming
      setPhase('playing');
      sync();
      clarityEvent('chomp_game_start');
   };

   // Out of Moodeng's House into the next level (with what they bought/won).
   const beginLevel = () => {
      const at = Date.now();
      if (stateRef.current.inHouse) {
         let next = nextLevel(stateRef.current, Math.random);
         for (const f of pending) next = applySnack(next, f, at + 700);
         stateRef.current = next;
         setPending([]);
         sync();
      }
      snapAll(stateRef.current, at);
      lastSharkStep.current = at + 700; // a breath before the sharks start swimming
      setPhase('playing');
   };

   // ── drawing ───────────────────────────────────────────────────────────────────────────────────
   const draw = useCallback(
      (at: number) => {
         const c = canvasRef.current;
         const ctx = c?.getContext('2d');
         if (!c || !ctx) return;
         const s = stateRef.current;
         const t = tile;
         const W = COLS * t;
         const H = ROWS * t;
         const dpr = Math.min(3, window.devicePixelRatio || 1);
         if (c.width !== Math.round(W * dpr)) {
            c.width = Math.round(W * dpr);
            c.height = Math.round(H * dpr);
            c.style.width = `${W}px`;
            c.style.height = `${H}px`;
         }
         ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
         // The picture itself is in lagoon.ts: hand it the state of this moment.
         if (!lagoon.current) lagoon.current = createLagoon();
         const pressing = Boolean(heldDir.current && active);
         if (!lagoonView.current) {
            lagoonView.current = {
               s,
               at,
               hippo: hippoGlide.current,
               sharks: sharkGlides.current,
               faceLeft: faceLeft.current,
               pressing,
               lungeAt: lungeAt.current,
               fx: fx.current,
               rm: calmMotion()
            };
         }
         const v = lagoonView.current;
         v.s = s;
         v.at = at;
         v.hippo = hippoGlide.current;
         v.sharks = sharkGlides.current;
         v.faceLeft = faceLeft.current;
         v.pressing = pressing;
         v.lungeAt = lungeAt.current;
         v.fx = fx.current;
         lagoon.current.draw(ctx, W, H, v);
      },
      [tile, active]
   );

   // The first run: the sharks wait while the finger shows the two moves, one after the other.
   const guideTick = useCallback(
      (at: number) => {
         const g = guide.current;
         if (!g) return;
         g.heldMs += Math.min(250, Math.max(0, at - g.last));
         g.last = at;
         const step = g.step === 3 ? 3 : guideStep(g);
         if (step !== g.step) {
            g.step = step;
            g.since = at;
            setGuideLine(step);
         }
         // the sharks' first stroke comes one whole beat after they are let go
         if (step < 3 || g.since === at) lastSharkStep.current = at;
         const el = guideHand.current;
         if (step === 3) {
            if (el) el.style.opacity = '0';
            if (at - g.since < SHARKS_LINE_MS) return;
            guide.current = null;
            markTaught();
            setGuideLine(0);
            return;
         }
         if (!el) return;
         const s = stateRef.current;
         const calm = calmMotion();
         const u = ((at - g.since) % (step === 1 ? 1700 : 900)) / (step === 1 ? 1700 : 900);
         const spot = step === 1 ? guideSwim(s) : (guideWeed(s) ?? s.hippo);
         // it slides from her to the open water, or taps the seaweed; her own finger on the glass is not covered by it
         const k = step === 1 ? (calm ? 1 : Math.min(1, Math.max(0, (u - 0.15) / 0.55))) : 1;
         const e = k * k * (3 - 2 * k);
         const x = step === 1 ? s.hippo.x + (spot.x - s.hippo.x) * e : spot.x;
         const y = step === 1 ? s.hippo.y + (spot.y - s.hippo.y) * e : spot.y;
         const down = calm || (step === 1 ? u > 0.1 && u < 0.78 : u < 0.28);
         el.style.transform = `translate(${((x + 0.5) * tile - 18).toFixed(1)}px,${((y + 0.55) * tile - 6 + (down ? 0 : -8)).toFixed(1)}px) scale(${down ? 0.92 : 1})`;
         el.style.opacity = finger.current ? '0' : calm || step === 2 ? '1' : Math.min(1, u / 0.1, (1 - u) / 0.14).toFixed(2);
      },
      [tile]
   );

   // ── the loop: held movement on a steady beat, sharks on their clock, a redraw every frame ──────
   useEffect(() => {
      let raf = 0;
      const loop = () => {
         const at = Date.now();
         if (active) {
            guideTick(at);
            // A finger held still is steering too (press and hold on a spot = swim there).
            const f = finger.current;
            if (f && !f.steering && at - f.at >= HOLD_MS) f.steering = true;
            const dir = f?.steering ? stepToward(stateRef.current, f.target) : heldDir.current;
            if (dir && at >= nextMoveAt.current) {
               applyMove(dir, at);
               nextMoveAt.current = at + (at < stateRef.current.fastUntil ? FAST_MOVE_MS : MOVE_MS);
            }
            const s = stateRef.current;
            const stepMs = sharkStepMs(s.wave);
            if (at - lastSharkStep.current >= stepMs) {
               lastSharkStep.current = at;
               const next = stepSharks(s, at, Math.random);
               for (const k of next.sharks) {
                  const old = s.sharks.find((o) => o.id === k.id);
                  const g = sharkGlides.current.get(k.id);
                  const from = g ? glideAt(g, at) : old ? { x: old.x, y: old.y } : { x: k.x, y: k.y };
                  sharkGlides.current.set(k.id, { from, to: { x: k.x, y: k.y }, start: at, dur: stepMs });
               }
               afterUpdate(s, next, at);
            }
         }
         draw(at);
         raf = window.requestAnimationFrame(loop);
      };
      raf = window.requestAnimationFrame(loop);
      return () => window.cancelAnimationFrame(raf);
   }, [active, draw, afterUpdate, applyMove, guideTick]);

   // Keyboard (desktop): hold arrows / WASD to swim, space or enter chomps.
   useEffect(() => {
      const keys: Record<string, Dir> = {
         ArrowUp: 'up',
         ArrowDown: 'down',
         ArrowLeft: 'left',
         ArrowRight: 'right',
         w: 'up',
         s: 'down',
         a: 'left',
         d: 'right'
      };
      const down = (e: KeyboardEvent) => {
         const dir = keys[e.key];
         if (dir) {
            e.preventDefault();
            if (heldDir.current !== dir) {
               heldDir.current = dir;
               nextMoveAt.current = 0;
            }
         } else if ((e.key === ' ' || e.key === 'Enter') && active) {
            // On a button or a link (Join, "Your papers are ready") the key presses that, not a bite.
            if (e.target instanceof Element && e.target.closest('button, a')) return;
            e.preventDefault();
            if (!e.repeat) bite();
         }
      };
      const up = (e: KeyboardEvent) => {
         if (keys[e.key] && heldDir.current === keys[e.key]) heldDir.current = null;
      };
      window.addEventListener('keydown', down);
      window.addEventListener('keyup', up);
      return () => {
         window.removeEventListener('keydown', down);
         window.removeEventListener('keyup', up);
      };
   }, [bite, active]);

   // Touch: the spot under a finger, in tiles (tile centres are whole numbers).
   const spotAt = (clientX: number, clientY: number) => {
      const r = canvasRef.current?.getBoundingClientRect();
      if (!r || !r.width) return null;
      return { x: ((clientX - r.left) / r.width) * COLS - 0.5, y: ((clientY - r.top) / r.height) * ROWS - 0.5 };
   };
   const tapBite = (target: { x: number; y: number } | null) => {
      const dir = target ? aimAt(stateRef.current, target) : null;
      if (dir && stateRef.current.facing !== dir) {
         stateRef.current = { ...stateRef.current, facing: dir };
         if (dir === 'left') faceLeft.current = true;
         if (dir === 'right') faceLeft.current = false;
      }
      bite();
   };
   const fingerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!active || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      // A second finger while one steers: chomp straight away, the way she faces.
      if (finger.current) {
         if (finger.current.id !== e.pointerId) bite();
         return;
      }
      const target = spotAt(e.clientX, e.clientY);
      if (!target) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: Date.now(), steering: false, target };
   };
   const fingerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
      const f = finger.current;
      if (!f || f.id !== e.pointerId) return;
      const target = spotAt(e.clientX, e.clientY);
      if (target) f.target = target;
      if (!f.steering && Math.hypot(e.clientX - f.x, e.clientY - f.y) > DRAG_PX) f.steering = true;
   };
   const fingerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
      const f = finger.current;
      if (!f || f.id !== e.pointerId) return;
      finger.current = null;
      // A quick tap: chomp toward the tapped spot. Lifting after steering just stops her.
      if (!f.steering && e.type === 'pointerup' && active) tapBite(f.target);
   };

   const goldBtn =
      'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#ffb703] text-[18px] font-bold text-[#3b2a00] shadow-[0_6px_16px_rgba(255,183,3,0.4)] active:scale-[0.98]';

   // A card over the lagoon: solid, so its words are calm to read; it grows upward when it needs more room.
   const cardBox =
      'absolute inset-x-0 bottom-0 z-[1] flex min-h-full flex-col items-center justify-center gap-3 rounded-[22px] border-[3px] border-[#7661f9] bg-[#fffaf0] px-4 py-3 [@media(max-height:620px)]:gap-2 text-center shadow-[0_10px_28px_rgba(43,35,64,0.35)]';

   const Frame = embedded ? 'div' : 'main';
   return (
      <Frame
         className={`${embedded ? 'absolute' : 'fixed'} inset-0 flex select-none flex-col bg-[#f8f1ff] text-[#594d65]`}
         style={{
            paddingTop: embedded ? 10 : 'max(10px, env(safe-area-inset-top))',
            paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
            paddingLeft: 'max(12px, env(safe-area-inset-left))',
            paddingRight: 'max(12px, env(safe-area-inset-right))',
            touchAction: 'none',
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none'
         }}
      >
         <div className="mx-auto flex h-full w-full max-w-[480px] flex-col gap-2">
            {callLabel ? (
               <div className="flex shrink-0 items-center justify-between gap-2 rounded-full bg-white px-4 py-2 text-[14px] font-semibold shadow-sm">
                  <span>{callLabel}</span>
                  {joinNow ? (
                     <a className="flex items-center gap-1 text-[#6b55f7]" href={joinNow} rel="noreferrer" target="_blank">
                        <Video aria-hidden="true" className="size-4" /> Join
                     </a>
                  ) : null}
               </div>
            ) : null}

            {/* Between runs the way out stands where her hearts and points are while she plays (the cards say those themselves), so
                nothing moves when a run starts. */}
            {phase !== 'playing' && !embedded ? (
               <div className="-my-[7px] flex h-[45px] shrink-0 items-center">{phase === 'house' ? null : <BackLink t={t} />}</div>
            ) : (
               /* A cream pill (it reaches out past its line, so nothing below it moves). */
               <div className="-mx-2 -my-[5px] flex shrink-0 items-center justify-between rounded-full bg-[#fffaf0] px-3 py-[5px] text-[14px] font-bold shadow-[0_2px_0_rgba(43,35,64,0.18)]">
                  <span className="flex items-center gap-1.5">
                     <span aria-label={`${hud.hearts} hearts`}>{'❤️'.repeat(Math.max(0, hud.hearts))}</span>
                     <img alt="Bite" className="ml-1 h-[18px] w-auto" {...snackPic('mango')} />
                     <span>{hud.reach}</span>
                     {Date.now() < powers.shield ? <img alt="Shield on" className="h-[18px] w-auto" {...snackPic('halohalo')} /> : null}
                     {Date.now() < powers.fast ? <img alt="Fast" className="h-[16px] w-auto" {...snackPic('pandesal')} /> : null}
                  </span>
                  <span>Level {hud.wave}</span>
                  <span className="flex items-center gap-1">
                     🍞 {coins}
                     <span className="font-semibold text-[#7b6b8c]">· {hud.score}</span>
                  </span>
               </div>
            )}

            {/* The whole lagoon area takes the finger (the edges too, so a thumb near the side still steers). The
                lagoon sits at the bottom, in thumb reach. */}
            <div
               className="relative flex min-h-0 flex-1 items-end justify-center"
               onPointerCancel={fingerUp}
               onPointerDown={fingerDown}
               onPointerMove={fingerMove}
               onPointerUp={fingerUp}
               ref={boardRef}
               style={{ touchAction: 'none' }}
            >
               <div className="relative border-[3px] border-transparent">
                  <canvas className="block" ref={canvasRef} />
                  {phase === 'playing' && (guideLine === 1 || guideLine === 2) ? (
                     <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 top-0 block text-[48px] leading-none drop-shadow-[0_2px_2px_rgba(43,35,64,0.4)]"
                        data-guide={guideLine}
                        ref={guideHand}
                        style={{ opacity: 0, transformOrigin: '18px 6px' }}
                     >
                        <Hand />
                     </span>
                  ) : null}

                  {showCallScreen ? (
                     <div className={cardBox}>
                        <span className="text-[22px] font-bold">Your call is starting! 🎥</span>
                        <span className="text-[15px]">Have your ID ready and video on.</span>
                        {joinUrl ? (
                           <a
                              className={goldBtn}
                              href={joinUrl}
                              onClick={() => clarityEvent('chomp_join_call')}
                              rel="noreferrer"
                              target="_blank"
                           >
                              <Video aria-hidden="true" className="size-5" /> Join the call now
                           </a>
                        ) : (
                           <span className="text-[15px] font-semibold">Open the Zoom link we sent you on Messenger.</span>
                        )}
                        <button
                           className="flex min-h-[48px] w-full items-center justify-center rounded-full border-2 border-[#7661f9] bg-white text-[16px] font-bold text-[#6b55f7]"
                           onClick={() => setCallDismissed(true)}
                           type="button"
                        >
                           Keep playing
                        </button>
                     </div>
                  ) : phase === 'intro' ? (
                     // One tap to play (George 2026-11-25: "one click and you can play, not 3 pages").
                     <div className={cardBox}>
                        <PixelActor
                           at={heroAt}
                           className="h-auto w-[300px] max-w-full [@media(max-height:620px)]:w-[180px]"
                           clip="hero"
                           label="Moodeng the hippo chasing off an illegal OLA shark"
                        />
                        <span className="text-[26px] font-bold leading-tight">Chomp the illegal OLA sharks!</span>
                        <span className="text-[15px] leading-snug">
                           Illegal OLAs and 5-6 lenders trap people with huge interest. Help Moodeng chase them away.
                        </span>
                        <button className={goldBtn} data-i18n-skip="" onClick={start} type="button">
                           {t('chompPlay')}
                        </button>
                        <button
                           className="flex min-h-[48px] w-full items-center justify-center rounded-full border-2 border-[#7661f9] bg-white text-[16px] font-bold text-[#4a35c9]"
                           data-act="howto"
                           data-i18n-skip=""
                           onClick={openHow}
                           type="button"
                        >
                           {t('howH')}
                        </button>
                        <span className="text-balance text-[14px] leading-snug text-[#594d65]" data-i18n-skip="">
                           {t('chompUnder')}
                        </span>
                     </div>
                  ) : phase === 'over' ? (
                     <div className={cardBox}>
                        <PixelActor at={overAt} className="h-auto w-[300px] max-w-full [@media(max-height:620px)]:w-[180px]" clip="over" />
                        <span className="text-[26px] font-bold">The sharks got you!</span>
                        <span className="text-[16px]">
                           Level <b>{hud.wave}</b> · 🍞 {coins} · Score {hud.score}
                        </span>
                        {hud.score >= best && hud.score > 0 ? (
                           <span className="text-[15px] font-semibold text-[#2f7a3a]">🎉 New best!</span>
                        ) : null}
                        <span className="text-[14px] text-[#7b6b8c]">
                           In real life, say no to illegal OLAs and 5-6. Moodeng has your back.
                        </span>
                        <button className={goldBtn} onClick={start} type="button">
                           Play again
                        </button>
                     </div>
                  ) : null}
               </div>
            </div>

            <p className="relative shrink-0 pb-1 text-center text-[13px] font-semibold text-[#594d65]">
               {phase === 'playing' && guideLine ? (
                  // It grows upward over the lagoon's edge of rocks when it needs two lines: nothing on the page moves.
                  <span
                     aria-live="polite"
                     className="absolute bottom-0 left-1/2 w-max max-w-full -translate-x-1/2 text-balance rounded-[18px] bg-[#fffaf0] px-4 py-[5px] text-[16px] font-bold leading-tight shadow-[0_2px_0_rgba(43,35,64,0.18)]"
                     data-guideline={guideLine}
                     data-i18n-skip=""
                  >
                     {t(guideLine === 1 ? 'chompSwim' : guideLine === 2 ? 'chompBite' : 'chompSharks')}
                  </span>
               ) : null}
               {phase === 'playing' && !guideLine ? (
                  <span className="rounded-full bg-[#fffaf0] px-3 py-[3px]">Move your finger to swim · tap to chomp</span>
               ) : (
                  '\u00a0'
               )}
            </p>
         </div>

         {/* Sky, sea, beach and grass, behind everything. In the house it already turns to the next level's hour. */}
         <Shore lagoon={canvasRef} resting={phase === 'house' || hidden} tile={tile} wave={phase === 'house' ? hud.wave + 1 : hud.wave} />

         {HowSheet ? <HowSheet onClose={() => setHowSheet(null)} rm={calmMotion()} t={t} /> : null}
         {phase === 'house' ? (
            <HouseRoom
               back={embedded ? null : <BackLink t={t} />}
               callLabel={callLabel}
               coins={coins}
               joinUrl={joinNow}
               onBuy={(f) => {
                  const price = SHOP[f];
                  if (stateRef.current.coins < price) return;
                  stateRef.current = { ...stateRef.current, coins: stateRef.current.coins - price };
                  setPending((p) => [...p, f]);
                  sync();
                  buzz(12);
               }}
               onExit={beginLevel}
               onSpin={() => {
                  const i = spinWheel(Math.random);
                  let before = 0;
                  for (let j = 0; j < i; j++) before += WHEEL[j].weight;
                  const mid = ((before + WHEEL[i].weight * (0.2 + Math.random() * 0.6)) / WHEEL_TOTAL) * 360;
                  setWheel({ due: true, spun: -1, angle: 360 * 6 + (360 - mid) });
                  window.setTimeout(() => {
                     const prize = WHEEL[i];
                     if (prize.coins) stateRef.current = { ...stateRef.current, coins: stateRef.current.coins + prize.coins };
                     if (prize.snack) setPending((p) => [...p, prize.snack as Food]);
                     setWheel((w) => ({ ...w, spun: i }));
                     sync();
                     buzz(30);
                     clarityEvent('chomp_wheel_spin');
                  }, 4200);
               }}
               pending={pending}
               luck={gameLuck}
               reward={levelReward}
               hideLuckyLimit={questMode}
               wave={hud.wave}
               wheel={wheel}
            />
         ) : null}
         {questMode && questResult ? (
            // The quest's result, over the house: one purple button (Request $X), or back to the game.
            <div className="fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
               <div className="flex w-full max-w-[440px] flex-col gap-2">
                  <PaceResultCard result={questResult} language={questLanguage} available={questFree} />
                  <button
                     className="self-center rounded-full bg-white/90 px-4 py-1.5 text-[14px] font-semibold text-[#594d65] shadow-sm"
                     onClick={() => setQuestResult(null)}
                     type="button"
                  >
                     {paceCopy(questLanguage).back}
                  </button>
               </div>
            </div>
         ) : null}
      </Frame>
   );
}

// Moodeng's House, after each level: Moo-Guard (our own chibi robot guardian, Gemini art) walks in
// and explains that level's Moodeng rule in a speech bubble; then a small snack shop, the bonus
// wheel every other level, and one button back out to the next level.
// Shark Chomp → Moo-Spin (RETIRED for borrowers, spec 6s, 2026-11-30: the card is no longer shown; the code stays
// like the vouchers, and the server gives a borrower no spin anyway). Level 3 gives the lucky try instead.
export const SPIN_LEVEL = 3; // (the level the retired Moo-Spin card came at; kept with the card)
const GUARD_FALLBACK = '/hippos/body/hippo-body.webp';
const SPIN_SAVED_KEY = 'md_chomp_spin';
const spinAlreadySaved = () => {
   try {
      return window.localStorage.getItem(SPIN_SAVED_KEY) === 'saved';
   } catch {
      return false;
   }
};

export function MooSpinCard() {
   const [note, setNote] = useState<string | null>(spinAlreadySaved() ? GAME_SPIN_TEXT.had : null);
   // The prize words follow voucher_rewards (signed out, unknown or vouchers mode: "a food voucher", as before).
   const pandesal = useRewardsArePandesal();
   const [busy, setBusy] = useState(false);
   const save = async () => {
      setBusy(true);
      clarityEvent('chomp_spin_save');
      try {
         const session = isSupabaseBrowserConfigured() ? (await getSupabaseBrowserClient().auth.getSession()).data.session : null;
         if (!session) {
            window.location.href = '/spin?game=1';
            return;
         }
         const r = await earnGameSpin();
         setNote(GAME_SPIN_TEXT[r.saved ? 'saved' : r.had ? 'had' : (r.reason ?? 'no_call')]);
         if (r.saved || r.had) {
            try {
               window.localStorage.setItem(SPIN_SAVED_KEY, 'saved');
            } catch {
               /* private mode */
            }
         }
      } catch {
         window.location.href = '/spin?game=1';
      } finally {
         setBusy(false);
      }
   };
   return (
      <div className="flex flex-col items-center gap-2 rounded-[18px] border-2 border-[#ffb703] bg-[#fff8e6] p-4 text-center text-[#594d65] shadow-sm">
         <span className="text-[17px] font-bold">🎟️ You earned a Moo-Spin!</span>
         <span className="text-[14px] leading-snug">
            {pandesal
               ? 'Spin the real Moo-Spin wheel for a chance at Pandesal. One spin per person.'
               : 'Spin the real Moo-Spin wheel for a chance at a food voucher. One spin per person.'}
         </span>
         {note ? (
            <>
               <span className="text-[15px] font-bold text-[#2f7a3a]">{note}</span>
               <a className="text-[14px] font-bold text-[#6b55f7]" href="/spin">
                  Open Moo-Spin ›
               </a>
            </>
         ) : (
            <button
               className="min-h-[46px] w-full rounded-full bg-[#7661f9] text-[16px] font-bold text-white disabled:opacity-60"
               disabled={busy}
               onClick={() => void save()}
               type="button"
            >
               {busy ? 'Saving…' : 'Save my spin'}
            </button>
         )}
      </div>
   );
}

// Shark Chomp as the fifth fiesta game (games switch on): this level's Pandesal "to spend" and what Chomp can still
// pay today. Only when the server sent them (games off: never), so the house reads as before.
function ChompPandesalLines({ earned, leftToday }: ChompPandesal) {
   const lang = tansanLangOf(useLocalization().locale);
   return (
      <>
         {earned > 0 ? (
            <span className="text-[20px] font-extrabold" data-chomp-pandesal="earned">
               {tansanText(lang, 'chompGot', { n: earned })}
            </span>
         ) : null}
         <span className="text-[14px] font-semibold" data-chomp-pandesal="left">
            {leftToday > 0 ? tansanText(lang, 'chompLeft', { n: leftToday }) : tansanText(lang, 'chompLeft0')}
         </span>
      </>
   );
}

// The luck meter for the daily lucky try (spec 6c/6d): three steps and the borrower's own two inputs. No
// percentage is ever shown (the server never sends one). Plain on purpose: a design pass comes later.
function LuckMeter({ luck }: { luck: GameLuck }) {
   return (
      <div className="flex flex-col items-center gap-1 rounded-[18px] bg-white/95 p-3 text-center text-[#594d65] shadow-sm">
         <span className="text-[15px] font-bold">Pay on time, earn Pandesal, get luckier.</span>
         <span aria-label={`Luck ${luck.luck} of 3`} className="text-[22px] leading-none" role="img">
            {[1, 2, 3].map((step) => (
               <span className={step <= luck.luck ? '' : 'opacity-25 grayscale'} key={step}>
                  🍀
               </span>
            ))}
         </span>
         <span className="text-[14px] font-semibold">Play more days, better luck</span>
         <span className="text-[13px]">
            Days you played: {luck.days} · Pandesal: {luck.pandesal}
         </span>
      </div>
   );
}

export function HouseRoom(props: {
   wave: number;
   coins: number;
   pending: Food[];
   wheel: { due: boolean; spun: number | null; angle: number };
   callLabel: string | null;
   joinUrl: string | null;
   onBuy: (f: Food) => void;
   onSpin: () => void;
   onExit: () => void;
   reward?: LevelReward | null;
   luck?: GameLuck | null;
   /** Quest mode: the quest's own card says the limit to use; the lucky try's number is not repeated. */
   hideLuckyLimit?: boolean;
   /** The way out, above everything else in the house. */
   back?: ReactNode;
}) {
   const { wave, coins, pending, wheel, callLabel, joinUrl, onBuy, onSpin, onExit, reward, luck, hideLuckyLimit, back } = props;
   const { locale } = useLocalization();
   const rule = lessonFor(wave);
   const said = `${rule.text}`;
   const [typed, setTyped] = useState(0);
   useEffect(() => {
      setTyped(0);
      const start = window.setTimeout(() => {
         const t = window.setInterval(() => setTyped((n) => (n >= said.length ? (window.clearInterval(t), n) : n + 2)), 22);
      }, 700); // after Moo-Guard has walked in
      return () => window.clearTimeout(start);
   }, [said]);
   const done = typed >= said.length;
   const guardBox = useRef<HTMLDivElement | null>(null);
   const pixels = housePixels();
   return (
      <div
         className="absolute inset-0 z-10 overflow-y-auto bg-[#f3ecff] bg-cover bg-top"
         style={{
            backgroundImage: pixels ? undefined : `url('${SPRITES.room}')`,
            paddingTop: 'max(12px, env(safe-area-inset-top))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
            touchAction: 'pan-y'
         }}
      >
         <style>{`
            @keyframes guardIn { from { transform: translateX(130%) rotate(8deg); } 70% { transform: translateX(-6%) rotate(-3deg); } to { transform: translateX(0) rotate(0); } }
            @keyframes guardBob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
            @keyframes bubbleIn { from { opacity: 0; transform: scale(0.8) translateY(10px); } to { opacity: 1; transform: none; } }
         `}</style>
         {pixels ? <HouseScene guard={guardBox} /> : null}
         <div className="mx-auto flex min-h-full w-full max-w-[440px] flex-col gap-3 px-4">
            {back ? <div className="flex">{back}</div> : null}
            {callLabel ? (
               <div className="flex items-center justify-between gap-2 rounded-full bg-white/95 px-4 py-2 text-[14px] font-semibold text-[#594d65] shadow-sm">
                  <span>{callLabel}</span>
                  {joinUrl ? (
                     <a className="flex items-center gap-1 text-[#6b55f7]" href={joinUrl} rel="noreferrer" target="_blank">
                        <Video aria-hidden="true" className="size-4" /> Join
                     </a>
                  ) : null}
               </div>
            ) : null}

            <span className="mx-auto mt-1 rounded-full bg-[#7661f9] px-3 py-1 text-[13px] font-bold text-white shadow">
               Level {wave} cleared! · Rule #{((wave - 1) % 6) + 1}
            </span>

            {/* Speech bubble */}
            <button
               className="relative mt-2 rounded-[20px] bg-white px-4 py-3 text-left text-[#594d65] shadow-[0_8px_24px_rgba(89,77,101,0.18)]"
               onClick={() => setTyped(said.length)}
               style={{ animation: 'bubbleIn 300ms ease-out 650ms both' }}
               type="button"
            >
               <span className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[#7661f9]">Moo-Guard</span>
               <span className="block text-[19px] font-bold leading-tight">{rule.title}</span>
               <span className="mt-1 block min-h-[60px] text-[15px] leading-snug">
                  {said.slice(0, typed)}
                  {done ? null : <span className="opacity-40">▍</span>}
               </span>
               <span className="absolute -bottom-[10px] right-[38%] size-5 rotate-45 bg-white" />
            </button>

            {/* Moo-Guard walks in, then bobs while talking; thumbs up when done. */}
            <div
               className="flex justify-center"
               ref={guardBox}
               style={{ animation: calmMotion() ? 'none' : 'guardIn 650ms cubic-bezier(0.2, 0.9, 0.3, 1) both' }}
            >
               <MooGuard done={done} plush={{ wave: SPRITES.guardWave, thumbs: SPRITES.guardThumbs, fallback: GUARD_FALLBACK }} />
            </div>

            {done ? (
               <>
                  {reward ? (
                     // Real rewards (chomp_level_reward): these land in their Moodeng account, not just the game.
                     <div className="flex flex-col items-center gap-1 rounded-[18px] border-2 border-[#3fb46a] bg-[#eefbf1] p-3 text-center text-[#2f7a3a] shadow-sm">
                        {reward.lucky ? (
                           <span className="text-[17px] font-bold">{luckyTryLine(reward.lucky, !hideLuckyLimit, locale)}</span>
                        ) : null}
                        {reward.points > 0 ? (
                           <span className="text-[15px] font-semibold">🍞 +{reward.points} Pandesal point in your Moodeng account</span>
                        ) : null}
                        {reward.pandesal ? <ChompPandesalLines {...reward.pandesal} /> : null}
                     </div>
                  ) : null}
                  {luck ? <LuckMeter luck={luck} /> : null}
                  {/* (Level 3's Moo-Spin card is gone: Moo-Spin is retired for borrowers, spec 6s; level 3 gives the lucky try.) */}
                  {wheel.due ? <PrizeWheel angle={wheel.angle} onSpin={onSpin} spun={wheel.spun} /> : null}

                  <div className="rounded-[18px] bg-white/95 p-3 text-[#594d65] shadow-sm">
                     <div className="mb-2 flex items-center justify-between text-[14px] font-bold">
                        <span>Snacks for the next level</span>
                        <span>🍞 {coins}</span>
                     </div>
                     <div className="grid grid-cols-4 gap-2">
                        {FOOD_LIST.map((f) => {
                           const can = coins >= SHOP[f];
                           const have = pending.filter((x) => x === f).length;
                           return (
                              <button
                                 className={`relative flex flex-col items-center gap-0.5 rounded-[14px] border-2 px-1 py-2 text-[12px] font-bold ${can ? 'border-[#ffb703] bg-[#fff8e6]' : 'border-[#eee8f6] bg-[#faf7fd] opacity-60'}`}
                                 disabled={!can}
                                 key={f}
                                 onClick={() => onBuy(f)}
                                 type="button"
                              >
                                 <img alt="" className="h-[32px] w-[40px] object-contain" {...snackPic(f)} />
                                 <span>{FOODS[f].name}</span>
                                 <span className="text-[11px] font-semibold text-[#7b6b8c]">{FOODS[f].power.split(':')[0]}</span>
                                 <span className="text-[#3b2a00]">🍞 {SHOP[f]}</span>
                                 {have ? (
                                    <span className="absolute -right-1 -top-1 rounded-full bg-[#2f9e44] px-1.5 text-[11px] text-white">
                                       ✓{have > 1 ? have : ''}
                                    </span>
                                 ) : null}
                              </button>
                           );
                        })}
                     </div>
                  </div>

                  <button
                     className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#ffb703] text-[18px] font-bold text-[#3b2a00] shadow-[0_6px_16px_rgba(255,183,3,0.4)] active:scale-[0.98] disabled:opacity-60"
                     disabled={wheel.spun === -1}
                     onClick={onExit}
                     type="button"
                  >
                     Got it! Level {wave + 1} ▶
                  </button>
               </>
            ) : (
               <span className="self-center rounded-full bg-[#fffaf0] px-3 py-1 text-center text-[13px] font-semibold text-[#594d65] shadow-sm">
                  Tap the bubble to skip
               </span>
            )}
         </div>
      </div>
   );
}

// The prize wheel: slices are drawn as big as their real odds. spun: null = not yet, -1 = spinning, else the prize.
function PrizeWheel({ angle, spun, onSpin }: { angle: number; spun: number | null; onSpin: () => void }) {
   const R = 110;
   let at = 0;
   const point = (deg: number, r: number) => [R + r * Math.sin((deg * Math.PI) / 180), R - r * Math.cos((deg * Math.PI) / 180)];
   const slices = WHEEL.map((p) => {
      const a0 = at;
      const a1 = at + (p.weight / WHEEL_TOTAL) * 360;
      at = a1;
      const [x0, y0] = point(a0, R);
      const [x1, y1] = point(a1, R);
      const [lx, ly] = point((a0 + a1) / 2, R * 0.64);
      return (
         <g key={p.label}>
            <path
               d={`M${R},${R} L${x0},${y0} A${R},${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1} Z`}
               fill={p.color}
               stroke="#ffffff"
               strokeWidth={2}
            />
            <text
               dominantBaseline="middle"
               fill="#3b2a00"
               fontSize={12}
               fontWeight={800}
               textAnchor="middle"
               transform={`rotate(${(a0 + a1) / 2} ${lx} ${ly})`}
               x={lx}
               y={ly}
            >
               {p.label}
            </text>
         </g>
      );
   });
   const prize = spun !== null && spun >= 0 ? WHEEL[spun] : null;
   return (
      <div className="flex w-full flex-col items-center gap-3 rounded-[18px] bg-white p-4 shadow-sm">
         <span className="font-bold">🎡 Bonus spin!</span>
         <div className="relative">
            <span className="absolute left-1/2 top-[-6px] z-10 -translate-x-1/2 text-[26px] leading-none">▼</span>
            <svg
               className="block"
               height={R * 2}
               style={{
                  transform: `rotate(${angle}deg)`,
                  transition: spun === -1 ? 'transform 4s cubic-bezier(0.12, 0.8, 0.2, 1)' : 'none'
               }}
               viewBox={`0 0 ${R * 2} ${R * 2}`}
               width={R * 2}
            >
               {slices}
               <circle cx={R} cy={R} fill="#7661f9" r={16} />
            </svg>
         </div>
         {prize ? (
            <span className="text-[16px] font-bold text-[#2f7a3a]">
               You won {prize.coins ? `${prize.coins} 🍞 pandesal points` : `a ${prize.label} for the next level`}! 🎉
            </span>
         ) : (
            <button
               className="min-h-[48px] w-full rounded-full bg-[#7661f9] text-[17px] font-bold text-white disabled:opacity-60"
               disabled={spun === -1}
               onClick={onSpin}
               type="button"
            >
               {spun === -1 ? 'Spinning…' : 'Spin the wheel'}
            </button>
         )}
      </div>
   );
}
