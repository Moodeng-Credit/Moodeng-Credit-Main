// Tansan fiesta: the numbers the games PLAY by (approved prototype N/tansan/tansan.html, CONFIG.races).
// Only the input rules and timing live here. Entry, payouts, places, plays per day and what is under a cap are
// the server's (pandesal contract); the client never works them out.

export type GameId = 'munch' | 'bite' | 'tug' | 'bangka';
export const GAME_IDS: readonly GameId[] = ['munch', 'bite', 'tug', 'bangka'];
/**
 * What borrowers can pick on /play (owner decision 2026-12-01: Bangka Race is out, Shark Chomp takes its slot as
 * the fourth tile). Bangka's sim, renderer and strings stay in the code but no tile or link reaches it; the
 * server has no per-game switch, so game_start('bangka') is only hidden here, not refused.
 */
export const PLAY_IDS: readonly GameId[] = ['munch', 'bite', 'tug'];
export type RivalId = 'pio' | 'kiko' | 'tala';
export const RIVAL_IDS: readonly RivalId[] = ['pio', 'kiko', 'tala'];

export type RaceRules = {
   secs: number;
   unit: 'bites' | 'pulls' | 'strokes';
   /** Counted actions per second at most (anti auto-tap); `burst` = how many may come at once. */
   capRate: number;
   burst: number;
};

export const RACES: Record<GameId, RaceRules> = {
   munch: { secs: 10, unit: 'bites', capRate: 15, burst: 3 },
   bite: { secs: 30, unit: 'bites', capRate: 4, burst: 4 },
   tug: { secs: 8, unit: 'pulls', capRate: 8, burst: 2 },
   bangka: { secs: 10, unit: 'strokes', capRate: 12, burst: 2 }
};

export const MUNCH = { comboAt: 7 } as const;
export const BITE = { maxLanded: 3, fall: [150, 330] as const, gap: [1.25, 0.62] as const, cols: 5, colW: 56, x0: 20, hippoH: 100 } as const;
export const TUG = { swipePx: 40, swipeMs: 400, shark: 3.3 } as const;

/** Before Go: 3, 2, 1 (0.8 s each). */
export const COUNTDOWN = 2.4;
/** How long the end banner ("Time!") stays before the result. */
export const END_HOLD = 1.3;
/** The fixed step every sim runs at. Inputs are stamped with the step index. */
export const DT = 1 / 120;

/**
 * 3, 2, 1 in 1.8 seconds. The race's own clock still counts its 2.4 (every step of it, so what a race logs and sends is exactly
 * what it was): before Go a step just takes three quarters of its time.
 */
export const COUNTDOWN_MS = 1800;
export const stepCost = (t: number): number => (t < 0 ? (DT * COUNTDOWN_MS) / (COUNTDOWN * 1000) : DT);

/** Moodeng's friends. Characters from her world, never presented as other borrowers. */
export const RIVALS: Record<RivalId, { name: string; short: string; img: string; line: 'rivPio' | 'rivKiko' | 'rivTala' }> = {
   pio: { name: 'Pawikan Pio', short: 'Pio', img: 'r-pio.webp', line: 'rivPio' },
   kiko: { name: 'Kalabaw Kiko', short: 'Kiko', img: 'r-kiko.webp', line: 'rivKiko' },
   tala: { name: 'Tarsier Tala', short: 'Tala', img: 'r-tala.webp', line: 'rivTala' }
};

export const ASSET = (name: string) => `/tansan/${name}`;
