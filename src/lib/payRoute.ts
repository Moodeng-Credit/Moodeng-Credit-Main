// "How do you get paid?" — one card asked once over the loan request form (switch pay_route_card, default off; George
// 2026-12-16): where the pay arrives, which day and how much, who sends it, then "show us": that account's history
// with the last payday on it. The server compares the history with the answer (supabase/functions/_shared/payRoute.ts)
// for the team only; nothing here approves, rejects or changes a limit, and the borrower is never told what matched.
// Server: pay_route_state() / save_pay_route() (migration 20261216130000). The server checks the same shape.
import { accountName, isAccountName, type PayRoute, type PayWhen, type PayWhere, validPayRoute } from '@/lib/intake/payroll';
import { MAX_PESOS } from '@/lib/payAnswers';
import { cleanPaydays } from '@/lib/paydayDates';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The answer's shape and its checks live in src/lib/intake/payroll.ts (pure, no imports), so the sign-up's payroll path
// (src/lib/intake/cards.ts) checks it the same way; they are re-exported here for the loan form and the team's pages.
export {
   accountName,
   daysWanted,
   isAccountName,
   isPayerName,
   PAY_BANKS,
   PAY_WHEN,
   PAY_WHERE,
   PAY_WHO,
   type PayRoute,
   payRouteMonth,
   type PayWhen,
   type PayWhere,
   type PayWho,
   tapPayday,
   validPayRoute
} from '@/lib/intake/payroll';

/** Pure: a saved answer as the team's pages read it; null when it is missing or not one. */
export const payRouteFrom = (v: unknown): PayRoute | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayRoute>) : null;
   return validPayRoute(o) ? o : null;
};

const ordinal = (d: number): string => {
   if (d === 31) return 'the last day';
   const teen = d >= 11 && d <= 13;
   return `the ${d}${!teen && d % 10 === 1 ? 'st' : !teen && d % 10 === 2 ? 'nd' : !teen && d % 10 === 3 ? 'rd' : 'th'}`;
};
/** What they said, in one line for the team; the same words as payRouteSaid in the server's payRoute.ts. Pure. */
export const payRouteSaid = (r: PayRoute): string => {
   const when =
      r.when === 'weekly' ? 'every week' : r.when === 'changes' ? 'a month, days change' : `on ${r.days.map(ordinal).join(' and ')}`;
   const who = r.who === 'customers' ? 'from customers' : `from ${r.from}${r.who === 'family' ? ' (family)' : ''}`;
   return `₱${r.amount.toLocaleString('en-US')} ${when}, ${who}, into ${accountName(r) ?? 'cash'}${r.was ? ` (first said ${r.was})` : ''}`;
};
/** What they said lands in a month as the amount each time: only for once a month, where it is the same number. Pure. */
export const amountFromMonth = (net: number | null, when: PayWhen | null): string =>
   net && net > 0 && (when === 'once' || when === 'changes') ? String(Math.min(Math.round(net), MAX_PESOS)) : '';

export type PayRouteState = { show: boolean; net: number | null; days: number[] };
const HIDDEN: PayRouteState = { show: false, net: null, days: [] };

/** Signed in: should the card show, and what do we already know? Any failure (offline, older server) = no. */
export async function payRouteState(): Promise<PayRouteState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('pay_route_state' as never);
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (error) return HIDDEN;
      return { show: o.show === true, net: typeof o.net === 'number' ? o.net : null, days: cleanPaydays(o.days) };
   } catch {
      return HIDDEN;
   }
}

/** The reply, or null when the line has gone quiet for this long: nobody waits on a spinner. */
const within = <T,>(call: PromiseLike<T>, ms: number): Promise<T | null> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
   });
   return Promise.race([Promise.resolve(call), late]).finally(() => clearTimeout(timer));
};

type Reply = { data: unknown; error: unknown };
const SAVE_MS = 15_000;
/** Never throws — false when it didn't save, or took too long to say so. */
export async function savePayRoute(route: PayRoute): Promise<boolean> {
   if (!validPayRoute(route)) return false;
   try {
      const reply = await within<Reply>(getSupabaseBrowserClient().rpc('save_pay_route' as never, { p_route: route } as never), SAVE_MS);
      return reply != null && !reply.error && reply.data === true;
   } catch {
      return false;
   }
}

/** "Not BPI? Change it": another account for the same pay (change_pay_account). Never throws — false when it didn't save. */
export async function changePayAccount(where: PayWhere, account: string | null): Promise<boolean> {
   if (where === 'cash' || (where === 'bank' ? !isAccountName(account) : account != null)) return false;
   try {
      const reply = await within<Reply>(
         getSupabaseBrowserClient().rpc('change_pay_account' as never, { p_where: where, p_account: account } as never),
         SAVE_MS
      );
      return reply != null && !reply.error && (reply.data as { ok?: unknown } | null)?.ok === true;
   } catch {
      return false;
   }
}

const CHECK_MS = 12_000;
/**
 * After saving: the server looks in the histories it already holds. The first day the account's history must show, or
 * null when nothing is needed. A slow or failed check asks nothing here: the papers step on the form asks if it must.
 */
export async function payRouteAsksFrom(): Promise<string | null> {
   try {
      const reply = await within<Reply>(getSupabaseBrowserClient().functions.invoke('check-loan-input', { body: { kind: 'pay_route_check' } }), CHECK_MS);
      const data = reply && !reply.error ? (reply.data as { ask?: unknown; from?: unknown } | null) : null;
      return data?.ask === true && typeof data.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.from) ? data.from : null;
   } catch {
      return null;
   }
}
