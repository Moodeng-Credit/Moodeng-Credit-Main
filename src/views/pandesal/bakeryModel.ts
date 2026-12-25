// Moodeng's Panaderya: what each screen SHOWS, worked out from the server's answers in one pure place (no React,
// no network). The server decides prices, amounts, caps and whether a trade happens; nothing here changes them.
import { isRaiseAmountHidden } from '@/lib/raiseAmountHidden';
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

/**
 * `hideAmount` (here and below) = switch raise_amount_hidden: how much the limit grows, and how high it can go, show
 * only once it has landed. The price in Pandesal always shows.
 */
export const itemName = (lang: PdlLang, id: ItemId, amount = SHELF_DOLLARS, hideAmount: boolean = isRaiseAmountHidden()): string => {
   if (id === 'limit') return hideAmount ? bt(lang, 'hn_limit') : bt(lang, 'n_limit', { a: money(amount) });
   if (id === 'fee') return bt(lang, 'n_fee', { a: money(amount) });
   return bt(lang, id === 'spin' ? 'n_spin' : 'n_lucky');
};

/** The number painted on the item's art (sign / ticket / tag); null = the art carries no number (the wheel). */
export const itemArtLabel = (id: ItemId, amount = SHELF_DOLLARS, hideAmount: boolean = isRaiseAmountHidden()): string | null =>
   id === 'limit' ? (hideAmount ? '↑' : `+$${money(amount)}`) : id === 'fee' ? `−$${money(amount)}` : id === 'lucky' ? '★' : null;

/** "One lucky try" inside "Trade 25 Pandesal for one lucky try?" */
const midSentence = (name: string) => name.replace(/^(One|Isang)\b/, (word) => word.toLowerCase());

/** "Jan 20" / "Ene 20" from the server's Manila day (YYYY-MM-DD); null when it is not a day. */
const MONTHS: Record<PdlLang, string[]> = {
   en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
   fil: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis']
};
export const dayLabel = (lang: PdlLang, day: string | null | undefined): string | null => {
   const m = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
   if (!m) return null;
   const mi = Number(m[2]) - 1;
   return mi >= 0 && mi < 12 ? `${MONTHS[lang][mi]} ${Number(m[3])}` : null;
};

/**
 * Why an item can't be traded, in one plain line with what to do (the server's reason, plus its finer `why` and
 * return day when it sends them). Account states and private rules stay "Not right now".
 */
export const reasonText = (
   lang: PdlLang,
   it: Pick<BakeryItem, 'reason'> & Partial<Pick<BakeryItem, 'why' | 'backOn' | 'winsCap'>>,
   prize = SHELF_DOLLARS,
   hideAmount: boolean = isRaiseAmountHidden()
): string => {
   if (it.why === 'soon') return bt(lang, 'soon');
   const d = dayLabel(lang, it.backOn);
   switch (it.reason) {
      case 'needs_repay':
         return bt(lang, 'r_repay');
      case 'month_full':
         return d ? bt(lang, 'r_month', { d }) : bt(lang, 'r_monthNext');
      case 'at_top':
         return bt(lang, 'r_top');
      case 'overdue':
         return bt(lang, 'overdue');
      case 'tried_today':
         return bt(lang, 'r_tried');
      default:
         if (it.why === 'wins' && d && it.winsCap)
            return hideAmount ? bt(lang, 'hr_wins', { n: it.winsCap, d }) : bt(lang, 'r_wins', { n: it.winsCap, a: money(prize), d });
         if (it.why === 'have_one') return bt(lang, 'r_haveOne');
         if (it.why === 'monthly' && d) return bt(lang, 'r_monthly', { d });
         return bt(lang, 'notNow');
   }
};

/** The line for a bare reason (no return day known). */
export const reasonLine = (lang: PdlLang, reason: ItemReason | null): string => reasonText(lang, { reason });

/** The order on the shelf: the two that touch borrowing first, then the lucky try (owner, 2026-12-01). */
export const SHELF_ORDER: readonly ItemId[] = ['limit', 'fee', 'lucky'];

export type CardState = 'ok' | 'short' | 'blocked' | 'soon';

/** One featured card on the shelf: art, name, price, one line of why / gap, and ONE purple Trade button when it can be traded. */
export type CardView = {
   id: ItemId;
   state: CardState;
   name: string;
   art: string | null;
   /** null = no price tag (at the top of their limit). */
   price: number | null;
   /** What the item does, for the ones whose name does not say it all. */
   explain: string | null;
   monthLine: string | null;
   pips: { filled: number; total: number } | null;
   /** "N more on-time payments" under a short +$1, only when close. */
   reachLine: string | null;
   /** Why it can't be traded now ("Coming soon" while it is not live). Null when it can, or when only short. */
   status: string | null;
   /** Short: "You have 13 · need 17 more" and a bar of have / price. */
   gap: { line: string; have: number; price: number } | null;
   tradable: boolean;
   /** Faded art: can't be traded right now (refused or not live yet). */
   dim: boolean;
};

