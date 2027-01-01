// Moodeng's Panaderya (spec 6n/6o/6p) and the "While you wait" hub (spec 6q): the shapes the screens use.
// They follow the server contract (scratchpad pandesal-contract.md v1, 2026-11-30): api.ts reads the RPC answers
// into these shapes, mockApi.ts fakes them for tests and the harness. Every number comes from the server; the
// screens never work out a price, an amount, a cap or a chance themselves.

export type ItemId = 'limit' | 'spin' | 'lucky' | 'fee';
export const ITEM_IDS: readonly ItemId[] = ['limit', 'spin', 'lucky', 'fee'];

/** Why an item can't be traded now (bakery_shelf items[].reason). The price is separate (canAfford / need). */
export type ItemReason = 'month_full' | 'at_top' | 'needs_repay' | 'tried_today' | 'overdue' | 'not_now';

/**
 * A finer word for a refusal (bakery_shelf items[].why, migration 20261201163000; display only). 'soon' = not
 * live yet (limit raises before the ladder opens, fee discount switched off); 'never' = this person can never
 * buy it (the screen hides it); 'wins' = the lucky try's monthly wins are used; 'have_one' / 'monthly' = the
 * fee coupon. Missing on an older server.
 */
export type ItemWhy = 'soon' | 'never' | 'wins' | 'have_one' | 'monthly';

/** `gives`: what one trade gives (bakery_shelf items[].gives): dollars for limit / fee, a count for spin / lucky. */
export type BakeryItem = {
   id: ItemId;
   price: number;
   canAfford: boolean;
   need: number;
   available: boolean;
   reason: ItemReason | null;
   gives: number | null;
   /** 20261201163000 (absent on an older server). */
   why?: ItemWhy | null;
   /** The Manila day (YYYY-MM-DD) it comes back, when known. */
   backOn?: string | null;
   /** The lucky try: how many lucky +$1s 30 days allow. */
   winsCap?: number | null;
};

/** The real rates for "How to bake more" (bakery_shelf().earn; null = that part is off for them). */
export type EarnRates = { games: { dailyCap: number } | null; feed: { every: number; amount: number } | null };

/** What the existing points rules really give (bakery_shelf().awards), for "How to bake more". */
export type Awards = { onTime: number | null; streak3: number | null; streak5: number | null; streak10: number | null };

export type MonthRoom = { used: number; cap: number };

export type BakeryState = {
   earned: number;
   spend: number;
   /** In shelf order, with server prices. */
   items: BakeryItem[];
   /** null = no monthly rule: no "This month" strip. */
   month: MonthRoom | null;
   limit: number;
   /** null = unknown: no "Your top". */
   top: number | null;
   /** On-time payments still needed to afford the +$1 (0 = affordable, null = unknown). */
   hint: number | null;
   awards: Awards;
   /** bakery_shelf().earn (absent on an older server: only the awards rows are shown). */
   earn?: EarnRates;
};

/** The full refusal list a bakery trade can answer. */
export type TradeRefusal =
   | 'off'
   | 'unknown_item'
   | 'short'
   | 'month_full'
   | 'at_top'
   | 'needs_repay'
   | 'tried_today'
   | 'not_now'
   | 'overdue'
   | 'too_fast'
   | 'error';

export type LuckyResult =
   // The server's notches / notches_for / sure / sure_needs_repay are ignored (the sure bar is gone, 2026-12-06).
   | { won: false; luck: number | null }
   | {
        won: true;
        luck: number | null;
        outcome: 'claim' | 'limit' | 'banked';
        amount: number | null;
        limit: number | null;
     };

export type TradeResultBody =
   | { item: 'limit'; amount: number; newLimit: number; month: MonthRoom | null }
   | { item: 'spin'; spinsReady: number }
   | { item: 'lucky'; lucky: LuckyResult }
   | { item: 'fee'; amount: number };

export type TradeResult =
   | { ok: true; item: ItemId; price: number; earned: number; spend: number; result: TradeResultBody | null; repeat: boolean }
   | { ok: false; reason: TradeRefusal; need: number | null };

