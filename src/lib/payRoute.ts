// "How do you get paid?" — one card asked once over the loan request form (switch pay_route_card, default off; George
// 2026-12-16): where the pay arrives, which day and how much, who sends it, then "show us": that account's history
// with the last payday on it. The server compares the history with the answer (supabase/functions/_shared/payRoute.ts)
// for the team only; nothing here approves, rejects or changes a limit, and the borrower is never told what matched.
// Server: pay_route_state() / save_pay_route() (migration 20261216130000). The server checks the same shape.
import { otherCurrency, typedOk } from '@/lib/payCurrency';
import { cleanPaydays } from '@/lib/paydayDates';
import { MAX_PESOS } from '@/lib/pesos';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { typedMoney } from '../../supabase/functions/_shared/foreignPay';

export const PAY_WHERE = ['gcash', 'maya', 'bank', 'cash'] as const;
export type PayWhere = (typeof PAY_WHERE)[number];
export const PAY_WHEN = ['once', 'twice', 'weekly', 'changes'] as const;
export type PayWhen = (typeof PAY_WHEN)[number];
export const PAY_WHO = ['employer', 'customers', 'family'] as const;
export type PayWho = (typeof PAY_WHO)[number];
/** The banks most people are paid into; anything else is typed. Same names as payLanding.ts BANK_ALIASES. */
export const PAY_BANKS = ['BPI', 'BDO', 'Landbank', 'UnionBank', 'Metrobank', 'RCBC', 'PNB', 'Security Bank'] as const;

export type PayRoute = {
   where: PayWhere;
   /** The bank or app by name when where = bank, else null. */
   account: string | null;
   when: PayWhen;
   /** Days of the month (31 = the last day): one for once, two for twice, none otherwise. */
   days: number[];
   /** Pesos each time they are paid; for "changes", in a normal month. Always pesos, whatever they typed it in. */
   amount: number;
   /** What they typed, when it was in another currency (payCurrency.ts); both missing = pesos. */
   currency?: string;
   typed?: number;
   who: PayWho;
   /** The sender's name; null for customers. */
   from: string | null;
   /** The account they named first, when they changed it on the form (change_pay_account). For the team. */
   was?: string | null;
};

// Words that name nobody: "okay", "my company", "wala", "Mama". Twin of app_private.pay_route_name_ok; both are tested on
// supabase/functions/_shared/payRouteNames.json.
const NOT_A_NAME = new Set(
   (
      'ok okay okey okie k yes yep yup no none nope na n a ab wala oo opo po sige hindi lang naman alam ' +
      'me my mine our ours self myself ako ko akin amin atin namin natin sarili the ang sa ng same test testing asdf abc xxx name ' +
      'company companies kumpanya employer employers employee boss amo manager owner hr work job trabaho office opisina agency ' +
      'salary sahod sweldo payroll pay cash bank bangko gcash maya paymaya money pera ' +
      'family pamilya customer customers client clients other others iba unknown secret private idk dont don t know ' +
      'mother mom mommy mama mum nanay inay ina father dad daddy papa tatay itay ama parent parents magulang brother sister bro sis kuya ate kapatid husband wife asawa hubby misis mister ' +
      'partner spouse boyfriend girlfriend bf gf jowa son daughter anak child children aunt auntie tita uncle tito cousin pinsan lola lolo grandmother grandfather grandma grandpa relative relatives kamag friend kaibigan in law'
   ).split(' ')
);
/** Is there a name in what they typed? "Okay" is not an answer; "SM" and "J&T" are. Pure. */
export const isPayerName = (text: string | null | undefined): boolean => {
   const s = (text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
   if (s.replace(/ /g, '').length < 2 || s.length > 60 || !/\p{L}/u.test(s) || /^(.)\1+$/u.test(s)) return false;
   return s.split(' ').some((w) => !NOT_A_NAME.has(w));
};
/** A bank or app name they typed. Pure. */
export const isAccountName = (text: string | null | undefined): boolean => {
   const s = (text ?? '').trim();
   return s.length >= 2 && s.length <= 40 && /\p{L}{2}/u.test(s) && !/^(ok|okay|none|wala|bank|other|iba|na|n\/a)$/i.test(s);
};

/** How many days each choice needs. */
export const daysWanted = (when: PayWhen | null): number => (when === 'once' ? 1 : when === 'twice' ? 2 : 0);

/** The days after one tap: one day moves; with two, a third tap moves the nearest one (15 and 30, tap "Last day" = 15 and last). Pure. */
export const tapPayday = (now: number[], day: number, want: number): number[] => {
   if (want <= 1) return [day];
   if (now.includes(day)) return now.filter((d) => d !== day);
   const near = (d: number) => Math.abs(d - day);
   const out = now.length < want ? null : now.reduce((a, b) => (near(b) < near(a) ? b : a));
   return [...now.filter((d) => d !== out), day].sort((a, b) => a - b);
};

/** Pure: the whole answer makes sense (the same checks as save_pay_route on the server). */
export const validPayRoute = (r: Partial<PayRoute> | null | undefined): r is PayRoute => {
   if (!r || !(PAY_WHERE as readonly unknown[]).includes(r.where) || !(PAY_WHEN as readonly unknown[]).includes(r.when)) return false;
   if (!(PAY_WHO as readonly unknown[]).includes(r.who)) return false;
   if (!Number.isInteger(r.amount) || (r.amount as number) < 1 || (r.amount as number) > MAX_PESOS) return false;
   if (!typedOk(r.currency, r.typed)) return false;
   if (!Array.isArray(r.days) || r.days.length !== daysWanted(r.when as PayWhen) || cleanPaydays(r.days).length !== r.days.length)
      return false;
   if (r.where === 'bank' ? !isAccountName(r.account) : r.account != null) return false;
   return r.who === 'customers' ? r.from == null : isPayerName(r.from);
};

/** Pure: a saved answer as the team's pages read it; null when it is missing or not one. */
export const payRouteFrom = (v: unknown): PayRoute | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayRoute>) : null;
   return validPayRoute(o) ? o : null;
};

