// A stand-in for Morning Rush's server calls, for the tests: same answers, same rules, its LEVELS READ FROM THE
// MIGRATION (the one place they are written), so a test can never play another table than the server's. Not app code.
import { readFileSync } from 'node:fs';

export const MIGRATION = 'supabase/migrations/20270102100000_morning_rush.sql';

export type LevelRow = {
   level: number;
   breads: number;
   counter: number;
   n: number;
   gap_ms: number;
   sizes: string;
   patience_ms: number;
   twos: number;
   oven: boolean;
   family: boolean;
   shark: boolean;
   min_s: number;
};
const KEYS = ['level', 'breads', 'counter', 'n', 'gap_ms', 'sizes', 'patience_ms', 'twos', 'oven', 'family', 'shark', 'min_s'] as const;

/** The rows of app_private.rush_levels(), as the migration writes them. */
export function levelRows(sql: string = readFileSync(MIGRATION, 'utf8')): LevelRow[] {
   const body = sql.slice(sql.indexOf('function app_private.rush_levels()'));
   const rows = [...body.slice(0, body.indexOf('$function$;')).matchAll(/^\s*\(\s*(\d+,.*?)\),?\s*$/gm)];
   return rows.map((m) => {
      const v = m[1].split(',').map((s) => s.trim());
      return Object.fromEntries(
         KEYS.map((k, i) => [
            k,
            v[i].startsWith("'") ? v[i].slice(1, -1) : v[i] === 'true' ? true : v[i] === 'false' ? false : Number(v[i])
         ])
      ) as LevelRow;
   });
}

export type RushWorld = {
   on: boolean;
   ok: boolean;
   stars: Record<number, number>;
   owed: number;
   paidToday: number;
   toSpend: number;
   dayParts: number;
   dayStars: number | null;
   fail: Record<string, 'error' | 'hang' | number>;
   seed: number;
};
export const PER_DAY = 12;

export function createRushServer(levels: LevelRow[], over: Partial<RushWorld> = {}) {
   const w: RushWorld = {
      on: true,
      ok: true,
      stars: {},
      owed: 0,
      paidToday: 0,
      toSpend: 20,
      dayParts: 0,
      dayStars: null,
      fail: {},
      seed: 7,
      ...over
   };
   const runs = new Map<string, { level: number | null; row: LevelRow; done: Record<string, unknown> | null }>();
   const calls: { fn: string; args: Record<string, unknown> }[] = [];
   const cleared = () => Math.max(0, ...Object.keys(w.stars).map(Number));
   const pay = () => {
      const n = Math.min(w.owed, PER_DAY - w.paidToday);
      w.owed -= n;
      w.paidToday += n;
      w.toSpend += n;
      return n;
   };
   const money = () => ({ owed: w.owed, left_today: PER_DAY - w.paidToday, to_spend: w.toSpend });
   const send = ({ min_s: _, ...row }: LevelRow) => row;
   const answer = (fn: string, args: Record<string, unknown>): unknown => {
      if (!w.on) return { ok: false, reason: 'off' };
      if (!w.ok) return { ok: false, reason: 'not_now' };
      const day = cleared() >= 5 ? Math.min(20, cleared()) : null;
      if (fn === 'rush_state')
         return {
            ok: true,
            levels: levels.map(send),
            stars: w.stars,
            open_level: Math.min(levels.length, cleared() + 1),
            daily: { open: day !== null, pay: 2, stars: w.dayStars, done: w.dayParts >= 2 },
            ...money()
         };
      if (fn === 'rush_collect') return { ok: true, paid: pay(), ...money() };
      if (fn === 'rush_start') {
         const daily = args.p_level === 'daily';
         const level = daily ? day : Number(args.p_level);
         const row = levels.find((l) => l.level === level);
         if (daily && !row) return { ok: false, reason: 'locked' };
         if (!row) return { ok: false, reason: 'unknown_level' };
         if (!daily && row.level > 1 && !w.stars[row.level - 1]) return { ok: false, reason: 'locked' };
         const run = `00000000-0000-4000-8000-${String(runs.size + 1).padStart(12, '0')}`;
         runs.set(run, { level: daily ? null : row.level, row, done: null });
         return { ok: true, run, seed: w.seed, daily, level: send(row) };
      }
      if (fn === 'rush_finish') {
         const r = runs.get(String(args.p_run));
         if (!r) return { ok: false, reason: 'not_found' };
         if (r.done) return { ...r.done, ok: false, reason: 'replayed' };
         const served = Number(args.p_served);
         const { n } = r.row;
         if (served + Number(args.p_missed) !== n) return { ok: false, reason: 'impossible' };
         const stars = served >= n ? 3 : served >= Math.ceil(0.85 * n) ? 2 : served >= Math.ceil(0.6 * n) ? 1 : 0;
         let fresh = 0;
         if (r.level !== null) {
            fresh = Math.max(0, stars - (w.stars[r.level] ?? 0));
            if (stars) w.stars[r.level] = Math.max(stars, w.stars[r.level] ?? 0);
            w.owed += fresh;
         } else {
            w.dayStars = Math.max(stars, w.dayStars ?? 0);
            const parts = Math.max(w.dayParts, stars === 3 ? 2 : stars ? 1 : 0);
            w.owed += parts - w.dayParts;
            w.dayParts = parts;
         }
         r.done = { ok: true, stars, served, n, new_stars: fresh, paid: pay(), ...money() };
         return r.done;
      }
      return { ok: false, reason: 'not_found' };
   };
   const rpc = (fn: string, args?: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
      calls.push({ fn, args: args ?? {} });
      const f = w.fail[fn];
      if (f === 'hang') return new Promise(() => {});
      if (f === 'error') return Promise.resolve({ data: null, error: new Error('down') });
      // a number: the answer is lost this many times, but the server did its part
      if (typeof f === 'number' && f > 0) {
         w.fail[fn] = f - 1;
         answer(fn, args ?? {});
         return Promise.resolve({ data: null, error: new Error('lost') });
      }
      return Promise.resolve({ data: answer(fn, args ?? {}), error: null });
   };
   return { w, calls, rpc, answer };
}