/** A reward that arrives as Pandesal and waits for a "Claim" tap (my_pandesal().claims). */
export type ClaimKind =
   | 'first_on_time'
   | 'streak_3'
   | 'streak_5'
   | 'tier_prime'
   | 'tier_apex'
   | 'spin_prize'
   | 'feed_7'
   /** invite_reward = pandesal (20261201120000): a friend who paid on time; a full Shark Fighter Card. */
   | 'invite_friend'
   | 'invite_card'
   | 'other';
/** spinId: for a Moo-Spin prize, the spin it belongs to (my_pandesal().claims[].spin_id). */
export type PandesalClaim = { id: string; kind: ClaimKind; amount: number; createdAt?: string | null; spinId?: string | null };

export type OnSwitches = { spend: boolean; bakery: boolean; caps: boolean; games: boolean; hub: boolean };

export type PandesalSummary = {
   earned: number;
   /** null = spending is off for them. */
   spend: number | null;
   claims: PandesalClaim[];
   claimsTotal: number;
   on: OnSwitches;
   /** 'pandesal' = rewards that used to be vouchers arrive as Pandesal to claim. */
   rewardsMode: 'vouchers' | 'pandesal';
   /** Reward names still honoured as vouchers for this person (e.g. 'spin_win'). */
   vouchersLeft: string[];
   /**
    * my_pandesal().reward_amounts (migration 20261201090000): what each reward that replaced a voucher gives. Null =
    * an older server (screens then show "Pandesal" with no number). `grow`: the growth rewards by the Pandesal earned
    * they need ({200: 50, 400: 75}).
    */
   rewardAmounts?: RewardAmounts | null;
   /** my_pandesal().voucher_cutover_at: their own cutover (a Moo-Spin prize won before it is still a voucher). */
   cutoverAt?: string | null;
   /** my_pandesal().notice: a bought Moo-Spin refunded after the retirement (shown for 30 days). */
   notice?: { kind: 'moo_spin_refund'; amount: number } | null;
   /** my_pandesal().games.plays_left: fiesta plays left today (sent only while the games switch is on; null = not sent). */
   playsLeft?: number | null;
};

/** `spin`: the Moo-Spin prizes in Pandesal by prize ({grab100: 50, food50: 25, locked50: 25}). */
export type RewardAmounts = {
   byStep: Partial<Record<number, number>>;
   grow: Partial<Record<number, number>>;
   spin?: Partial<Record<string, number>>;
};

export type ClaimPandesalResult =
   | { ok: true; claimed: number; already: boolean; earned: number; spend: number }
   | { ok: false; reason: 'off' | 'not_found' | 'overdue' | 'not_now' | 'error' };

export type FeedDay = { day: string; fed: boolean };
export type HubFeed = {
   streak: number;
   best: number;
   fedToday: boolean;
   week: FeedDay[];
   every: number | null;
   toMilestone: number | null;
   milestoneAmount: number | null;
};
export type HubJar = {
   loanId: string;
   dueDay: string;
   firstDay: string;
   /** What they repay, in USDC dollars. */
   total: number;
   plannedDay: string | null;
   weeks: number;
   ticks: number;
   tickedThisWeek: boolean;
   full: boolean;
};
export type HubLesson = { doneThisWeek: boolean; passedThisWeek: boolean; triesLeft: number };
export type HubPlay = { daysThisWeek: number; playsLeftToday: number; target: number | null };
export type HubBoard = { rank: number; of: number | null };

/** hub_state(). Parts are null when the server sends none (no open loan, not on the board yet). Its `sure` is ignored. */
export type HubState = {
   feed: HubFeed | null;
   limitClaims: { count: number; total: number };
   pandesal: { earned: number; spend: number | null; claims: number; claimsTotal: number };
   jar: HubJar | null;
   lesson: HubLesson | null;
   play: HubPlay | null;
   luck: 1 | 2 | 3 | null;
   board: HubBoard | null;
   /** The usable limit and their top (null = not sent). */
   limit: { now: number; top: number | null } | null;
   on: OnSwitches;
};