export const cardView = (s: BakeryState, item: BakeryItem, lang: PdlLang, hideAmount: boolean = isRaiseAmountHidden()): CardView => {
   const prize = givesOf(s, 'limit');
   const amount = item.gives ?? SHELF_DOLLARS;
   const soon = !item.available && item.why === 'soon';
   const state: CardState = soon ? 'soon' : !item.available ? 'blocked' : item.canAfford ? 'ok' : 'short';
   // The month's cap says how far the limit can go: left out while raises are hidden.
   const month = item.id === 'limit' && !soon && !hideAmount ? s.month : null;
   const pays = s.hint;
   return {
      id: item.id,
      state,
      name: itemName(lang, item.id, amount, hideAmount),
      art: itemArtLabel(item.id, amount, hideAmount),
      price: item.reason === 'at_top' ? null : item.price,
      explain:
         item.id === 'fee'
            ? bt(lang, 'x_fee', { a: money(amount) })
            : item.id === 'lucky'
              ? hideAmount
                 ? bt(lang, 'hx_lucky')
                 : bt(lang, 'x_lucky', { a: money(prize) })
              : null,
      monthLine: month ? bt(lang, 'month', { u: money(month.used), c: money(month.cap) }) : null,
      pips: month && month.cap <= 12 ? { filled: month.used, total: month.cap } : null,
      reachLine:
         state === 'short' && item.id === 'limit' && pays !== null && pays > 0 && pays <= REACH_PAYMENTS
            ? pays === 1
               ? bt(lang, 'pay1')
               : bt(lang, 'payN', { n: pays })
            : null,
      status: state === 'blocked' || state === 'soon' ? reasonText(lang, item, prize, hideAmount) : null,
      gap:
         // The gap shows whenever they don't have enough, also next to a "Coming soon" / why line (the owner's 13 of 30).
         !item.canAfford && item.need > 0 && item.reason !== 'at_top'
            ? { line: bt(lang, 'gap', { h: s.spend, n: item.need }), have: Math.max(0, Math.min(s.spend, item.price)), price: item.price }
            : null,
      tradable: state === 'ok',
      // Only a card that can't be traded right now is faded (its art); a short one shows its progress instead.
      dim: state === 'blocked' || state === 'soon'
   };
};

/**
 * The shelf's cards in shelf order. The Moo-Spin is retired for borrowers (spec 6s): never shown, whatever an
 * older server sends. An item the server says this person can NEVER buy (why 'never') is hidden.
 */
export const shelfCards = (s: BakeryState, lang: PdlLang, hideAmount: boolean = isRaiseAmountHidden()): CardView[] =>
   SHELF_ORDER.map((id) => itemById(s, id))
      .filter((it): it is BakeryItem => it !== null && !(!it.available && it.why === 'never'))
      .map((it) => cardView(s, it, lang, hideAmount));

/** Can this item be picked? The server's own shelf answer; the trade call checks again. */
export const canPick = (s: BakeryState, id: ItemId): { ok: true } | { ok: false; reason: TradeRefusal; need: number | null } => {
   const item = itemById(s, id);
   if (!item) return { ok: false, reason: 'unknown_item', need: null };
   if (!item.available) return { ok: false, reason: item.reason ?? 'not_now', need: null };
   if (!item.canAfford) return { ok: false, reason: 'short', need: item.need };
   return { ok: true };
};

