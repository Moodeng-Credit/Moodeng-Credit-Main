// Repay from abroad: the float refills itself. For each order whose USDT arrived in the owner's Binance, that USDT is
// swapped to USDC inside Binance and the USDC is withdrawn on Base to the float wallet, so the float is back where it was
// with nobody touching Binance (George, 2027-01-02: "lets switch on trading and lets do it", "lets build all of that").
//
// THE KEY. A second Binance key, the owner's to make: function secrets BINANCE_MOVE_KEY / BINANCE_MOVE_SECRET. Binance lets
// a key trade and withdraw only from a fixed address, so every call goes out through the database
// (public.pay_abroad_binance_call, 20270103110000_pay_abroad_refill.sql), which also refuses every Binance address but the
// few this file uses. Without the key nothing here runs.
//
// THE RULE: a step is written down BEFORE it is asked of Binance, and a step whose answer never came is looked up at Binance
// by our own id before anything is asked again. "No answer" is never read as "not done".
//   new          → THE BNB CHAIN WAY first (cheap): a bridge address that delivers USDC on Base, then ONE withdrawal of the
//                  order's USDT plus the owner's top-up on BNB Chain to it; else THE BASE WAY: ask for a quote (USDT → USDC,
//                  the order's USDT plus the owner's top-up), save it, accept it
//   quoted       → the answer to "accept" never came: once the quote has run out, ask Binance how that quote ended
//   converting   → ask how the swap ended
//   converted    → read USDC's Base network from Binance itself, find the wallet the USDC is in, save our id, ask to withdraw
//   withdrawing  → look our id up in the withdrawal history: completed = done (Base), or "bridging" (BNB Chain)
//   bridging     → ask the bridge how the delivery stands: delivered = done; sent back = a person
// What Binance's own settings guarantee on top: the key works from our address only, and with the owner's withdrawal
// whitelist on, Binance sends to the float wallet and nowhere else, whatever this file asks.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { sendTelegramMessage } from './telegram.ts';

const PAGE = 'https://moodeng.app/admin/pay-abroad';
/** A swap or a withdrawal is tried this often before a person is called. */
export const MAX_TRIES = 3;

export type RefillState = 'new' | 'quoted' | 'converting' | 'converted' | 'withdrawing' | 'bridging' | 'withdrawn' | 'by_hand';
export type Refill = {
   id: string;
   order_id: string;
   usdt: number | string;
   state: RefillState;
   quote_id: string | null;
   quote_valid_until: string | null;
   convert_order_id: string | null;
   usdc: number | string | null;
   withdraw_client_id: string | null;
   withdraw_amount: number | string | null;
   withdraw_wallet: number | null;
   withdraw_id: string | null;
   withdraw_tx: string | null;
   withdraw_asked_at: string | null;
   attempts: number;
   last_error: string | null;
   alerted_at: string | null;
   needs_person_at: string | null;
   updated_at: string;
   /** Where the USDC is withdrawn to: the float (which paid the borrower already), or the borrower's own wallet, straight. */
   dest?: 'float' | 'borrower';
   to_wallet?: string | null;
   /** The way out of Binance: base = swap, then USDC on Base; bsc = USDT on BNB Chain to a bridge address that delivers USDC on Base. */
   via?: 'base' | 'bsc' | null;
   via_address?: string | null;
   via_session?: string | null;
   via_secret?: string | null;
   /** What the owner adds on top of the borrower's USDT so every fee on the way is his (George, 2027-01-02). */
   cover_usd?: number | string | null;
};
const FIELDS =
   'via, via_address, via_session, via_secret, cover_usd, dest, to_wallet, id, order_id, usdt, state, quote_id, quote_valid_until, convert_order_id, usdc, withdraw_client_id, withdraw_amount, withdraw_wallet, withdraw_id, withdraw_tx, withdraw_asked_at, attempts, last_error, alerted_at, needs_person_at, updated_at';

// deno-lint-ignore no-explicit-any
export type Answer = { status: number; body?: any; error?: string };
export type Call = (method: 'GET' | 'POST', path: string, params: Record<string, string | number>) => Promise<Answer>;

// --- pure -----------------------------------------------------------------------------------------------------------------

