// Cash out abroad: the borrower's USDC goes straight into the owner's Binance and becomes the USDT that is sold, by itself.
// (George, 2027-01-02: "they withdraw to my Binance, and then it converts it automatically, and then you start the
// process".) Before this, their USDC went to the float wallet and the team sold USDT that had to be in Binance already.
//
//   coming      → the deposit shows in Binance's own deposit history, finished, for exactly this transaction and amount
//   quoted      → a quote (USDC → USDT, Spot wallet) is on file and was accepted, but the answer never came: ask how it ended
//   converting  → ask how the swap ended
//   changed     → the USDT is in Spot; P2P sells from Funding: save the minute, then ask to move it
//   moving      → the answer to "move" never came: look in the history of moves before anything is asked again
//   ready       → the team is told to sell      by_hand → a person did it, or said so
//
// THE RULE is the refill's (payAbroadRefill.ts): a step is written down BEFORE it is asked of Binance, and a step whose
// answer never came is looked up, never repeated. Same key, same way out (the database's fixed address and its short list of
// Binance addresses, which lets this one move coins from Spot to Funding and nowhere else).
// Nothing here sells anything and nothing here sends a coin out of Binance.
import { coinsReady } from './payAbroadCashOut.ts';
import { type Answer, binanceCall, type Call, MAX_TRIES, refillLinked, refused, swapEnded } from './payAbroadRefill.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type CoinState = 'coming' | 'quoted' | 'converting' | 'changed' | 'moving' | 'ready' | 'by_hand';
export type CoinRow = {
   id: string;
   user_id: string;
   status: string;
   usd: number | string;
   tx_hash: string | null;
   locked_at: string | null;
   float_wallet: string | null;
   coin_state: CoinState | null;
   coin_quote_id: string | null;
   coin_quote_until: string | null;
   coin_convert_id: string | null;
   coin_usdt: number | string | null;
   coin_asked_at: string | null;
   coin_move_id: string | null;
   coin_attempts: number;
   coin_error: string | null;
   coin_person_at: string | null;
   coin_at: string | null;
};
export const COIN_FIELDS =
   'id, user_id, status, usd, tx_hash, locked_at, float_wallet, coin_state, coin_quote_id, coin_quote_until, coin_convert_id, coin_usdt, coin_asked_at, coin_move_id, coin_attempts, coin_error, coin_person_at, coin_at';

export { coinsReady };

const WALLET = /^0x[0-9a-f]{40}$/;
/** A quote that gives less than this for a dollar is not taken: the two coins are worth the same, give or take a tenth of a percent. */
export const LEAST_RATE = 0.995;
const MINUTE = 60_000;
/** A deposit on Base is there in about a minute. After this a person looks. */
const DEPOSIT_LATE = 30 * MINUTE;
/** Binance keeps a deposit frozen for a good half hour or more. After this a person looks. */
const FROZEN_LONG = 120 * MINUTE;

// --- reading Binance's answers (pure) ---------------------------------------------------------------------------------

/** The owner's own address for USDC on Base, out of Binance's answer. Null = not sure, so the float is used. */
export const addressIn = (body: unknown): string | null => {
   const b = (body ?? {}) as { coin?: unknown; address?: unknown };
   const address = String(b.address ?? '')
      .trim()
      .toLowerCase();
   return String(b.coin ?? 'USDC').toUpperCase() === 'USDC' && WALLET.test(address) ? address : null;
};

/**
 * How this deposit stands. 'in' = finished, for this transaction, this amount, USDC on Base. 'wait' = not there yet or still
 * confirming. 'wrong' = it is there, but not what was sent.
 */
export const depositStands = (body: unknown, row: Pick<CoinRow, 'tx_hash' | 'usd'>): 'in' | 'wait' | 'wrong' => {
   const tx = String(row.tx_hash ?? '').toLowerCase();
   const all = (Array.isArray(body) ? body : []) as Array<Record<string, unknown>>;
   const mine = tx ? all.filter((d) => String(d.txId ?? '').toLowerCase() === tx) : [];
   if (!mine.length) return 'wait';
   const right = mine.find(
      (d) =>
         d.coin === 'USDC' && String(d.network ?? '').toUpperCase() === 'BASE' && Math.abs(Number(d.amount) - Number(row.usd)) < 0.000001
   );
   if (!right) return 'wrong';
   // 1 = success. 6 = credited, only not free to WITHDRAW yet: it can be changed to USDT at once. Waiting for 1 kept the first
   // real cash-out standing for more than 20 minutes (2027-01-02). 0 = pending, 8 = waiting for the owner: on their way.
   if (Number(right.status) === 1 || Number(right.status) === 6) return 'in';
   return Number(right.status) === 7 || Number(right.status) === 2 ? 'wrong' : 'wait';
};

