// A pretend server for the bakery and the hub: the prototypes' behaviour behind the same PandesalApi the real
// adapter implements, answering in the contract's own JSON shapes (read by api.ts's readers, so the mock also
// exercises them). Used by the tests and the harness page only; never by the app. All numbers are samples.
import {
   readBakery,
   readClaimPandesal,
   readDailySpin,
   readDress,
   readDressBox,
   readDressBuy,
   readDressLook,
   readDressName,
   readDressShare,
   readDressWear,
   readFeed,
   readHub,
   readJarSet,
   readJarTick,
   readLessonAnswer,
   readLessonWeek,
   readLimitClaim,
   readMissionUse,
   readPlayPrizes,
   readRoomBuy,
   readSummary,
   readToday,
   readTrade,
   readWardrobe,
   readWardrobeBuy,
   readWardrobeWear,
   readZooGift,
   splitPiece
} from '@/views/pandesal/api';
import { COLOURS } from '@/views/pandesal/dress/colours';
import { nameOk } from '@/views/pandesal/dress/model';
import {
   type DressPiece,
   type DressWorn,
   type ItemId,
   type PandesalApi,
   ROOM_IDS,
   type RoomId,
   type TradeResult,
   WARDROBE_IDS,
   type WardrobeId,
   WEAR_SLOTS
} from '@/views/pandesal/types';

type Item = { id: ItemId; price: number };
export type MockWorld = {
   on: { spend: boolean; bakery: boolean; caps: boolean; games: boolean; hub: boolean };
   earned: number;
   spend: number;
   limit: number;
   top: number | null;
   month: { used: number; cap: number } | null;
   needsRepay: boolean;
   triedToday: boolean;
   items: Item[];
   /** Pandesal one on-time payment gives (only for the shelf hint). */
   ontime: number;
   claims: { id: string; kind: string; amount: number; spin_id?: string }[];
   limitClaims: number;
   /** The waiting raise is the sure-path +$1 (my_limit_claims what = 'bonus'). */
   limitClaimsSure: boolean;
   feed: { streak: number; best: number; week: boolean[]; every: number; reward: number };
   /** The Moo-Spin wheel sells spins for Pandesal (else the spin item answers not_now). */
   spinOpen: boolean;
   rewardsMode: 'vouchers' | 'pandesal';
   vouchersLeft: string[];
   /** Events sent through screen_event. */
   events: { kind: string; [k: string]: unknown }[];
   jar: { total: number; first: string; due: string; planned: string | null; weeks: number; ticks: number; ticked: boolean } | null;
   lesson: { done: boolean; passed: boolean; tries: number };
   play: { days: number; left: number };
   luck: 1 | 2 | 3;
   rank: number | null;
   /** The next lucky try wins (+$1 to claim). */
   luckyWins: boolean;
   /** Every call fails (to test hidden entry points). */
   broken: boolean;
   /** Limit raises not live yet (the ladder gate closed): +$1 and lucky try answer not_now / why 'soon'. */
   gate: boolean;
   /** The fee discount is switched off for them: the fee coupon answers not_now / why 'soon'. */
   feeOff: boolean;
   /** The +$1 and lucky try can never be bought by them (why 'never'). */
   never: boolean;
   /** The lucky try's two wins in 30 days are used (why 'wins'). */
   winsUsed: boolean;
   /** The Manila day the month's budget frees (month_full's back_on). */
   monthBackOn: string;
   /** The games' daily cap in Pandesal (bakery_shelf().earn.games). */
   gamesCap: number;
   /** false = answer the shelf the way the server did before 20261201163000 (no why / back_on / earn). */
   clarity: boolean;
   /** The daily loop (today_state / daily_spin / daily_mission_use). */
   daily: MockDaily;
   /** Moodeng's wardrobe: the switch (with spending), what they own and wear, prices in Pandesal. */
   wardrobe: { on: boolean; owned: WardrobeId[]; worn: WardrobeId | null; prices: Record<WardrobeId, number> };
   /** Moodeng's room (needs the wardrobe switch): null = a server without it. */
   room: { owned: RoomId[]; prices: Record<RoomId, number> } | null;
   /** The dressing room (its own switch, with spending). `days` = this week's active days, `weeks` = full weeks before it. */
   dress: {
      on: boolean;
      owned: string[];
      worn: DressWorn;
      name: string | null;
      /** The longest run of on-time payments. */
      best: number;
      days: number;
      weeks: number;
      opened: string[];
      /** What the next box gives (else the first piece she does not have). */
      next: string | null;
      /** The next save fails. */
      failWear: boolean;
      /** dress_share_pay, and whether this week's is paid; `room` = the day still has room for it. */
      share: { pay: number; done: boolean; room: boolean };
   };
   /** The zoo gift, as my_zoo_gift answers it (null = its switch is off). */
   zoo: Record<string, unknown> | null;
   /** Morning Rush: the levels with a star (a gift of theirs is hers), her stars in all, and her race wins. */
   played: { cleared: number[]; stars: number; wins: number };
};

/** The catalogue's prices (20261201203000_moodeng_wardrobe.sql seed). */
const WARDROBE_PRICES: Record<WardrobeId, number> = {
   salakot: 20,
   jeepney: 25,
   crown: 25,
   chef: 30,
   raincoat: 35,
   jersey: 40,
   barong: 50,
   gradcap: 60
};

/** The room's prices (20270101200000_moodengs_room.sql seed). */
export const ROOM_PRICES: Record<RoomId, number> = {
   mat: 8,
   sampaguita: 10,
   plant: 12,
   curtains: 15,
   fan: 18,
   radio: 20,
   capiz: 25,
   rattan: 30,
   painting: 35,
   fishbowl: 45,
   // 20270102130000_points_and_prizes.sql
   wateringcan: 6,
   cushion: 14,
   clock: 16,
   lights: 18,
   guitar: 22,
   kitten: 28,
   alkansya: 32,
   sewing: 40,
   fruits: 15,
   breadbasket: 0,
   pugon: 0,
   goldpin: 0
};
export const ROOM_GIFTS: Partial<Record<RoomId, number>> = { breadbasket: 10, pugon: 20, goldpin: 30 };
const ROOM_UNTIL: Partial<Record<RoomId, string>> = { fruits: '2027-01-31' };
/** The order my_wardrobe sends them in: by price, the gifts last. */
const ROOM_ORDER = [...ROOM_IDS].sort(
   (a, b) => (ROOM_GIFTS[a] ?? 0) - (ROOM_GIFTS[b] ?? 0) || ROOM_PRICES[a] - ROOM_PRICES[b] || ROOM_IDS.indexOf(a) - ROOM_IDS.indexOf(b)
);