/** The query string Binance signs: the parameters as given, then the window and the time. */
export const queryOf = (params: Record<string, string | number>, now: number): string =>
   [...Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`), 'recvWindow=10000', `timestamp=${now}`].join('&');

export type BaseNetwork = { network: string; enabled: boolean; min: number; fee: number; step: number };

/**
 * USDC's Base network, as Binance itself lists it. The code is read from Binance, never assumed: a withdrawal without a
 * network, or with a wrong one, goes to another chain. Null = Binance does not list one we can be sure of.
 */
export const baseNetwork = (list: unknown): BaseNetwork | null => {
   if (!Array.isArray(list)) return null;
   const fits = (list as Array<Record<string, unknown>>).filter(
      (n) => String(n?.network ?? '').toUpperCase() === 'BASE' || /^base(\s|$)/i.test(String(n?.name ?? '').trim())
   );
   // Two that look like Base = we do not know which: nothing is sent.
   if (fits.length !== 1) return null;
   const n = fits[0];
   const network = String(n.network ?? '');
   if (!/^[A-Z0-9]{2,20}$/.test(network)) return null;
   const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : Number.NaN);
   const min = num(n.withdrawMin);
   const fee = num(n.withdrawFee);
   const step = num(n.withdrawIntegerMultiple);
   if (!Number.isFinite(min) || !Number.isFinite(fee)) return null;
   return { network, enabled: n.withdrawEnable === true, min, fee, step: Number.isFinite(step) && step > 0 ? step : 0.000001 };
};

/** USDT's BNB Chain network, as Binance lists it. Null = not listed in a way we can be sure of. */
export const bscNetwork = (list: unknown): BaseNetwork | null => {
   if (!Array.isArray(list)) return null;
   const fits = (list as Array<Record<string, unknown>>).filter((n) => String(n?.network ?? '').toUpperCase() === 'BSC');
   if (fits.length !== 1) return null;
   const n = fits[0];
   const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : Number.NaN);
   const min = num(n.withdrawMin);
   const fee = num(n.withdrawFee);
   if (!Number.isFinite(min) || !Number.isFinite(fee)) return null;
   return { network: 'BSC', enabled: n.withdrawEnable === true, min, fee, step: 0.01 };
};

/** The owner's top-up never goes over this for one payment: above it something is wrong, and the other way is taken. */
export const COVER_MAX_USD = 0.5;

/**
 * What the owner adds on top of the borrower's USDT, so that what reaches them is at least what they bought: every fee on
 * the way (Binance's and the bridge's) plus two cents of room, rounded up to a cent. Pure.
 */
export const coverFor = (...fees: number[]): number =>
   Math.ceil((fees.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0) + 0.02) * 100 - 1e-9) / 100;

/** The bridge: a deposit address on BNB Chain that delivers USDC on Base (Openfort Funding). */
export type Bridge = {
   /** Null = no route right now: the other way is taken. Never throws. `usdt` is the least that will arrive. */
   open(args: {
      target: string;
      usdt: number;
      externalId: string;
      refundTo: string;
   }): Promise<{ session: string; secret: string; address: string; feeUsd: number } | null>;
   /** How the delivery stands. Null = could not be read. Never throws. */
   status(session: string, secret: string): Promise<'waiting' | 'processing' | 'succeeded' | 'bounced' | 'expired' | null>;
};

/** What to ask to withdraw: all the USDC of the swap, cut to Binance's step (cents at most). Null = under Binance's minimum. */
export const withdrawAmount = (usdc: number, net: Pick<BaseNetwork, 'min' | 'fee' | 'step'>): string | null => {
   const step = Math.max(net.step, 0.01);
   const amount = Math.floor(usdc / step + 1e-9) * step;
   if (!(amount > 0) || amount < net.min || amount <= net.fee) return null;
   return amount.toFixed(2);
};

/** Our own id for a withdrawal: the order, and which try. The same try always asks with the same id. */
export const clientId = (orderId: string, attempt: number): string => `mdg${orderId.replace(/-/g, '').slice(0, 24)}a${attempt}`;

/** How a swap stands, from Binance's order status. */
export const swapEnded = (status: unknown): 'success' | 'fail' | 'wait' =>
   status === 'SUCCESS' ? 'success' : status === 'FAIL' ? 'fail' : 'wait';

/** How a withdrawal stands, from its number in Binance's history: 6 = completed, 1 cancelled, 3 rejected. */
export const withdrawEnded = (status: unknown): 'done' | 'stopped' | 'wait' =>
   status === 6 ? 'done' : status === 1 || status === 3 ? 'stopped' : 'wait';

/** Did Binance say "no" (an error of its own), as opposed to not answering at all? */
export const refused = (a: Answer): string | null => {
   const code = Number(a.body?.code);
   if (a.status === 0) return null;
   if (Number.isFinite(code) && code < 0) return `${code} ${String(a.body?.msg ?? '').slice(0, 160)}`.trim();
   if (a.status >= 400) return `Binance answered ${a.status}`;
   return null;
};

/** Why a refill waits, in the team's words. */
export const refillWhy = (why: string): string => {
   if (why === 'no_float') return 'no float wallet is set';
   if (why === 'no_wallet') return 'the loan has no usable wallet';
   if (why === 'travel_rule')
      return 'Binance asks its travel-rule questions for withdrawals from this account, so the USDC is swapped and waits in Binance: withdraw it by hand';
   if (why === 'no_base') return 'Binance does not list a Base network for USDC that we can be sure of';
   if (why === 'base_paused') return 'Binance has paused USDC withdrawals on Base';
   if (why === 'below_min') return 'the amount is under Binance’s minimum for a withdrawal';
   if (why === 'no_usdc') return 'the swapped USDC is not in the Funding or the Spot wallet yet';
   if (why === 'no_usdt') return 'there is not enough USDT in the Funding or the Spot wallet for this payment and its fees';
   if (why.startsWith('-2015') || why.startsWith('-1002') || why.startsWith('-2008') || why.startsWith('-2014'))
      return 'Binance refused the key: check that our server’s address is on it and that trading and withdrawals are enabled';
   if (why.startsWith('-1021')) return 'the clock of the request was off; it is tried again';
   return why;
};

const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;

/** Binance paid the borrower straight. Its first line is the rule in team_post_rules. */
export const directPaidPost = (name: string, usdc: number, tx: string | null): string =>
   [
      `💸 Paid from Binance · ${name}`,
      `${name}’s USDT was swapped in Binance, and ${usd(usdc)} USDC is on its way straight to their Moodeng wallet (Binance takes its sending fee from it).`,
      ...(tx ? [`https://basescan.org/tx/${tx}`] : [])
   ].join('\n');

/** The borrower is NOT paid yet, and why; or a person must look. */
export const directWaitingPost = (name: string, usdt: number, why: string, person: boolean): string =>
   person
      ? [
           `🧑‍🔧 Payment from Binance needs a person · ${name}`,
           `We cannot tell how a step ended for the ${usd(usdt)} that should reach ${name}: ${why}.`,
           `Nothing more is asked of Binance for this payment. ${name} is NOT paid unless Binance shows the withdrawal: look there (Convert history, Withdrawal history) and finish it by hand.`
        ].join('\n')
      : [
           `⚠️ Payment from Binance waiting · ${name}`,
           `${name} is not paid yet: ${refillWhy(why)}.`,
           'It is tried again every 5 minutes. Or send the USDC from Binance by hand, on Base, to the wallet on the order.'
        ].join('\n');