/** Credited but not free to withdraw. If Binance says no to a change now, that is not a real no: it is asked again later. */
export const heldBack = (body: unknown, row: Pick<CoinRow, 'tx_hash'>): boolean =>
   ((Array.isArray(body) ? body : []) as Array<Record<string, unknown>>).some(
      (d) => String(d.txId ?? '').toLowerCase() === String(row.tx_hash ?? '').toLowerCase() && Number(d.status) === 6
   );

/** Cut to what Binance moves: 6 decimals, never rounded up. */
export const moveAmount = (usdt: number): string => (Math.floor(usdt * 1e6 + 1e-3) / 1e6).toFixed(6);

/** Our move in the history of moves: this coin, this amount, made since we asked. */
export const moveIn = (
   body: unknown,
   amount: string,
   sinceMs: number,
   taken: ReadonlySet<string>
): { id: string; done: boolean } | null => {
   const rows = ((body as { rows?: unknown } | null)?.rows ?? []) as Array<Record<string, unknown>>;
   const hit = (Array.isArray(rows) ? rows : []).find(
      (r) =>
         r.asset === 'USDT' &&
         r.type === 'MAIN_FUNDING' &&
         Math.abs(Number(r.amount) - Number(amount)) < 0.0000005 &&
         Number(r.timestamp) >= sinceMs - 5_000 &&
         r.status !== 'FAILED' &&
         !taken.has(String(r.tranId))
   );
   return hit ? { id: String(hit.tranId), done: hit.status === 'CONFIRMED' } : null;
};

/**
 * A clear "no" to something that moves coins. Binance's own errors (5xx, and its codes for "timeout" and "unknown") are NOT
 * a no: it may have been done. Those are looked up, like no answer at all.
 */
export const clearNo = (a: Answer): string | null => {
   if (a.status === 0 || a.status >= 500 || [-1000, -1001, -1006, -1007].includes(Number(a.body?.code))) return null;
   return refused(a);
};

/** Why it waits, in the team's words. */
export const coinWhy = (why: string): string => {
   if (why.startsWith('-1002') || why.startsWith('-2015'))
      return 'The Binance key may not do this. Check its boxes: Spot trading and Permits Universal Transfer.';
   if (why === 'frozen') return 'The USDC is changed to USDT, but Binance still keeps the deposit frozen after 2 hours.';
   if (why === 'late') return 'The USDC was sent, but Binance does not show the deposit after 30 minutes.';
   if (why === 'wrong') return 'Binance shows this deposit with another amount or state than what was sent.';
   if (why === 'no_usdt') return 'The USDC was changed, but the USDT is in neither the Spot nor the Funding wallet.';
   return why;
};

export const coinStuckPost = (name: string, usd: number | string, why: string): string =>
   [
      `🛠️ Cash-out waits for Binance · ${name}`,
      `${name}'s $${Number(usd).toFixed(2)} USDC went to your Binance, but it is not ready to sell.`,
      coinWhy(why),
      'Open it and press "Try again by itself". If it stops again: in Binance change that USDC to USDT, move it to Funding, then press "I did it by hand".'
   ].join('\n');

// --- the doing --------------------------------------------------------------------------------------------------------

export type CoinDeps = {
   call: Call;
   now: () => number;
   /** The USDT can be sold now. */
   ready: (row: CoinRow) => Promise<void>;
   /** A person has to look. Called once for a cash-out. */
   stuck: (row: CoinRow, why: string) => Promise<void>;
};

const freeIn = async (call: Call, path: string): Promise<number | null> => {
   const got = await call('POST', path, { asset: 'USDT' });
   if (got.status === 0 || refused(got) || !Array.isArray(got.body)) return null;
   const row = (got.body as Array<Record<string, unknown>>).find((a) => a?.asset === 'USDT');
   return row ? Number(row.free) : 0;
};

