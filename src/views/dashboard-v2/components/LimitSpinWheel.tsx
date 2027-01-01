import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { cards2Copy } from '@/components/cards2/copy';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import SpinCard from '@/components/cards2/SpinCard';
import { useFloatingParticles } from '@/components/motion/TapDelight';

import { useLocalization } from '@/i18n';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { afterSpinSave, getSpinResultView, pickLandingSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import { useStill } from '@/views/pandesal/apiContext';
// Pandesal hub hook (spec 6q): a missed spin hands off to "While you wait" when the hub is on.
import { LostSpinHandoff } from '@/views/pandesal/entry';
import { flyRolls } from '@/views/pandesal/moo/fly';
import { landOn, pointerFrames, spinPlan, wheelFrames } from '@/views/pandesal/spinPlan';
import { ht, pdlLang } from '@/views/pandesal/strings';
import { tt } from '@/views/pandesal/todayStrings';
// Tansan hook (spec 6r): "…but you got a cap!" under a spin's result when the server has a cap to peel.
import CapHandoff from '@/views/tansan/CapHandoffLazy';

// Limit Spin wheel (2026-11-27): the server already drew the raise (limit_boost_spins); this only lands on it.
// Mostly +$3, like the odds (+$2 25% · +$3 60% · +$4 10% · +$5 5%).
// 2026-11-28 (George: "hard to see the numbers… not nice… add some try again ones", then game wheels as the
// look): a game-show wheel on a dark stage: turning light rays, a gold rim with chasing bulbs, ten glossy
// rainbow slices with big upright numbers, a still gold hub with Moodeng, and a pointer that ticks. Two
// "Try again" slices: sometimes the first spin lands there and they get one more spin, which then lands on
// their real result (the result never changes).
// The win is an ACHIEVEMENT, not a jackpot (George: "the feeling of victory… not gambling but an
// achievement, maybe even badges", then "too many buttons, too much text"): "Loan paid back!", a big +$3,
// the new limit counting up, one badge (On-time payer, or a limit milestone just reached) with a small bar to
// the next one, ONE button; stars + confetti, the earned slice glowing and a warm chime. No casino cues: no "YOU WON", no raining coins, no tick sounds.
// 2026-11-30 (the borrower's rule since the switch): the slices are the borrower's own list from the server
// plus "Try again" slices, and a spin can really land there (`lost`): "Try again next time", said kindly
// (the bar to a sure +$1 is gone since 2026-12-06); no confetti, no chime, no "+$0", no "spin again" teaser. A raise that waits to be
// claimed (`claimWaits`) never shows "New limit": the claim card that follows has the one button.
// 2026-12-01 (the daily Pandesal loop, spec 6x): `pandesal` mode. The same stage, wheel and landing, but the
// slices and the prize are Pandesal (server-drawn, always a prize) and nothing about the limit is shown: no "$",
// no "New limit", no badge, no bottle cap, no "So close" extra turn, no Shark offer. It ends on "Play a game"
// (games on) and "Visit the bakery" (bakery on). Always this drawing, also with cards v2.
// 2027-01-01 (Moodeng alive): in `pandesal` mode the turn is spinPlan.ts (a pull back, a long slowing down, a hair too far
// and back), the pointer ticks at each edge, a tap on the wheel goes straight to the result, and the rolls won fly from the
// slice into the purse in the corner, which counts up. Motion off: the result at once. Every other spin is as it was.
// 2026-12-22 (switch raise_amount_hidden): before it lands, no slice says how many dollars: a winning slice shows a
// star (WIN_MARK), "Try again" stays as it is. The slice it lands on, and the big number, show the amount.
type Slice = { value: number | 'again' | 'limit'; fill: string; light: string; ink: string };
const SLICES: readonly Slice[] = [
   { value: 3, fill: '#e8244f', light: '#ff6b8a', ink: '#fff' },
   { value: 'again', fill: '#24124f', light: '#3d2580', ink: '#fff' },
   { value: 2, fill: '#ff7a00', light: '#ffae4d', ink: '#fff' },
   { value: 3, fill: '#f2c200', light: '#ffe45c', ink: '#4a2c00' },
   { value: 4, fill: '#14b25c', light: '#4fe08f', ink: '#fff' },
   { value: 3, fill: '#0096d6', light: '#45c8ff', ink: '#fff' },
   { value: 'again', fill: '#24124f', light: '#3d2580', ink: '#fff' },
   { value: 2, fill: '#3557ff', light: '#7690ff', ink: '#fff' },
   { value: 3, fill: '#8a2be2', light: '#b875ff', ink: '#fff' },
   { value: 5, fill: '#e6199b', light: '#ff62c6', ink: '#fff' }
];
/** A winning slice while the amounts are hidden (raise_amount_hidden). Same mark as the cards v2 wheel. */
const WIN_MARK = '★';
/** The first spin ladder's slices, in order (cards v2 draws the same list). */
export const FIRST_LADDER_SLICE_VALUES: ReadonlyArray<number | 'again'> = SLICES.map((slice) => slice.value as number | 'again');
// Other slice sets (the borrower's own list, limitSpinDisplay tierWheelSlices) borrow these colours in order.
const AGAIN_SLICE = SLICES.find((slice) => slice.value === 'again') as Slice;
const COLOURS = SLICES.filter((slice) => slice.value !== 'again');
// Pandesal mode's "+$1 limit" slice (20261202110000_daily_spin_limit): gold when it can land there, grey + lock when locked.
const LIMIT_SLICE: Slice = { value: 'limit', fill: '#d99a00', light: '#ffe27a', ink: '#3b2300' };
const LOCKED_LIMIT_SLICE: Slice = { value: 'limit', fill: '#8e8899', light: '#b9b3c4', ink: '#fff' };
const slicesFor = (values: ReadonlyArray<number | 'again' | 'limit'> | null | undefined, limitLocked = false): readonly Slice[] =>
   values && values.length >= 4
      ? values.map((value, index) =>
           value === 'again'
              ? AGAIN_SLICE
              : value === 'limit'
                ? limitLocked
                   ? LOCKED_LIMIT_SLICE
                   : LIMIT_SLICE
                : { ...COLOURS[(index * 3) % COLOURS.length], value }
        )
      : SLICES;
const SPIN_MS = 3600;
const AGAIN_CHANCE = 0.35;
const BULBS = 20;
const CONFETTI = ['#6b55f7', '#ffce1b', '#2f8a4a', '#ff5c8a', '#4492f1'];
const EASE = 'cubic-bezier(0.12, 0.72, 0.12, 1)';
const HIPPO = '/hippos/body/hippo-body.webp';
// Hand-painted twilight over rice terraces (made with Gemini, 2026-11-28): the stage behind the wheel.
const STAGE_BG = '/limit-spin/stage-bg.webp';

const STYLES = `
@keyframes lswRays { to { transform: rotate(360deg); } }
@keyframes lswBulb { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
@keyframes lswTick { 0%, 100% { transform: translateX(-50%) rotate(0deg); } 50% { transform: translateX(-50%) rotate(-16deg); } }
@keyframes lswPop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.12); opacity: 1; } 100% { transform: scale(1); } }
@keyframes lswFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes lswSlam { 0% { transform: scale(0.2); opacity: 0; } 55% { transform: scale(1.25); opacity: 1; } 75% { transform: scale(0.94); } 100% { transform: scale(1); } }
@keyframes lswGlow { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@keyframes lswStar { 0% { transform: translateY(0) scale(0.4) rotate(0deg); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateY(260px) scale(1) rotate(200deg); opacity: 0; } }
@keyframes lswBadge { 0% { transform: translateY(16px) scale(0.85); opacity: 0; } 100% { transform: translateY(0) scale(1); opacity: 1; } }
@keyframes lswShine { 0% { transform: translateX(-120%) rotate(20deg); } 100% { transform: translateX(320%) rotate(20deg); } }
@keyframes lswMedal { 0% { transform: scale(0) rotate(-30deg); } 60% { transform: scale(1.18) rotate(8deg); } 100% { transform: scale(1) rotate(0deg); } }
@keyframes lswTwinkle { 0%, 100% { transform: scale(0.4); opacity: 0; } 50% { transform: scale(1); opacity: 1; } }
@keyframes lswBar { from { width: 0; } }
`;

/** The daily Pandesal wheel only. */
const PD_STYLES = `
@keyframes lswPurse { 40% { transform: scale(1.12); } }
@media (prefers-reduced-motion: reduce) { [data-mode='pandesal'] * { animation: none !important; transition: none !important; } }
`;

// Achievement badges (a limit milestone they just reached, else "On-time payer") live in limitSpinDisplay:
// the top of the ladder is the borrower's own ceiling.

// A short, warm "ta-da" (C–E–G–C) made in the browser: no sound file. Quiet; silently skipped if blocked.
const playChime = () => {
   try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
         const at = ctx.currentTime + index * 0.11;
         const osc = ctx.createOscillator();
         const gain = ctx.createGain();
         osc.type = 'triangle';
         osc.frequency.value = freq;
         gain.gain.setValueAtTime(0.0001, at);
         gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
         gain.gain.exponentialRampToValueAtTime(0.0001, at + (index === 3 ? 0.9 : 0.35));
         osc.connect(gain).connect(ctx.destination);
         osc.start(at);
         osc.stop(at + 1);
      });
      window.setTimeout(() => void ctx.close(), 1800);
   } catch {
      /* no sound on this device */
   }
};