/** dress_pieces as 20270102160000_dressing_room.sql seeds it (the test compares the two). */
const dressPiece = (id: string, country: DressPiece['country'], how: DressPiece['how'], n: number | null = null) => ({
   id,
   slot: id.slice(0, id.indexOf('-')),
   country,
   how,
   price: how === 'buy' ? n : null,
   gold: how === 'gold' ? n : null
});
export const DRESS_CATALOGUE = [
   dressPiece('head-ph_flowers', 'ph', 'free'),
   dressPiece('head-ph_tubao', 'ph', 'buy', 10),
   dressPiece('head-ph_salakot', 'ph', 'buy', 12),
   dressPiece('head-th_garland', 'th', 'box'),
   dressPiece('head-th_chada', 'th', 'gold', 10),
   dressPiece('head-kh_mokot', 'kh', 'box'),
   dressPiece('head-id_udeng', 'id', 'buy', 12),
   dressPiece('head-id_blangkon', 'id', 'buy', 14),
   dressPiece('head-id_flowers', 'id', 'box'),
   dressPiece('top-ph_camisa', 'ph', 'free'),
   dressPiece('top-ph_kimona', 'ph', 'buy', 12),
   dressPiece('top-ph_barong', 'ph', 'buy', 28),
   dressPiece('top-ph_baro', 'ph', 'buy', 30),
   dressPiece('top-th_blouse', 'th', 'buy', 18),
   dressPiece('top-th_sabai', 'th', 'buy', 22),
   dressPiece('top-kh_sbai', 'kh', 'buy', 18),
   dressPiece('top-kh_blouse', 'kh', 'box'),
   dressPiece('top-id_batik_shirt', 'id', 'buy', 16),
   dressPiece('top-id_kebaya', 'id', 'buy', 20),
   dressPiece('top-id_kebaya_white', 'id', 'buy', 22),
   dressPiece('top-id_bali_kebaya', 'id', 'buy', 24),
   dressPiece('bottom-ph_saya', 'ph', 'free'),
   dressPiece('bottom-ph_trousers', 'ph', 'buy', 8),
   dressPiece('bottom-ph_patadyong', 'ph', 'buy', 10),
   dressPiece('bottom-ph_malong', 'ph', 'buy', 14),
   dressPiece('bottom-th_fisher', 'th', 'buy', 10),
   dressPiece('bottom-th_chongkraben', 'th', 'buy', 16),
   dressPiece('bottom-th_phasin', 'th', 'buy', 18),
   dressPiece('bottom-kh_hol', 'kh', 'buy', 20),
   dressPiece('bottom-kh_sampot', 'kh', 'buy', 22),
   dressPiece('bottom-id_sarong', 'id', 'buy', 14),
   dressPiece('bottom-id_kamen', 'id', 'buy', 20),
   dressPiece('bottom-id_songket', 'id', 'buy', 26),
   dressPiece('feet-ph_tsinelas', 'ph', 'free'),
   dressPiece('feet-abaca_sandals', 'ph', 'buy', 8),
   dressPiece('feet-ph_bakya', 'ph', 'buy', 10),
   dressPiece('neck-ph_tamborin', 'ph', 'gold', 1),
   dressPiece('neck-th_malai', 'th', 'buy', 12),
   dressPiece('neck-kh_krama', 'kh', 'buy', 8),
   dressPiece('hands-pearls', 'ph', 'box'),
   dressPiece('hands-th_belt', 'th', 'gold', 5),
   dressPiece('hands-th_nails', 'th', 'box'),
   dressPiece('hands-kh_armlets', 'kh', 'box'),
   dressPiece('hands-gold_bangles', 'id', 'gold', 3),
   dressPiece('hands-gold_rings', 'id', 'box'),
   dressPiece('held-ph_abaniko', 'ph', 'buy', 8),
   dressPiece('held-ph_bayong', 'ph', 'buy', 10),
   dressPiece('held-ph_parol', 'ph', 'box'),
   dressPiece('held-th_umbrella', 'th', 'buy', 18),
   dressPiece('held-id_angklung', 'id', 'buy', 14)
];
/** The photo booth's poses as 20270103030000_photo_booth.sql seeds them. */
export const POSE_CATALOGUE = [
   dressPiece('pose-smile', 'any', 'free'),
   dressPiece('pose-finger_heart', 'any', 'free'),
   dressPiece('pose-peace', 'any', 'buy', 6),
   dressPiece('pose-shy', 'any', 'buy', 6),
   dressPiece('pose-cheek_heart', 'any', 'buy', 8),
   dressPiece('pose-kiss', 'any', 'buy', 8),
   dressPiece('pose-cat_paws', 'any', 'buy', 8),
   dressPiece('pose-pogi', 'ph', 'buy', 8),
   dressPiece('pose-wai', 'th', 'buy', 8),
   dressPiece('pose-cheer', 'any', 'gold', 2)
];
const WEARABLE = [...DRESS_CATALOGUE, ...POSE_CATALOGUE];

export type MockDaily = {
   overdue: boolean;
   /** The day's spin is still there / an extra spin from a quick repayment waits. */
   daily: boolean;
   extra: boolean;
   full: boolean;
   /** What the next spin lands on (the server draws it). */
   prize: number;
   slices: number[];
   last: { prize: number; kind: string } | null;
   played: boolean;
   streak: number;
   streakToday: boolean;
   next: { at: number; amount: number } | null;
   mission: { days: number; need: number; done: boolean; ready: boolean; used: boolean } | null;
   goal: Record<string, unknown> | null;
   waitedOut: number | null;
   earned: number;
   /** Not approved / ghosted / blocked right now (today_state not_now). */
   notNow: boolean;
   /** The "+$1 limit" slice as today_state sends it (null = that switch off). */
   limit: { open: boolean; amount?: number; reason?: string | null; opens_at?: string | null } | null;
   /** The next spin lands on the limit slice; limitClaim: that +$1 waits for Claim (else paced: on at once). */
   limitWin: boolean;
   limitClaim: boolean;
   lastLimit: boolean;
   /** today_state().week (null = an older server). `feed` comes from the hub's numbers. */
   week: { days: string[]; steps: { at: number; amount: number }[]; played: number; playedToday: boolean } | null;
};

