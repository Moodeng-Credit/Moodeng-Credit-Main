// The real server adapter for the bakery and the hub: the RPCs of the Pandesal contract (scratchpad
// pandesal-contract.md v1, 2026-11-30), read defensively into src/views/pandesal/types.ts. Unreadable answers are
// "nothing": a state call that fails or answers garbage returns null and the screen / entry point stays hidden.
// Actions never throw: a thrown error or a timeout is `{ ok: false, reason: 'error' }` ("try again").
//
//   my_pandesal()                 -> PandesalSummary (switches, the two numbers, rewards to claim)
//   bakery_shelf()                -> BakeryState
//   bakery_trade(p_item, p_key)   -> TradeResult (the +$1 lands on the limit in this call: no second tap; the
//                                    same key again answers the first result with repeat: true)
//   claim_pandesal(p_id)          -> ClaimPandesalResult
//   my_limit_claims()             -> LimitClaimsInfo (existing RPC: is the sure-path +$1 among the waiting raises?)
//   claim_limit_increase()        -> LimitClaimResult (existing RPC: a lucky-try win)
//   hub_state()                   -> HubState
//   feed_moodeng()                -> FeedResult
//   repay_jar_set(p_day) / repay_jar_tick()
//   lesson_week() / lesson_answer(p_attempt, p_answers)
//   my_wardrobe() / wardrobe_buy(p_item, p_key) / wardrobe_wear(p_item)   Moodeng's wardrobe (never the limit)
//   screen_event(p)               -> measurement, fire and forget
//   today_state()                 -> TodayState (the daily loop, 20261201190000; `week` since 20270102130000)
//   my_play_prizes()              -> PlayPrizes (level stars and race wins, for the shelf "Earned by playing")
//   my_dress() / my_dress_look() / dress_wear / dress_wear_all / dress_buy / dress_name / dress_box_open / dress_share   the dressing room
//   my_zoo_gift() / zoo_gift_seen()  -> ZooGift (a gift to the zoo for every 5 on-time payments in a row)
//   daily_spin()                  -> DailySpinResult (drawn on the server; the client sends nothing)
//   daily_mission_use()           -> MissionUseResult (the weekly mission's lucky try)
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { withTimeout } from '@/lib/withTimeout';
import { parseLimitClaims } from '@/views/dashboard-v2/limitSpinDisplay';
import { COLOURS, POSE_IDS } from '@/views/pandesal/dress/colours';
import { DRESS_IDS } from '@/views/pandesal/dress/ids';
import {
   type Awards,
   type BakeryItem,
   type BakeryState,
   type ClaimKind,
   type ClaimPandesalResult,
   type DailySpinResult,
   type DressBoxResult,
   type DressBuyResult,
   type DressNameResult,
   type DressPiece,
   type DressShareResult,
   type DressSlot,
   type DressState,
   type DressWearResult,
   type DressWorn,
   type EarnRates,
   type FeedResult,
   type HubJar,
   type HubState,
   ITEM_IDS,
   type ItemId,
   type ItemReason,
   type ItemWhy,
   type JarSetResult,
   type JarTickResult,
   type LessonAnswerResult,
   type LessonWeek,
   type LimitClaimResult,
   type LuckyResult,
   type MissionUseResult,
   type MonthRoom,
   type OnSwitches,
   type PandesalApi,
   type PandesalClaim,
   type PandesalSummary,
   type PlayPrizes,
   type RewardAmounts,
   ROOM_IDS,
   type RoomBuyResult,
   type RoomId,
   type RoomItem,
   type TodayGoal,
   type TodayLimitSlice,
   type TodayState,
   type TodayWeek,
   type TradeRefusal,
   type TradeResult,
   type TradeResultBody,
   WARDROBE_IDS,
   type WardrobeBuyResult,
   type WardrobeId,
   type WardrobeItem,
   type WardrobeRefusal,
   type WardrobeState,
   type WardrobeWearResult,
   WEAR_SLOTS,
   type ZooGift
} from '@/views/pandesal/types';

export const PANDESAL_TIMEOUT_MS = 6000;

export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const supabaseRpc: Rpc = (fn, args) => getSupabaseBrowserClient().rpc(fn as never, args as never) as never;

