// What the screens get from the server, in the app's own shape. api.ts turns the RPC answers into these
// (and nothing else touches the raw rows); mock.ts produces them for tests and the harness.

import type { GameId, RivalId } from '@/views/tansan/config';
import type { RivalPace, TraceEntry } from '@/views/tansan/sims/race';

export type CapKind = 'small' | 'big' | 'gold';

/** One cap: unpeeled ones carry no value (the server tells it on peel). */
export type CapRow = { id: string; design: number; peeled: boolean; kind: CapKind | null; pts: number | null };

export type MyCaps = {
   /** The caps switch for this account. False = no cap surface anywhere. */
   enabled: boolean;
   unpeeled: CapRow[];
   /** Designs collected so far (album). */
   collected: number;
   albumSize: number;
};

export type PeelResult = { capId: string; kind: CapKind; pts: number; design: number; collected: number; albumSize: number; balance: number | null };

export type Pandesal = {
   /** Fiesta (games) switch for this account. */
   gamesEnabled: boolean;
   balance: number;
   playsLeft: number;
   playsPerDay: number;
   entry: Partial<Record<GameId, number>>;
   /** Which games are open (a game missing here shows as "soon"). */
   games: GameId[];
   best: Partial<Record<GameId, number>>;
   /** A guaranteed +$1 is waiting to be claimed (shows the gold chip). */
   claimWaiting: boolean;
   /** Board switch: "Today's race" on the result. */
   boardEnabled: boolean;
};

export type StartRefusal = 'no_plays' | 'short' | 'off' | 'error';
export type GameStart =
   | { ok: true; playId: string; game: GameId; seed: number; rivals: RivalPace[]; entry: number; balance: number; playsLeft: number }
   | { ok: false; reason: StartRefusal; balance?: number; playsLeft?: number };

export type FinishInput = { playId: string; game: GameId; score: number; trace: TraceEntry[]; raw: number; dropped: number; secs: number; tapMode: boolean; extra?: Record<string, unknown> };

export type BoardRow = { id: 'you' | RivalId; score: number };

export type GameResult = {
   ok: true;
   game: GameId;
   /** The score the server accepted (may be lower than sent if it was trimmed). */
   score: number;
   /** 0 = first. */
   place: number;
   pay: number;
   rivals: BoardRow[];
   best: number;
   newBest: boolean;
   balance: number;
   playsLeft: number;
   /** Pandesal more for the next place up, or null (first, or the server did not say). */
   nextPlaceMore: number | null;
   /** "Faster than n of 10 players today", only when the server supplies it. */
   fasterThan: number | null;
};
export type GameFinish = GameResult | { ok: false };

export type Board = { game: GameId; rows: BoardRow[]; best: number | null };

export interface TansanApi {
   myCaps(): Promise<MyCaps>;
   peelCap(capId: string, how: 'drag' | 'tap'): Promise<PeelResult | null>;
   myPandesal(): Promise<Pandesal | null>;
   gameStart(game: GameId): Promise<GameStart>;
   gameFinish(input: FinishInput): Promise<GameFinish>;
   gameBoard(game: GameId): Promise<Board | null>;
   /** Measurement only (spec 6m): abandon, tap-version switch, sound toggle. Never throws, never waits. */
   event(name: string, props: Record<string, unknown>): void;
}

export const CAPS_OFF: MyCaps = { enabled: false, unpeeled: [], collected: 0, albumSize: 20 };
