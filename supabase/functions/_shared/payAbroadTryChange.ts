// "Test the change": the owner presses one button and a few cents of HIS OWN USDC, already in his Binance, go the way a
// borrower's cash-out goes: changed to USDT, moved from Spot to Funding, and the team is told (George, 2027-01-02: he has no
// Philippine account to do a whole cash-out with, and the change had never run with real money).
//
// It is the real thing, coinStep of payAbroadCashIn.ts, on a cash-out that exists only in memory: no borrower, no row, nothing
// to sell. Only the owner can start it, only by pressing the button, and only for a deposit of a dollar at most. Not while a
// borrower's money is being changed: both would take from the same Spot wallet.
import { type CoinDeps, type CoinRow, coinStep, coinWhy } from './payAbroadCashIn.ts';
import { binanceCall, type Call, refillLinked, refused } from './payAbroadRefill.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const TRY_LEAST = 0.01;
export const TRY_MOST = 1;
const TRIED = 'pay_abroad_change_tested';
/** A lost answer is asked about only 75 seconds later (coinStep), so it looks for a minute and a half in all. */
const ROUNDS = 23;
const PAUSE_MS = 4_000;

export type TryWhy = 'no_key' | 'no_answer' | 'busy' | 'no_deposit' | 'tried' | 'slow' | 'stuck';
export type TryResult = { ok: true; usdc: number; usdt: number } | { ok: false; why: TryWhy; says?: string };

type Deposit = { tx: string; amount: number };
/** His newest finished deposit of USDC on Base that is small enough to try with. */
export const smallDeposit = (body: unknown): Deposit | null => {
   for (const d of (Array.isArray(body) ? body : []) as Array<Record<string, unknown>>) {
      const amount = Number(d.amount);
      if (d.coin !== 'USDC' || String(d.network ?? '').toUpperCase() !== 'BASE' || ![1, 6].includes(Number(d.status))) continue;
      if (amount >= TRY_LEAST && amount <= TRY_MOST && d.txId) return { tx: String(d.txId), amount };
   }
   return null;
};

/** A table with one cash-out in it that is nowhere else. It knows what coinStep asks of a table, and nothing more. */
const inMemory = (row: CoinRow) => ({
   from: () => {
      let set: Record<string, unknown> | null = null;
      const checks: Array<(r: Record<string, unknown>) => boolean> = [];
      const mem = row as unknown as Record<string, unknown>;
      const run = () => {
         if (!checks.every((c) => c(mem))) return null;
         if (set) Object.assign(mem, set);
         return { ...mem };
      };
      const api = {
         select: () => api,
         update: (v: Record<string, unknown>) => ((set = v), api),
         eq: (k: string, v: unknown) => (checks.push((r) => r[k] === v), api),
         not: () => api,
         limit: () => Promise.resolve({ data: [] }),
         maybeSingle: () => Promise.resolve({ data: run() })
      };
      return api;
   }
});

export type TryDeps = { call: Call; now: () => number; pause: (ms: number) => Promise<void>; post: (text: string) => Promise<unknown> };

export const tryChange = async (svc: Svc, ownerId: string, deps: Partial<TryDeps> & Pick<TryDeps, 'post'>): Promise<TryResult> => {
   if (!deps.call && !refillLinked()) return { ok: false, why: 'no_key' };
   const call = deps.call ?? binanceCall(svc);
   const now = deps.now ?? Date.now;
   const pause = deps.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

   const { data: running, error } = await svc
      .from('pay_abroad_cash_outs')
      .select('id')
      .eq('status', 'locked')
      .in('coin_state', ['coming', 'quoted', 'converting', 'changed', 'moving'])
      .limit(1);
   if (error) return { ok: false, why: 'no_answer' };
   if (running?.length) return { ok: false, why: 'busy' };

   const list = await call('GET', '/sapi/v1/capital/deposit/hisrec', { coin: 'USDC' });
   if (list.status === 0 || refused(list)) return { ok: false, why: 'no_answer', says: refused(list) ?? undefined };
   const found = smallDeposit(list.body);
   if (!found) return { ok: false, why: 'no_deposit' };
   const { data: before } = await svc.from('telegram_bot_settings').select('value').eq('key', TRIED).maybeSingle();
   if (before?.value === found.tx) return { ok: false, why: 'tried' };

   const at = new Date(now()).toISOString();
   const row: CoinRow = {
      id: 'test',
      user_id: ownerId,
      status: 'locked',
      usd: found.amount,
      tx_hash: found.tx,
      locked_at: at,
      float_wallet: null,
      coin_state: 'coming',
      coin_quote_id: null,
      coin_quote_until: null,
      coin_convert_id: null,
      coin_usdt: null,
      coin_asked_at: null,
      coin_move_id: null,
      coin_attempts: 0,
      coin_error: null,
      coin_person_at: null,
      coin_at: null
   };
   // Written down before anything is asked of Binance: one deposit is tried once, also when the answer gets lost.
   const { error: noted } = await svc.from('telegram_bot_settings').upsert({ key: TRIED, value: found.tx }, { onConflict: 'key' });
   if (noted) return { ok: false, why: 'no_answer' };

   const table = inMemory(row);
   const step: CoinDeps = { call, now, ready: () => Promise.resolve(), stuck: () => Promise.resolve() };
   for (let i = 0; i < ROUNDS; i += 1) {
      const next = await coinStep(table, { ...row }, step);
      if (row.coin_state === 'ready') {
         const usdt = Number(row.coin_usdt);
         await deps.post(
            [
               '🔒 Cash-out ready to sell · TEST',
               `Only the owner's own test: $${found.amount} USDC became ${usdt} USDT in your Binance, and it is in Funding.`,
               'There is nothing to sell and nobody waits for money.'
            ].join('\n')
         );
         return { ok: true, usdc: found.amount, usdt };
      }
      if (row.coin_person_at) return { ok: false, why: 'stuck', says: coinWhy(row.coin_error ?? '') };
      if (next === 'wait') await pause(PAUSE_MS);
   }
   return { ok: false, why: 'slow', says: row.coin_error ?? undefined };
};