// ── small readers ──
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
/** A finite number (strings from numeric columns allowed); booleans / empty / null are NOT numbers. */
const num = (v: unknown): number | null => {
   if (typeof v === 'boolean' || v === null || v === undefined || v === '') return null;
   const n = Number(v);
   return Number.isFinite(n) ? n : null;
};
const whole = (v: unknown): number | null => {
   const n = num(v);
   return n === null ? null : Math.max(0, Math.floor(n));
};
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const bool = (v: unknown): boolean => v === true;
const day = (v: unknown): string | null => {
   const s = str(v);
   return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

export const readOn = (v: unknown): OnSwitches => {
   const o = obj(v) ?? {};
   return { spend: bool(o.spend), bakery: bool(o.bakery), caps: bool(o.caps), games: bool(o.games), hub: bool(o.hub) };
};
export const readMonth = (v: unknown): MonthRoom | null => {
   const o = obj(v);
   if (!o) return null;
   const used = whole(o.used);
   const cap = whole(o.cap);
   return used === null || cap === null || cap <= 0 ? null : { used: Math.min(used, cap), cap };
};

const CLAIM_KINDS: readonly ClaimKind[] = [
   'first_on_time',
   'streak_3',
   'streak_5',
   'tier_prime',
   'tier_apex',
   'spin_prize',
   'feed_7',
   'invite_friend',
   'invite_card'
];
const ITEM_REASONS: readonly ItemReason[] = ['month_full', 'at_top', 'needs_repay', 'tried_today', 'overdue', 'not_now'];
const ITEM_WHYS: readonly ItemWhy[] = ['soon', 'never', 'wins', 'have_one', 'monthly'];
const TRADE_REFUSALS: readonly TradeRefusal[] = [
   'off',
   'unknown_item',
   'short',
   'month_full',
   'at_top',
   'needs_repay',
   'tried_today',
   'not_now',
   'overdue',
   'too_fast'
];

const isOk = (o: Obj | null): o is Obj => Boolean(o) && (o as Obj).ok === true;
const refusal = <T extends string>(o: Obj | null, allowed: readonly T[]): T | 'error' => {
   const r = o && typeof o.reason === 'string' ? (o.reason as T) : null;
   return r && allowed.includes(r) ? r : 'error';
};

// ── state readers (exported for the adapter tests) ──
export const readSummary = (raw: unknown): PandesalSummary | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const earned = whole(o.earned);
   if (earned === null) return null;
   const claims = (Array.isArray(o.claims) ? o.claims : [])
      .map((c) => {
         const r = obj(c);
         const id = r && str(r.id);
         const amount = r && whole(r.amount);
         if (!r || !id || !amount) return null;
         const kind = typeof r.kind === 'string' && (CLAIM_KINDS as readonly string[]).includes(r.kind) ? (r.kind as ClaimKind) : 'other';
         return {
            id,
            kind,
            amount,
            ...(str(r.created_at) ? { createdAt: str(r.created_at) } : {}),
            ...(kind === 'spin_prize' && str(r.spin_id) ? { spinId: str(r.spin_id) } : {})
         };
      })
      .filter((c): c is PandesalClaim => c !== null);
   return {
      earned,
      spend: whole(o.to_spend),
      claims,
      claimsTotal: whole(o.claims_total) ?? claims.reduce((s, c) => s + c.amount, 0),
      on: readOn(o.on),
      rewardsMode: o.rewards_mode === 'pandesal' ? 'pandesal' : 'vouchers',
      vouchersLeft: Array.isArray(o.vouchers_left) ? o.vouchers_left.filter((x): x is string => typeof x === 'string') : [],
      ...(o.reward_amounts !== undefined ? { rewardAmounts: readRewardAmounts(o.reward_amounts) } : {}),
      ...(str(o.voucher_cutover_at) ? { cutoverAt: str(o.voucher_cutover_at) } : {}),
      ...(readNotice(o.notice) ? { notice: readNotice(o.notice) } : {}),
      ...(obj(o.games) ? { playsLeft: whole(obj(o.games)?.plays_left) } : {})
   };
};

/** my_pandesal().notice → the refunded Moo-Spin line (anything else: none). */
const readNotice = (raw: unknown): { kind: 'moo_spin_refund'; amount: number } | null => {
   const o = obj(raw);
   const amount = o ? whole(o.amount) : null;
   return o && o.kind === 'moo_spin_refund' && amount && amount > 0 ? { kind: 'moo_spin_refund', amount } : null;
};

/** my_pandesal().reward_amounts → amounts by streak step and by growth threshold; anything odd is left out. */
export const readRewardAmounts = (raw: unknown): RewardAmounts | null => {
   const o = obj(raw);
   if (!o) return null;
   const pos = (x: unknown) => {
      const n = whole(x);
      return n !== null && n > 0 ? n : undefined;
   };
   const byStep: Partial<Record<number, number>> = {};
   if (pos(o.first_on_time)) byStep[1] = pos(o.first_on_time);
   if (pos(o.streak_3)) byStep[3] = pos(o.streak_3);
   if (pos(o.streak_5)) byStep[5] = pos(o.streak_5);
   const grow: Partial<Record<number, number>> = {};
   for (const g of Array.isArray(o.grow) ? o.grow : []) {
      const r = obj(g);
      const at = r ? pos(r.at) : undefined;
      const amount = r ? pos(r.amount) : undefined;
      if (at && amount) grow[at] = amount;
   }
   const spinRaw = obj(o.spin);
   const spin: Partial<Record<string, number>> = {};
   for (const k of ['grab100', 'food50', 'locked50']) if (spinRaw && pos(spinRaw[k])) spin[k] = pos(spinRaw[k]);
   return spinRaw ? { byStep, grow, spin } : { byStep, grow };
};

export const readItem = (raw: unknown): BakeryItem | null => {
   const o = obj(raw);
   const id = o && typeof o.id === 'string' && (ITEM_IDS as readonly string[]).includes(o.id) ? (o.id as ItemId) : null;
   const price = o ? whole(o.price) : null;
   if (!o || !id || price === null || price <= 0) return null;
   const available = bool(o.available);
   const reason =
      !available && typeof o.reason === 'string' && (ITEM_REASONS as readonly string[]).includes(o.reason)
         ? (o.reason as ItemReason)
         : available
           ? null
           : 'not_now';
   const g = obj(o.gives) ?? {};
   const gives =
      id === 'limit' ? num(g.limit_amount) : id === 'fee' ? num(g.fee_amount) : id === 'spin' ? whole(g.spins) : whole(g.lucky_tries);
   // The refusal's finer word and return day (20261201163000): only read when the server sends them.
   const why = !available && typeof o.why === 'string' && (ITEM_WHYS as readonly string[]).includes(o.why) ? (o.why as ItemWhy) : null;
   const cap = whole(o.wins_cap);
   return {
      id,
      price,
      canAfford: bool(o.can_afford),
      need: whole(o.need) ?? 0,
      available,
      reason,
      gives: gives && gives > 0 ? gives : null,
      ...('why' in o ? { why } : {}),
      ...('back_on' in o ? { backOn: available ? null : day(o.back_on) } : {}),
      ...('wins_cap' in o ? { winsCap: cap && cap > 0 ? cap : null } : {})
   };
};

