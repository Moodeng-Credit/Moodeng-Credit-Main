// Moodeng's Panaderya: what each screen SHOWS, worked out from the server's answers in one pure place (no React,
// no network). The server decides prices, amounts, caps and whether a trade happens; nothing here changes them.
import { bt, money, type PdlLang } from '@/views/pandesal/strings';
import type {
   BakeryItem,
   BakeryState,
   EntryState,
   ItemId,
   ItemReason,
   PandesalClaim,
   PandesalSummary,
   TradeRefusal,
   TradeResult
} from '@/views/pandesal/types';

/** Show "N more on-time payments" under the +$1 only when it is this close (a display choice, not a rule). */
export const REACH_PAYMENTS = 3;
/** The basket shows one roll per this many Pandesal, at most MAX_ROLLS (a picture only). */
export const ROLLS_PER_SPRITE = 12;
export const MAX_ROLLS = 8;
/** Hold-to-trade length (the prototype's). */
export const HOLD_MS = 1100;
/** Used only when an answer leaves out an item's `gives` (the spec's $1, 6n); the server's number wins. */
export const SHELF_DOLLARS = 1;
/** Dollars a +$ / fee item gives, from the shelf (bakery_shelf items[].gives). */
export const givesOf = (s: BakeryState | null, id: ItemId): number => (s ? (itemById(s, id)?.gives ?? SHELF_DOLLARS) : SHELF_DOLLARS);

export const rollSprites = (n: number) => (n <= 0 ? 0 : Math.min(MAX_ROLLS, Math.ceil(n / ROLLS_PER_SPRITE)));

export const itemById = (s: BakeryState, id: ItemId): BakeryItem | null => s.items.find((it) => it.id === id) ?? null;

export const itemName = (lang: PdlLang, id: ItemId, amount = SHELF_DOLLARS): string => {
   if (id === 'limit') return bt(lang, 'n_limit', { a: money(amount) });
   if (id === 'fee') return bt(lang, 'n_fee', { a: money(amount) });
   return bt(lang, id === 'spin' ? 'n_spin' : 'n_lucky');
};

/** The number painted on the item's art (sign / ticket / tag); null = the art carries no number (the wheel). */
export const itemArtLabel = (id: ItemId, amount = SHELF_DOLLARS): string | null =>
   id === 'limit' ? `+$${money(amount)}` : id === 'fee' ? `−$${money(amount)}` : id === 'lucky' ? '★' : null;

/** The line an unavailable item shows instead of its button. */
export const reasonLine = (lang: PdlLang, reason: ItemReason | null): string => {
   switch (reason) {
      case 'month_full':
         return bt(lang, 'backNext');
      case 'at_top':
         return bt(lang, 'top');
      case 'needs_repay':
         return bt(lang, 'locked');
      case 'tried_today':
         return bt(lang, 'triedToday');
      default:
         return bt(lang, 'notNow');
   }
};

export type HeroState = 'ok' | 'short' | 'month_full' | 'at_top' | 'locked' | 'not_now';

export type HeroView = {
   state: HeroState;
   name: string;
   art: string | null;
   monthLine: string | null;
   pips: { filled: number; total: number } | null;
   reachLine: string | null;
   price: number | null;
   note: string | null;
   sub: string | null;
   /** The one purple button on the card (null = no button). */
   button: { kind: 'pick' | 'how'; label: string } | null;
   dim: boolean;
};

export const heroState = (item: BakeryItem): HeroState => {
   if (!item.available) {
      if (item.reason === 'needs_repay') return 'locked';
      if (item.reason === 'at_top') return 'at_top';
      if (item.reason === 'month_full') return 'month_full';
      return 'not_now';
   }
   return item.canAfford ? 'ok' : 'short';
};

export const heroView = (s: BakeryState, lang: PdlLang): HeroView | null => {
   const item = itemById(s, 'limit');
   if (!item) return null;
   const state = heroState(item);
   const month = s.month;
   const pips = month && month.cap <= 12 ? { filled: month.used, total: month.cap } : null;
   const step = item.gives ?? SHELF_DOLLARS;
   const base: HeroView = {
      state,
      name: itemName(lang, 'limit', step),
      art: itemArtLabel('limit', step),
      monthLine: month ? bt(lang, 'month', { u: money(month.used), c: money(month.cap) }) : null,
      pips,
      reachLine: null,
      price: item.price,
      note: null,
      sub: null,
      button: null,
      dim: false
   };
   switch (state) {
      case 'locked':
         return { ...base, price: null, dim: true, note: reasonLine(lang, 'needs_repay') };
      case 'at_top':
         return { ...base, price: null, note: bt(lang, 'top'), sub: bt(lang, 'topSub') };
      case 'month_full':
         // Decision (a): no saving for next month. Nothing is taken; the item says when it comes back.
         return { ...base, dim: true, sub: bt(lang, 'monthFull'), note: bt(lang, 'backNext') };
      case 'not_now':
         return { ...base, dim: true, note: bt(lang, 'notNow') };
      case 'short': {
         const pays = s.hint;
         return {
            ...base,
            dim: true,
            reachLine:
               pays !== null && pays > 0 && pays <= REACH_PAYMENTS ? (pays === 1 ? bt(lang, 'pay1') : bt(lang, 'payN', { n: pays })) : null,
            note: bt(lang, 'more', { n: item.need }),
            button: { kind: 'how', label: bt(lang, 'how') }
         };
      }
      default:
         return { ...base, button: { kind: 'pick', label: bt(lang, 'get', { a: money(step) }) } };
   }
};