export const refilledPost = (name: string, usdc: number, tx: string | null): string =>
   [
      `🔁 Float refilled · ${name}`,
      `The USDT of ${name}’s payment was swapped in Binance, and ${usd(usdc)} USDC went to the float wallet by itself.`,
      ...(tx ? [`https://basescan.org/tx/${tx}`] : [])
   ].join('\n');

export const refillWaitingPost = (name: string, usdt: number, why: string, person: boolean): string =>
   person
      ? [
           `🧑‍🔧 Float refill needs a person · ${name}`,
           `We cannot tell how a step ended for the ${usd(usdt)} of ${name}’s payment: ${why}.`,
           'Nothing more is asked of Binance for this payment. Look in Binance (Convert history, Withdrawal history) and finish it by hand.'
        ].join('\n')
      : [
           `⚠️ Float refill waiting · ${name}`,
           `The ${usd(usdt)} of ${name}’s payment is not in the float yet: ${refillWhy(why)}.`,
           'It is tried again every 5 minutes. The borrower is paid already; this is only the refill.'
        ].join('\n');

// --- the doing ------------------------------------------------------------------------------------------------------------

const keys = (): { key: string; secret: string } | null => {
   const key = (Deno.env.get('BINANCE_MOVE_KEY') ?? '').trim();
   const secret = (Deno.env.get('BINANCE_MOVE_SECRET') ?? '').trim();
   return key && secret ? { key, secret } : null;
};

/** Is the second key (swap + withdraw) set at all? */
export const refillLinked = (): boolean => keys() !== null;

const hmac = async (secret: string, text: string): Promise<string> => {
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
   return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** Binance, through the database's fixed address. Never throws: no answer = status 0. */
export const binanceCall =
   (svc: SupabaseClient): Call =>
   async (method, path, params) => {
      const k = keys();
      if (!k) return { status: 0, error: 'no_key' };
      try {
         const query = queryOf(params, Date.now());
         const { data, error } = await svc.rpc('pay_abroad_binance_call', {
            p_method: method,
            p_path: path,
            p_query: `${query}&signature=${await hmac(k.secret, query)}`,
            p_key: k.key
         });
         if (error || !data) return { status: 0, error: error?.message ?? 'no_answer' };
         return data as Answer;
      } catch (err) {
         return { status: 0, error: err instanceof Error ? err.message : 'no_answer' };
      }
   };

const setting = async (svc: SupabaseClient, key: string): Promise<string> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return String((data as { value?: string } | null)?.value ?? '').trim();
};

type Deps = {
   call: Call;
   now: () => number;
   post: (text: string, userId: string | null) => Promise<void>;
   /** The BNB Chain way (cheaper). Null = not set up or switched off: everything goes on Base. */
   bridge: Bridge | null;
   /** Where the bridge sends money back on BNB Chain if it cannot deliver: a plain wallet we hold the key of, never a smart wallet. */
   refundTo: string;
};