/** bakery_shelf().earn: the games' daily cap and the feeding reward; a part that is off or odd is null. */
export const readEarn = (raw: unknown): EarnRates => {
   const o = obj(raw) ?? {};
   const g = obj(o.games);
   const f = obj(o.feed);
   const cap = g ? whole(g.daily_cap) : null;
   const every = f ? whole(f.every) : null;
   const amount = f ? whole(f.amount) : null;
   return {
      games: cap && cap > 0 ? { dailyCap: cap } : null,
      feed: every && every > 0 && amount && amount > 0 ? { every, amount } : null
   };
};

export const readAwards = (raw: unknown): Awards => {
   const a = obj(raw) ?? {};
   const n = (v: unknown) => {
      const x = whole(v);
      return x && x > 0 ? x : null;
   };
   return { onTime: n(a.on_time), streak3: n(a.streak_3), streak5: n(a.streak_5), streak10: n(a.streak_10) };
};

export const readBakery = (raw: unknown): BakeryState | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const earned = whole(o.earned);
   const spend = whole(o.to_spend);
   const limit = obj(o.limit);
   const now = limit ? num(limit.now) : null;
   if (earned === null || spend === null || now === null) return null;
   const seen = new Set<ItemId>();
   const items = (Array.isArray(o.items) ? o.items : []).map(readItem).filter((it): it is BakeryItem => {
      if (!it || seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
   });
   const hint = obj(o.hint);
   return {
      earned,
      spend,
      items,
      month: readMonth(o.month),
      limit: now,
      top: limit ? num(limit.top) : null,
      hint: hint ? whole(hint.on_time_payments) : null,
      awards: readAwards(o.awards),
      ...('earn' in o ? { earn: readEarn(o.earn) } : {})
   };
};

export const readLucky = (raw: unknown): LuckyResult | null => {
   const o = obj(raw);
   if (!o) return null;
   const luck = whole(o.luck);
   // notches / notches_for / sure / sure_needs_repay may still arrive: ignored (the sure bar is gone, 2026-12-06).
   if (o.won === true) {
      const outcome = bool(o.claim) ? 'claim' : num(o.limit) !== null ? 'limit' : 'banked';
      return { won: true, luck, outcome, amount: whole(o.amount), limit: num(o.limit) };
   }
   if (o.won === false) return { won: false, luck };
   return null;
};

export const readTradeBody = (item: ItemId, raw: unknown): TradeResultBody | null => {
   const o = obj(raw);
   if (!o) return null;
   if (item === 'limit') {
      const amount = whole(o.amount);
      const newLimit = num(o.new_limit);
      return amount && newLimit !== null ? { item, amount, newLimit, month: readMonth(o.month) } : null;
   }
   if (item === 'spin') return { item, spinsReady: whole(o.spins_ready) ?? 1 };
   if (item === 'fee') {
      const amount = num(o.amount);
      return amount && amount > 0 ? { item, amount } : null;
   }
   const lucky = readLucky(o);
   return lucky ? { item, lucky } : null;
};

export const readTrade = (raw: unknown, asked: ItemId): TradeResult => {
   const o = obj(raw);
   if (!isOk(o)) {
      const r = obj(raw);
      return { ok: false, reason: refusal(r, TRADE_REFUSALS), need: r ? whole(r.need) : null };
   }
   // A repeated key that first answered a refusal answers that refusal again (handled above).
   const item = typeof o.item === 'string' && (ITEM_IDS as readonly string[]).includes(o.item) ? (o.item as ItemId) : asked;
   const earned = whole(o.earned);
   const spend = whole(o.to_spend);
   if (earned === null || spend === null) return { ok: false, reason: 'error', need: null };
   return { ok: true, item, price: whole(o.price) ?? 0, earned, spend, result: readTradeBody(item, o.result), repeat: bool(o.repeat) };
};

export const readClaimPandesal = (raw: unknown): ClaimPandesalResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'not_found', 'overdue', 'not_now'] as const) };
   const claimed = whole(o.claimed);
   const earned = whole(o.earned);
   const spend = whole(o.to_spend);
   if (claimed === null || earned === null || spend === null) return { ok: false, reason: 'error' };
   return { ok: true, claimed, already: bool(o.already), earned, spend };
};

/** claim_limit_increase answers { claimed, new_limit } (see limitSpinDisplay parseClaimResult). */
export const readLimitClaim = (raw: unknown): LimitClaimResult => {
   const o = obj(raw);
   const claimed = o ? num(o.claimed) : null;
   const newLimit = o ? num(o.new_limit) : null;
   return claimed !== null && claimed > 0 && newLimit !== null && newLimit > 0 ? { ok: true, claimed, newLimit } : { ok: false };
};