export type FeedResult =
   | { ok: true; already: boolean; streak: number; best: number; milestone: { claimId: string; amount: number } | null }
   | { ok: false; reason: 'off' | 'not_now' | 'error' };

export type JarSetResult = { ok: true; jar: HubJar | null } | { ok: false; reason: 'off' | 'no_loan' | 'bad_day' | 'error' };
export type JarTickResult =
   | { ok: true; already: boolean; ticks: number; weeks: number; full: boolean }
   | { ok: false; reason: 'off' | 'no_loan' | 'no_plan' | 'error' };

export type LessonQuestion = { id: number; question: string; options: string[] };
export type LessonWeek =
   | { ok: true; done: false; attempt: string; questions: LessonQuestion[] }
   | { ok: true; done: true; passed: boolean }
   | { ok: false; reason: 'off' | 'not_available' | 'tries_used' | 'too_fast' | 'error' };
export type LessonAnswerResult =
   | { ok: true; passed: boolean; luck: number | null; triesLeft: number | null }
   | { ok: false; reason: 'off' | 'not_found' | 'error' };

/** Raises waiting for "Claim" (existing my_limit_claims): `sureWaiting` = one of them is the sure-path +$1. */
export type LimitClaimsInfo = { total: number; sureWaiting: boolean };

/** The "Claim +$X" for an earned raise (existing claim_limit_increase). */
export type LimitClaimResult = { ok: true; claimed: number; newLimit: number } | { ok: false };

/** Entry-point state for the dashboard / paid screen / limit card / lost spin (cheap reads, hidden on failure). */
export type EntryState = {
   bakery: boolean;
   hub: boolean;
   spend: number;
   /** The +$1 item can be traded right now (available and affordable). */
   limitReady: boolean;
   /** A Pandesal reward waits for its Claim tap. */
   rewardWaiting: boolean;
   /** What the +$ item gives, in dollars. */
   limitStep: number;
   /** "Pandesal earned" (the dashboard hero's number). */
   earned: number;
   /** my_pandesal().rewards_mode: 'pandesal' = streak / spin rewards arrive as Pandesal to claim. */
   rewardsMode: 'vouchers' | 'pandesal';
   vouchersLeft: string[];
   /** Rewards waiting for "Claim N Pandesal". */
   claims: PandesalClaim[];
   /** The real award amounts (from the shelf; null while the bakery is off). */
   awards: Awards | null;
   /** my_pandesal().reward_amounts (null = not sent by this server). */
   rewardAmounts?: RewardAmounts | null;
   cutoverAt?: string | null;
   /** The fiesta games are on for them (spending AND my_pandesal().on.games, as /play itself reads it). */
   games?: boolean;
   /** Fiesta plays left today (my_pandesal().games.plays_left); null = not known. */
   playsLeft?: number | null;
   /** my_pandesal().on.spend: the spendable balance (and with it the Today card) is on for them. */
   spendOn?: boolean;
};

/**
 * Everything the screens ask the server. The real adapter (api.ts) calls the contract RPCs; the mock (mockApi.ts)
 * mirrors the prototypes. The contract defines no event / telemetry RPC, so there is none here: the server
 * records every trade, claim, feed, jar tick and lesson answer itself.
 */