export type CounterView = { title: string; price: number; button: string; hint: string; left: string; art: string | null };
export const counterView = (
   s: BakeryState,
   id: ItemId,
   armed: boolean,
   lang: PdlLang,
   hideAmount: boolean = isRaiseAmountHidden()
): CounterView | null => {
   const item = itemById(s, id);
   if (!item) return null;
   return {
      title: bt(lang, 'ask', {
         n: item.price,
         item:
            id === 'limit' && hideAmount
               ? bt(lang, 'hn_limitAsk')
               : midSentence(itemName(lang, id, item.gives ?? SHELF_DOLLARS, hideAmount))
      }),
      price: item.price,
      art: itemArtLabel(id, item.gives ?? SHELF_DOLLARS, hideAmount),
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
   | { kind: 'lucky_miss'; say: string }
   | { kind: 'lucky_claim'; say: string; button: string; amount: number }
   | { kind: 'lucky_won'; say: string; limit: number | null };

export const doneView = (
   res: Extract<TradeResult, { ok: true }>,
   before: BakeryState,
   lang: PdlLang,
   hideAmount: boolean = isRaiseAmountHidden()
): DoneView => {
   // Their new limit shows (it has landed); how high it can still go does not.
   const top = hideAmount ? null : before.top;
   const r = res.result;
   if (r?.item === 'limit')
      return {
         kind: 'limit',
         say: bt(lang, 'd_limit'),
         from: before.limit,
         to: r.newLimit,
         of: top !== null ? bt(lang, 'of', { l: money(r.newLimit), c: money(top) }) : null,
         top
      };
   if (r?.item === 'fee') return { kind: 'fee', say: bt(lang, 'd_fee', { a: money(r.amount) }), art: itemArtLabel('fee', r.amount) ?? '' };
   if (r?.item === 'lucky') {
      const l = r.lucky;
      if (!l.won) return { kind: 'lucky_miss', say: bt(lang, 'luckyMiss') };
      const amount = l.amount ?? SHELF_DOLLARS;
      if (l.outcome === 'claim')
         return {
            kind: 'lucky_claim',
            say: hideAmount ? bt(lang, 'hLuckyWon') : bt(lang, 'luckyWon', { a: money(amount) }),
            button: hideAmount ? bt(lang, 'hClaimLimit') : bt(lang, 'claimLimit', { a: money(amount) }),
            amount
         };
      if (l.outcome === 'banked')
         return { kind: 'lucky_won', say: hideAmount ? bt(lang, 'hLuckyKept') : bt(lang, 'luckyKept', { a: money(amount) }), limit: null };
      return { kind: 'lucky_won', say: bt(lang, 'luckyWon', { a: money(amount) }), limit: l.limit };
   }
   if (res.item === 'spin' || r?.item === 'spin') return { kind: 'spin', say: bt(lang, 'd_spin') };
   if (res.item === 'limit') return { kind: 'limit', say: bt(lang, 'd_limit'), from: before.limit, to: before.limit, of: null, top };
   if (res.item === 'fee') return { kind: 'fee', say: bt(lang, 'd_fee', { a: money(SHELF_DOLLARS) }), art: itemArtLabel('fee') ?? '' };
   return { kind: 'lucky_miss', say: bt(lang, 'luckyMiss') };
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
      case 'overdue':
         return reasonText(lang, { reason });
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

/** One row of "How to bake more": `to` = the row opens that page (the games, the hub). */
export type EarnRow = { key: string; label: string; amount: number | null; to: string | null };

/**
 * "How to bake more": the real numbers from the server: what the points rules give (bakery_shelf().awards),
 * the fiesta games' daily cap and the feeding reward (bakery_shelf().earn, only while that part is on for
 * them). A row whose number the server did not send is left out: nothing here is a hard-coded amount.
 */
export const earnRows = (s: BakeryState, lang: PdlLang): EarnRow[] => {
   const a = s.awards;
   const rows: EarnRow[] = [];
   if (a.onTime) rows.push({ key: 'on_time', label: bt(lang, 'e1'), amount: a.onTime, to: null });
   if (a.streak3) rows.push({ key: 'streak_3', label: bt(lang, 'e2', { n: 3 }), amount: a.streak3, to: null });
   if (a.streak5) rows.push({ key: 'streak_5', label: bt(lang, 'e2', { n: 5 }), amount: a.streak5, to: null });
   if (a.streak10) rows.push({ key: 'streak_10', label: bt(lang, 'e2', { n: 10 }), amount: a.streak10, to: null });
   const g = s.earn?.games;
   if (g) rows.push({ key: 'games', label: bt(lang, 'e_games', { n: g.dailyCap }), amount: null, to: '/play' });
   const f = s.earn?.feed;
   if (f) rows.push({ key: 'feed', label: bt(lang, 'e_feed', { n: f.every }), amount: f.amount, to: '/while-you-wait' });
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
      spendOn: summary.on.spend,
      spend: shelf?.spend ?? summary.spend ?? 0,
      limitReady: Boolean(bakery && limit && limit.available && limit.canAfford),
      rewardWaiting: bakery && summary.claims.length > 0
   };
};

/** The dashboard's basket chip (null = not drawn). */
export const chipView = (e: EntryState | null, lang: PdlLang, hideAmount: boolean = isRaiseAmountHidden()) => {
   if (!e || !e.bakery) return null;
   const badgeKind = e.rewardWaiting ? ('claim' as const) : e.limitReady ? ('ready' as const) : null;
   return {
      label: bt(lang, 'chip', { n: e.spend }),
      aria: bt(lang, 'chipAria', { n: e.spend }),
      badge:
         badgeKind === 'claim'
            ? bt(lang, 'claimBadge')
            : badgeKind === 'ready'
              ? hideAmount
                 ? bt(lang, 'hReady')
                 : bt(lang, 'ready', { a: money(e.limitStep) })
              : null,
      badgeKind
   };
};