export const readJar = (raw: unknown): HubJar | null => {
   const o = obj(raw);
   if (!o) return null;
   const loanId = str(o.loan_id);
   const dueDay = day(o.due_day);
   const firstDay = day(o.first_day);
   const total = num(o.total);
   if (!loanId || !dueDay || !firstDay || total === null || total <= 0) return null;
   return {
      loanId,
      dueDay,
      firstDay,
      total,
      plannedDay: day(o.planned_day),
      weeks: Math.max(1, whole(o.weeks) ?? 1),
      ticks: whole(o.ticks) ?? 0,
      tickedThisWeek: bool(o.ticked_this_week),
      full: bool(o.full)
   };
};

export const readHub = (raw: unknown): HubState | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const f = obj(o.feed);
   const feed = f
      ? {
           streak: whole(f.streak) ?? 0,
           best: whole(f.best) ?? 0,
           fedToday: bool(f.fed_today),
           week: (Array.isArray(f.week) ? f.week : [])
              .map((w) => {
                 const r = obj(w);
                 const d = r && day(r.day);
                 return d ? { day: d, fed: bool(r?.fed) } : null;
              })
              .filter((w): w is { day: string; fed: boolean } => w !== null)
              .slice(-7),
           every: whole(f.milestone_every) || null,
           toMilestone: whole(f.to_milestone),
           milestoneAmount: whole(f.milestone_amount) || null
        }
      : null;
   // hub_state().sure (the old "+$1 for sure" bar) may still arrive: ignored (2026-12-06).
   const lc = obj(o.limit_claims) ?? {};
   const p = obj(o.pandesal) ?? {};
   const l = obj(o.lesson);
   const pl = obj(o.play);
   const b = obj(o.board);
   const rank = b ? whole(b.rank) : null;
   const lim = obj(o.limit);
   const luck = whole(o.luck);
   return {
      feed,
      limitClaims: { count: whole(lc.count) ?? 0, total: num(lc.total) ?? 0 },
      pandesal: {
         earned: whole(p.earned) ?? 0,
         spend: whole(p.to_spend),
         claims: whole(p.claims) ?? 0,
         claimsTotal: whole(p.claims_total) ?? 0
      },
      jar: readJar(o.jar),
      lesson: l
         ? { doneThisWeek: bool(l.done_this_week), passedThisWeek: bool(l.passed_this_week), triesLeft: whole(l.tries_left) ?? 0 }
         : null,
      play: pl
         ? {
              daysThisWeek: whole(pl.days_this_week) ?? 0,
              playsLeftToday: whole(pl.plays_left_today) ?? 0,
              target: whole(pl.target) || null
           }
         : null,
      luck: luck === 1 || luck === 2 || luck === 3 ? luck : null,
      board: rank ? { rank, of: b ? whole(b.of) : null } : null,
      limit: lim && num(lim.now) !== null ? { now: num(lim.now) as number, top: num(lim.top) } : null,
      on: readOn(o.on)
   };
};

export const readFeed = (raw: unknown): FeedResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'not_now'] as const) };
   const m = obj(o.milestone);
   const claimId = m && str(m.claim_id);
   const amount = m && whole(m.amount);
   return {
      ok: true,
      already: bool(o.already),
      streak: whole(o.streak) ?? 0,
      best: whole(o.best) ?? 0,
      milestone: claimId && amount ? { claimId, amount } : null
   };
};

export const readJarSet = (raw: unknown): JarSetResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'no_loan', 'bad_day'] as const) };
   return { ok: true, jar: readJar(o.jar) };
};

export const readJarTick = (raw: unknown): JarTickResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'no_loan', 'no_plan'] as const) };
   return { ok: true, already: bool(o.already), ticks: whole(o.ticks) ?? 0, weeks: Math.max(1, whole(o.weeks) ?? 1), full: bool(o.full) };
};

export const readLessonWeek = (raw: unknown): LessonWeek => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'not_available', 'tries_used', 'too_fast'] as const) };
   if (o.done === true) return { ok: true, done: true, passed: bool(o.passed) };
   const attempt = str(o.attempt);
   const questions = (Array.isArray(o.questions) ? o.questions : [])
      .map((q) => {
         const r = obj(q);
         const id = r ? num(r.id) : null;
         const question = r && str(r.question);
         const options = r && Array.isArray(r.options) ? r.options.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
         return r && id !== null && question && options.length >= 2 ? { id, question, options } : null;
      })
      .filter((q): q is { id: number; question: string; options: string[] } => q !== null);
   if (!attempt || questions.length === 0) return { ok: false, reason: 'not_available' };
   return { ok: true, done: false, attempt, questions };
};

export const readLessonAnswer = (raw: unknown): LessonAnswerResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'not_found'] as const) };
   return {
      ok: true,
      passed: bool(o.passed),
      luck: whole(o.luck),
      // Only whether the set passed (pandesal-fixes: no per-question marks, so the lesson is not an answer oracle).
      triesLeft: whole(o.tries_left)
   };
};

// ── the daily loop (20261201190000) ──
const wholes = (v: unknown): number[] =>
   (Array.isArray(v) ? v : [])
      .map((x) => whole(x))
      .filter((x): x is number => x !== null && x > 0)
      .slice(0, 12);

const readGoal = (v: unknown): TodayGoal | null => {
   const o = obj(v);
   if (!o) return null;
   const amount = whole(o.amount) || 1;
   if (o.kind === 'next') return { kind: 'next', amount };
   const from = day(o.from);
   const due = day(o.due);
   if (o.kind !== 'loan' || !from || !due) return null;
   return { kind: 'loan', amount, from, due, now: bool(o.now), daysLeft: whole(o.days_left) ?? 0 };
};