const COPY = {
   en: {
      title: 'You earned a spin!',
      body: 'Spin to grow your limit.',
      spin: 'Spin',
      again: 'So close! Spin again 🔄',
      againBody: 'One more spin, on us.',
      spinAgain: 'Spin again',
      tryAgain: ['TRY', 'AGAIN'],
      bonus: (amount: number) => `🦈 + Shark bonus $${amount}`,
      paid: '🎉 Loan paid back!',
      newLimit: 'New limit',
      top: 'You reached the top! 🏆',
      play: 'Win +$1 for your next spin 🦈',
      hPlay: 'Win a bonus for your next spin 🦈',
      later: 'Later',
      done: 'Keep it up 💪',
      saveFailed: 'Couldn’t save. Try again.'
   },
   fil: {
      title: 'May spin ka!',
      body: 'I-spin para lumaki ang limit mo.',
      spin: 'I-spin',
      again: 'Muntik na! I-spin ulit 🔄',
      againBody: 'Isa pang spin, libre.',
      spinAgain: 'I-spin ulit',
      tryAgain: ['SUBOK', 'ULIT'],
      bonus: (amount: number) => `🦈 + Shark bonus na $${amount}`,
      paid: '🎉 Bayad na ang loan!',
      newLimit: 'Bagong limit',
      top: 'Naabot mo ang tuktok! 🏆',
      play: 'Manalo ng +$1 sa susunod mong spin 🦈',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hPlay: 'Manalo ng bonus sa susunod mong spin 🦈',
      later: 'Mamaya',
      done: 'Tuloy lang 💪',
      saveFailed: 'Hindi na-save. Subukan ulit.'
   },
   // id, th, vi: NEEDS A NATIVE SPEAKER CHECK (2026-12-25)
   id: {
      title: 'Kamu dapat satu putaran!',
      body: 'Putar untuk menaikkan limitmu.',
      spin: 'Putar',
      again: 'Hampir! Putar lagi 🔄',
      againBody: 'Satu putaran lagi, gratis.',
      spinAgain: 'Putar lagi',
      tryAgain: ['COBA', 'LAGI'],
      bonus: (amount: number) => `🦈 + Bonus hiu $${amount}`,
      paid: '🎉 Pinjaman lunas!',
      newLimit: 'Limit baru',
      top: 'Kamu sampai di puncak! 🏆',
      play: 'Menangkan +$1 untuk putaran berikutnya 🦈',
      hPlay: 'Menangkan bonus untuk putaran berikutnya 🦈',
      later: 'Nanti',
      done: 'Pertahankan 💪',
      saveFailed: 'Gagal menyimpan. Coba lagi.'
   },
   th: {
      title: 'คุณได้สิทธิ์หมุน!',
      body: 'หมุนเพื่อเพิ่มวงเงินของคุณ',
      spin: 'หมุน',
      again: 'เกือบแล้ว! หมุนอีกครั้ง 🔄',
      againBody: 'หมุนอีกครั้ง ฟรี',
      spinAgain: 'หมุนอีกครั้ง',
      tryAgain: ['ลอง', 'อีกครั้ง'],
      bonus: (amount: number) => `🦈 + โบนัสฉลาม $${amount}`,
      paid: '🎉 ชำระเงินกู้ครบแล้ว!',
      newLimit: 'วงเงินใหม่',
      top: 'คุณถึงจุดสูงสุดแล้ว! 🏆',
      play: 'ชนะรับ +$1 สำหรับการหมุนครั้งหน้า 🦈',
      hPlay: 'ชนะรับโบนัสสำหรับการหมุนครั้งหน้า 🦈',
      later: 'ไว้ทีหลัง',
      done: 'ทำต่อไปนะ 💪',
      saveFailed: 'บันทึกไม่สำเร็จ ลองอีกครั้ง'
   },
   vi: {
      title: 'Bạn nhận được một lượt quay!',
      body: 'Quay để tăng hạn mức của bạn.',
      spin: 'Quay',
      again: 'Suýt nữa! Quay lần nữa 🔄',
      againBody: 'Thêm một lượt quay, miễn phí.',
      spinAgain: 'Quay lần nữa',
      tryAgain: ['THỬ', 'LẠI'],
      bonus: (amount: number) => `🦈 + Thưởng cá mập $${amount}`,
      paid: '🎉 Đã trả xong khoản vay!',
      newLimit: 'Hạn mức mới',
      top: 'Bạn đã lên tới đỉnh! 🏆',
      play: 'Thắng +$1 cho lượt quay tiếp theo 🦈',
      hPlay: 'Thắng thưởng cho lượt quay tiếp theo 🦈',
      later: 'Để sau',
      done: 'Cố gắng tiếp nhé 💪',
      saveFailed: 'Không lưu được. Thử lại.'
   }
};