/** One step of one refill. 'again' = something moved, look again now; 'wait' = nothing more this time. */
const step = async (
   svc: SupabaseClient,
   r: Refill,
   deps: Deps,
   who: { name: string; userId: string | null }
): Promise<'again' | 'wait'> => {
   const now = deps.now();
   const iso = new Date(now).toISOString();
   /** Binance pays the borrower straight (no float in between): the words to the team say so. */
   const direct = r.dest === 'borrower';
   /** Compare-and-set on the state we read: two runs at once cannot both move a refill. */
   const move = async (set: Record<string, unknown>): Promise<boolean> => {
      const { data } = await svc
         .from('pay_abroad_refills')
         .update({ ...set, updated_at: iso })
         .eq('id', r.id)
         .eq('state', r.state)
         .select('id')
         .maybeSingle();
      return Boolean(data);
   };
   const person = async (note: string): Promise<'wait'> => {
      const first = !r.needs_person_at;
      await move({ needs_person_at: r.needs_person_at ?? iso, needs_person_note: note.slice(0, 500), last_error: note.slice(0, 300) });
      if (first) await deps.post((direct ? directWaitingPost : refillWaitingPost)(who.name, Number(r.usdt), note, true), who.userId);
      return 'wait';
   };
   /** Waiting for something that is not a failure of ours: said once to the team, then tried again quietly. */
   const waiting = async (why: string, set: Record<string, unknown> = {}): Promise<'wait'> => {
      const first = !r.alerted_at;
      await move({ ...set, last_error: why.slice(0, 300), alerted_at: r.alerted_at ?? iso });
      if (first) await deps.post((direct ? directWaitingPost : refillWaitingPost)(who.name, Number(r.usdt), why, false), who.userId);
      return 'wait';
   };

   /** Free balance of a coin: Funding (1) first, then Spot (0). Null = not enough in either, or Binance did not say. */
   const walletWith = async (asset: 'USDC' | 'USDT', need: number): Promise<0 | 1 | null> => {
      const free = async (path: string): Promise<number | null> => {
         const got = await deps.call('POST', path, { asset });
         if (got.status === 0 || refused(got) || !Array.isArray(got.body)) return null;
         const row = (got.body as Array<Record<string, unknown>>).find((a) => a?.asset === asset);
         return row ? Number(row.free) : 0;
      };
      const funding = await free('/sapi/v1/asset/get-funding-asset');
      if (funding !== null && funding >= need) return 1;
      const spot = await free('/sapi/v3/asset/getUserAsset');
      return spot !== null && spot >= need ? 0 : null;
   };
   /** Where the money goes: the wallet on the borrower's loan, written on the refill when it began, or the float wallet. */
   const targetWallet = async (): Promise<string | null> => {
      const wallet = direct ? String(r.to_wallet ?? '').toLowerCase() : (await setting(svc, 'pay_abroad_float_wallet')).toLowerCase();
      return /^0x[0-9a-f]{40}$/.test(wallet) ? wallet : null;
   };

   if (r.state === 'new') {
      if (r.attempts >= MAX_TRIES) return person(`Binance refused ${r.attempts} times (${r.last_error ?? 'no reason given'})`);

      // THE BNB CHAIN WAY, tried first: the order's USDT, plus the owner's top-up for the fees, leaves Binance on BNB Chain
      // (about a cent) to a bridge address that delivers USDC on Base. No swap in Binance. If anything about it is not
      // sure (no route, a fee out of range, Binance does not list the network), the Base way below is taken instead.
      if (deps.bridge && r.attempts < 2 && /^0x[0-9a-f]{40}$/.test(deps.refundTo)) {
         const wallet = await targetWallet();
         if (!wallet) return waiting(direct ? 'no_wallet' : 'no_float');
         const rule = await deps.call('GET', '/sapi/v1/localentity/questionnaire-requirements', {});
         if (rule.status === 0) return 'wait';
         if (refused(rule) || !JSON.stringify(rule.body ?? '').includes('NIL')) return waiting(refused(rule) ?? 'travel_rule');
         const coins = await deps.call('GET', '/sapi/v1/capital/config/getall', { coin: 'USDT' });
         if (coins.status === 0) return 'wait';
         const net = refused(coins) ? null : bscNetwork(coins.body);
         const usdt = Number(r.usdt);
         const opened = net?.enabled
            ? await deps.bridge.open({ target: wallet, usdt, externalId: `mdg-${r.order_id}-${r.attempts}`, refundTo: deps.refundTo })
            : null;
         const cover = net && opened ? coverFor(opened.feeUsd, net.fee) : Number.NaN;
         if (net && opened && cover <= COVER_MAX_USD && usdt + cover >= net.min) {
            const amount = (usdt + cover).toFixed(2);
            const from = await walletWith('USDT', Number(amount));
            if (from === null) return waiting('no_usdt');
            const id = clientId(r.order_id, r.attempts);
            // The bridge address and our id are on file BEFORE Binance is asked.
            if (
               !(await move({
                  state: 'withdrawing',
                  via: 'bsc',
                  via_address: opened.address.toLowerCase(),
                  via_session: opened.session,
                  via_secret: opened.secret,
                  cover_usd: cover,
                  withdraw_client_id: id,
                  withdraw_amount: Number(amount),
                  withdraw_wallet: from,
                  withdraw_asked_at: iso
               }))
            )
               return 'wait';
            const apply = await deps.call('POST', '/sapi/v1/capital/withdraw/apply', {
               coin: 'USDT',
               network: 'BSC',
               address: opened.address.toLowerCase(),
               amount,
               withdrawOrderId: id,
               walletType: from
            });
            const set = async (values: Record<string, unknown>) => {
               await svc
                  .from('pay_abroad_refills')
                  .update({ ...values, updated_at: iso })
                  .eq('id', r.id)
                  .eq('state', 'withdrawing');
            };
            if (typeof apply.body?.id === 'string' && apply.body.id) {
               await set({ withdraw_id: apply.body.id, last_error: null });
               return 'wait';
            }
            const no = refused(apply);
            // A clear "no": nothing left Binance. No answer: it stays "withdrawing" and the history decides.
            if (no)
               await set({
                  state: 'new',
                  via: null,
                  via_address: null,
                  via_session: null,
                  via_secret: null,
                  withdraw_client_id: null,
                  withdraw_asked_at: null,
                  attempts: r.attempts + 1,
                  last_error: no
               });
            return 'wait';
         }
      }

      // THE BASE WAY: swap to USDC in Binance, then withdraw on Base. Binance takes its Base fee out of what it sends, so the
      // owner's top-up is that fee and a cent: the swap is for the borrower's USDT plus it.
      const listed = await deps.call('GET', '/sapi/v1/capital/config/getall', {});
      if (listed.status === 0) return 'wait';
      const baseNet = refused(listed) ? null : baseNetwork(listed.body);
      if (!baseNet) return waiting(refused(listed) ?? 'no_base');
      const baseCover = coverFor(baseNet.fee) - 0.01;
      const ask = (walletType: string) =>
         deps.call('POST', '/sapi/v1/convert/getQuote', {
            fromAsset: 'USDT',
            toAsset: 'USDC',
            fromAmount: Number((Number(r.usdt) + baseCover).toFixed(2)),
            walletType,
            validTime: '30s'
         });
      // What was bought on P2P is in the Funding wallet. A quote moves nothing, so asking twice is harmless.
      let quote = await ask('FUNDING');
      if (quote.status !== 0 && !quote.body?.quoteId) quote = await ask('SPOT_FUNDING');
      if (quote.status === 0) return 'wait';
      const quoteId = typeof quote.body?.quoteId === 'string' ? quote.body.quoteId : '';
      if (!quoteId)
         return waiting(refused(quote) ?? 'Binance gave no quote: the USDT is not in the Funding or Spot wallet', {
            attempts: r.attempts + 1
         });
      const until = Number(quote.body?.validTimestamp);
      // The quote is on file BEFORE it is accepted.
      if (
         !(await move({
            state: 'quoted',
            via: 'base',
            cover_usd: baseCover,
            quote_id: quoteId,
            quote_valid_until: new Date(Number.isFinite(until) ? until : now + 30_000).toISOString()
         }))
      )
         return 'wait';
      const accept = await deps.call('POST', '/sapi/v1/convert/acceptQuote', { quoteId });
      const orderId = accept.body?.orderId;
      const from = { ...r, state: 'quoted' as const };
      const set = async (values: Record<string, unknown>) => {
         await svc
            .from('pay_abroad_refills')
            .update({ ...values, updated_at: iso })
            .eq('id', from.id)
            .eq('state', 'quoted');
      };
      if (orderId !== undefined && orderId !== null && String(orderId)) {
         await set({ state: 'converting', convert_order_id: String(orderId), last_error: null });
         return 'again';
      }
      const no = refused(accept);
      // A clear "no": the quote was not taken. No answer at all: it stays "quoted" and Binance is asked later how it ended.
      if (no) await set({ state: 'new', quote_id: null, quote_valid_until: null, attempts: r.attempts + 1, last_error: no });
      return 'wait';
   }

   if (r.state === 'quoted') {
      const until = r.quote_valid_until ? Date.parse(r.quote_valid_until) : now;
      if (now < until + 45_000) return 'wait';
      const st = await deps.call('GET', '/sapi/v1/convert/orderStatus', { quoteId: String(r.quote_id) });
      if (st.status === 0) return 'wait';
      const ended = swapEnded(st.body?.orderStatus);
      if (ended === 'success') {
         await move({
            state: 'converted',
            usdc: Number(st.body.toAmount),
            convert_order_id: String(st.body.orderId ?? ''),
            last_error: null
         });
         return 'again';
      }
      if (ended === 'wait' && st.body?.orderId) {
         await move({ state: 'converting', convert_order_id: String(st.body.orderId) });
         return 'again';
      }
      // Failed, or Binance knows no order for that quote and the quote has run out: it was never taken.
      await move({
         state: 'new',
         quote_id: null,
         quote_valid_until: null,
         attempts: r.attempts + 1,
         last_error: refused(st) ?? 'the quote was not taken'
      });
      return 'again';
   }

   if (r.state === 'converting') {
      const st = await deps.call('GET', '/sapi/v1/convert/orderStatus', { orderId: String(r.convert_order_id) });
      if (st.status === 0) return 'wait';
      const ended = swapEnded(st.body?.orderStatus);
      const usdc = Number(st.body?.toAmount);
      if (ended === 'success' && Number.isFinite(usdc) && usdc > 0) {
         await move({ state: 'converted', usdc, last_error: null });
         return 'again';
      }
      if (ended === 'fail') {
         await move({
            state: 'new',
            quote_id: null,
            quote_valid_until: null,
            convert_order_id: null,
            attempts: r.attempts + 1,
            last_error: 'the swap failed at Binance'
         });
         return 'again';
      }
      if (now - Date.parse(r.updated_at) > 30 * 60_000) return person(`the swap ${r.convert_order_id} has not finished after 30 minutes`);
      return 'wait';
   }

   if (r.state === 'converted') {
      if (r.attempts >= MAX_TRIES + 2)
         return person(`the withdrawal was refused ${r.attempts} times (${r.last_error ?? 'no reason given'})`);
      const wallet = await targetWallet();
      if (!wallet) return waiting(direct ? 'no_wallet' : 'no_float');
      const rule = await deps.call('GET', '/sapi/v1/localentity/questionnaire-requirements', {});
      if (rule.status === 0) return 'wait';
      // Anything but "NIL" means Binance wants its travel-rule questions answered for a withdrawal: that stays a person's.
      if (refused(rule) || !JSON.stringify(rule.body ?? '').includes('NIL')) return waiting(refused(rule) ?? 'travel_rule');
      const coins = await deps.call('GET', '/sapi/v1/capital/config/getall', {});
      if (coins.status === 0) return 'wait';
      if (refused(coins)) return waiting(refused(coins) as string);
      const net = baseNetwork(coins.body);
      if (!net) return waiting('no_base');
      if (!net.enabled) return waiting('base_paused');
      const amount = withdrawAmount(Number(r.usdc), net);
      if (!amount) return waiting('below_min');
      // Which wallet the swapped USDC is in: Funding (1) first, then Spot (0).
      const from = await walletWith('USDC', Number(amount));
      if (from === null) return waiting('no_usdc');
      const id = clientId(r.order_id, r.attempts);
      // Our id is on file BEFORE Binance is asked.
      if (
         !(await move({
            state: 'withdrawing',
            withdraw_client_id: id,
            withdraw_amount: Number(amount),
            withdraw_wallet: from,
            withdraw_asked_at: iso
         }))
      )
         return 'wait';
      const apply = await deps.call('POST', '/sapi/v1/capital/withdraw/apply', {
         coin: 'USDC',
         network: net.network,
         address: wallet,
         amount,
         withdrawOrderId: id,
         walletType: from
      });
      const set = async (values: Record<string, unknown>) => {
         await svc
            .from('pay_abroad_refills')
            .update({ ...values, updated_at: iso })
            .eq('id', r.id)
            .eq('state', 'withdrawing');
      };
      if (typeof apply.body?.id === 'string' && apply.body.id) {
         await set({ withdraw_id: apply.body.id, last_error: null });
         return 'wait';
      }
      const no = refused(apply);
      // A clear "no": nothing was made. No answer: it stays "withdrawing" and the history decides.
      if (no)
         await set({ state: 'converted', withdraw_client_id: null, withdraw_asked_at: null, attempts: r.attempts + 1, last_error: no });
      return 'wait';
   }

   if (r.state === 'withdrawing') {
      const bnb = r.via === 'bsc';
      const history = await deps.call('GET', '/sapi/v1/capital/withdraw/history', {
         coin: bnb ? 'USDT' : 'USDC',
         withdrawOrderId: String(r.withdraw_client_id)
      });
      if (history.status === 0 || !Array.isArray(history.body)) return 'wait';
      const row = (history.body as Array<Record<string, unknown>>).find((h) => h?.withdrawOrderId === r.withdraw_client_id);
      const asked = r.withdraw_asked_at ? Date.parse(r.withdraw_asked_at) : now;
      if (!row) {
         // Binance answered, knows no withdrawal by our id, and we hold no id of its own: after ten minutes it was never made.
         if (!r.withdraw_id && now - asked > 10 * 60_000) {
            await move({
               // On BNB Chain nothing was swapped: it starts again. On Base the swapped USDC is still there.
               state: bnb ? 'new' : 'converted',
               ...(bnb ? { via: null, via_address: null, via_session: null, via_secret: null } : {}),
               withdraw_client_id: null,
               withdraw_asked_at: null,
               attempts: r.attempts + 1,
               last_error: 'the withdrawal was never made'
            });
            return 'again';
         }
         return 'wait';
      }
      const ended = withdrawEnded(row.status);
      if (ended === 'done' && bnb) {
         // It left Binance on BNB Chain: now the bridge has to deliver it on Base. Not paid until it says so.
         await move({ state: 'bridging', last_error: null });
         return 'again';
      }
      if (ended === 'done') {
         const tx = typeof row.txId === 'string' && /^0x[0-9a-fA-F]{64}$/.test(row.txId) ? row.txId.toLowerCase() : null;
         if (await move({ state: 'withdrawn', withdraw_tx: tx, settled_at: iso, last_error: null, needs_person_at: null }))
            await deps.post((direct ? directPaidPost : refilledPost)(who.name, Number(r.withdraw_amount ?? r.usdc ?? 0), tx), who.userId);
         return 'wait';
      }
      if (ended === 'stopped')
         return person(`Binance cancelled or rejected the withdrawal (${String(row.info ?? 'no reason given').slice(0, 120)})`);
      if (now - asked > 2 * 3600_000) return waiting('the withdrawal is still being processed by Binance after two hours');
      return 'wait';
   }

   if (r.state === 'bridging') {
      if (!deps.bridge || !r.via_session || !r.via_secret) return person('the bridge cannot be asked how the delivery stands');
      const how = await deps.bridge.status(r.via_session, r.via_secret);
      if (how === 'succeeded') {
         if (await move({ state: 'withdrawn', usdc: Number(r.usdt), settled_at: iso, last_error: null, needs_person_at: null }))
            await deps.post((direct ? directPaidPost : refilledPost)(who.name, Number(r.usdt), null), who.userId);
         return 'wait';
      }
      // It could not deliver and sent the money back on BNB Chain: a person has to pick it up there.
      if (how === 'bounced' || how === 'expired')
         return person(
            `the bridge could not deliver and sent ${r.withdraw_amount} USDT back on BNB Chain to ${deps.refundTo} (bridge address ${r.via_address})`
         );
      const asked = r.withdraw_asked_at ? Date.parse(r.withdraw_asked_at) : now;
      if (now - asked > 30 * 60_000) return waiting(`the bridge has not delivered after 30 minutes (bridge address ${r.via_address})`);
      return 'wait';
   }
   return 'wait';
};

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const BSC_USDT = '0x55d398326f99059fF775485246999027B3197955';
const OPENFORT = 'https://api.openfort.io/v2/funding/sessions';