const readWeek = (v: unknown): TodayWeek | null => {
   const o = obj(v);
   if (!o || !Array.isArray(o.days)) return null;
   const p = obj(o.play);
   const f = obj(o.feed);
   const every = f ? whole(f.every) : null;
   const amount = f ? whole(f.amount) : null;
   return {
      days: o.days.map(day).filter((d): d is string => d !== null),
      steps: (Array.isArray(o.steps) ? o.steps : [])
         .map((x) => ({ at: whole(obj(x)?.at) ?? 0, amount: whole(obj(x)?.amount) ?? 0 }))
         .filter((x) => x.at > 0 && x.amount > 0),
      play: p ? { days: whole(p.days) ?? 0, today: bool(p.today), luck: whole(p.luck) || null } : null,
      feed: every && amount ? { every, amount, to: whole(f?.to) || every } : null
   };
};

export const readPlayPrizes = (raw: unknown): PlayPrizes | null => {
   const o = obj(raw);
   return isOk(o) ? { stars: whole(o.stars), wins: whole(o.wins) ?? 0 } : null;
};

export const readToday = (raw: unknown): TodayState | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   if (o.on !== true) {
      return null;
   }
   const sp = obj(o.spin) ?? {};
   const last = obj(sp.last);
   const lastPrize = last ? whole(last.prize) : null;
   const fd = obj(o.feed) ?? {};
   const pl = obj(o.play) ?? {};
   const st = obj(o.streak) ?? {};
   const nx = obj(st.next);
   const nxAt = nx ? whole(nx.at) : null;
   const nxAmount = nx ? whole(nx.amount) : null;
   const m = obj(o.mission);
   const need = m ? whole(m.need) : null;
   const wo = obj(o.waited_out);
   const woAmount = wo ? whole(wo.amount) : null;
   return {
      on: true,
      day: day(o.day),
      overdue: bool(o.overdue),
      notNow: bool(o.not_now),
      spin: {
         daily: bool(sp.daily),
         extra: bool(sp.extra),
         left: whole(sp.left) ?? 0,
         full: bool(sp.full),
         doneToday: bool(sp.done_today),
         slices: wholes(sp.slices),
         last: lastPrize ? { prize: lastPrize, kind: str(last?.kind) ?? 'daily' } : null,
         limit: readLimitSlice(sp.limit),
         lastLimit: bool(sp.last_limit)
      },
      feed: { on: bool(fd.on), done: bool(fd.done) },
      play: { on: bool(pl.on), done: bool(pl.done), left: whole(pl.left) },
      streak: {
         days: whole(st.days) ?? 0,
         today: bool(st.today),
         next: nxAt && nxAmount ? { at: nxAt, amount: nxAmount } : null
      },
      mission:
         m && need
            ? { days: Math.min(whole(m.days) ?? 0, need), need, done: bool(m.done), ready: bool(m.ready), used: bool(m.used) }
            : null,
      goal: readGoal(o.goal),
      waitedOut: woAmount ? { amount: woAmount } : null,
      earnedToday: whole(o.earned_today) ?? 0,
      ceiling: whole(o.ceiling) ?? 0,
      toSpend: whole(o.to_spend) ?? 0,
      week: readWeek(o.week)
   };
};

const LIMIT_REASONS = ['month', 'week', 'tier1', 'needs_repay', 'at_ceiling', 'not_now'] as const;
/** today_state spin.limit / daily_spin limit_slice; null (the switch off) for anything that isn't the shape. */
export const readLimitSlice = (raw: unknown): TodayLimitSlice | null => {
   const o = obj(raw);
   if (!o || typeof o.open !== 'boolean') return null;
   const reason = LIMIT_REASONS.find((r) => r === o.reason) ?? null;
   const at = typeof o.opens_at === 'string' && !Number.isNaN(Date.parse(o.opens_at)) ? o.opens_at : null;
   return { open: o.open, amount: whole(o.amount) ?? 1, reason: o.open ? null : (reason ?? 'not_now'), opensAt: o.open ? null : at };
};

export const readDailySpin = (raw: unknown): DailySpinResult => {
   const o = obj(raw);
   const prize = o ? whole(o.prize) : null;
   const limit = o ? whole(o.limit) : null;
   if (!isOk(o) || !(prize || limit)) return { ok: false, reason: refusal(o, ['off', 'not_now', 'overdue', 'done', 'full'] as const) };
   return {
      ok: true,
      prize: prize ?? 0,
      limit: limit ?? 0,
      claim: bool(o.claim),
      limitSlice: readLimitSlice(o.limit_slice),
      kind: o.kind === 'early' ? 'early' : 'daily',
      slices: wholes(o.slices),
      left: whole(o.left) ?? 0,
      streak: whole(o.streak) ?? 0,
      toSpend: whole(o.to_spend) ?? 0
   };
};

export const readMissionUse = (raw: unknown): MissionUseResult => {
   const o = obj(raw);
   const reason = o && typeof o.reason === 'string' ? o.reason : 'error';
   if (!isOk(o)) return { ok: false, reason };
   const t = obj(o.try) ?? {};
   const won = bool(t.won);
   const how = !won
      ? null
      : num(t.limit) !== null
        ? 'limit'
        : bool(t.claim)
          ? 'claim'
          : bool(t.banked) || bool(t.bank_full)
            ? 'saved'
            : null;
   return { ok: true, won, how, amount: num(t.amount) ?? 1, newLimit: num(t.limit) };
};