/** One step of one cash-out's coins. 'again' = something moved, look again now. */
export const coinStep = async (svc: Svc, r: CoinRow, deps: CoinDeps): Promise<'again' | 'wait'> => {
   const now = deps.now();
   const iso = new Date(now).toISOString();
   /** Compare-and-set on the state we read, and only while the cash-out still waits to be sold. */
   const moveFrom = async (from: CoinState, set: Record<string, unknown>): Promise<boolean> => {
      const { data } = await svc
         .from('pay_abroad_cash_outs')
         .update({ ...set, coin_at: iso })
         .eq('id', r.id)
         .eq('status', 'locked')
         .eq('coin_state', from)
         .select('id')
         .maybeSingle();
      return Boolean(data);
   };
   const state = r.coin_state as CoinState;
   const move = (set: Record<string, unknown>) => moveFrom(state, set);
   const person = async (why: string): Promise<'wait'> => {
      if (!r.coin_person_at && (await move({ coin_person_at: iso, coin_error: why.slice(0, 300) }))) await deps.stuck(r, why);
      return 'wait';
   };
   const sellNow = async (from: CoinState, set: Record<string, unknown> = {}): Promise<'wait'> => {
      if (await moveFrom(from, { ...set, coin_state: 'ready', coin_error: null, coin_person_at: null })) await deps.ready(r);
      return 'wait';
   };
   const age = now - Date.parse(r.coin_at ?? r.locked_at ?? iso);

   if (state === 'coming') {
      if (r.coin_attempts >= MAX_TRIES) return person(r.coin_error ?? 'Binance refused three times.');
      const seen = await deps.call('GET', '/sapi/v1/capital/deposit/hisrec', { coin: 'USDC', txId: String(r.tx_hash) });
      if (seen.status === 0) return 'wait';
      const no = refused(seen);
      if (no) {
         await move({ coin_attempts: r.coin_attempts + 1, coin_error: no });
         return 'wait';
      }
      const stands = depositStands(seen.body, r);
      if (stands === 'wrong') return person('wrong');
      if (stands === 'wait') return r.locked_at && now - Date.parse(r.locked_at) > DEPOSIT_LATE ? person('late') : 'wait';

      // While it is held back a refusal costs no try: after 30 minutes without luck a person is called.
      const held = heldBack(seen.body, r);
      if (held && r.coin_error && r.locked_at && now - Date.parse(r.locked_at) > DEPOSIT_LATE) return person(r.coin_error);
      const tries = held ? r.coin_attempts : r.coin_attempts + 1;
      const quote = await deps.call('POST', '/sapi/v1/convert/getQuote', {
         fromAsset: 'USDC',
         toAsset: 'USDT',
         fromAmount: Number(r.usd),
         walletType: 'SPOT',
         validTime: '30s'
      });
      if (quote.status === 0) return 'wait';
      const quoteId = typeof quote.body?.quoteId === 'string' ? quote.body.quoteId : '';
      const gives = Number(quote.body?.toAmount);
      if (!quoteId || !(gives >= Number(r.usd) * LEAST_RATE)) {
         const why = refused(quote) ?? (quoteId ? `Binance gives only ${gives} USDT for it` : 'Binance gave no quote for it');
         await move({ coin_attempts: tries, coin_error: why });
         return 'wait';
      }
      const until = Number(quote.body?.validTimestamp);
      // On file BEFORE it is accepted.
      if (
         !(await move({
            coin_state: 'quoted',
            coin_quote_id: quoteId,
            coin_quote_until: new Date(Number.isFinite(until) ? until : now + 30_000).toISOString()
         }))
      )
         return 'wait';
      const accept = await deps.call('POST', '/sapi/v1/convert/acceptQuote', { quoteId });
      const orderId = accept.body?.orderId;
      if (orderId !== undefined && orderId !== null && String(orderId)) {
         await moveFrom('quoted', { coin_state: 'converting', coin_convert_id: String(orderId), coin_error: null });
         return 'again';
      }
      const refusal = clearNo(accept);
      // A clear "no": not taken. No answer at all: it stays "quoted" and Binance is asked later how it ended.
      if (refusal)
         await moveFrom('quoted', {
            coin_state: 'coming',
            coin_quote_id: null,
            coin_quote_until: null,
            coin_attempts: tries,
            coin_error: refusal
         });
      return 'wait';
   }

   if (state === 'quoted' || state === 'converting') {
      // Only after the quote has run out can "no such order" mean that it was never taken.
      if (state === 'quoted' && now < Date.parse(r.coin_quote_until ?? iso) + 45_000) return 'wait';
      const ask: Record<string, string | number> =
         state === 'quoted' ? { quoteId: String(r.coin_quote_id) } : { orderId: String(r.coin_convert_id) };
      const st: Answer = await deps.call('GET', '/sapi/v1/convert/orderStatus', ask);
      if (st.status === 0) return 'wait';
      const ended = swapEnded(st.body?.orderStatus);
      const usdt = Number(st.body?.toAmount);
      if (ended === 'success' && usdt > 0) {
         await move({
            coin_state: 'changed',
            coin_usdt: usdt,
            coin_convert_id: String(st.body.orderId ?? r.coin_convert_id ?? ''),
            coin_error: null
         });
         return 'again';
      }
      if (ended === 'fail' || (state === 'quoted' && !st.body?.orderId)) {
         await move({
            coin_state: 'coming',
            coin_quote_id: null,
            coin_quote_until: null,
            coin_convert_id: null,
            coin_attempts: r.coin_attempts + 1,
            coin_error: refused(st) ?? 'the change was not made'
         });
         return 'again';
      }
      if (state === 'quoted') {
         await move({ coin_state: 'converting', coin_convert_id: String(st.body.orderId) });
         return 'again';
      }
      return age > 30 * MINUTE ? person(`the change ${r.coin_convert_id} has not finished after 30 minutes`) : 'wait';
   }

   if (state === 'changed') {
      if (r.coin_attempts >= MAX_TRIES) return person(r.coin_error ?? 'Binance refused three times.');
      const amount = moveAmount(Number(r.coin_usdt));
      // Changing is allowed at once, moving is not: Binance freezes the worth of a deposit until it has all its confirmations
      // ("temporarily frozen … automatically unfrozen", seen 2027-01-02). So it is not asked before the deposit is free.
      const seen = await deps.call('GET', '/sapi/v1/capital/deposit/hisrec', { coin: 'USDC', txId: String(r.tx_hash) });
      if (seen.status === 0) return 'wait';
      if (heldBack(seen.body, r)) return r.locked_at && now - Date.parse(r.locked_at) > FROZEN_LONG ? person('frozen') : 'wait';
      const spot = await freeIn(deps.call, '/sapi/v3/asset/getUserAsset');
      if (spot === null) return 'wait';
      if (spot + 1e-9 < Number(amount)) {
         // Not in Spot. If Binance put it in Funding itself, it can be sold as it is.
         const funding = await freeIn(deps.call, '/sapi/v1/asset/get-funding-asset');
         if (funding === null) return 'wait';
         if (funding + 1e-9 >= Number(amount)) return sellNow('changed');
         return age > 10 * MINUTE ? person('no_usdt') : 'wait';
      }
      if (!(await move({ coin_state: 'moving', coin_asked_at: iso }))) return 'wait';
      const sent = await deps.call('POST', '/sapi/v1/asset/transfer', { type: 'MAIN_FUNDING', asset: 'USDT', amount });
      const id = sent.body?.tranId;
      if (id !== undefined && id !== null && String(id)) return sellNow('moving', { coin_move_id: String(id) });
      const no = clearNo(sent);
      if (no) await moveFrom('moving', { coin_state: 'changed', coin_asked_at: null, coin_attempts: r.coin_attempts + 1, coin_error: no });
      return 'wait';
   }

   if (state === 'moving') {
      const asked = Date.parse(r.coin_asked_at ?? iso);
      if (now - asked < 20_000) return 'wait';
      const history = await deps.call('GET', '/sapi/v1/asset/transfer', { type: 'MAIN_FUNDING', startTime: asked - 5_000, size: 50 });
      if (history.status === 0 || refused(history))
         return now - asked > 30 * MINUTE ? person('Binance does not say if the USDT was moved.') : 'wait';
      const { data: used } = await svc.from('pay_abroad_cash_outs').select('coin_move_id').not('coin_move_id', 'is', null).limit(500);
      const taken = new Set(((used ?? []) as Array<{ coin_move_id: string }>).map((u) => u.coin_move_id));
      const found = moveIn(history.body, moveAmount(Number(r.coin_usdt)), asked, taken);
      if (found?.done) return sellNow('moving', { coin_move_id: found.id });
      // Binance knows no such move, well after we asked: it was not made.
      if (!found && now - asked > 3 * MINUTE) {
         await move({
            coin_state: 'changed',
            coin_asked_at: null,
            coin_attempts: r.coin_attempts + 1,
            coin_error: 'the move was not made'
         });
         return 'again';
      }
      return !found || now - asked < 30 * MINUTE ? 'wait' : person('the move to Funding has not finished after 30 minutes');
   }
   return 'wait';
};

