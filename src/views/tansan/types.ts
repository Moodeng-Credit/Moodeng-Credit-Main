// What the screens get from the server, in the app's own shape. api.ts turns the RPC answers
// (N/pandesal-contract.md v1) into these and nothing else touches the raw rows; mock.ts produces them for
// the tests and the harness.

import type { GameId, RivalId } from '@/views/tansan/config';
import type { RivalPace, TraceEntry } from '@/views/tansan/sims/race';
import type { BiteTrace } from '@/views/tansan/trace';

export type CapKind = 'small' | 'big' | 'gold';

/** An unpeeled cap: no value until peel_cap answers. `design` is 1..albumSize. */
export type CapRow = { id: string; design: number };

export type MyCaps = {
   /** my_caps answered ok (caps switched on for this account). False = no cap surface anywhere. */
   enabled: boolean;
   unpeeled: CapRow[];
   /** Designs peeled at least once (1-based), for the album. */
   designs: number[];
   albumSize: number;
   toSpend: number | null;
};

export type Golden = { amount: number; claimId: string | null; newLimit: number | null };
export type PeelResult = { capId: string; kind: CapKind; pts: number; design: number; toSpend: number | null; golden: Golden | null; already: boolean };

/** my_pandesal().games (contract #23): the same numbers for all four games; null while games are off. */
export type GamesInfo = { entry: number; playsPerDay: number; playsLeft: number; pay: number[]; firstPremium: number; dailyFull: boolean };
/** my_pandesal: which surfaces are on, the basket, the stall numbers. */
export type Pandesal = { capsOn: boolean; gamesOn: boolean; /** Moodeng's place is open to her (/while-you-wait). */ hubOn: boolean; toSpend: number | null; games: GamesInfo | null };

export type StartRefusal = 'no_plays' | 'short' | 'off' | 'not_now' | 'too_fast' | 'error';
export type GameStart =
   | {
        ok: true;
        playId: string;
        game: GameId;
        seed: number;
        rivals: RivalPace[];
        entry: number;
        /** Pandesal by place, 1st..4th (this play's table, from the server). */
        pay: number[];
        durationS: number;
        windowS: number;
        toSpend: number;
        playsLeft: number;
        /** #35: today's game Pandesal is used up: this play costs nothing and pays nothing (still playable). */
        dailyFull: boolean;
     }
   | { ok: false; reason: StartRefusal; need?: number };

export type FinishInput = {
   playId: string;
   game: GameId;
   score: number;
   /** Score gained in each second (game_finish p_trace). */
   perSecond: number[];
   /** This play's pay table from game_start (only used to say "n more for the next place"). */
   pay: number[];
   /** Big Bite's swallowed / landed per second (contract #20). */
   bite?: BiteTrace | null;
   /** The full input log (spec 6m), sent as p_log (contract #21). */
   trace: TraceEntry[];
   tapMode: boolean;
};

export type BoardRow = { id: 'you' | RivalId; score: number };

export type GameResult = {
   ok: true;
   game: GameId;
   score: number;
   /** 0 = first (the contract's place is 1-based; converted once in api.ts). */
   place: number;
   /** payout + premium. */
   pay: number;
   premium: number;
   rivals: BoardRow[];
   best: number;
   newBest: boolean;
   balance: number;
   playsLeft: number;
   /** Pandesal more the next place up pays, from the server's pay table; null when first or unknown. */
   nextPlaceMore: number | null;
   /** "Faster than n of 10 players today", only when the server supplies it. */
   fasterThan: number | null;
   entryRefunded: boolean;
   dailyFull: boolean;
};
export type FinishRefusal = 'off' | 'not_found' | 'replayed' | 'early' | 'late' | 'impossible' | 'bad_trace' | 'error';
/** entryRefunded: true / false from the server (#19); null = no answer at all (offline). */
export type GameFinish = GameResult | { ok: false; reason: FinishRefusal; entryRefunded: boolean | null };
/** game_abandon (#18): the entry comes back once; plays left is the server's. */
export type Abandon = { ok: true; already: boolean; entryRefunded: boolean; toSpend: number | null; playsLeft: number | null } | { ok: false; reason: string };

export type Board = { game: GameId; rows: BoardRow[]; best: number | null; playsLeft: number | null; fasterThan: number | null };

/** What she did in each race she has finished at least once (my_play_prizes, 'races'): wins = finished in 1st place. */
export type RaceRecords = Partial<Record<GameId, { wins: number; best: number }>>;

export interface TansanApi {
   myCaps(): Promise<MyCaps>;
   peelCap(capId: string): Promise<PeelResult | null>;
   myPandesal(): Promise<Pandesal | null>;
   gameStart(game: GameId, device?: string): Promise<GameStart>;
   gameFinish(input: FinishInput): Promise<GameFinish>;
   gameBoard(game: GameId): Promise<Board | null>;
   /** For the cups. null = not known (older server, failed): no cup is shown. */
   raceRecords(): Promise<RaceRecords | null>;
   /** Leaving a race (or a long hidden tab): the server gives the entry back. Never throws. */
   gameAbandon(playId: string): Promise<Abandon>;
   /** A golden cap's +$1 (existing claim_limit_increase(p_id)). The new limit, or null. */
   claimLimit(claimId: string): Promise<number | null>;
   /** Measurement only (spec 6m, tansan_event #22): tap_version, peel, sound, abandon… Fire and forget. */
   event(name: string, props: Record<string, unknown>): void;
}

export const CAPS_OFF: MyCaps = { enabled: false, unpeeled: [], designs: [], albumSize: 20, toSpend: null };