// ── Moodeng's wardrobe ──
const wardrobeId = (v: unknown): WardrobeId | null =>
   (WARDROBE_IDS as readonly string[]).includes(v as string) ? (v as WardrobeId) : null;

const roomId = (v: unknown): RoomId | null => ((ROOM_IDS as readonly string[]).includes(v as string) ? (v as RoomId) : null);

/** my_wardrobe().room: the things for her room, in the server's order. Without art in the app = left out. */
const readRoom = (raw: unknown): RoomItem[] => {
   const out: RoomItem[] = [];
   for (const r of Array.isArray(raw) ? raw : []) {
      const it = obj(r);
      const id = roomId(it?.id);
      const gift = whole(it?.gift);
      const price = gift ? 0 : whole(it?.price);
      const until = day(it?.until);
      if (!it || !id || !(price || gift) || out.some((x) => x.id === id)) continue;
      out.push({ id, price: price ?? 0, owned: bool(it.owned), ...(gift ? { gift } : {}), ...(until ? { until } : {}) });
   }
   return out;
};

/** my_wardrobe(): {ok:false} / garbage = null (hidden). Items without art in the app are left out. */
export const readWardrobe = (raw: unknown): WardrobeState | null => {
   const o = obj(raw);
   if (!o || o.ok !== true || !Array.isArray(o.items)) return null;
   const spend = whole(o.to_spend);
   if (spend === null) return null;
   const items: WardrobeItem[] = [];
   for (const r of o.items) {
      const it = obj(r);
      const id = wardrobeId(it?.id);
      const price = whole(it?.price);
      if (!it || !id || price === null || price <= 0 || items.some((x) => x.id === id)) continue;
      items.push({ id, price, owned: bool(it.owned), worn: false });
   }
   const wornId = wardrobeId(o.worn);
   const worn = wornId && items.some((i) => i.id === wornId && i.owned) ? wornId : null;
   for (const i of items) i.worn = i.id === worn;
   const room = readRoom(o.room);
   return items.length ? { spend, worn, items, ...(room.length ? { room } : {}) } : null;
};

const WARDROBE_REFUSALS: WardrobeRefusal[] = ['off', 'unknown_item', 'too_fast', 'not_now', 'owned', 'short', 'error'];
const readBuy = <T extends string>(
   raw: unknown,
   asked: T,
   idOf: (v: unknown) => T | null
): { ok: true; item: T; price: number; spend: number; repeat: boolean } | { ok: false; reason: WardrobeRefusal; need: number | null } => {
   const o = obj(raw) ?? {};
   if (o.ok === true) {
      const spend = whole(o.to_spend);
      const price = whole(o.price);
      if (spend !== null && price !== null) return { ok: true, item: idOf(o.item) ?? asked, price, spend, repeat: bool(o.repeat) };
      return { ok: false, reason: 'error', need: null };
   }
   const reason = WARDROBE_REFUSALS.includes(o.reason as WardrobeRefusal) ? (o.reason as WardrobeRefusal) : 'error';
   return { ok: false, reason, need: reason === 'short' ? whole(o.need) : null };
};
export const readWardrobeBuy = (raw: unknown, asked: WardrobeId): WardrobeBuyResult => readBuy(raw, asked, wardrobeId);
export const readRoomBuy = (raw: unknown, asked: RoomId): RoomBuyResult => readBuy(raw, asked, roomId);

export const readWardrobeWear = (raw: unknown): WardrobeWearResult => {
   const o = obj(raw) ?? {};
   if (o.ok === true) return { ok: true, worn: wardrobeId(o.worn) };
   const r = o.reason;
   return { ok: false, reason: r === 'off' || r === 'too_fast' || r === 'not_owned' ? r : 'error' };
};

// ── the dressing room ──
const dressSlot = (v: unknown): DressSlot | null => WEAR_SLOTS.find((s) => s === v) ?? null;
/** A piece the app has pictures for; anything else the server lists is left out. */
const dressId = (v: unknown): string | null => (typeof v === 'string' && (DRESS_IDS.has(v) || POSE_IDS.includes(v)) ? v : null);