export interface PandesalApi {
   summary(): Promise<PandesalSummary | null>;
   bakery(): Promise<BakeryState | null>;
   /** `key`: one fresh uuid per intended trade; the same key again never trades twice (contract CHANGES 26). */
   trade(item: ItemId, key: string): Promise<TradeResult>;
   claimPandesal(id: string): Promise<ClaimPandesalResult>;
   limitClaims(): Promise<LimitClaimsInfo | null>;
   claimLimit(): Promise<LimitClaimResult>;
   hub(): Promise<HubState | null>;
   feed(): Promise<FeedResult>;
   jarSet(day: string): Promise<JarSetResult>;
   jarTick(): Promise<JarTickResult>;
   lessonWeek(): Promise<LessonWeek>;
   lessonAnswer(attempt: string, answers: number[]): Promise<LessonAnswerResult>;
   /** Moodeng's wardrobe (my_wardrobe): null = off, failed, or not deployed yet (the shelf is hidden). */
   wardrobe(): Promise<WardrobeState | null>;
   /** `key`: one fresh uuid per intended purchase; the same key again never charges twice. */
   wardrobeBuy(item: WardrobeId, key: string): Promise<WardrobeBuyResult>;
   /** One thing for Moodeng's room (wardrobe_buy with a room id): the same rules and request key as an outfit. */
   roomBuy(item: RoomId, key: string): Promise<RoomBuyResult>;
   /** null = no outfit. */
   wardrobeWear(item: WardrobeId | null): Promise<WardrobeWearResult>;
   /** Measurement (screen_event): fire and forget, never throws, never blocks. */
   event(kind: string, fields?: Record<string, unknown>): void;
   /** The Today card (today_state, 20261201190000). Optional: older stand-ins have none (the card then hides). */
   today?(): Promise<TodayState | null>;
   /** One daily / extra Pandesal spin, drawn on the server (daily_spin). */
   dailySpin?(): Promise<DailySpinResult>;
   /** The weekly mission's lucky try (daily_mission_use). */
   missionUse?(): Promise<MissionUseResult>;
   /** What playing earned her (my_play_prizes, 20270102130000). Optional: older stand-ins have none (no second shelf). */
   playPrizes?(): Promise<PlayPrizes | null>;
   /** The dressing room (20270102160000). Optional: older stand-ins have none (no room, no tile, no dressed picture). */
   dress?(): Promise<DressState | null>;
   /** Only what she wears (my_dress_look): the dashboard and the tile. null = off or failed. */
   dressLook?(): Promise<DressWorn | null>;
   /** One place; null = bare. */
   dressWear?(slot: DressSlot, piece: string | null): Promise<DressWearResult>;
   /** A whole outfit at once; a place not in it is bare. */
   dressWearAll?(outfit: DressWorn): Promise<DressWearResult>;
   /** `key`: one fresh uuid per intended purchase; the same key again never charges twice. */
   dressBuy?(piece: string, key: string): Promise<DressBuyResult>;
   /** '' = no name. */
   dressName?(name: string): Promise<DressNameResult>;
   dressBox?(): Promise<DressBoxResult>;
   /** She shared her picture (or saved it with the link copied). */
   dressShare?(): Promise<DressShareResult>;
   /** The zoo gift (my_zoo_gift, 20270103040000). null = off or failed; older stand-ins have none. */
   zooGift?(): Promise<ZooGift | null>;
   /** She closed the card (zoo_gift_seen). */
   zooGiftSeen?(): Promise<boolean>;
}

/** What the company gives to the zoo in her Moodeng's name for every `every` on-time payments in a row. Never hers to spend. */
export type ZooGift = {
   every: number;
   /** Her run of on-time payments now. */
   current: number;
   toGo: number;
   gifts: number;
   newest: { step: number; status: 'owed' | 'sent'; seen: boolean; usd: number; name: string | null } | null;
};