export const baseDaily = (): MockDaily => ({
   overdue: false,
   daily: true,
   extra: false,
   full: false,
   prize: 5,
   slices: [2, 3, 5, 8, 10],
   last: null,
   played: false,
   streak: 2,
   streakToday: false,
   next: { at: 3, amount: 3 },
   mission: { days: 2, need: 5, done: false, ready: false, used: false },
   goal: { kind: 'loan', amount: 1, from: '2026-12-18', due: '2026-12-31', now: false, days_left: 5 },
   waitedOut: null,
   earned: 0,
   notNow: false,
   limit: null,
   limitWin: false,
   limitClaim: true,
   lastLimit: false,
   // the card's day is Sunday 13 December 2026
   week: {
      days: ['2026-12-08', '2026-12-09', '2026-12-11', '2026-12-12'],
      steps: [
         { at: 3, amount: 3 },
         { at: 7, amount: 6 },
         { at: 14, amount: 10 }
      ],
      played: 2,
      playedToday: false
   }
});

const ITEMS: Item[] = [
   { id: 'limit', price: 30 },
   { id: 'spin', price: 15 },
   { id: 'lucky', price: 10 },
   { id: 'fee', price: 25 }
];
const ON = { spend: true, bakery: true, caps: true, games: true, hub: true };
const WEEK = (fed: number, today: boolean) => [...Array.from({ length: 6 }, (_, i) => i >= 6 - fed), today];

export const baseWorld = (): MockWorld => ({
   on: { ...ON },
   earned: 142,
   spend: 42,
   limit: 15,
   top: 25,
   month: { used: 2, cap: 3 },
   needsRepay: false,
   triedToday: false,
   items: ITEMS.map((i) => ({ ...i })),
   ontime: 10,
   claims: [],
   limitClaims: 0,
   limitClaimsSure: false,
   feed: { streak: 4, best: 4, week: WEEK(4, false), every: 7, reward: 20 },
   spinOpen: true,
   rewardsMode: 'pandesal',
   vouchersLeft: [],
   events: [],
   jar: { total: 11, first: '2026-12-15', due: '2026-12-30', planned: '2026-12-30', weeks: 4, ticks: 2, ticked: false },
   lesson: { done: false, passed: false, tries: 3 },
   play: { days: 2, left: 3 },
   luck: 2,
   rank: 12,
   luckyWins: false,
   broken: false,
   gate: false,
   feeOff: false,
   never: false,
   winsUsed: false,
   monthBackOn: '2026-12-24',
   gamesCap: 10,
   clarity: true,
   daily: baseDaily(),
   wardrobe: { on: false, owned: [], worn: null, prices: { ...WARDROBE_PRICES } },
   room: null,
   dress: {
      on: false,
      owned: [],
      worn: {},
      name: null,
      best: 0,
      days: 0,
      weeks: 0,
      opened: [],
      next: null,
      failWear: false,
      share: { pay: 5, done: false, room: true }
   },
   zoo: null,
   played: { cleared: [], stars: 0, wins: 0 }
});