/** {slot: piece} and {slot: colour}: only a piece in its own place, and only a colour the app has a picture of. */
const readWorn = (raw: unknown, colors?: unknown): DressWorn => {
   const o = obj(raw) ?? {};
   const c = obj(colors) ?? {};
   const out: DressWorn = {};
   for (const slot of WEAR_SLOTS) {
      const id = dressId(o[slot]);
      if (id?.startsWith(`${slot}-`)) out[slot] = COLOURS[id]?.includes(c[slot] as string) ? `${id}.${c[slot] as string}` : id;
   }
   return out;
};
const readDressPiece = (raw: unknown): DressPiece | null => {
   const o = obj(raw);
   const id = dressId(o?.id);
   const slot = dressSlot(o?.slot);
   const country = (['ph', 'th', 'kh', 'id', 'any'] as const).find((c) => c === o?.country);
   const how = (['free', 'gold', 'buy', 'box'] as const).find((h) => h === o?.how);
   if (!o || !id || !slot || !id.startsWith(`${slot}-`) || !country || !how) return null;
   const price = whole(o.price);
   const gold = whole(o.gold);
   if ((how === 'buy' && !price) || (how === 'gold' && !gold)) return null;
   const sent = Array.isArray(o.colors) ? o.colors : [];
   return {
      id,
      slot,
      country,
      how,
      price: how === 'buy' ? price : null,
      gold: how === 'gold' ? gold : null,
      owned: bool(o.owned),
      colors: (COLOURS[id] ?? []).filter((c) => sent.includes(c))
   };
};
const readOf = (raw: unknown): { n: number; of: number } | null => {
   const o = obj(raw);
   const n = whole(o?.n);
   const of = whole(o?.of);
   return n === null || !of ? null : { n: Math.min(n, of), of };
};
/** my_dress(): {ok:false} / garbage / no piece with a picture = null (the room is closed). */
export const readDress = (raw: unknown): DressState | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const spend = whole(o.to_spend);
   const pieces = (Array.isArray(o.pieces) ? o.pieces : []).map(readDressPiece).filter((p): p is DressPiece => p !== null);
   if (spend === null || !pieces.length) return null;
   const b = obj(o.boxes) ?? {};
   const amount = whole(obj(o.share)?.amount);
   return {
      spend,
      name: str(o.name),
      worn: readWorn(o.worn, o.colors),
      pieces,
      boxes: { waiting: whole(b.waiting) ?? 0, stars: readOf(b.stars), week: readOf(b.week) },
      share: amount ? { amount, done: bool(obj(o.share)?.done) } : null
   };
};
/** Her clothes; a pose is for the photo booth and dresses nobody. */
export const readDressLook = (raw: unknown): DressWorn | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const worn = readWorn(o.worn, o.colors);
   delete worn.pose;
   return worn;
};
export const readDressWear = (raw: unknown): DressWearResult => {
   const o = obj(raw);
   return isOk(o)
      ? { ok: true, worn: readWorn(o.worn, o.colors) }
      : { ok: false, reason: refusal(o, ['off', 'too_fast', 'unknown_piece', 'not_owned', 'unknown_color'] as const) };
};
export const readDressBuy = (raw: unknown, asked: string): DressBuyResult => {
   const o = obj(raw);
   if (isOk(o)) {
      const spend = whole(o.to_spend);
      const price = whole(o.price);
      if (spend === null || price === null) return { ok: false, reason: 'error', need: null };
      return { ok: true, piece: dressId(o.piece) ?? asked, price, spend, repeat: bool(o.repeat) };
   }
   const reason = refusal(o, ['off', 'unknown_piece', 'too_fast', 'not_now', 'owned', 'short'] as const);
   return { ok: false, reason, need: reason === 'short' ? whole(obj(raw)?.need) : null };
};
export const readDressName = (raw: unknown): DressNameResult => {
   const o = obj(raw);
   return isOk(o) ? { ok: true, name: str(o.name) } : { ok: false, reason: refusal(o, ['off', 'too_fast', 'bad_name'] as const) };
};
export const readDressBox = (raw: unknown): DressBoxResult => {
   const o = obj(raw);
   if (!isOk(o)) return { ok: false, reason: refusal(o, ['off', 'too_fast', 'not_now', 'none'] as const) };
   const piece = dressId(o.piece);
   const points = whole(o.points) ?? 0;
   const spend = whole(o.to_spend);
   // (a piece this app has no picture of: read the page again, it is hers)
   return spend === null || (!piece && !points)
      ? { ok: false, reason: 'error' }
      : { ok: true, piece, points, spend, waiting: whole(o.waiting) ?? 0 };
};
export const readDressShare = (raw: unknown): DressShareResult => {
   const o = obj(raw);
   return isOk(o)
      ? { ok: true, paid: whole(o.paid) ?? 0, spend: whole(o.to_spend) }
      : { ok: false, reason: refusal(o, ['off', 'too_fast', 'not_now'] as const) };
};
export const readZooGift = (raw: unknown): ZooGift | null => {
   const o = obj(raw);
   if (!isOk(o)) return null;
   const every = whole(o.every);
   const toGo = whole(o.to_go);
   if (!every || toGo === null) return null;
   const g = obj(o.newest);
   const step = whole(g?.step);
   const usd = whole(g?.usd);
   return {
      every,
      current: whole(o.current) ?? 0,
      toGo,
      gifts: whole(o.gifts) ?? 0,
      newest:
         step && usd
            ? {
                 step,
                 status: g?.status === 'sent' ? 'sent' : 'owed',
                 seen: g?.seen === true,
                 usd,
                 name: typeof g?.name === 'string' && g.name.trim() ? g.name.trim() : null
              }
            : null
   };
};
/** `top-ph_kimona.blue` as the server takes it: the piece, and its colour (null = its own). */
export const splitPiece = (id: string): { piece: string; color: string | null } => {
   const dot = id.indexOf('.');
   return dot < 0 ? { piece: id, color: null } : { piece: id.slice(0, dot), color: id.slice(dot + 1) };
};
/** An outfit as the server takes it. No colours = no second list, so a server of before understands it too. */
const splitOutfit = (outfit: DressWorn) => {
   const p_outfit: Record<string, string> = {};
   const p_colors: Record<string, string> = {};
   for (const [slot, id] of Object.entries(outfit)) {
      const { piece, color } = splitPiece(id);
      p_outfit[slot] = piece;
      if (color) p_colors[slot] = color;
   }
   return Object.keys(p_colors).length ? { p_outfit, p_colors } : { p_outfit };
};