/** Openfort's own words for a session → ours. */
export const bridgeStatus = (status: unknown): 'waiting' | 'processing' | 'succeeded' | 'bounced' | 'expired' | null =>
   status === 'waiting_payment' || status === 'requires_payment_method'
      ? 'waiting'
      : status === 'processing' || status === 'succeeded' || status === 'bounced' || status === 'expired'
        ? status
        : null;

/** The bridge's fees in dollars, from its list (amounts in the source coin's 18 decimals on BNB Chain). Gas in BNB is fractions of a cent and left out. */
export const bridgeFeeUsd = (fees: unknown): number =>
   (Array.isArray(fees) ? (fees as Array<Record<string, unknown>>) : [])
      .filter((f) => f?.currency === 'USDT' || f?.currency === 'USDC')
      .reduce((sum, f) => sum + (/^[0-9]+$/.test(String(f?.amount ?? '')) ? Number(BigInt(String(f.amount)) / 10n ** 12n) / 1e6 : 0), 0);

/**
 * The BNB Chain way, through Openfort Funding: a deposit address on BNB Chain that delivers USDC on Base to one wallet.
 * It works with the project's PUBLISHABLE key (public by design; kept in settings, not in code). Null = not set up, or the
 * owner chose the Base way (setting pay_abroad_route = 'base').
 */