/** Named starting points (the prototypes' reviewer presets, minus "save for next month"). */
export const MOCK_PRESETS: Record<string, (w: MockWorld) => void> = {
   base: () => undefined,
   rich: (w) => Object.assign(w, { earned: 480, spend: 260, month: { used: 1, cap: 3 } }),
   poor: (w) => Object.assign(w, { earned: 26, spend: 6, month: { used: 0, cap: 3 } }),
   monthfull: (w) => Object.assign(w, { earned: 210, spend: 90, limit: 18, month: { used: 3, cap: 3 } }),
   cap: (w) => Object.assign(w, { earned: 320, spend: 90, limit: 25, month: { used: 1, cap: 3 } }),
   locked: (w) => Object.assign(w, { needsRepay: true }),
   reward: (w) => Object.assign(w, { claims: [{ id: 'c-streak', kind: 'streak_3', amount: 15 }] }),
   new: (w) =>
      Object.assign(w, {
         feed: { streak: 0, best: 0, week: WEEK(0, false), every: 7, reward: 20 },
         jar: { total: 11, first: '2026-12-15', due: '2026-12-30', planned: null, weeks: 4, ticks: 0, ticked: false },
         play: { days: 0, left: 3 },
         luck: 1,
         rank: null
      }),
   fed: (w) => Object.assign(w, { feed: { streak: 5, best: 5, week: WEEK(4, true), every: 7, reward: 20 } }),
   broken_streak: (w) =>
      Object.assign(w, {
         feed: { streak: 0, best: 6, week: [true, true, true, true, false, false, false], every: 7, reward: 20 },
         rank: null
      }),
   seven: (w) => Object.assign(w, { feed: { streak: 6, best: 6, week: WEEK(6, false), every: 7, reward: 20 } }),
   /** A spin win waits to be claimed on the dashboard. */
   other_raise: (w) => Object.assign(w, { limitClaims: 2, limitClaimsSure: false }),
   spin_off: (w) => Object.assign(w, { spinOpen: false }),
   jar_full: (w) =>
      Object.assign(w, {
         jar: { total: 11, first: '2026-12-15', due: '2026-12-30', planned: '2026-12-23', weeks: 3, ticks: 3, ticked: true }
      }),
   lesson_done: (w) => Object.assign(w, { lesson: { done: true, passed: true, tries: 2 }, luck: 3 }),
   off: (w) => Object.assign(w, { on: { spend: false, bakery: false, caps: false, games: false, hub: false }, rewardsMode: 'vouchers' }),
   vouchers: (w) => Object.assign(w, { rewardsMode: 'vouchers' }),
   streak_reward: (w) => Object.assign(w, { claims: [{ id: 'c-s3', kind: 'streak_3', amount: 15 }] }),
   spin_prize: (w) => Object.assign(w, { claims: [{ id: 'c-spin', kind: 'spin_prize', amount: 25 }] }),
   // (pandesal-fixes) a prize already given as Pandesal, with the spin it belongs to
   spin_prize_ref: (w) => Object.assign(w, { claims: [{ id: 'c-spin2', kind: 'spin_prize', amount: 50, spin_id: 'spin-2' }] }),
   broken: (w) => Object.assign(w, { broken: true }),
   // bakery clarity (2026-12-01)
   /** The owner's own account on 2026-12-01: 14 earned, 13 to spend, limit raises not live, fee discount off, games on. */
   owner: (w) =>
      Object.assign(w, {
         earned: 14,
         spend: 13,
         gate: true,
         feeOff: true,
         month: null,
         top: null,
         on: { spend: true, bakery: true, caps: false, games: true, hub: false },
         claims: []
      }),
   /** Enough to trade all three. */
   enough: (w) => Object.assign(w, { earned: 96, spend: 80, month: { used: 1, cap: 3 } }),
   gate: (w) => Object.assign(w, { gate: true }),
   fee_off: (w) => Object.assign(w, { feeOff: true }),
   never: (w) => Object.assign(w, { never: true }),
   wins_used: (w) => Object.assign(w, { winsUsed: true }),
   tried: (w) => Object.assign(w, { triedToday: true }),
   old_server: (w) => Object.assign(w, { clarity: false }),
   // the Today card (daily loop)
   today_fresh: (w) => Object.assign(w, { feed: { ...w.feed, week: [...w.feed.week.slice(0, 6), false] } }),
   today_partly: (w) =>
      Object.assign(w, {
         feed: { ...w.feed, week: [...w.feed.week.slice(0, 6), false] },
         daily: {
            ...w.daily,
            daily: false,
            last: { prize: 5, kind: 'daily' },
            streak: 3,
            streakToday: true,
            next: { at: 7, amount: 6 },
            earned: 8
         }
      }),
   today_done: (w) =>
      Object.assign(w, {
         feed: { ...w.feed, week: [...w.feed.week.slice(0, 6), true] },
         play: { ...w.play, left: 2 },
         daily: {
            ...w.daily,
            daily: false,
            played: true,
            last: { prize: 3, kind: 'daily' },
            streak: 5,
            streakToday: true,
            next: { at: 7, amount: 6 },
            mission: { days: 5, need: 5, done: true, ready: true, used: false },
            week: w.daily.week ? { ...w.daily.week, played: 5 } : null,
            earned: 11
         }
      }),
   today_overdue: (w) => Object.assign(w, { daily: { ...w.daily, overdue: true, goal: null, streak: 0, next: { at: 3, amount: 3 } } }),
   today_extra: (w) => Object.assign(w, { daily: { ...w.daily, extra: true, goal: { kind: 'next', amount: 1 } } }),
   today_not_now: (w) => Object.assign(w, { daily: { ...w.daily, notNow: true } }),
   // The "+$1 limit" slice (20261202110000_daily_spin_limit)
   limit_open: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: true, amount: 1 } } }),
   limit_month: (w) =>
      Object.assign(w, { daily: { ...w.daily, limit: { open: false, reason: 'month', opens_at: '2026-12-31T03:19:41Z' } } }),
   limit_week: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: false, reason: 'week', opens_at: '2026-12-08T08:43:13Z' } } }),
   // No date from the server (older raises it can't date): the card still says why.
   limit_used: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: false, reason: 'month', opens_at: null } } }),
   limit_top: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: false, reason: 'at_ceiling', opens_at: null } } }),
   limit_win: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: true, amount: 1 }, limitWin: true } }),
   limit_paced: (w) => Object.assign(w, { daily: { ...w.daily, limit: { open: true, amount: 1 }, limitWin: true, limitClaim: false } }),
   today_waited: (w) => Object.assign(w, { daily: { ...w.daily, waitedOut: 50, goal: { kind: 'next', amount: 1 } } }),
   // Moodeng's wardrobe (switch 'wardrobe'; off in every other preset)
   wardrobe: (w) => Object.assign(w, { wardrobe: { ...w.wardrobe, on: true } }),
   // Moodeng's room: open and empty / with three things in it.
   room: (w) => Object.assign(w, { wardrobe: { ...w.wardrobe, on: true }, room: { owned: [], prices: { ...ROOM_PRICES } } }),
   furnished: (w) =>
      Object.assign(w, {
         wardrobe: { ...w.wardrobe, on: true },
         room: { owned: ['mat', 'plant', 'curtains'], prices: { ...ROOM_PRICES } }
      }),
   /** Everything there is: every outfit, every thing, every gift, every prize. */
   complete: (w) =>
      Object.assign(w, {
         wardrobe: { ...w.wardrobe, on: true, owned: [...WARDROBE_IDS] },
         room: { owned: ROOM_IDS.filter((id) => !ROOM_GIFTS[id]), prices: { ...ROOM_PRICES } },
         played: { cleared: [10, 20, 30], stars: 90, wins: 25 }
      }),
   // The dressing room (switch 'dress'; off in every other preset): a new user / well dressed, 7 stars toward a box.
   dressing: (w) => Object.assign(w, { dress: { ...w.dress, on: true } }),
   dressing_rich: (w) =>
      Object.assign(w, {
         dress: {
            ...w.dress,
            on: true,
            best: 5,
            days: 3,
            name: 'Mutya',
            owned: [
               'top-ph_baro',
               'top-th_sabai',
               'top-id_kebaya',
               'bottom-th_phasin',
               'bottom-ph_trousers',
               'head-ph_salakot',
               'held-th_umbrella',
               'held-ph_abaniko',
               'feet-ph_bakya'
            ],
            worn: {
               top: 'top-ph_baro',
               bottom: 'bottom-ph_saya',
               head: 'head-ph_flowers',
               neck: 'neck-ph_tamborin',
               held: 'held-ph_abaniko',
               feet: 'feet-ph_bakya'
            }
         },
         played: { ...w.played, stars: 7 }
      }),
   dressed: (w) => Object.assign(w, { wardrobe: { ...w.wardrobe, on: true, owned: ['salakot', 'chef'], worn: 'chef' } })
};