export type SmallView = {
   id: ItemId;
   name: string;
   art: string | null;
   price: number;
   line: string | null;
   dim: boolean;
   pickable: boolean;
};
export const smallViews = (s: BakeryState, lang: PdlLang): SmallView[] =>
   s.items
      // The Moo-Spin is retired for borrowers (spec 6s): never on the shelf, whatever an older server sends.
      .filter((it) => it.id !== 'limit' && it.id !== 'spin')
      .map((it) => ({
         id: it.id,
         name: itemName(lang, it.id, it.gives ?? SHELF_DOLLARS),
         art: itemArtLabel(it.id, it.gives ?? SHELF_DOLLARS),
         price: it.price,
         line: !it.available ? reasonLine(lang, it.reason) : !it.canAfford ? bt(lang, 'more', { n: it.need }) : null,
         dim: !it.available || !it.canAfford,
         // A short item still answers a tap (the kind "N more to go" bubble); an unavailable one does not.
         pickable: it.available
      }));

/** Can this item be picked? The server's own shelf answer; the trade call checks again. */
export const canPick = (s: BakeryState, id: ItemId): { ok: true } | { ok: false; reason: TradeRefusal; need: number | null } => {
   const item = itemById(s, id);
   if (!item) return { ok: false, reason: 'unknown_item', need: null };
   if (!item.available) return { ok: false, reason: item.reason ?? 'not_now', need: null };
   if (!item.canAfford) return { ok: false, reason: 'short', need: item.need };
   return { ok: true };
};

export type CounterView = { title: string; price: number; button: string; hint: string; left: string; art: string | null };
export const counterView = (s: BakeryState, id: ItemId, armed: boolean, lang: PdlLang): CounterView | null => {
   const item = itemById(s, id);
   if (!item) return null;
   return {
      title: itemName(lang, id, item.gives ?? SHELF_DOLLARS),
      price: item.price,
      art: itemArtLabel(id, item.gives ?? SHELF_DOLLARS),
      button: bt(lang, 'trade', { n: item.price }),
      hint: bt(lang, armed ? 'again' : 'hold'),
      left: bt(lang, 'left', { n: Math.max(0, s.spend - item.price) })
   };
};

/** What the done screen shows after a trade the server accepted. */
export type DoneView =
   | { kind: 'limit'; say: string; from: number; to: number; of: string | null; top: number | null }
   | { kind: 'spin'; say: string }
   | { kind: 'fee'; say: string; art: string }
   | { kind: 'lucky_miss'; say: string; bar: { have: number; need: number } | null }
   | { kind: 'lucky_claim'; say: string; button: string; amount: number }
   | { kind: 'lucky_won'; say: string; limit: number | null };

export const doneView = (res: Extract<TradeResult, { ok: true }>, before: BakeryState, lang: PdlLang): DoneView => {
   const r = res.result;
   if (r?.item === 'limit')
      return {
         kind: 'limit',
         say: bt(lang, 'd_limit'),
         from: before.limit,
         to: r.newLimit,
         of: before.top !== null ? bt(lang, 'of', { l: money(r.newLimit), c: money(before.top) }) : null,
         top: before.top
      };
   if (r?.item === 'fee') return { kind: 'fee', say: bt(lang, 'd_fee', { a: money(r.amount) }), art: itemArtLabel('fee', r.amount) ?? '' };
   if (r?.item === 'lucky') {
      const l = r.lucky;
      if (!l.won)
         return {
            kind: 'lucky_miss',
            say: bt(lang, 'luckyMiss'),
            bar: l.notches !== null && l.notchesFor ? { have: Math.min(l.notches, l.notchesFor), need: l.notchesFor } : null
         };
      const amount = l.amount ?? SHELF_DOLLARS;
      if (l.outcome === 'claim')
         return {
            kind: 'lucky_claim',
            say: bt(lang, 'luckyWon', { a: money(amount) }),
            button: bt(lang, 'claimLimit', { a: money(amount) }),
            amount
         };
      if (l.outcome === 'banked') return { kind: 'lucky_won', say: bt(lang, 'luckyKept', { a: money(amount) }), limit: null };
      return { kind: 'lucky_won', say: bt(lang, 'luckyWon', { a: money(amount) }), limit: l.limit };
   }
   if (res.item === 'spin' || r?.item === 'spin') return { kind: 'spin', say: bt(lang, 'd_spin') };
   if (res.item === 'limit')
      return { kind: 'limit', say: bt(lang, 'd_limit'), from: before.limit, to: before.limit, of: null, top: before.top };
   if (res.item === 'fee') return { kind: 'fee', say: bt(lang, 'd_fee', { a: money(SHELF_DOLLARS) }), art: itemArtLabel('fee') ?? '' };
   return { kind: 'lucky_miss', say: bt(lang, 'luckyMiss'), bar: null };
};