export const openfortBridge = async (svc: SupabaseClient): Promise<Bridge | null> => {
   const [key, route] = await Promise.all([setting(svc, 'openfort_publishable_key'), setting(svc, 'pay_abroad_route')]);
   if (!/^pk_(live|test)_[A-Za-z0-9-]{10,80}$/.test(key) || route.toLowerCase() === 'base') return null;
   const ask = async (url: string, body?: unknown): Promise<Record<string, unknown> | null> => {
      try {
         const res = await fetch(url, {
            method: body === undefined ? 'GET' : 'POST',
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(15_000)
         });
         const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
         return res.ok && json && !json.error ? json : null;
      } catch {
         return null;
      }
   };
   return {
      open: async ({ target, usdt, externalId, refundTo }) => {
         const session = await ask(OPENFORT, { target: { chain: 'eip155:8453', currency: BASE_USDC, address: target }, externalId });
         const id = typeof session?.id === 'string' ? session.id : '';
         const secret = typeof session?.clientSecret === 'string' ? session.clientSecret : '';
         // It must be a session for OUR wallet, on Base, in USDC: anything else is not ours to send money into.
         const to = session?.target as { chain?: string; currency?: string; address?: string } | undefined;
         if (
            !id ||
            !secret ||
            to?.chain !== 'eip155:8453' ||
            String(to?.currency).toLowerCase() !== BASE_USDC.toLowerCase() ||
            String(to?.address).toLowerCase() !== target.toLowerCase()
         ) {
            // Said out loud: on the first real order the BNB Chain way was skipped and nothing told us why.
            console.warn('payAbroad bridge: no session for this wallet', externalId);
            return null;
         }
         const units = (BigInt(Math.round(usdt * 100)) * 10n ** 16n).toString();
         const set = await ask(`${OPENFORT}/${id}/payment_methods`, {
            clientSecret: secret,
            paymentMethod: { type: 'evm', source: { chain: 'eip155:56', currency: BSC_USDT, amount: units }, refundTo }
         });
         const method = set?.paymentMethod as
            | { receiverAddress?: string; fees?: unknown; source?: { chain?: string; currency?: string } }
            | undefined;
         const address = String(method?.receiverAddress ?? '');
         if (
            !/^0x[0-9a-fA-F]{40}$/.test(address) ||
            method?.source?.chain !== 'eip155:56' ||
            String(method?.source?.currency).toLowerCase() !== BSC_USDT.toLowerCase()
         ) {
            console.warn('payAbroad bridge: no BNB Chain address for the session', externalId);
            return null;
         }
         // Never our own wallets: a bridge address is the bridge's.
         if (address.toLowerCase() === target.toLowerCase() || address.toLowerCase() === refundTo.toLowerCase()) return null;
         return { session: id, secret, address, feeUsd: bridgeFeeUsd(method?.fees) };
      },
      status: async (session, secret) => {
         const got = await ask(`${OPENFORT}/${encodeURIComponent(session)}?clientSecret=${encodeURIComponent(secret)}`);
         return got ? bridgeStatus(got.status) : null;
      }
   };
};