// ── the dressing room (20270102160000_dressing_room.sql): she dresses her Moodeng piece by piece. Points only. ──
/** The seven places clothes go. */
export const DRESS_SLOTS = ['head', 'top', 'bottom', 'feet', 'neck', 'hands', 'held'] as const;
export type DressPlace = (typeof DRESS_SLOTS)[number];
/** And her pose, for the photo booth only (20270103030000_photo_booth.sql). */
export type DressSlot = DressPlace | 'pose';
export const WEAR_SLOTS: readonly DressSlot[] = [...DRESS_SLOTS, 'pose'];
/** A piece's id says its place: `top-ph_kimona`. In another colour than its own, the colour stands behind it: `top-ph_kimona.blue`. */
export type DressWorn = Partial<Record<DressSlot, string>>;
export type DressPiece = {
   id: string;
   slot: DressSlot;
   /** any = of no country (poses). */
   country: 'ph' | 'th' | 'kh' | 'id' | 'any';
   /** free: hers from the start; gold: on-time payments in a row (`gold`); buy: `price`, or a box; box: only in a prize box. */
   how: 'free' | 'gold' | 'buy' | 'box';
   price: number | null;
   gold: number | null;
   owned: boolean;
   /** The colours it comes in beside its own; all hers with the piece. */
   colors: string[];
};
export type DressState = {
   spend: number;
   name: string | null;
   worn: DressWorn;
   pieces: DressPiece[];
   /** `stars` null = Morning Rush is off for her. */
   boxes: { waiting: number; stars: { n: number; of: number } | null; week: { n: number; of: number } | null };
   /** Pandesal for sharing her picture: paid this week (`done`), or what a share pays now. null = say nothing about it. */
   share: { amount: number; done: boolean } | null;
};
export type DressWearResult =
   | { ok: true; worn: DressWorn }
   | { ok: false; reason: 'off' | 'too_fast' | 'unknown_piece' | 'not_owned' | 'unknown_color' | 'error' };
/** `paid` 0 = this week's was paid before, or the day has no room for it. */
export type DressShareResult =
   | { ok: true; paid: number; spend: number | null }
   | { ok: false; reason: 'off' | 'too_fast' | 'not_now' | 'error' };
export type DressBuyResult =
   | { ok: true; piece: string; price: number; spend: number; repeat: boolean }
   | { ok: false; reason: 'off' | 'unknown_piece' | 'too_fast' | 'not_now' | 'owned' | 'short' | 'error'; need: number | null };
export type DressNameResult = { ok: true; name: string | null } | { ok: false; reason: 'off' | 'too_fast' | 'bad_name' | 'error' };
/** `piece` null = she has them all: `points` Pandesal instead. */
export type DressBoxResult =
   | { ok: true; piece: string | null; points: number; spend: number; waiting: number }
   | { ok: false; reason: 'off' | 'too_fast' | 'not_now' | 'none' | 'error' };

/** my_play_prizes(): her Morning Rush level stars (null = the game is off for her and she has none) and race wins. */
export type PlayPrizes = { stars: number | null; wins: number };

/**
 * today_state().week (20270102130000): this week's Manila days with at least one of the three daily things, and where
 * she stands on each reward. `play.luck` = the played days that bring better luck. Null parts = that part is off for her.
 */
export type TodayWeek = {
   days: string[];
   steps: { at: number; amount: number }[];
   play: { days: number; today: boolean; luck: number | null } | null;
   feed: { every: number; amount: number; to: number } | null;
};

/** today_state(): the daily loop for one person. `on` false = draw nothing (switch off, Indonesia, unknown). */
export type TodayGoal =
   | { kind: 'loan'; amount: number; from: string; due: string; now: boolean; daysLeft: number }
   | { kind: 'next'; amount: number };