/** The bubble when a trade or a pick is refused (no points taken). */
export const refusalSay = (lang: PdlLang, reason: TradeRefusal, need: number | null): string => {
   switch (reason) {
      case 'short':
         return need && need > 0 ? bt(lang, 'kind', { n: need }) : bt(lang, 'bake');
      case 'month_full':
      case 'at_top':
      case 'needs_repay':
      case 'tried_today':
      case 'not_now':
         return reasonLine(lang, reason);
      case 'overdue':
         return bt(lang, 'overdue');
      case 'off':
         return bt(lang, 'closed');
      default:
         return bt(lang, 'failed');
   }
};

/** The speech bubble over the stall. */
export const stallSay = (s: BakeryState, lang: PdlLang, tip: string | null): string => {
   if (tip) return tip;
   const cheapest = s.items.reduce((m, it) => Math.min(m, it.price), Number.POSITIVE_INFINITY);
   return bt(lang, Number.isFinite(cheapest) && s.spend < cheapest ? 'helloPoor' : 'hello');
};

/**
 * "How to bake more": what the existing points rules really give (bakery_shelf().awards); games give luck,
 * never Pandesal (spec 6d). A row whose amount the server did not send is left out.
 */
export const earnRows = (s: BakeryState, lang: PdlLang): { label: string; amount: number; zero: boolean }[] => {
   const a = s.awards;
   const rows: { label: string; amount: number; zero: boolean }[] = [];
   if (a.onTime) rows.push({ label: bt(lang, 'e1'), amount: a.onTime, zero: false });
   if (a.streak3) rows.push({ label: bt(lang, 'e2', { n: 3 }), amount: a.streak3, zero: false });
   if (a.streak5) rows.push({ label: bt(lang, 'e2', { n: 5 }), amount: a.streak5, zero: false });
   if (a.streak10) rows.push({ label: bt(lang, 'e2', { n: 10 }), amount: a.streak10, zero: false });
   rows.push({ label: bt(lang, 'e3'), amount: 0, zero: true });
   return rows;
};

export const rewardSay = (c: PandesalClaim, lang: PdlLang): string => {
   const m = /^streak_(\d+)$/.exec(c.kind);
   if (m) return bt(lang, 'claimSay', { n: Number(m[1]) });
   if (c.kind === 'first_on_time') return bt(lang, 'claimSayFirst');
   if (c.kind === 'feed_7') return bt(lang, 'claimSayFeed');
   if (c.kind === 'invite_friend') return bt(lang, 'claimSayInvite');
   if (c.kind === 'invite_card') return bt(lang, 'claimSayCard');
   return bt(lang, 'claimSayAny');
};

/** Entry-point state from my_pandesal (+ the shelf for "+$1 ready"). Hidden unless spending AND the bakery are on. */
export const entryFrom = (summary: PandesalSummary | null, shelf: BakeryState | null): EntryState | null => {
   if (!summary) return null;
   const bakery = summary.on.spend && summary.on.bakery && summary.spend !== null;
   const limit = shelf ? itemById(shelf, 'limit') : null;
   return {
      limitStep: limit?.gives ?? SHELF_DOLLARS,
      earned: summary.earned,
      rewardsMode: summary.rewardsMode,
      vouchersLeft: summary.vouchersLeft,
      claims: summary.claims,
      awards: shelf?.awards ?? null,
      ...(summary.rewardAmounts !== undefined ? { rewardAmounts: summary.rewardAmounts } : {}),
      ...(summary.cutoverAt ? { cutoverAt: summary.cutoverAt } : {}),
      bakery,
      hub: summary.on.hub,
      games: summary.on.spend && summary.on.games,
      playsLeft: summary.playsLeft ?? null,
      spend: shelf?.spend ?? summary.spend ?? 0,
      limitReady: Boolean(bakery && limit && limit.available && limit.canAfford),
      rewardWaiting: bakery && summary.claims.length > 0
   };
};

/** The dashboard's basket chip (null = not drawn). */
export const chipView = (e: EntryState | null, lang: PdlLang) => {
   if (!e || !e.bakery) return null;
   const badgeKind = e.rewardWaiting ? ('claim' as const) : e.limitReady ? ('ready' as const) : null;
   return {
      label: bt(lang, 'chip', { n: e.spend }),
      aria: bt(lang, 'chipAria', { n: e.spend }),
      badge: badgeKind === 'claim' ? bt(lang, 'claimBadge') : badgeKind === 'ready' ? bt(lang, 'ready', { a: money(e.limitStep) }) : null,
      badgeKind
   };
};