/**
 * Where the bridge sends money back on BNB Chain when it cannot deliver. It must be a plain wallet we hold the key of:
 * the owner's own setting (pay_abroad_refund_to, for example his Binance USDT address on BNB Chain), else the server's
 * small wallet. Never the borrower's or the float's address: those are smart wallets on Base with nothing behind the same
 * address on BNB Chain.
 */
export const refundWallet = async (svc: SupabaseClient): Promise<string> => {
   const own = (await setting(svc, 'pay_abroad_refund_to')).toLowerCase();
   if (/^0x[0-9a-f]{40}$/.test(own)) return own;
   return (await setting(svc, 'fee_discount_spender_wallet')).toLowerCase();
};

const teamPost = (svc: SupabaseClient) => async (text: string, userId: string | null) => {
   try {
      const chat = await setting(svc, 'team_group_chat_id');
      if (!chat) return;
      await sendTelegramMessage(chat, text, {
         inlineKeyboard: [[{ text: 'Open Repay from abroad', url: PAGE }]],
         ...(userId ? { aboutUserIds: [userId] } : {})
      });
   } catch (err) {
      console.error('[refill] post failed', err instanceof Error ? err.message : err);
   }
};

/**
 * Refill the float for one order: begin (once an order, and only for one that arrived), then as many steps as move now.
 * Never throws. Without the second key it does nothing.
 */
export const refillOrder = async (
   svc: SupabaseClient,
   orderId: string,
   opts: { begin?: boolean; direct?: boolean; deps?: Partial<Deps> } = {}
): Promise<{ state: RefillState | 'none'; why?: string }> => {
   try {
      if (!opts.deps?.call && !refillLinked()) return { state: 'none', why: 'no_key' };
      if (opts.begin) {
         const { data, error } = await svc.rpc('pay_abroad_refill_begin', { p_order: orderId, p_direct: opts.direct === true });
         const why = error?.message ?? (data as { error?: string } | null)?.error;
         if (why) {
            console.log(JSON.stringify({ evt: 'pay_abroad_refill_not_begun', order: orderId, why }));
            return { state: 'none', why };
         }
      }
      const deps: Deps = {
         call: opts.deps?.call ?? binanceCall(svc),
         now: opts.deps?.now ?? (() => Date.now()),
         post: opts.deps?.post ?? teamPost(svc),
         bridge: opts.deps?.bridge !== undefined ? opts.deps.bridge : await openfortBridge(svc),
         refundTo: opts.deps?.refundTo ?? (await refundWallet(svc))
      };
      let last: Refill | null = null;
      for (let i = 0; i < 6; i += 1) {
         const { data } = await svc.from('pay_abroad_refills').select(FIELDS).eq('order_id', orderId).maybeSingle();
         const r = data as Refill | null;
         if (!r) return { state: 'none' };
         last = r;
         if (r.state === 'withdrawn' || r.state === 'by_hand' || r.needs_person_at) break;
         const { data: order } = await svc.from('pay_abroad_orders').select('user_id').eq('id', orderId).maybeSingle();
         const userId = typeof order?.user_id === 'string' ? order.user_id : null;
         const { data: user } = userId
            ? await svc.from('users').select('display_name, username').eq('id', userId).maybeSingle()
            : { data: null };
         const name = String(user?.display_name || user?.username || 'a borrower');
         if ((await step(svc, r, deps, { name, userId })) === 'wait') break;
      }
      // What it is now, after the steps above (the row we hold is from before the last one).
      const { data: after } = await svc.from('pay_abroad_refills').select(FIELDS).eq('order_id', orderId).maybeSingle();
      const now = (after as Refill | null) ?? last;
      return { state: now?.state ?? 'none', ...(now?.last_error ? { why: now.last_error } : {}) };
   } catch (err) {
      console.error('[refill] refillOrder', err instanceof Error ? err.message : err);
      return { state: 'none', why: 'error' };
   }
};