export const makeWorld = (...presets: string[]): MockWorld => {
   const w = baseWorld();
   for (const p of presets) MOCK_PRESETS[p]?.(w);
   return w;
};

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** Every answer goes through api.ts's readers, so the mock and the real adapter can never disagree on shapes. */
export const createMockPandesalApi = (world: MockWorld = baseWorld(), opts: { delayMs?: number; log?: string[] } = {}): PandesalApi => {
   const w = world;
   const wait = async (fn: string) => {
      opts.log?.push(fn);
      await sleep(opts.delayMs ?? 0);
      if (w.broken) throw new Error('mock: broken');
   };
   const off = { ok: false, reason: 'off' };
   const spendOn = () => w.on.spend;
   // Why a +$1 would not land (the server's pandesal_dollar_block_at, which the lucky try shares).
   const dollarBlock = (): string | null => {
      if (w.gate || w.never) return 'not_now';
      if (w.needsRepay) return 'needs_repay';
      if (w.top !== null && w.limit >= w.top) return 'at_top';
      if (w.month && w.month.used >= w.month.cap) return 'month_full';
      return null;
   };
   const shelfItem = (it: Item) => {
      const canAfford = w.spend >= it.price;
      let reason: string | null = null;
      let why: string | null = null;
      if (it.id === 'limit') reason = dollarBlock();
      if (it.id === 'lucky') {
         reason = w.triedToday ? 'tried_today' : dollarBlock();
         if (!reason && w.winsUsed) [reason, why] = ['not_now', 'wins'];
      }
      if ((it.id === 'limit' || it.id === 'lucky') && reason) why = w.gate ? 'soon' : w.never ? 'never' : why;
      if (it.id === 'fee' && w.feeOff) [reason, why] = ['not_now', 'soon'];
      if (it.id === 'spin' && !w.spinOpen) reason = 'not_now';
      const gives =
         it.id === 'limit'
            ? { limit_amount: 1 }
            : it.id === 'fee'
              ? { fee_amount: 1 }
              : it.id === 'spin'
                ? { spins: 1 }
                : { lucky_tries: 1 };
      const backOn = reason === 'month_full' ? w.monthBackOn : why === 'wins' ? '2026-12-30' : null;
      return {
         id: it.id,
         price: it.price,
         can_afford: canAfford,
         need: canAfford ? 0 : it.price - w.spend,
         available: reason === null,
         reason,
         gives,
         ...(w.clarity ? { why: reason ? why : null, back_on: backOn, ...(it.id === 'lucky' ? { wins_cap: 2 } : {}) } : {})
      };
   };
   const jarJson = () =>
      w.jar
         ? {
              loan_id: 'mock-loan',
              due_day: w.jar.due,
              first_day: w.jar.first,
              total: w.jar.total,
              planned_day: w.jar.planned,
              weeks: w.jar.weeks,
              ticks: w.jar.ticks,
              ticked_this_week: w.jar.ticked,
              full: w.jar.ticks >= w.jar.weeks
           }
         : null;
   let attempt = 0;
   const api: PandesalApi = {
      summary: async () => {
         await wait('my_pandesal');
         return readSummary({
            ok: true,
            earned: w.earned,
            to_spend: spendOn() ? w.spend : null,
            claims: w.claims.map((c) => ({ ...c, created_at: '2026-11-30T01:00:00Z' })),
            claims_total: w.claims.reduce((s, c) => s + c.amount, 0),
            rewards_mode: w.rewardsMode,
            vouchers_left: w.vouchersLeft,
            on: w.on,
            // The stalls' numbers, sent only while the games switch is on (as my_pandesal_at does).
            ...(w.on.games ? { games: { plays_left: w.play.left } } : {})
         });
      },
      bakery: async () => {
         await wait('bakery_shelf');
         if (!w.on.bakery) return readBakery(off);
         const limitItem = w.items.find((i) => i.id === 'limit');
         const need = limitItem ? Math.max(0, limitItem.price - w.spend) : 0;
         return readBakery({
            ok: true,
            earned: w.earned,
            to_spend: w.spend,
            items: w.items.map(shelfItem),
            month: w.month,
            limit: { now: w.limit, top: w.top },
            hint: { on_time_payments: Math.ceil(need / w.ontime) },
            awards: { on_time: w.ontime, streak_3: 15, streak_5: 25, streak_10: 50 },
            ...(w.clarity
               ? {
                    earn: {
                       games: w.on.games && w.gamesCap > 0 ? { daily_cap: w.gamesCap } : null,
                       feed: w.on.hub ? { every: w.feed.every, amount: w.feed.reward } : null
                    }
                 }
               : {})
         });
      },
      trade: async (item) => {
         await wait('bakery_trade');
         const it = w.items.find((i) => i.id === item);
         if (!w.on.bakery) return readTrade(off, item);
         if (!it) return readTrade({ ok: false, reason: 'unknown_item' }, item);
         const s = shelfItem(it);
         if (!s.available) return readTrade({ ok: false, reason: s.reason }, item);
         if (!s.can_afford) return readTrade({ ok: false, reason: 'short', need: s.need }, item);
         w.spend -= it.price;
         let result: unknown = null;
         if (item === 'limit') {
            w.limit += 1;
            if (w.month) w.month = { ...w.month, used: w.month.used + 1 };
            result = { amount: 1, new_limit: w.limit, month: w.month };
         } else if (item === 'spin') result = { spins_ready: 1 };
         else if (item === 'fee') result = { amount: 1, expires_at: '2027-01-30T00:00:00Z' };
         else {
            w.triedToday = true;
            if (w.luckyWins) {
               w.limitClaims += 1;
               w.limitClaimsSure = false;
               result = { won: true, luck: w.luck, claim: true, amount: 1 };
            } else {
               result = { won: false, luck: w.luck };
            }
         }
         return readTrade({ ok: true, item, price: it.price, earned: w.earned, to_spend: w.spend, result }, item);
      },
      claimPandesal: async (id) => {
         await wait('claim_pandesal');
         const c = w.claims.find((x) => x.id === id);
         if (!c) return readClaimPandesal({ ok: true, claimed: 0, already: true, earned: w.earned, to_spend: w.spend });
         w.claims = w.claims.filter((x) => x.id !== id);
         w.spend += c.amount;
         return readClaimPandesal({ ok: true, claimed: c.amount, already: false, earned: w.earned, to_spend: w.spend });
      },
      limitClaims: async () => {
         await wait('my_limit_claims');
         return { total: w.limitClaims, sureWaiting: w.limitClaims > 0 && w.limitClaimsSure };
      },
      claimLimit: async () => {
         await wait('claim_limit_increase');
         if (w.limitClaims <= 0) return readLimitClaim({ claimed: 0, new_limit: w.limit });
         const n = w.limitClaims;
         w.limitClaims = 0;
         w.limitClaimsSure = false;
         w.limit += n;
         return readLimitClaim({ claimed: n, new_limit: w.limit });
      },
      hub: async () => {
         await wait('hub_state');
         if (!w.on.hub) return readHub(off);
         const today = new Date(Date.UTC(2026, 10, 30));
         const week = w.feed.week.map((fed, i) => ({ day: new Date(today.getTime() - (6 - i) * 864e5).toISOString().slice(0, 10), fed }));
         return readHub({
            ok: true,
            feed: {
               streak: w.feed.streak,
               best: w.feed.best,
               fed_today: w.feed.week[6],
               week,
               milestone_every: w.feed.every,
               to_milestone: w.feed.every - (w.feed.streak % w.feed.every),
               milestone_amount: w.feed.reward
            },
            limit_claims: { count: w.limitClaims ? 1 : 0, total: w.limitClaims },
            pandesal: {
               earned: w.earned,
               to_spend: spendOn() ? w.spend : null,
               claims: w.claims.length,
               claims_total: w.claims.reduce((s, c) => s + c.amount, 0)
            },
            caps: { unpeeled: 0 },
            jar: jarJson(),
            lesson: { done_this_week: w.lesson.done, passed_this_week: w.lesson.passed, tries_left: w.lesson.tries },
            play: { days_this_week: w.play.days, plays_left_today: w.play.left, target: 3 },
            luck: w.luck,
            board: w.rank ? { rank: w.rank, of: 57 } : null,
            limit: { now: w.limit, top: w.top },
            on: w.on
         });
      },
      feed: async () => {
         await wait('feed_moodeng');
         if (!w.on.hub) return readFeed(off);
         if (w.feed.week[6]) return readFeed({ ok: true, already: true, streak: w.feed.streak, best: w.feed.best, milestone: null });
         const streak = w.feed.streak + 1;
         w.feed = { ...w.feed, streak, best: Math.max(w.feed.best, streak), week: [...w.feed.week.slice(0, 6), true] };
         if (w.rank === null) w.rank = 30;
         let milestone = null;
         if (streak % w.feed.every === 0) {
            const id = `c-feed-${streak}`;
            w.claims = [...w.claims, { id, kind: 'feed_7', amount: w.feed.reward }];
            milestone = { claim_id: id, amount: w.feed.reward };
         }
         return readFeed({ ok: true, already: false, streak, best: w.feed.best, milestone });
      },
      jarSet: async (d) => {
         await wait('repay_jar_set');
         if (!w.jar) return readJarSet({ ok: false, reason: 'no_loan' });
         if (d < w.jar.first || d > w.jar.due) return readJarSet({ ok: false, reason: 'bad_day' });
         const weeks = Math.max(1, Math.ceil((Date.parse(d) - Date.parse('2026-11-30')) / (7 * 864e5)));
         w.jar = { ...w.jar, planned: d, weeks: Math.max(weeks, w.jar.ticks + 1) };
         return readJarSet({ ok: true, jar: jarJson() });
      },
      jarTick: async () => {
         await wait('repay_jar_tick');
         if (!w.jar) return readJarTick({ ok: false, reason: 'no_loan' });
         if (!w.jar.planned) return readJarTick({ ok: false, reason: 'no_plan' });
         if (w.jar.ticked)
            return readJarTick({ ok: true, already: true, ticks: w.jar.ticks, weeks: w.jar.weeks, full: w.jar.ticks >= w.jar.weeks });
         w.jar = { ...w.jar, ticks: Math.min(w.jar.weeks, w.jar.ticks + 1), ticked: true };
         return readJarTick({ ok: true, already: false, ticks: w.jar.ticks, weeks: w.jar.weeks, full: w.jar.ticks >= w.jar.weeks });
      },
      lessonWeek: async () => {
         await wait('lesson_week');
         if (w.lesson.done) return readLessonWeek({ ok: true, done: true, passed: w.lesson.passed });
         if (w.lesson.tries <= 0) return readLessonWeek({ ok: false, reason: 'tries_used' });
         attempt += 1;
         return readLessonWeek({
            ok: true,
            done: false,
            attempt: `mock-attempt-${attempt}`,
            questions: [
               {
                  id: 1,
                  question: 'Payday is here. What do you do first?',
                  options: ['Set aside what I owe', 'Buy a treat', 'Wait and see']
               },
               {
                  id: 2,
                  question: 'You owe ₱640 in 4 weeks. What is the easy way?',
                  options: ['Find it all on the last day', 'Set aside ₱160 each week', 'Borrow from someone else']
               },
               {
                  id: 3,
                  question: 'When is the best time to repay?',
                  options: ['As fast as I can', 'After the due date', 'On the day I planned']
               }
            ]
         });
      },
      lessonAnswer: async (_attempt, answers) => {
         await wait('lesson_answer');
         const right = [0, 1, 2];
         const results = right.map((r, i) => answers[i] === r);
         const passed = results.every(Boolean);
         w.lesson = { done: passed, passed, tries: Math.max(0, w.lesson.tries - 1) };
         if (passed) w.luck = 3;
         return readLessonAnswer({ ok: true, passed, luck: w.luck, tries_left: w.lesson.tries });
      },
      wardrobe: async () => {
         await wait('my_wardrobe');
         if (!w.wardrobe.on || !spendOn()) return readWardrobe(off);
         return readWardrobe({
            ok: true,
            to_spend: w.spend,
            worn: w.wardrobe.worn,
            items: WARDROBE_IDS.map((id) => ({
               id,
               price: w.wardrobe.prices[id],
               owned: w.wardrobe.owned.includes(id),
               worn: id === w.wardrobe.worn
            })),
            ...(w.room
               ? {
                    room: ROOM_ORDER.map((id) => {
                       const gift = ROOM_GIFTS[id];
                       return {
                          id,
                          price: gift ? null : w.room?.prices[id],
                          owned: gift ? w.played.cleared.includes(gift) : w.room?.owned.includes(id),
                          ...(gift ? { gift } : {}),
                          ...(ROOM_UNTIL[id] ? { until: ROOM_UNTIL[id] } : {})
                       };
                    })
                 }
               : {})
         });
      },
      wardrobeBuy: async (item, key) => {
         await wait('wardrobe_buy');
         const first = wardrobeKeys.get(key);
         if (first)
            return readWardrobeBuy({ ok: true, item: first, price: w.wardrobe.prices[first], to_spend: w.spend, repeat: true }, item);
         if (!w.wardrobe.on || !spendOn()) return readWardrobeBuy(off, item);
         if (w.wardrobe.owned.includes(item)) return readWardrobeBuy({ ok: false, reason: 'owned' }, item);
         const price = w.wardrobe.prices[item];
         if (w.spend < price) return readWardrobeBuy({ ok: false, reason: 'short', need: price - w.spend }, item);
         w.spend -= price;
         w.wardrobe.owned.push(item);
         wardrobeKeys.set(key, item);
         return readWardrobeBuy({ ok: true, item, price, to_spend: w.spend, repeat: false }, item);
      },
      roomBuy: async (item, key) => {
         await wait('wardrobe_buy');
         const first = roomKeys.get(key);
         if (first && w.room)
            return readRoomBuy({ ok: true, item: first, price: w.room.prices[first], to_spend: w.spend, repeat: true }, item);
         if (!w.wardrobe.on || !spendOn()) return readRoomBuy(off, item);
         if (!w.room || ROOM_GIFTS[item]) return readRoomBuy({ ok: false, reason: 'unknown_item' }, item);
         if (w.room.owned.includes(item)) return readRoomBuy({ ok: false, reason: 'owned' }, item);
         const price = w.room.prices[item];
         if (w.spend < price) return readRoomBuy({ ok: false, reason: 'short', need: price - w.spend }, item);
         w.spend -= price;
         w.room.owned.push(item);
         roomKeys.set(key, item);
         return readRoomBuy({ ok: true, item, price, to_spend: w.spend, repeat: false }, item);
      },
      wardrobeWear: async (item) => {
         await wait('wardrobe_wear');
         if (!w.wardrobe.on || !spendOn()) return readWardrobeWear(off);
         if (item !== null && !w.wardrobe.owned.includes(item)) return readWardrobeWear({ ok: false, reason: 'not_owned' });
         w.wardrobe.worn = item;
         return readWardrobeWear({ ok: true, worn: item });
      },
      event: (kind, fields) => {
         w.events.push({ ...(fields ?? {}), kind });
      }
   };
   const wardrobeKeys = new Map<string, WardrobeId>();
   // ── the dressing room, by the rules of 20270102160000_dressing_room.sql ──
   const dressOn = () => w.dress.on && spendOn();
   const dressHas = (id: string) => {
      const p = WEARABLE.find((x) => x.id === id);
      return Boolean(p) && (p?.how === 'free' || (p?.how === 'gold' ? w.dress.best >= (p.gold ?? 0) : w.dress.owned.includes(id)));
   };
   const dressWaiting = () =>
      [
         ...Array.from({ length: Math.floor(w.played.stars / 10) }, (_, i) => `stars-${i + 1}`),
         ...Array.from({ length: w.dress.weeks + (w.dress.days >= 5 ? 1 : 0) }, (_, i) => `week-${i + 1}`)
      ].filter((b) => !w.dress.opened.includes(b));
   const dressKeys = new Map<string, { piece: string; price: number }>();
   /** What she wears as the server sends it: pieces and colours apart. */
   const dressSent = () => {
      const all = Object.entries(w.dress.worn).map(([slot, id]) => [slot, splitPiece(id)] as const);
      return {
         worn: Object.fromEntries(all.map(([slot, p]) => [slot, p.piece])),
         colors: Object.fromEntries(all.flatMap(([slot, p]) => (p.color ? [[slot, p.color]] : [])))
      };
   };
   const dressShareView = () => {
      const { pay, done, room } = w.dress.share;
      return done ? { amount: pay, done } : pay && room ? { amount: pay, done } : null;
   };
   const dressOutfit = (outfit: DressWorn) => {
      if (!dressOn()) return readDressWear(off);
      if (w.dress.failWear) {
         w.dress.failWear = false;
         return readDressWear({ ok: false, reason: 'error' });
      }
      for (const slot of WEAR_SLOTS) {
         const { piece: id, color } = splitPiece(outfit[slot] ?? '');
         if (!id) continue;
         if (!WEARABLE.some((p) => p.id === id && p.slot === slot)) return readDressWear({ ok: false, reason: 'unknown_piece' });
         if (!dressHas(id)) return readDressWear({ ok: false, reason: 'not_owned' });
         if (color && !COLOURS[id]?.includes(color)) return readDressWear({ ok: false, reason: 'unknown_color' });
      }
      w.dress.worn = { ...outfit };
      return readDressWear({ ok: true, ...dressSent() });
   };
   const dress = {
      dress: async () => {
         await wait('my_dress');
         if (!dressOn()) return readDress(off);
         return readDress({
            ok: true,
            to_spend: w.spend,
            name: w.dress.name,
            ...dressSent(),
            share: dressShareView(),
            pieces: WEARABLE.map((p) => ({ ...p, owned: dressHas(p.id), colors: COLOURS[p.id] ?? [] })),
            boxes: {
               waiting: dressWaiting().length,
               stars: w.on.games ? { n: w.played.stars % 10, of: 10 } : null,
               week: { n: Math.min(5, w.dress.days), of: 5 }
            }
         });
      },
      dressLook: async () => {
         await wait('my_dress_look');
         return readDressLook(dressOn() ? { ok: true, ...dressSent() } : off);
      },
      dressWear: async (slot: keyof DressWorn, piece: string | null) => {
         await wait('dress_wear');
         const next = { ...w.dress.worn };
         if (piece) next[slot] = piece;
         else delete next[slot];
         return dressOutfit(next);
      },
      dressWearAll: async (outfit: DressWorn) => {
         await wait('dress_wear_all');
         return dressOutfit(outfit);
      },
      dressBuy: async (piece: string, key: string) => {
         await wait('dress_buy');
         const first = dressKeys.get(key);
         if (first) return readDressBuy({ ok: true, ...first, to_spend: w.spend, repeat: true }, piece);
         if (!dressOn()) return readDressBuy(off, piece);
         const price = WEARABLE.find((p) => p.id === piece)?.price;
         if (!price) return readDressBuy({ ok: false, reason: 'unknown_piece' }, piece);
         if (dressHas(piece)) return readDressBuy({ ok: false, reason: 'owned' }, piece);
         if (w.spend < price) return readDressBuy({ ok: false, reason: 'short', need: price - w.spend }, piece);
         w.spend -= price;
         w.dress.owned.push(piece);
         dressKeys.set(key, { piece, price });
         return readDressBuy({ ok: true, piece, price, to_spend: w.spend, repeat: false }, piece);
      },
      dressName: async (name: string) => {
         await wait('dress_name');
         if (!dressOn()) return readDressName(off);
         if (name && !nameOk(name)) return readDressName({ ok: false, reason: 'bad_name' });
         w.dress.name = name || null;
         return readDressName({ ok: true, name: w.dress.name });
      },
      dressBox: async () => {
         await wait('dress_box_open');
         if (!dressOn()) return readDressBox(off);
         const box = dressWaiting()[0];
         if (!box) return readDressBox({ ok: false, reason: 'none' });
         const left = WEARABLE.filter((p) => (p.how === 'buy' || p.how === 'box') && !dressHas(p.id));
         const piece = left.find((p) => p.id === w.dress.next)?.id ?? left[0]?.id ?? null;
         w.dress.opened.push(box);
         w.dress.next = null;
         if (piece) w.dress.owned.push(piece);
         else w.spend += 5;
         return readDressBox({ ok: true, piece, points: piece ? 0 : 5, to_spend: w.spend, waiting: dressWaiting().length });
      },
      dressShare: async () => {
         await wait('dress_share');
         if (!dressOn()) return readDressShare(off);
         const now = dressShareView();
         if (!now || now.done) return readDressShare({ ok: true, paid: 0 });
         w.dress.share.done = true;
         w.spend += now.amount;
         return readDressShare({ ok: true, paid: now.amount, to_spend: w.spend });
      }
   };
   const roomKeys = new Map<string, RoomId>();
   // bakery_trade with a key: the same key again answers the first result (repeat: true) and takes nothing twice.
   const byKey = new Map<string, TradeResult>();
   const keyedTrade = async (item: ItemId, key: string): Promise<TradeResult> => {
      const first = byKey.get(key);
      if (first) {
         opts.log?.push('bakery_trade');
         return first.ok ? { ...first, repeat: true } : first;
      }
      const r = await api.trade(item, key);
      if (key) byKey.set(key, r);
      return r;
   };
   // Like the real adapter: a failing read is null, a failing action is its "error" answer. Never a throw.
   const err = { ok: false, reason: 'error' };
   const safe =
      <A extends unknown[], T>(fn: (...a: A) => Promise<T>, fallback: () => T) =>
      (...a: A) =>
         fn(...a).catch(fallback);
   const todayRaw = () => {
      const d = w.daily;
      return {
         ok: true,
         on: w.on.spend,
         day: '2026-12-13',
         overdue: d.overdue,
         not_now: d.notNow,
         spin: {
            daily: d.daily,
            extra: d.extra,
            left: (d.daily ? 1 : 0) + (d.extra ? 1 : 0),
            full: d.full,
            done_today: !d.daily,
            ...(d.limit ? { limit: d.limit, last_limit: d.lastLimit } : {}),
            slices: d.slices,
            last: d.last
         },
         feed: { on: w.on.hub, done: w.feed.week[6], streak: w.feed.streak },
         play: { on: w.on.games, done: d.played, left: w.on.games ? w.play.left : null },
         streak: { days: d.streak, today: d.streakToday, next: d.next },
         mission: d.mission,
         goal: d.goal,
         waited_out: d.waitedOut ? { amount: d.waitedOut } : null,
         earned_today: d.earned,
         ceiling: 25,
         to_spend: w.spend,
         ...(d.week
            ? {
                 week: {
                    days: d.streakToday || w.feed.week[6] || d.played ? [...new Set([...d.week.days, '2026-12-13'])] : d.week.days,
                    steps: d.week.steps,
                    play: w.on.games ? { days: d.week.played, today: d.week.playedToday || d.played, luck: w.on.hub ? 3 : null } : null,
                    feed: w.on.hub
                       ? { every: w.feed.every, amount: w.feed.reward, to: w.feed.every - (w.feed.streak % w.feed.every) }
                       : null
                 }
              }
            : {})
      };
   };
   const daily = {
      today: async () => {
         await wait('today_state');
         return readToday(todayRaw());
      },
      dailySpin: async () => {
         await wait('daily_spin');
         const d = w.daily;
         if (!w.on.spend) return readDailySpin(off);
         if (d.overdue) return readDailySpin({ ok: false, reason: 'overdue' });
         if (!d.daily && !d.extra) return readDailySpin({ ok: false, reason: 'done' });
         if (d.full) return readDailySpin({ ok: false, reason: 'full' });
         const kind = d.daily ? 'daily' : 'early';
         if (d.limitWin && d.limit?.open) {
            w.daily = { ...d, daily: false, extra: kind === 'daily' ? d.extra : false, limitWin: false, lastLimit: true };
            return readDailySpin({
               ok: true,
               prize: 0,
               limit: 1,
               claim: d.limitClaim,
               kind,
               slices: d.slices,
               left: w.daily.extra ? 1 : 0,
               streak: d.streak,
               to_spend: w.spend,
               limit_slice: d.limit
            });
         }
         w.daily = {
            ...d,
            daily: false,
            extra: kind === 'daily' ? d.extra : false,
            last: { prize: d.prize, kind },
            streak: d.streakToday ? d.streak : d.streak + 1,
            streakToday: true,
            earned: d.earned + d.prize
         };
         w.spend += d.prize;
         return readDailySpin({
            ok: true,
            prize: d.prize,
            kind,
            slices: d.slices,
            left: w.daily.extra ? 1 : 0,
            streak: w.daily.streak,
            to_spend: w.spend,
            ...(d.limit ? { limit_slice: d.limit } : {})
         });
      },
      missionUse: async () => {
         await wait('daily_mission_use');
         const m = w.daily.mission;
         if (!m?.ready) return readMissionUse({ ok: false, reason: 'none' });
         w.daily = { ...w.daily, mission: { ...m, ready: false, used: true } };
         // the lucky try's own shapes (lucky_try_view): a win lands on the limit now (limit claims off)
         return readMissionUse({ ok: true, try: w.luckyWins ? { won: true, luck: 2, limit: w.limit + 1 } : { won: false, luck: 2 } });
      }
   };
   return {
      playPrizes: safe(
         async () => {
            await wait('my_play_prizes');
            // (the server's own shape; the cups of 'races' are read by the races page, src/views/tansan/api.ts)
            const races = w.played.wins ? { bamboo: { wins: w.played.wins, best: 96 } } : {};
            return readPlayPrizes(w.on.games ? { ok: true, stars: w.played.stars, wins: w.played.wins, races } : off);
         },
         () => null
      ),
      today: safe(daily.today, () => null),
      dailySpin: safe(daily.dailySpin, () => readDailySpin(err)),
      missionUse: safe(daily.missionUse, () => readMissionUse(err)),
      summary: safe(api.summary, () => null),
      bakery: safe(api.bakery, () => null),
      hub: safe(api.hub, () => null),
      trade: safe(keyedTrade, () => readTrade(err, 'limit')),
      claimPandesal: safe(api.claimPandesal, () => readClaimPandesal(err)),
      limitClaims: safe(api.limitClaims, () => null),
      claimLimit: safe(api.claimLimit, () => ({ ok: false as const })),
      feed: safe(api.feed, () => readFeed(err)),
      jarSet: safe(api.jarSet, () => readJarSet(err)),
      jarTick: safe(api.jarTick, () => readJarTick(err)),
      lessonWeek: safe(api.lessonWeek, () => readLessonWeek(err)),
      lessonAnswer: safe(api.lessonAnswer, () => readLessonAnswer(err)),
      wardrobe: safe(api.wardrobe, () => null),
      wardrobeBuy: (item, key) => api.wardrobeBuy(item, key).catch(() => readWardrobeBuy(err, item)),
      roomBuy: (item, key) => api.roomBuy(item, key).catch(() => readRoomBuy(err, item)),
      wardrobeWear: safe(api.wardrobeWear, () => readWardrobeWear(err)),
      dress: safe(dress.dress, () => null),
      dressLook: safe(dress.dressLook, () => null),
      dressWear: (slot, piece) => dress.dressWear(slot, piece).catch(() => readDressWear(err)),
      dressWearAll: safe(dress.dressWearAll, () => readDressWear(err)),
      dressBuy: (piece, key) => dress.dressBuy(piece, key).catch(() => readDressBuy(err, piece)),
      dressName: safe(dress.dressName, () => readDressName(err)),
      dressBox: safe(dress.dressBox, () => readDressBox(err)),
      dressShare: safe(dress.dressShare, () => readDressShare(err)),
      zooGift: safe(
         async () => {
            await wait('my_zoo_gift');
            return readZooGift(w.zoo && spendOn() ? { ok: true, on: true, ...w.zoo } : off);
         },
         () => null
      ),
      zooGiftSeen: safe(
         async () => {
            await wait('zoo_gift_seen');
            if (w.zoo?.newest) w.zoo = { ...w.zoo, newest: { ...w.zoo.newest, seen: true } };
            return Boolean(w.zoo);
         },
         () => false
      ),
      event: api.event
   };
};