// ── the adapter ──
const call = async (rpc: Rpc, fn: string, args?: Record<string, unknown>): Promise<unknown> => {
   const { data, error } = await withTimeout(Promise.resolve(rpc(fn, args)), PANDESAL_TIMEOUT_MS, `${fn} timeout`);
   if (error) throw error instanceof Error ? error : new Error(`${fn} failed`);
   return data;
};
/** State reads: any failure = null (hidden). */
const read = async <T>(rpc: Rpc, fn: string, parse: (raw: unknown) => T | null): Promise<T | null> => {
   try {
      return parse(await call(rpc, fn));
   } catch {
      return null;
   }
};
/** Actions: any failure = the reader's "error" answer. */
const act = async <T>(rpc: Rpc, fn: string, args: Record<string, unknown> | undefined, parse: (raw: unknown) => T): Promise<T> => {
   try {
      return parse(await call(rpc, fn, args));
   } catch {
      return parse({ ok: false, reason: 'error' });
   }
};

/** screen_event: the most the server keeps (pandesal-fixes, contract delta 7). */
export const EVENT_MAX_BYTES = 500;

export const createPandesalApi = (rpc: Rpc = supabaseRpc): PandesalApi => ({
   summary: () => read(rpc, 'my_pandesal', readSummary),
   bakery: () => read(rpc, 'bakery_shelf', readBakery),
   trade: (item, key) => act(rpc, 'bakery_trade', { p_item: item, p_key: key }, (raw) => readTrade(raw, item)),
   claimPandesal: (id) => act(rpc, 'claim_pandesal', { p_id: id }, readClaimPandesal),
   limitClaims: () => read(rpc, 'my_limit_claims', (raw) => parseLimitClaims(raw)),
   claimLimit: async () => {
      try {
         return readLimitClaim(await call(rpc, 'claim_limit_increase'));
      } catch {
         return { ok: false };
      }
   },
   hub: () => read(rpc, 'hub_state', readHub),
   feed: () => act(rpc, 'feed_moodeng', undefined, readFeed),
   jarSet: (d) => act(rpc, 'repay_jar_set', { p_day: d }, readJarSet),
   jarTick: () => act(rpc, 'repay_jar_tick', undefined, readJarTick),
   lessonWeek: () => act(rpc, 'lesson_week', undefined, readLessonWeek),
   lessonAnswer: (attempt, answers) => act(rpc, 'lesson_answer', { p_attempt: attempt, p_answers: answers }, readLessonAnswer),
   today: () => read(rpc, 'today_state', readToday),
   dailySpin: () => act(rpc, 'daily_spin', undefined, readDailySpin),
   missionUse: () => act(rpc, 'daily_mission_use', undefined, readMissionUse),
   playPrizes: () => read(rpc, 'my_play_prizes', readPlayPrizes),
   wardrobe: () => read(rpc, 'my_wardrobe', readWardrobe),
   wardrobeBuy: (item, key) => act(rpc, 'wardrobe_buy', { p_item: item, p_key: key }, (raw) => readWardrobeBuy(raw, item)),
   roomBuy: (item, key) => act(rpc, 'wardrobe_buy', { p_item: item, p_key: key }, (raw) => readRoomBuy(raw, item)),
   wardrobeWear: (item) => act(rpc, 'wardrobe_wear', { p_item: item }, readWardrobeWear),
   dress: () => read(rpc, 'my_dress', readDress),
   dressLook: () => read(rpc, 'my_dress_look', readDressLook),
   dressWear: (slot, id) => {
      const { piece, color } = id ? splitPiece(id) : { piece: null, color: null };
      return act(rpc, 'dress_wear', { p_slot: slot, p_piece: piece, ...(color ? { p_color: color } : {}) }, readDressWear);
   },
   dressWearAll: (outfit) => act(rpc, 'dress_wear_all', splitOutfit(outfit), readDressWear),
   dressBuy: (piece, key) => act(rpc, 'dress_buy', { p_piece: piece, p_key: key }, (raw) => readDressBuy(raw, piece)),
   dressName: (name) => act(rpc, 'dress_name', { p_name: name }, readDressName),
   dressBox: () => act(rpc, 'dress_box_open', undefined, readDressBox),
   dressShare: () => act(rpc, 'dress_share', undefined, readDressShare),
   zooGift: () => read(rpc, 'my_zoo_gift', readZooGift),
   zooGiftSeen: () => act(rpc, 'zoo_gift_seen', undefined, (raw) => isOk(obj(raw))),
   event: (kind, fields) => {
      // screen_event: at most 2 kB and 60 a minute on the server; dropped quietly on any failure.
      if (!/^[a-z0-9_]{1,40}$/.test(kind)) return;
      const p = { ...(fields ?? {}), kind };
      // The server keeps at most 500 bytes as sent and a fixed list of keys; past its caps it answers ok and drops it.
      if (JSON.stringify(p).length > EVENT_MAX_BYTES) return;
      void Promise.resolve()
         .then(() => withTimeout(Promise.resolve(rpc('screen_event', { p })), PANDESAL_TIMEOUT_MS))
         .catch(() => undefined);
   }
});

/** A fresh key for one intended trade (crypto.randomUUID where it exists). */
export const newTradeKey = (): string => {
   const c = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
   if (c && typeof c.randomUUID === 'function') return c.randomUUID();
   const h = () =>
      Math.floor(Math.random() * 0x10000)
         .toString(16)
         .padStart(4, '0');
   return `${h()}${h()}-${h()}-4${h().slice(1)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${h().slice(1)}-${h()}${h()}${h()}`;
};