/** Every cash-out whose coins are still on their way: one round each. Never throws. */
export const coinTick = async (svc: Svc, deps: Omit<CoinDeps, 'call' | 'now'> & Partial<CoinDeps>): Promise<number> => {
   try {
      if (!deps.call && !refillLinked()) return 0;
      const { data } = await svc
         .from('pay_abroad_cash_outs')
         .select(COIN_FIELDS)
         .eq('status', 'locked')
         .in('coin_state', ['coming', 'quoted', 'converting', 'changed', 'moving'])
         .is('coin_person_at', null)
         .order('locked_at', { ascending: true })
         .limit(10);
      const full: CoinDeps = { ...deps, call: deps.call ?? binanceCall(svc), now: deps.now ?? Date.now };
      let looked = 0;
      for (const first of (data ?? []) as CoinRow[]) {
         looked += 1;
         let row: CoinRow | null = first;
         for (let i = 0; row && i < 5; i += 1) {
            if ((await coinStep(svc, row, full)) !== 'again') break;
            const { data: next } = await svc.from('pay_abroad_cash_outs').select(COIN_FIELDS).eq('id', first.id).maybeSingle();
            row = (next as CoinRow | null) ?? null;
         }
      }
      return looked;
   } catch (err) {
      console.error('cashOut coins', err instanceof Error ? err.message : err);
      return 0;
   }
};