/** The 5-minute job: every refill that is open and not waiting for a person. One after the other. */
export const refillTick = async (svc: SupabaseClient): Promise<Array<{ order: string; state: string }>> => {
   if (!refillLinked()) return [];
   const { data, error } = await svc.rpc('pay_abroad_refills_waiting');
   if (error) throw new Error(`pay_abroad_refills_waiting: ${error.message}`);
   const out: Array<{ order: string; state: string }> = [];
   for (const order of (data ?? []) as string[]) out.push({ order, state: (await refillOrder(svc, order)).state });
   return out;
};

export type RefillLine = {
   state: RefillState;
   usdc: number | null;
   why: string | null;
   needsPerson: boolean;
   tx: string | null;
   /** Binance pays the borrower straight; false = this puts the float's money back. */
   direct: boolean;
   /** bsc = it leaves Binance on BNB Chain and a bridge delivers it on Base. */
   via: 'base' | 'bsc' | null;
};

/** The refills of these orders, for the team's boxes. */
export const refillsOf = async (svc: SupabaseClient, orderIds: string[]): Promise<Map<string, RefillLine>> => {
   if (!orderIds.length) return new Map();
   const { data } = await svc.from('pay_abroad_refills').select(FIELDS).in('order_id', orderIds);
   return new Map(
      ((data ?? []) as Refill[]).map((r) => [
         r.order_id,
         {
            state: r.state,
            usdc: r.usdc == null ? null : Number(r.usdc),
            why: r.last_error,
            needsPerson: Boolean(r.needs_person_at),
            tx: r.withdraw_tx,
            direct: r.dest === 'borrower',
            via: r.via ?? null
         }
      ])
   );
};

/**
 * The address our calls to Binance leave from: what the owner types into Binance for the second key. Read at most once an
 * hour (it is a call out of the database), and kept in settings. Null = could not be read.
 */
export const serverAddress = async (svc: SupabaseClient, now = Date.now()): Promise<string | null> => {
   try {
      const saved = JSON.parse((await setting(svc, 'pay_abroad_server_address')) || '{}') as { ip?: string; at?: number };
      if (saved.ip && saved.at && now - saved.at < 3600_000) return saved.ip;
      const { data } = await svc.rpc('pay_abroad_server_address');
      const ip = typeof data === 'string' && data ? data : (saved.ip ?? null);
      if (ip)
         await svc
            .from('telegram_bot_settings')
            .upsert({ key: 'pay_abroad_server_address', value: JSON.stringify({ ip, at: now }) }, { onConflict: 'key' });
      return ip;
   } catch {
      return null;
   }
};

export type RefillTest = {
   linked: boolean;
   /** Does Binance take the second key from our server's address? null = not asked. */
   key: { ok: boolean; why: string | null } | null;
   /** Binance's travel-rule answer for this account: true = withdrawals can be asked for by code. */
   withdrawByCode: boolean | null;
   /** USDC's Base network as Binance lists it today. */
   base: BaseNetwork | null;
   /** USDT's BNB Chain network as Binance lists it today (the cheap way). */
   bsc?: BaseNetwork | null;
   /** The bridge for the BNB Chain way: does it open a route, and what would it charge for $20. Null = not set up. */
   bridge?: { ok: boolean; feeUsd: number | null } | null;
};

/**
 * "Test the refill": three READS with the second key through the database's address, to know before a real payment that
 * Binance takes the key from there, whether it wants its travel-rule questions for a withdrawal, and that it lists a Base
 * network for USDC. Nothing is swapped and nothing is withdrawn. Never throws.
 */
export const testRefill = async (
   svc: SupabaseClient,
   deps: { call?: Call; linked?: boolean; bridge?: Bridge | null; refundTo?: string } = {}
): Promise<RefillTest> => {
   if (!(deps.linked ?? refillLinked())) return { linked: false, key: null, withdrawByCode: null, base: null };
   const call = deps.call ?? binanceCall(svc);
   const history = await call('GET', '/sapi/v1/capital/withdraw/history', { coin: 'USDC' });
   if (history.status === 0)
      return { linked: true, key: { ok: false, why: 'Binance did not answer through our server.' }, withdrawByCode: null, base: null };
   const no = refused(history);
   if (no) return { linked: true, key: { ok: false, why: refillWhy(no) }, withdrawByCode: null, base: null };
   const rule = await call('GET', '/sapi/v1/localentity/questionnaire-requirements', {});
   const coins = await call('GET', '/sapi/v1/capital/config/getall', {});
   // The cheap way: is BNB Chain listed for USDT, and does the bridge open a route (an address is asked for; nothing is sent).
   const usdtNets = await call('GET', '/sapi/v1/capital/config/getall', { coin: 'USDT' });
   const bridge = deps.bridge !== undefined ? deps.bridge : await openfortBridge(svc);
   const refundTo = deps.refundTo ?? (await refundWallet(svc));
   const opened =
      bridge && /^0x[0-9a-f]{40}$/.test(refundTo)
         ? await bridge.open({ target: refundTo, usdt: 20, externalId: 'mdg-self-test', refundTo: refundTo }).catch(() => null)
         : null;
   return {
      linked: true,
      key: { ok: true, why: null },
      withdrawByCode: rule.status === 0 ? null : !refused(rule) && JSON.stringify(rule.body ?? '').includes('NIL'),
      base: coins.status === 0 || refused(coins) ? null : baseNetwork(coins.body),
      bsc: usdtNets.status === 0 || refused(usdtNets) ? null : bscNetwork(usdtNets.body),
      bridge: bridge ? { ok: Boolean(opened), feeUsd: opened ? Math.round(opened.feeUsd * 10000) / 10000 : null } : null
   };
};

/** Which way a borrower is paid: straight from Binance (the default), or from the float. */
export const payFrom = async (svc: SupabaseClient): Promise<'binance' | 'float'> =>
   (await setting(svc, 'pay_abroad_pay_from')).toLowerCase() === 'float' ? 'float' : 'binance';
