// Repay from abroad: reading Binance's own trade history with the owner's READ-ONLY key, and moving our orders the way
// Binance shows (payAbroadBinance.ts has the rules). This takes two taps off the team: "I tapped it in Binance" and "The
// USDT arrived".
//
// The key is two function secrets, BINANCE_READ_KEY and BINANCE_READ_SECRET, which only the owner sets. It can read and
// nothing else: nothing is bought, confirmed, cancelled or withdrawn with it, and this file never asks Binance for
// anything but the history. Without the key this file does nothing, and the team's taps work as before.
import { type BinanceOrder, binanceWhy, historyQuery, matchBinance, readBinanceOrders, stepFor } from './payAbroadBinance.ts';
import { movingNow } from './payAbroadKnown.ts';
import { type OrderRow, readySeconds } from './payAbroadOrders.ts';
import { applyBinance, nudgeSlowSellers, openFromFile, ordersToWatch } from './payAbroadOrdersRun.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

// Two of Binance's own addresses; a third would only make the team's page wait longer when Binance is down.
const HOSTS = ['https://api.binance.com', 'https://api1.binance.com'];
const STATE_KEY = 'pay_abroad_binance_state';

const keys = (): { key: string; secret: string } | null => {
   const key = (Deno.env.get('BINANCE_READ_KEY') ?? '').trim();
   const secret = (Deno.env.get('BINANCE_READ_SECRET') ?? '').trim();
   return key && secret ? { key, secret } : null;
};

/** Is a read-only key set at all? */
export const binanceLinked = (): boolean => keys() !== null;

const sign = async (secret: string, query: string): Promise<string> => {
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(query)));
   return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** The owner's orders on Binance P2P since `sinceMs`: the ones bought (a borrower paying in) or sold (cashing out). Throws with the reason in words. */
export const readHistory = async (sinceMs: number, now = Date.now(), tradeType: 'BUY' | 'SELL' = 'BUY'): Promise<BinanceOrder[]> => {
   const k = keys();
   if (!k) throw new Error('No Binance key is set.');
   const query = historyQuery(sinceMs, now, tradeType);
   const signature = await sign(k.secret, query);
   let last = 'Binance did not answer.';
   for (const host of HOSTS) {
      try {
         const res = await fetch(`${host}/sapi/v1/c2c/orderMatch/listUserOrderHistory?${query}&signature=${signature}`, {
            headers: { 'X-MBX-APIKEY': k.key },
            signal: AbortSignal.timeout(6_000)
         });
         const body = (await res.json().catch(() => null)) as { code?: unknown; data?: unknown } | null;
         if (res.ok && Array.isArray(body?.data)) return readBinanceOrders(body);
         last = binanceWhy(res.status, body?.code);
         // A refused key is refused everywhere: no point in asking the next host.
         if (body?.code === -2014 || body?.code === -2015) break;
      } catch (err) {
         last = `Binance did not answer (${err instanceof Error ? err.name : 'error'}).`;
      }
   }
   throw new Error(last);
};

export type BinanceState = { linked: boolean; ok: boolean | null; at: string | null; why: string | null };

/** How the link stands, for the team's page: set, and did the last read work. */
export const binanceState = async (svc: Svc): Promise<BinanceState> => {
   if (!binanceLinked()) return { linked: false, ok: null, at: null, why: null };
   try {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', STATE_KEY).maybeSingle();
      const saved = JSON.parse(String(data?.value || '{}')) as { ok?: boolean; at?: string; why?: string };
      return { linked: true, ok: typeof saved.ok === 'boolean' ? saved.ok : null, at: saved.at ?? null, why: saved.why ?? null };
   } catch {
      return { linked: true, ok: null, at: null, why: null };
   }
};

const saveState = async (svc: Svc, ok: boolean, why: string | null): Promise<void> => {
   try {
      await svc
         .from('telegram_bot_settings')
         .upsert({ key: STATE_KEY, value: JSON.stringify({ ok, at: new Date().toISOString(), why }) }, { onConflict: 'key' });
   } catch (err) {
      console.warn('payAbroad binance state', err instanceof Error ? err.message : err);
   }
};

let lastRun = 0;

/**
 * One look at Binance for every order that is running. Called by the one-minute job, and by the team's page while it is
 * open (`gentle` = not more often than every 15 seconds). With no order running Binance is not asked at all.
 * Never throws.
 */