const point = (deg: number, radius: number) => {
   const rad = ((deg - 90) * Math.PI) / 180;
   return [120 + radius * Math.cos(rad), 120 + radius * Math.sin(rad)];
};

function LimitSpinWheelV1({
   amount,
   toLimit,
   bonus = 0,
   ceiling = null,
   ceilingKnown = true,
   sliceValues = null,
   teaser = true,
   lost = null,
   claimWaits = false,
   sharkOffer = true,
   pandesal = null,
   plusOne = null,
   onDone,
   onGiveUp
}: {
   /**
    * +$1 rule on (spec design-plus-one §2.2): `line` above the Spin button ("+$1 for sure. Maybe +$2.", tier 2
    * only), `floorTitle` as the result when the spin gave the +$1 floor (no body), `noWheel` when the server sent
    * no slice list (the result only, never a wheel built from guesses). Null = as before.
    */
   plusOne?: { line: string | null; floorTitle: string | null; noWheel: boolean } | null;
   /** The daily Pandesal loop: slices and prize are Pandesal, never the limit (see the header). */
   pandesal?: {
      kind?: 'daily' | 'early';
      onPlay?: (() => void) | null;
      onBakery?: (() => void) | null;
      onClose: () => void;
      /** Under the result: what the prize brings nearer. */
      after?: ReactNode;
      /** Her purse before and after this spin: the rolls won fly into it. */
      purse?: { from: number; to: number } | null;
      /**
       * The "+$1 limit" slice (sliceValues holds one 'limit'). won: it landed there (amount is the $); locked: drawn
       * grey with a lock; line: said under the wheel; claim: the raise waits for this tap.
       */
      limit?: {
         won: boolean;
         locked: boolean;
         line?: string | null;
         claim?: { label: string; busy: boolean; onClaim: () => void } | null;
      } | null;
   } | null;
   /** The wheel's slices in order; null = the first spin ladder's (+$2 to +$5). The wheel is only a picture. */
   sliceValues?: ReadonlyArray<number | 'again' | 'limit'> | null;
   /** False = never the "So close! Spin again" extra turn (where a spin can really land on "try again"). */
   teaser?: boolean;
   /**
    * The server drew nothing for this spin (limitSpinDisplay getLostSpinView): the wheel stops on "try again"
    * and the result is these words. With no `sliceValues` there is no wheel to turn: the words only.
    */
   lost?: { title: string; body: string } | null;
   /** The raise waits to be claimed (or we can't tell yet): never show "New limit" as if it had moved. */
   claimWaits?: boolean;
   /** False on their rule since the switch: no "win +$1 for your next spin". */
   sharkOffer?: boolean;
   /** The raise the server drew (to_limit − from_limit). 0 with `lost`. */
   amount: number;
   toLimit: number;
   /** Shark Chomp's +$1 on top of the wheel (chomp_level_reward), shown after it lands. */
   bonus?: number;
   /** The borrower's own ceiling: their "top". */
   ceiling?: number | null;
   /** False while the ceiling loads: the neutral result only (no "win +$1", no bar to the top). */
   ceilingKnown?: boolean;
   /** After they've seen the result (mark it seen, close a sheet…). Return false if it couldn't be saved: the card stays. */
   onDone?: () => void | boolean | Promise<void | boolean>;
   /** Saving failed twice in a row: stop trying (hide the card for this session); the tap then carries on. */
   onGiveUp?: () => void;
}) {
   const { locale } = useLocalization();
   const t = COPY[locale] ?? COPY.en;
   const pd = pandesal;
   const lang = pdlLang(locale);
   const hideAmount = useRaiseAmountHidden();
   const still = useStill();
   const [rotation, setRotation] = useState(0);
   const limitLocked = Boolean(pandesal?.limit?.locked);
   const limitWon = Boolean(pandesal?.limit?.won);
   const slices = useMemo(() => slicesFor(sliceValues, limitLocked), [sliceValues, limitLocked]);
   const sliceDeg = 360 / slices.length;
   // The whole raise is the Shark bonus (the wheel itself adds $0): no spin to watch, straight to the result.
   const bonusOnly = amount <= 0 && bonus > 0;
   const isLost = Boolean(lost);
   // A lost spin without the borrower's own slice list: nothing honest to draw, so no wheel at all.
   const noWheel = (isLost && !(sliceValues && sliceValues.length >= 4)) || Boolean(plusOne?.noWheel);
   const [phase, setPhase] = useState<'ready' | 'spinning' | 'again' | 'done'>(bonusOnly || noWheel ? 'done' : 'ready');
   const [retried, setRetried] = useState(false);
   const [landed, setLanded] = useState<number | null>(null);
   // A raise no slice shows (+$1 just under the ceiling): the slice it stops on shows that exact amount.
   const [relabel, setRelabel] = useState<{ index: number; value: number } | null>(null);
   const [busy, setBusy] = useState(false);
   const fromLimit = Math.max(0, toLimit - amount - bonus);
   const [shownLimit, setShownLimit] = useState(fromLimit);
   const { burst, layer } = useFloatingParticles();
   const spinning = phase === 'spinning';
   const done = phase === 'done';
   // The win's own moment (stars, the glowing slice, the number): never after a lost spin.
   const won = done && !isLost;
   const { badge, upNext, showTop, offerPlay } = getSpinResultView({ fromLimit, toLimit, ceiling, ceilingKnown, sharkOffer, hideAmount });
   const canOfferPlay = offerPlay && !isLost;
   // Failed saves in a row: the first shows a line and lets them tap again; the second gives up (afterSpinSave).
   const failures = useRef(0);
   const [saveFailed, setSaveFailed] = useState(false);
   // One tap only: the buttons wait while the result is being saved (a ref, so two fast taps can't both start).
   const inFlight = useRef(false);
   const finish = async (thenPlay: boolean): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      let saved = true;
      try {
         saved = (await onDone?.()) !== false;
      } catch {
         saved = false;
      }
      const outcome = afterSpinSave(saved, failures.current);
      failures.current = outcome.failures;
      setSaveFailed(outcome.showError);
      inFlight.current = false;
      setBusy(false);
      if (outcome.hide) onGiveUp?.();
      if (outcome.proceed && thenPlay) window.location.href = '/game';
      return outcome.proceed;
   };
   // The spin's landing timer: cleared on unmount, so no chime, buzz or confetti after they've left.
   const spinTimer = useRef<number | null>(null);
   useEffect(
      () => () => {
         if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
      },
      []
   );

   // The new limit counts up ($15 → $18) once it lands.
   useEffect(() => {
      if (!won) return;
      let raf = 0;
      const start = performance.now();
      const step = (at: number) => {
         const p = Math.min(1, (at - start) / 1100);
         setShownLimit(Math.round(fromLimit + (toLimit - fromLimit) * (1 - (1 - p) ** 3)));
         if (p < 1) raf = window.requestAnimationFrame(step);
      };
      const delay = window.setTimeout(() => (raf = window.requestAnimationFrame(step)), 500);
      return () => {
         window.clearTimeout(delay);
         window.cancelAnimationFrame(raf);
      };
   }, [won, fromLimit, toLimit]);

   // ── the daily Pandesal wheel ──
   const wheel = useRef<SVGSVGElement>(null);
   const pointer = useRef<HTMLDivElement>(null);
   const stage = useRef<HTMLDivElement>(null);
   const purseEl = useRef<HTMLSpanElement>(null);
   const [inPurse, setInPurse] = useState(pandesal?.purse?.from ?? 0);
   const turn = useRef<{ since: number; stop: () => void; finish: () => void } | null>(null);
   const flight = useRef<(() => void) | null>(null);
   const tick = useRef<((kind: 'tick') => void) | null>(null);
   const isPd = Boolean(pandesal);
   useEffect(() => {
      if (!isPd) return;
      import('@/views/tansan/sound').then(
         (m) => {
            tick.current = m.tone;
         },
         () => undefined
      );
      return () => {
         turn.current?.stop();
         flight.current?.();
      };
   }, [isPd]);
   const toPurse = () => {
      const purse = pandesal?.purse;
      if (!purse) return;
      const a = wheel.current?.getBoundingClientRect();
      const b = purseEl.current?.getBoundingClientRect();
      const n = Math.min(6, purse.to - purse.from);
      if (still || limitWon || !a || !b || n <= 0) {
         setInPurse(purse.to);
         return;
      }
      const fly = flyRolls({
         host: stage.current ?? undefined,
         // the slice it won stands at the top
         from: { x: a.left + a.width / 2, y: a.top + a.height * 0.2 },
         to: { x: b.left + 18, y: b.top + b.height / 2 },
         n,
         ms: 520,
         gap: 75,
         size: 34,
         lift: 16,
         end: 0.6,
         onLand: (i) => setInPurse(i === n - 1 ? purse.to : purse.from + Math.round(((purse.to - purse.from) * (i + 1)) / n))
      });
      flight.current = fly.stop;
   };
   const spinPandesal = (index: number) => {
      const to = landOn(index, slices.length, rotation, Math.random());
      setLanded(index);
      let over = false;
      const anims: Animation[] = [];
      const timers: number[] = [];
      const stop = () => {
         over = true;
         timers.forEach((t) => window.clearTimeout(t));
         turn.current = null;
      };
      const finish = () => {
         if (over) return;
         stop();
         setRotation(to);
         land(anims);
      };
      if (still) {
         finish();
         return;
      }
      const plan = spinPlan(rotation, to, slices.length);
      const el = wheel.current;
      if (el && typeof el.animate === 'function') {
         const o = { duration: plan.ms, fill: 'forwards' as const };
         anims.push(el.animate(wheelFrames(plan), o));
         const back = wheelFrames(plan, -1);
         el.querySelectorAll('[data-upright]').forEach((g) => anims.push(g.animate(back, o)));
         if (pointer.current) anims.push(pointer.current.animate(pointerFrames(plan), { duration: plan.ms }));
      }
      plan.ticks.forEach((t) => timers.push(window.setTimeout(() => tick.current?.('tick'), t)));
      timers.push(window.setTimeout(finish, plan.ms));
      turn.current = { since: Date.now(), stop, finish };
      setPhase('spinning');
   };
   /** A second tap goes to the result (not the other half of a double tap). */
   const skip = () => {
      if (turn.current && Date.now() - turn.current.since > 350) turn.current.finish();
   };
   // The frames the browser played are let go once the wheel itself stands there.
   const [spent, setSpent] = useState<Animation[] | null>(null);
   useLayoutEffect(() => {
      if (!spent) return;
      spent.forEach((a) => a.cancel());
      // (now: the result has given the sheet its new height)
      toPurse();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [spent]);
   const land = (anims: Animation[]) => {
      setSpent(anims);
      setPhase('done');
      playChime();
      try {
         navigator.vibrate?.([40, 60, 40, 60, 120]);
      } catch {
         /* no vibration on this device */
      }
      if (!still) confetti();
   };
   const confetti = () =>
      burst((index) => <span className="block h-2.5 w-1.5 rounded-[2px]" style={{ background: CONFETTI[index % CONFETTI.length] }} />, {
         count: 44,
         fullCircle: true,
         spreadX: 170,
         rise: 140,
         originY: '50%'
      });

   const spin = () => {
      if (phase !== 'ready' && phase !== 'again') return;
      // The first spin sometimes lands on "Try again"; the next one always lands on their real result.
      const extraTurn = teaser && !pd && !isLost && phase === 'ready' && !retried && Math.random() < AGAIN_CHANCE;
      const values = slices.map((slice) => slice.value);
      const landing = extraTurn
         ? { indexes: values.flatMap((value, index) => (value === 'again' ? [index] : [])), relabel: null }
         : limitWon
           ? { indexes: values.flatMap((value, index) => (value === 'limit' ? [index] : [])), relabel: null }
           : pickLandingSlices(
                values.map((value) => (value === 'limit' ? -1 : value)),
                isLost ? 0 : amount
             );
      const target = { index: landing.indexes[Math.floor(Math.random() * landing.indexes.length)] ?? 0 };
      if (landing.relabel !== null) setRelabel({ index: target.index, value: landing.relabel });
      if (pd) {
         spinPandesal(target.index);
         return;
      }
      // Land inside the slice, not dead centre, so it feels like a real wheel.
      const sliceCenter = target.index * sliceDeg + sliceDeg / 2 + (Math.random() - 0.5) * sliceDeg * 0.5;
      // Always forward: 6 more turns from wherever it stopped, then onto the slice.
      setRotation((current) => Math.ceil(current / 360) * 360 + 360 * 6 + (360 - sliceCenter));
      setLanded(target.index);
      setPhase('spinning');
      spinTimer.current = window.setTimeout(() => {
         spinTimer.current = null;
         if (extraTurn) {
            setRetried(true);
            setPhase('again');
            return;
         }
         setPhase('done');
         // A lost spin ends quietly: no chime, no buzz, no confetti.
         if (isLost) return;
         playChime();
         try {
            navigator.vibrate?.([40, 60, 40, 60, 120]);
         } catch {
            /* no vibration on this device */
         }
         confetti();
      }, SPIN_MS);
   };

   return (
      <div
         className="relative flex w-full flex-col items-center gap-3 text-center"
         data-testid="limit-spin"
         data-mode={pd ? 'pandesal' : undefined}
      >
         <style>{STYLES}</style>
         {pd ? <style>{PD_STYLES}</style> : null}
         {done ? (
            <>
               <p
                  className="text-[24px] font-extrabold text-[#040033] dark:text-[#F0EAFF]"
                  style={{ animation: 'lswPop 420ms ease-out both' }}
                  data-testid={lost ? 'limit-spin-lost' : undefined}
               >
                  {pd ? tt(lang, 'wResult') : lost ? lost.title : (plusOne?.floorTitle ?? t.paid)}
               </p>
               {lost ? <p className="text-[14px] leading-[20px] text-[#70617F] dark:text-[#A89BB8]">{lost.body}</p> : null}
            </>
         ) : (
            <>
               <p key={phase} className="text-[24px] font-extrabold text-[#040033] dark:text-[#F0EAFF]">
                  {pd ? tt(lang, pd.kind === 'early' ? 'wTitleExtra' : 'wTitle') : phase === 'again' ? t.again : t.title}
               </p>
               <p className="text-[14px] leading-[20px] text-[#70617F] dark:text-[#A89BB8]">
                  {pd
                     ? tt(lang, pd.limit && !pd.limit.locked ? (hideAmount ? 'hwBodyLimit' : 'wBodyLimit') : 'wBody')
                     : phase === 'again'
                       ? t.againBody
                       : t.body}
               </p>
            </>
         )}

         {/* The stage: a hand-painted twilight landscape, with soft light rays turning behind the wheel. */}
         {noWheel ? null : (
            <div
               ref={stage}
               className="relative w-full overflow-hidden rounded-[24px] bg-[#6b4fb8] bg-cover bg-center px-4 py-6"
               style={{ backgroundImage: `url(${STAGE_BG})` }}
               onClick={pd && spinning ? skip : undefined}
            >
               <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 h-[160%] w-[160%] -translate-x-1/2 -translate-y-1/2"
                  style={{
                     background: 'repeating-conic-gradient(rgba(255,244,214,0.12) 0deg 9deg, transparent 9deg 18deg)',
                     maskImage: 'radial-gradient(circle, black 30%, transparent 68%)',
                     WebkitMaskImage: 'radial-gradient(circle, black 30%, transparent 68%)',
                     animation: `lswRays ${spinning ? 6 : 28}s linear infinite`
                  }}
               />
               {/* On the win the wheel steps back (soft + blurred) so the result stands alone over the painting. */}
               <div
                  className="relative mx-auto aspect-square w-full max-w-[280px] transition-[opacity,filter] duration-700"
                  style={won ? { opacity: 0.28, filter: 'blur(2px)' } : undefined}
               >
                  {/* Gold rim + chasing bulbs (still). */}
                  <svg
                     viewBox="0 0 240 240"
                     className="absolute inset-0 h-full w-full drop-shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
                     aria-hidden="true"
                  >
                     <defs>
                        <linearGradient id="lswRim" x1="0" y1="0" x2="1" y2="1">
                           <stop offset="0%" stopColor="#fff3b0" />
                           <stop offset="45%" stopColor="#f5b700" />
                           <stop offset="100%" stopColor="#b97800" />
                        </linearGradient>
                     </defs>
                     <circle cx="120" cy="120" r="119" fill="url(#lswRim)" />
                     <circle cx="120" cy="120" r="107" fill="#1a0a3d" />
                     {Array.from({ length: BULBS }, (_, index) => {
                        const [bx, by] = point((index * 360) / BULBS, 113);
                        return (
                           <circle
                              key={index}
                              cx={bx}
                              cy={by}
                              r="3.4"
                              fill="#fffbe6"
                              style={{
                                 filter: 'drop-shadow(0 0 3px #fff6a8)',
                                 // Earned: every bulb flashes together. Spinning: a fast chase. Waiting: a slow one.
                                 animation: `lswBulb ${won ? 0.3 : spinning ? 0.35 : 1.4}s ease-in-out infinite`,
                                 animationDelay: won ? '0s' : index % 2 ? `${spinning ? 0.175 : 0.7}s` : '0s'
                              }}
                           />
                        );
                     })}
                  </svg>

                  {/* The slices (turn). Numbers turn back so they always read upright. */}
                  <svg
                     ref={wheel}
                     viewBox="0 0 240 240"
                     className="absolute inset-0 h-full w-full"
                     style={{
                        transform: `rotate(${rotation}deg)`,
                        transition: spinning && !pd ? `transform ${SPIN_MS}ms ${EASE}` : 'none'
                     }}
                     role="img"
                     aria-label={pd ? 'Pandesal spin wheel' : 'Limit spin wheel'}
                  >
                     <defs>
                        {slices.map((slice, index) => (
                           <radialGradient key={index} id={`lswS${index}`} cx="120" cy="120" r="104" gradientUnits="userSpaceOnUse">
                              <stop offset="25%" stopColor={slice.fill} />
                              <stop offset="100%" stopColor={slice.light} />
                           </radialGradient>
                        ))}
                        <radialGradient id="lswGloss" cx="120" cy="60" r="120" gradientUnits="userSpaceOnUse">
                           <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
                           <stop offset="60%" stopColor="rgba(255,255,255,0)" />
                        </radialGradient>
                     </defs>
                     {slices.map((slice, index) => {
                        const start = index * sliceDeg;
                        const [x1, y1] = point(start, 104);
                        const [x2, y2] = point(start + sliceDeg, 104);
                        const [tx, ty] = point(start + sliceDeg / 2, 75);
                        const [px, py] = point(start, 101);
                        // Hidden until the wheel has stopped on this slice.
                        const hidden = hideAmount && !(won && landed === index);
                        return (
                           <g key={index}>
                              <path
                                 d={`M120,120 L${x1},${y1} A104,104 0 0,1 ${x2},${y2} Z`}
                                 fill={`url(#lswS${index})`}
                                 stroke="#f7c948"
                                 strokeWidth="1.6"
                              />
                              {won && landed === index ? (
                                 // The earned slice glows.
                                 <path
                                    d={`M120,120 L${x1},${y1} A104,104 0 0,1 ${x2},${y2} Z`}
                                    fill="rgba(255,255,255,0.22)"
                                    stroke="#fff7c2"
                                    strokeWidth="4"
                                    style={{ animation: 'lswGlow 0.9s ease-in-out infinite', filter: 'drop-shadow(0 0 6px #fff3a0)' }}
                                 />
                              ) : null}
                              {/* A gold peg at each slice edge. */}
                              <circle cx={px} cy={py} r="2.6" fill="#ffe27a" stroke="#a86b00" strokeWidth="0.8" />
                              <g transform={`translate(${tx} ${ty})`}>
                                 <g
                                    data-upright={pd ? '' : undefined}
                                    style={{
                                       transform: `rotate(${-rotation}deg)`,
                                       transition: spinning && !pd ? `transform ${SPIN_MS}ms ${EASE}` : 'none'
                                    }}
                                 >
                                    {slice.value === 'again' ? (
                                       <text textAnchor="middle" fontWeight="900" fill={slice.ink} letterSpacing="0.5">
                                          <tspan x="0" dy="-8" fontSize="13">
                                             🔄
                                          </tspan>
                                          <tspan x="0" dy="13" fontSize="9.5">
                                             {t.tryAgain[0]}
                                          </tspan>
                                          <tspan x="0" dy="10" fontSize="9.5">
                                             {t.tryAgain[1]}
                                          </tspan>
                                       </text>
                                    ) : slice.value === 'limit' ? (
                                       // The limit slice: "+$1" over "limit" (a lock over "+$1" while locked). Hidden: "↑" / the lock over "limit".
                                       <text textAnchor="middle" fontWeight="900" fill={slice.ink}>
                                          <tspan
                                             x="0"
                                             dy={limitLocked ? '-6' : '0'}
                                             fontSize={limitLocked ? '13' : '16'}
                                             stroke={limitLocked ? 'none' : 'rgba(255,255,255,0.6)'}
                                             strokeWidth="3"
                                             paintOrder="stroke"
                                          >
                                             {limitLocked ? '\u{1F512}' : hidden ? '↑' : '+$1'}
                                          </tspan>
                                          <tspan x="0" dy={limitLocked ? '15' : '13'} fontSize="9.5">
                                             {limitLocked && !hidden ? '+$1' : tt(lang, 'wLimitSlice')}
                                          </tspan>
                                       </text>
                                    ) : pd ? (
                                       // Pandesal: the number and a small roll under it (never "$").
                                       <text textAnchor="middle" fontWeight="900" fill={slice.ink}>
                                          <tspan
                                             x="0"
                                             dy="2"
                                             fontSize="18"
                                             stroke={slice.ink === '#fff' ? 'rgba(40,10,60,0.55)' : 'rgba(255,255,255,0.6)'}
                                             strokeWidth="3"
                                             paintOrder="stroke"
                                          >
                                             {relabel?.index === index ? relabel.value : slice.value}
                                          </tspan>
                                          <tspan x="0" dy="14" fontSize="11">
                                             🥖
                                          </tspan>
                                       </text>
                                    ) : (
                                       <text
                                          y="6"
                                          textAnchor="middle"
                                          fontSize="17.5"
                                          fontWeight="900"
                                          fill={slice.ink}
                                          stroke={slice.ink === '#fff' ? 'rgba(40,10,60,0.55)' : 'rgba(255,255,255,0.6)'}
                                          strokeWidth="3"
                                          paintOrder="stroke"
                                       >
                                          {hidden ? WIN_MARK : `+$${relabel?.index === index ? relabel.value : slice.value}`}
                                       </text>
                                    )}
                                 </g>
                              </g>
                           </g>
                        );
                     })}
                     <circle cx="120" cy="120" r="104" fill="url(#lswGloss)" pointerEvents="none" />
                  </svg>

                  {/* Gold hub with Moodeng (still). */}
                  <div className="absolute left-1/2 top-1/2 flex h-[24%] w-[24%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff6c2,#f5b700_55%,#a86b00)] p-[6%] shadow-[0_0_18px_rgba(255,214,77,0.75),inset_0_-3px_6px_rgba(0,0,0,0.25)]">
                     <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white">
                        <img
                           src={HIPPO}
                           alt=""
                           aria-hidden="true"
                           className="h-[86%] w-auto select-none object-contain"
                           draggable={false}
                        />
                     </div>
                  </div>

                  {/* The pointer: ticks while the wheel turns. */}
                  <div
                     ref={pointer}
                     aria-hidden="true"
                     className="absolute left-1/2 top-[-5%] z-30 h-[15%] w-[11%] drop-shadow-[0_3px_3px_rgba(0,0,0,0.45)]"
                     style={{
                        transformOrigin: '50% 20%',
                        animation: spinning && !pd ? 'lswTick 140ms ease-in-out infinite' : 'none',
                        transform: 'translateX(-50%)'
                     }}
                  >
                     <svg viewBox="0 0 30 42" className="h-full w-full">
                        <path d="M15 41 L3 12 A12 12 0 1 1 27 12 Z" fill="#e8243b" stroke="#fff3b0" strokeWidth="2.5" />
                        <circle cx="15" cy="12" r="4.5" fill="#fff3b0" />
                     </svg>
                  </div>
               </div>

               {won ? (
                  // The achievement moment, over the stage: the raise and the new limit counting up.
                  <div
                     className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 bg-[radial-gradient(circle,rgba(30,10,70,0.55)_0%,rgba(30,10,70,0.3)_50%,rgba(30,10,70,0)_80%)] px-4 text-white"
                     style={{ animation: 'lswFade 350ms ease-out both' }}
                  >
                     {Array.from({ length: 16 }, (_, index) => (
                        <span
                           key={index}
                           aria-hidden="true"
                           className="pointer-events-none absolute top-[-24px] text-[18px]"
                           style={{
                              left: `${(index * 61) % 100}%`,
                              animation: `lswStar ${1.8 + (index % 5) * 0.35}s ease-in ${(index % 7) * 0.18}s both`
                           }}
                        >
                           {index % 3 === 0 ? '✨' : '⭐'}
                        </span>
                     ))}
                     {bonusOnly ? null : (
                        <span
                           className="bg-[linear-gradient(180deg,#fffbe0_0%,#ffd84d_45%,#f5a400_100%)] bg-clip-text text-[76px] font-black leading-none text-transparent [filter:drop-shadow(0_0_14px_rgba(255,214,77,0.65))]"
                           style={{ animation: 'lswSlam 650ms cubic-bezier(0.2, 0.9, 0.3, 1.2) 120ms both' }}
                           data-testid="limit-spin-amount"
                        >
                           {pd && !limitWon ? `+${amount}` : `+$${amount}`}
                        </span>
                     )}
                     {bonus > 0 ? (
                        <span className={bonusOnly ? 'text-[30px] font-black text-[#8fffb8]' : 'text-[16px] font-extrabold text-[#8fffb8]'}>
                           {t.bonus(bonus)}
                        </span>
                     ) : null}
                     {pd ? (
                        <span
                           className="mt-1 rounded-full bg-white/15 px-4 py-1.5 text-[18px] font-extrabold text-[#ffe27a]"
                           data-testid="pandesal-spin-unit"
                        >
                           {limitWon ? tt(lang, 'wLimitWon') : `🥖 ${tt(lang, 'wPandesal')}`}
                        </span>
                     ) : claimWaits ? null : (
                        <span className="mt-2 rounded-full bg-white/15 px-4 py-1.5 text-[16px] font-bold">
                           {t.newLimit}: <span className="tabular-nums text-[#ffe27a]">${shownLimit}</span>
                        </span>
                     )}
                  </div>
               ) : null}
               {pd?.purse ? (
                  // Her purse, over everything on the stage: the rolls land in it.
                  <span
                     key={inPurse === pd.purse.from ? 'before' : inPurse}
                     ref={purseEl}
                     role="img"
                     aria-label={ht(lang, 'panBal', { n: inPurse })}
                     className="absolute right-3 top-3 z-30 inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#fff5e4] py-1 pl-2 pr-3 text-[16px] font-extrabold tabular-nums text-[#6b4417]"
                     style={inPurse === pd.purse.from ? undefined : { animation: 'lswPurse 180ms ease-out' }}
                     data-testid="spin-purse"
                  >
                     <img src="/pandesal/roll.webp" alt="" draggable={false} className="h-[18px] w-[22px] object-contain" />
                     {inPurse}
                  </span>
               ) : null}
               {layer}
            </div>
         )}

         {/* Tansan hook: renders nothing unless caps are on and a cap waits (never blocks this card). */}
         {done && !pd ? <CapHandoff where="spin" lost={isLost} /> : null}
         {won && !claimWaits && !pd ? (
            // Achievement badge: one compact row (medal · name · bar to the next badge), same corners as the stage.
            <div
               className="relative flex w-full items-center gap-3 overflow-hidden rounded-[24px] border-[1.5px] border-[#ffd84d] bg-[linear-gradient(140deg,#fff6d1_0%,#ffffff_60%,#fff1c2_100%)] px-3.5 py-3 text-left shadow-[0_6px_16px_rgba(245,183,0,0.2)] dark:bg-[linear-gradient(140deg,#3a2e10,#1d1530_60%,#2c2210)]"
               style={{ animation: 'lswBadge 500ms ease-out 700ms both' }}
            >
               <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-[-20%] left-0 w-1/4 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.85),transparent)]"
                  style={{ animation: 'lswShine 1.3s ease-in-out 1.3s both' }}
               />
               {/* The medal: gold disc on a short ribbon. */}
               <span
                  className="relative flex h-[54px] w-[46px] shrink-0 justify-center"
                  style={{ animation: 'lswMedal 600ms cubic-bezier(0.2, 0.9, 0.3, 1.3) 900ms both' }}
               >
                  <span
                     aria-hidden="true"
                     className="absolute bottom-0 left-[8px] h-[22px] w-[11px] skew-x-[12deg] rounded-b-[2px] bg-[#6010d2]"
                  />
                  <span
                     aria-hidden="true"
                     className="absolute bottom-0 right-[8px] h-[22px] w-[11px] -skew-x-[12deg] rounded-b-[2px] bg-[#8a3ffc]"
                  />
                  <span className="relative z-10 flex h-[42px] w-[42px] items-center justify-center rounded-full border-2 border-[#fff3b0] bg-[radial-gradient(circle_at_35%_30%,#fff6c2,#f5b700_58%,#a86b00)] text-[20px] shadow-[0_0_12px_rgba(255,214,77,0.7)]">
                     {badge.icon}
                  </span>
                  <span
                     aria-hidden="true"
                     className="absolute right-[-6px] top-[-4px] z-20 text-[11px]"
                     style={{ animation: 'lswTwinkle 1.6s ease-in-out 1.4s infinite' }}
                  >
                     ✨
                  </span>
               </span>
               <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="text-[17px] font-black leading-tight text-[#040033] dark:text-[#F0EAFF]">
                     {locale === 'fil' ? badge.fil : badge.en}
                  </span>
                  {upNext ? (
                     <>
                        <span className="h-2 overflow-hidden rounded-full bg-[#ece4fb] dark:bg-[#3A2F55]">
                           <span
                              className="block h-full rounded-full bg-[linear-gradient(90deg,#8a3ffc,#6010d2)]"
                              style={{ width: `${upNext.progress * 100}%`, animation: 'lswBar 900ms ease-out 1.4s both' }}
                           />
                        </span>
                        <span className="flex justify-between text-[12px] font-semibold text-[#70617F] dark:text-[#A89BB8]">
                           <span>
                              {upNext.icon} {locale === 'fil' ? upNext.fil : upNext.en}
                           </span>
                           <span className="tabular-nums">
                              ${toLimit} / ${upNext.at}
                           </span>
                        </span>
                     </>
                  ) : showTop ? (
                     <span className="text-[13px] font-bold text-[#2f7a3a] dark:text-[#8FDB9C]">{t.top}</span>
                  ) : null}
               </span>
            </div>
         ) : null}
         {phase === 'done' && pd ? (
            // Pandesal mode: what to do with it. Play a game (games on) / Visit the bakery (bakery on) / Done.
            <div className="flex w-full flex-col items-center gap-2" style={{ animation: 'lswBadge 400ms ease-out 0.55s both' }}>
               {pd.limit?.line ? (
                  <p
                     className="w-full rounded-2xl bg-[#F3EEFB] px-4 py-2.5 text-center text-[14px] font-semibold leading-5 text-[#40344F] dark:bg-[#2A2138] dark:text-[#D9CFEA]"
                     data-testid="pandesal-spin-limit-line"
                  >
                     {pd.limit.line}
                  </p>
               ) : null}
               {pd.after}
               {pd.limit?.claim ? (
                  // The limit slice's raise waits for this tap: the gold main button, then the rest as usual.
                  <button
                     type="button"
                     disabled={pd.limit.claim.busy}
                     onClick={() => pd.limit?.claim?.onClaim()}
                     className="h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#ffd84d,#f5a400)] text-[17px] font-extrabold text-[#3b2300] shadow-[0_5px_0_#b97700,0_10px_20px_rgba(245,164,0,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#b97700] disabled:opacity-70"
                     data-testid="pandesal-spin-claim"
                  >
                     {pd.limit.claim.busy ? tt(lang, 'busy') : pd.limit.claim.label}
                  </button>
               ) : null}
               <button
                  type="button"
                  onClick={() => (pd.onPlay ?? pd.onBakery ?? pd.onClose)()}
                  className={
                     // With a Claim button above, that is the one main button: this one becomes a plain link.
                     pd.limit?.claim
                        ? 'min-h-[44px] text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]'
                        : 'h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold text-white shadow-[0_5px_0_#3d0890,0_10px_20px_rgba(96,16,210,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890]'
                  }
                  data-testid="pandesal-spin-next"
               >
                  {pd.onPlay ? tt(lang, 'wPlay') : pd.onBakery ? tt(lang, 'wBakery') : tt(lang, 'wDone')}
               </button>
               {pd.onPlay && pd.onBakery ? (
                  <button
                     type="button"
                     onClick={() => pd.onBakery?.()}
                     className="min-h-[44px] text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]"
                     data-testid="pandesal-spin-bakery"
                  >
                     {tt(lang, 'wBakery')}
                  </button>
               ) : null}
               {pd.onPlay || pd.onBakery ? (
                  <button
                     type="button"
                     onClick={() => pd.onClose()}
                     className="min-h-[44px] text-[14px] font-semibold text-[#70617F] dark:text-[#A89BB8]"
                     data-testid="pandesal-spin-close"
                  >
                     {tt(lang, 'wDone')}
                  </button>
               ) : null}
            </div>
         ) : phase === 'done' ? (
            // The end of every spin offers the Shark bonus: beat level 3 of Shark Chomp → +$1 on the next spin
            // (chomp_level_reward saves it). At their own top (or while their top isn't known) just one plain button.
            // Pandesal hub hook (spec 6q): after a MISSED spin with the hub switched on, the one button is
            // "While you wait" (marks the spin seen, then opens the hub). Otherwise this block is unchanged.
            <LostSpinHandoff
               active={isLost}
               render={(wyw) => (
                  <>
                     <button
                        type="button"
                        disabled={busy}
                        onClick={() => void wyw.onGo(() => finish(false))}
                        className="h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold text-white shadow-[0_5px_0_#3d0890,0_10px_20px_rgba(96,16,210,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890] disabled:opacity-70"
                        data-testid="limit-spin-wyw"
                     >
                        {wyw.label}
                     </button>
                     {saveFailed ? (
                        <p
                           role="status"
                           className="text-[13px] font-semibold text-[#70617F] dark:text-[#A89BB8]"
                           data-testid="limit-spin-save-failed"
                        >
                           {t.saveFailed}
                        </p>
                     ) : null}
                  </>
               )}
            >
               <>
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => void finish(canOfferPlay)}
                     className="h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold text-white shadow-[0_5px_0_#3d0890,0_10px_20px_rgba(96,16,210,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890] disabled:opacity-70"
                     style={{ animation: 'lswBadge 400ms ease-out 1.1s both' }}
                  >
                     {canOfferPlay ? (hideAmount ? t.hPlay : t.play) : t.done}
                  </button>
                  {canOfferPlay ? (
                     <button
                        type="button"
                        disabled={busy}
                        onClick={() => void finish(false)}
                        className="text-[14px] font-semibold text-[#70617F] underline-offset-2 hover:underline disabled:opacity-60 dark:text-[#A89BB8]"
                        style={{ animation: 'lswBadge 400ms ease-out 1.3s both' }}
                     >
                        {t.later}
                     </button>
                  ) : null}
                  {saveFailed ? (
                     <p role="alert" className="text-[13px] font-semibold text-[#D14B4B]" data-testid="limit-spin-save-failed">
                        {t.saveFailed}
                     </p>
                  ) : null}
               </>
            </LostSpinHandoff>
         ) : null}
         {phase !== 'done' && plusOne?.line ? (
            <p className="text-[15px] font-bold text-[#40344F] dark:text-[#D9CFEA]" data-testid="limit-spin-plus-one-line">
               {plusOne.line}
            </p>
         ) : null}
         {phase !== 'done' ? (
            <button
               type="button"
               disabled={spinning && !pd}
               onClick={pd && spinning ? skip : spin}
               className="h-12 w-full rounded-2xl bg-[#ffce1b] text-[17px] font-extrabold text-[#704518] shadow-[0_4px_0_#d99a00] transition-transform active:translate-y-[2px] active:shadow-[0_2px_0_#d99a00] disabled:opacity-70"
            >
               {phase === 'again' ? t.spinAgain : t.spin}
            </button>
         ) : null}
      </div>
   );
}

// cards v2 hook (switch cards_v2): the same props and rules, drawn as cards B1–B3 (no sound). Off = the wheel above.
export default function LimitSpinWheel(props: Parameters<typeof LimitSpinWheelV1>[0]) {
   const { locale } = useLocalization();
   const cardsV2 = useCardsV2Enabled();
   if (props.pandesal || !cardsV2) return <LimitSpinWheelV1 {...props} />;
   // The +$1 rule's words are drawn by the wheel above only (the cards keep their own result words).
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   const { plusOne: _plusOne, ...cardProps } = props;
   // The limit slice exists only in pandesal mode (above), so the cards never get one.
   const sliceValues = props.sliceValues?.filter((v): v is number | 'again' => v !== 'limit') ?? props.sliceValues;
   return (
      <SpinCard
         {...cardProps}
         sliceValues={sliceValues as ReadonlyArray<number | 'again'> | null | undefined}
         fallbackSlices={FIRST_LADDER_SLICE_VALUES}
         copy={cards2Copy(locale)}
      />
   );
}