export type TodayMission = { days: number; need: number; done: boolean; ready: boolean; used: boolean };
export type TodayState = {
   on: boolean;
   day: string | null;
   overdue: boolean;
   notNow: boolean;
   spin: {
      daily: boolean;
      extra: boolean;
      left: number;
      full: boolean;
      doneToday: boolean;
      slices: number[];
      last: { prize: number; kind: string } | null;
      /** The "+$1 limit" slice (20261202110000_daily_spin_limit): null while that switch is off for them. */
      limit: TodayLimitSlice | null;
      /** Today's spin landed on the limit slice. */
      lastLimit: boolean;
   };
   feed: { on: boolean; done: boolean };
   play: { on: boolean; done: boolean; left: number | null };
   streak: { days: number; today: boolean; next: { at: number; amount: number } | null };
   mission: TodayMission | null;
   goal: TodayGoal | null;
   waitedOut: { amount: number } | null;
   earnedToday: number;
   ceiling: number;
   toSpend: number;
   /** Null on an older server: the card then has no day marks. */
   week: TodayWeek | null;
};
/** The limit slice: open (can land there today) or locked, why, and (month / week) the day it opens again. Never the odds. */
export type TodayLimitSlice = {
   open: boolean;
   amount: number;
   reason: 'month' | 'week' | 'tier1' | 'needs_repay' | 'at_ceiling' | 'not_now' | null;
   opensAt: string | null;
};
export type DailySpinResult =
   | {
        ok: true;
        prize: number;
        kind: 'daily' | 'early';
        slices: number[];
        left: number;
        streak: number;
        toSpend: number;
        /** +$ on the limit (the limit slice; then prize is 0). */
        limit: number;
        /** That raise waits for their Claim tap (else it is already on what they can borrow). */
        claim: boolean;
        /** The slice after this spin (null while the switch is off). */
        limitSlice: TodayLimitSlice | null;
     }
   | { ok: false; reason: 'off' | 'not_now' | 'overdue' | 'done' | 'full' | 'error' };
/**
 * The lucky try's own answer (app_private.lucky_try_view): a win lands on the limit now (`limit`), waits for its
 * Claim tap (`claim`), or is saved for later (`saved`: the month is full, or a counted repayment is needed first).
 */
export type MissionUseResult =
   | { ok: true; won: boolean; how: 'limit' | 'claim' | 'saved' | null; amount: number; newLimit: number | null }
   | { ok: false; reason: string };
// ── Moodeng's wardrobe (20261201203000_moodeng_wardrobe.sql): outfits bought with "to spend", never the limit ──
/** The outfits the app has art for (public/wardrobe/<id>.webp). Anything else the server lists is not shown. */
export const WARDROBE_IDS = ['salakot', 'jeepney', 'crown', 'chef', 'raincoat', 'jersey', 'barong', 'gradcap'] as const;
export type WardrobeId = (typeof WARDROBE_IDS)[number];
export type WardrobeItem = { id: WardrobeId; price: number; owned: boolean; worn: boolean };
/** Moodeng's room (20270101200000): things from the same catalogue that stand in her room instead of being worn. */
export const ROOM_IDS = [
   'mat',
   'sampaguita',
   'plant',
   'curtains',
   'fan',
   'radio',
   'capiz',
   'rattan',
   'painting',
   'fishbowl',
   // 20270102130000: eight more, the thing of January, and the three gifts of Morning Rush
   'wateringcan',
   'cushion',
   'clock',
   'lights',
   'guitar',
   'kitten',
   'alkansya',
   'sewing',
   'fruits',
   'breadbasket',
   'pugon',
   'goldpin'
] as const;
export type RoomId = (typeof ROOM_IDS)[number];
/**
 * `gift`: cannot be bought, comes with the first star on that Morning Rush level (its price is then 0). `until`: sold
 * only up to that Manila day.
 */
export type RoomItem = { id: RoomId; price: number; owned: boolean; gift?: number; until?: string };
/** `room` is absent when the server sends none (older server): Moodeng's place then shows without the room. */
export type WardrobeState = { spend: number; worn: WardrobeId | null; items: WardrobeItem[]; room?: RoomItem[] };
export type WardrobeRefusal = 'off' | 'unknown_item' | 'too_fast' | 'not_now' | 'owned' | 'short' | 'error';
export type WardrobeBuyResult =
   | { ok: true; item: WardrobeId; price: number; spend: number; repeat: boolean }
   | { ok: false; reason: WardrobeRefusal; need: number | null };
export type RoomBuyResult =
   | { ok: true; item: RoomId; price: number; spend: number; repeat: boolean }
   | { ok: false; reason: WardrobeRefusal; need: number | null };
export type WardrobeWearResult = { ok: true; worn: WardrobeId | null } | { ok: false; reason: 'off' | 'too_fast' | 'not_owned' | 'error' };