/**
 * Where a new cash-out's USDC goes when it goes to Binance: the owner's own address, asked of Binance each time and never
 * typed anywhere. Null (no key, no answer, anything unsure) = the float wallet, as before.
 */
export const binanceDeposit = async (svc: Svc, call?: Call): Promise<string | null> => {
   if (!call && !refillLinked()) return null;
   const got = await (call ?? binanceCall(svc))('GET', '/sapi/v1/capital/deposit/address', { coin: 'USDC', network: 'BASE' });
   return got.status === 0 || refused(got) ? null : addressIn(got.body);
};

export type CashInTest = {
   linked: boolean;
   /** Does Binance tell where to send USDC on Base? Only the end of the address is shown. */
   address: string | null;
   /** Newest USDC deposit as the program reads it: would it count, if a cash-out had sent exactly this? */
   deposit: { network: string; amount: number; status: number; counts: 'in' | 'wait' | 'wrong' } | null;
   /** May the key look at moves between the wallets? null = Binance did not answer. */
   moves: { ok: boolean; why: string | null } | null;
};

/** Three READS, to know before a borrower's money that the program understands Binance's answers. Nothing is changed or moved. */
export const testCashIn = async (svc: Svc, call: Call | null = refillLinked() ? binanceCall(svc) : null): Promise<CashInTest> => {
   if (!call) return { linked: false, address: null, deposit: null, moves: null };
   const [address, list, moves] = await Promise.all([
      binanceDeposit(svc, call),
      call('GET', '/sapi/v1/capital/deposit/hisrec', { coin: 'USDC' }),
      call('GET', '/sapi/v1/asset/transfer', { type: 'MAIN_FUNDING', size: 1 })
   ]);
   const last = (Array.isArray(list.body) ? list.body : [])[0] as Record<string, unknown> | undefined;
   return {
      linked: true,
      address: address ? `…${address.slice(-4)}` : null,
      deposit: last
         ? {
              network: String(last.network ?? ''),
              amount: Number(last.amount),
              status: Number(last.status),
              counts: depositStands(list.body, { tx_hash: String(last.txId ?? ''), usd: Number(last.amount) })
           }
         : null,
      moves: moves.status === 0 ? null : { ok: !refused(moves), why: refused(moves) }
   };
};