export const watchBinance = async (
   svc: Svc,
   opts: { gentle?: boolean; now?: number; read?: typeof readHistory } = {}
): Promise<{ asked: boolean; moved: number; why?: string }> => {
   const now = opts.now ?? Date.now();
   if (!opts.read && !binanceLinked()) return { asked: false, moved: 0 };
   if (opts.gentle && now - lastRun < 15_000) return { asked: false, moved: 0 };
   lastRun = now;
   try {
      const orders = await ordersToWatch(svc);
      // A seller picked and nobody ready yet: nothing can be on Binance for it.
      const watched = orders.filter((o) => o.status !== 'picked' || o.ready_at || o.binance_order_no);
      if (!watched.length) return { asked: false, moved: 0 };
      const since = Math.min(...watched.map((o) => Date.parse(o.created_at))) - 3600_000;
      let list: BinanceOrder[];
      try {
         list = await (opts.read ?? readHistory)(since, now);
      } catch (err) {
         const why = err instanceof Error ? err.message : 'Binance did not answer.';
         await saveState(svc, false, why);
         return { asked: true, moved: 0, why };
      }
      await saveState(svc, true, null);
      const taken = new Set(orders.map((o) => o.binance_order_no).filter((n): n is string => Boolean(n)));
      let moved = 0;
      for (const order of watched) {
         const found = matchBinance(order, list, taken);
         if (!found) continue;
         taken.add(found.orderNumber);
         let current: OrderRow = order;
         if (order.binance_order_no !== found.orderNumber || order.binance_status !== found.orderStatus) {
            const { error } = await svc
               .from('pay_abroad_orders')
               .update({
                  binance_order_no: found.orderNumber,
                  binance_status: found.orderStatus,
                  binance_seen_at: new Date(now).toISOString()
               })
               .eq('id', order.id);
            // Another order holds that number (the unique index): it is not ours after all.
            if (error) continue;
            current = { ...order, binance_order_no: found.orderNumber, binance_status: found.orderStatus };
         }
         const step = stepFor(current, found);
         if (step) {
            if (await applyBinance(svc, current, step)) moved += 1;
            // Bought a second ago from a seller whose account is on file: the borrower's card opens by itself.
         } else if (current.status === 'picked' && (await openFromFile(svc, current, found, now))) moved += 1;
      }
      // After this look: a seller who released a second ago is not called slow.
      await nudgeSlowSellers(svc, await ordersToWatch(svc), now);
      return { asked: true, moved };
   } catch (err) {
      console.error('payAbroad binance watch', err instanceof Error ? err.message : err);
      return { asked: false, moved: 0, why: 'error' };
   }
};

/**
 * While money is moving, Binance is read again every few seconds inside the one-minute job: the borrower's card opens
 * seconds after the team's Buy, "Transferred" is seen at once, and their USDC goes out seconds after the seller releases.
 * It stops by itself the moment nothing is moving. Returns how many extra looks it took. Never throws.
 */
export const watchFast = async (
   svc: Svc,
   opts: { rounds?: number; gapMs?: number; sleep?: (ms: number) => Promise<void>; watch?: typeof watchBinance } = {}
): Promise<number> => {
   const rounds = opts.rounds ?? 3;
   const gapMs = opts.gapMs ?? 14_000;
   const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
   let looks = 0;
   try {
      for (let i = 0; i < rounds; i += 1) {
         if (!movingNow(await ordersToWatch(svc), Date.now(), readySeconds)) break;
         await sleep(gapMs);
         await (opts.watch ?? watchBinance)(svc);
         looks += 1;
      }
   } catch (err) {
      console.warn('payAbroad binance fast watch', err instanceof Error ? err.message : err);
   }
   return looks;
};

/**
 * "Test the link": one read of the last day's history with the reading key, to know that Binance answers with it before a
 * real order needs it. Reads only. Never throws.
 */
export const testBinance = async (svc: Svc, now = Date.now()): Promise<BinanceState & { orders?: number }> => {
   if (!binanceLinked()) return { linked: false, ok: null, at: null, why: null };
   try {
      const list = await readHistory(now - 24 * 3600_000, now);
      await saveState(svc, true, null);
      return { linked: true, ok: true, at: new Date(now).toISOString(), why: null, orders: list.length };
   } catch (err) {
      const why = err instanceof Error ? err.message : 'Binance did not answer.';
      await saveState(svc, false, why);
      return { linked: true, ok: false, at: new Date(now).toISOString(), why };
   }
};