/** "GCash", "Maya", "BPI"; null for cash. Pure. */
export const accountName = (r: Pick<PayRoute, 'where' | 'account'>): string | null =>
   r.where === 'gcash' ? 'GCash' : r.where === 'maya' ? 'Maya' : r.where === 'bank' ? r.account : null;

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
   return `${typedMoney(r)} ${when}, ${who}, into ${accountName(r) ?? 'cash'}${r.was ? ` (first said ${r.was})` : ''}`;
};
/** Their pay for a month, from what they said. Pure. */
export const payRouteMonth = (r: Pick<PayRoute, 'when' | 'amount'>): number =>
   Math.round(r.when === 'twice' ? r.amount * 2 : r.when === 'weekly' ? (r.amount * 52) / 12 : r.amount);

/** Her two numbers for a month differ by more than this share of the first one: she is asked which is right. */
export const PAY_APART_SHARE = 0.1;
/**
 * "How much each time" x how often against what she said she receives in a month ("Your pay"), both in the currency on her screen. The month it
 * comes to when they are more than 10 % apart, else null (also when she never said one). Pure.
 */
export const payApart = (r: Pick<PayRoute, 'when' | 'amount'>, said: number | null | undefined): number | null => {
   if (!said || said <= 0 || r.amount <= 0) return null;
   const month = payRouteMonth(r);
   return Math.abs(month - said) > said * PAY_APART_SHARE ? month : null;
};
/** The month she said, as the amount each time: what she would have typed in this box. Pure. */
export const eachFromMonth = (said: number, when: PayWhen): number =>
   Math.max(1, Math.round(when === 'twice' ? said / 2 : when === 'weekly' ? (said * 12) / 52 : said));

/** Her answer to "Which is right?" (save_pay_pick): `each` and `said` as she saw them. picked each = each time x how often, month = the earlier number. */
export type PayPick = { when: PayWhen; each: number; said: number; picked: 'each' | 'month'; currency: string | null };
const pickFrom = (v: unknown): PayPick | null => {
   const o = v && typeof v === 'object' ? (v as Partial<PayPick>) : null;
   return o && (PAY_WHEN as readonly unknown[]).includes(o.when) && typeof o.each === 'number' && typeof o.said === 'number' && (o.picked === 'each' || o.picked === 'month')
      ? { when: o.when as PayWhen, each: o.each, said: o.said, picked: o.picked, currency: otherCurrency(o.currency) }
      : null;
};
/** Was she asked about exactly these two numbers before? Pure. */
export const samePair = (a: PayPick | null | undefined, b: Omit<PayPick, 'picked'>): boolean =>
   Boolean(a) && a?.when === b.when && a.each === b.each && a.said === b.said && a.currency === b.currency;

/** What they said lands in a month as the amount each time: only for once a month, where it is the same number. Pure. */
export const amountFromMonth = (net: number | null, when: PayWhen | null): string =>
   net && net > 0 && (when === 'once' || when === 'changes') ? String(Math.min(Math.round(net), MAX_PESOS)) : '';

export type PayRouteState = {
   show: boolean;
   /** What lands in a month, in pesos ("Your pay"). */
   net: number | null;
   days: number[];
   /** Offer this currency instead of pesos: the country they are in, or the one they used on "Your pay". */
   currency?: string | null;
   /** They chose pesos on "Your pay" already. */
   pesosPicked?: boolean;
   /** What lands in a month as they typed it, in `currency`. */
   netTyped?: number | null;
   /** Her newest answer to "Which is right?": the same two numbers are never asked about twice. */
   pick?: PayPick | null;
};
const HIDDEN: PayRouteState = { show: false, net: null, days: [] };

/** Signed in: should the card show, and what do we already know? Any failure (offline, older server) = no. */
export async function payRouteState(): Promise<PayRouteState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('pay_route_state' as never);
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (error) return HIDDEN;
      return {
         show: o.show === true,
         net: typeof o.net === 'number' ? o.net : null,
         days: cleanPaydays(o.days),
         currency: otherCurrency(o.currency),
         pesosPicked: o.pesos_picked === true,
         netTyped: typeof o.net_typed === 'number' ? o.net_typed : null,
         pick: pickFrom(o.pick)
      };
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

/** Keeps both numbers for the team; the server corrects the other answer. Never throws — false when it didn't save (or an older server). */
export async function savePayPick(pick: PayPick): Promise<boolean> {
   try {
      const reply = await within<Reply>(getSupabaseBrowserClient().rpc('save_pay_pick' as never, { p_pick: pick } as never), SAVE_MS);
      return reply != null && !reply.error && (reply.data as { ok?: unknown } | null)?.ok === true;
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
