// Have we seen a month of the account they SPEND from? (George, 2026-12-28: two calls in one morning were with people whose
// bank list was clean and whose wallet was not: "at some point it's kind of pointless". "Build it": no call before that.)
//
// A payroll account shows the pay coming in and the money leaving again. What they do with it is on the account it goes to.
// So this follows the money, over every history we hold for one person (payLanding.historiesOf):
//   1. a month (SEEN_DAYS) of at least one account they really pay from, and
//   2. not a big part of the money moving on to an account we have not seen.
// It is a fact about our papers, never about the person: no points, no betting word, and nobody is turned down for it.
//
// Saved in public.spending_seen, one row a person, after every read. What it MEANS (is a call allowed) is one rule in the
// database, app_private.spending_state: every place that says yes to a call reads that one. spendingOf is pure.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { bankOf, plainName } from './bankNames.ts';
import type { ExtractedTransaction } from './incomeDocs.ts';
import { mergeTransactions } from './intakeHistory.ts';
import { isNoNameTransfer } from './noNameTransfers.ts';
import { onlyTheirName } from './ownName.ts';
import type { HistoryDoc } from './payLanding.ts';

const DAY = 86_400_000;
/** "A month": the days we need of one account. A few quiet days at either end are normal. */
export const SEEN_DAYS = 25;
/** Older than this says nothing about how they live now. Last month's full statement still counts. */
export const LOOK_BACK_DAYS = 60;
/** Fewer payments or less money out than this = not the account they spend from. */
export const REAL_ROWS = 5;
export const REAL_PHP = 2_000;
/** Money that moved on to accounts we have not seen: from this much AND this share of all the money out, we have not seen it. */
export const UNSEEN_PHP = 5_000;
export const UNSEEN_SHARE = 0.25;
/** A bank they mostly empty as cash, with no wallet here, does not show what they spend. */
export const CASH_SHARE = 0.6;

export type SpendingWhy = 'no_history' | 'short' | 'quiet' | 'cash' | 'moves_on';
export type Spending = {
   seen: boolean;
   why: SpendingWhy | null;
   /** For the team, in plain words. Never for the borrower. */
   words: string;
   app: string | null;
   days: number;
   out_php: number;
   unseen_php: number;
   unseen_to: string[];
};

/** Apps people pay with every day. A bank is not in here: it can be one, its rows then show it. */
const WALLETS: Array<[string, RegExp]> = [
   ['GCash', /\bg-?cash\b|\bg-?xchange\b|\bgxi\b/i],
   ['Maya', /\b(?:pay)?maya\b/i],
   ['GoTyme', /\bgo ?tyme\b/i],
   ['MariBank', /\bmari ?bank\b|\bsea ?bank\b/i],
   ['ShopeePay', /\bshopee ?pay\b/i]
];
const IS_WALLET = new Set(WALLETS.map(([name]) => name));
const NO_NAME = 'their bank';

const CASH = /\bwithdraw\w*|\batm\b|\bcash ?-?out\b/i;
const FEE = /\bfees?\b|\bservice charge\b|\btax\b/i;
const MOVES = /\btransfer(?:s|red)?\b|\binsta ?pay\b|\bpeso ?net\b|\bibft\b|\bsen[dt] money\b|\bmoney sent\b|\bcash ?-?in\b|\btop ?-?up\b/i;
/** Words around a transfer that are nobody's name. */
const NOT_A_NAME = new Set(
   (
      'transfer transfers transferred fund funds inter intra interbank bank banks instapay insta pay pesonet peso net ibft send sent sending money outbound outgoing out online mobile app web internet banking inc ' +
      'debit credit memo principal amount other another others account accounts acct the from via for with within and local external electronic real time transaction transactions txn trn trans ref reference number invoice trace no to ' +
      'cash in cashin top topup load wallet ewallet payment paid date today yesterday php pesos posted completed successful success channel branch corp corporation philippines pilipinas ' +
      'gcash xchange gxchange gxi mynt maya paymaya gotyme maribank seabank shopeepay shopee ' +
      'jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december mon tue wed thu fri sat sun'
   ).split(' ')
);

type Row = Pick<ExtractedTransaction, 'date' | 'amount' | 'description' | 'source_text'>;
type History = HistoryDoc & { holder_name?: string | null };
const textOf = (t: Row) => `${t.description ?? ''} ${t.source_text ?? ''}`;
const amountOf = (t: Row) => (typeof t.amount === 'number' && Number.isFinite(t.amount) ? t.amount : 0);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
const isDay = (d: string | null | undefined): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(dayMs(d));
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

const appIn = (text: string): string | null => WALLETS.find(([, re]) => re.test(text))?.[0] ?? bankOf(text);
/** Which account a history is of. A name nobody knows ("Bank app", a misread) is "their bank". */
const appOf = (h: History): string => (h.doc_type === 'gcash_history' ? 'GCash' : h.doc_type === 'maya_history' ? 'Maya' : (h.institution && appIn(h.institution)) || NO_NAME);
/** Somebody is named on the line (whole, or with letters hidden). */
const namesSomeone = (text: string) =>
   /\p{L}[*•]{2,}|[*•]{2,}\p{L}/u.test(text) || text.split(/[^\p{L}\p{N}]+/u).some((w) => /^\p{L}{3,}$/u.test(w) && !NOT_A_NAME.has(plainName(w)));

/** Where one payment went: "cash", "shown" (a shop, a bill, a person), or on to an account ("?" = the line does not say which). Pure. */
export const wentTo = (t: Row, at: string, ownName: string | null): { kind: 'cash' | 'shown' } | { kind: 'moved'; to: string } => {
   const text = textOf(t);
   if (FEE.test(text)) return { kind: 'shown' };
   if (CASH.test(text)) return { kind: 'cash' };
   // GCash and Maya "Send money" goes to a person, also when the line does not say who.
   if (at !== 'GCash' && at !== 'Maya' && isNoNameTransfer(t)) return { kind: 'moved', to: '?' };
   if (!MOVES.test(text)) return { kind: 'shown' };
   const own = [t.description, t.source_text].some((line) => !!line && onlyTheirName(line, ownName));
   if (!own && namesSomeone(text)) return { kind: 'shown' };
   const to = WALLETS.find(([name, re]) => name !== at && re.test(text))?.[0] ?? (own ? '?' : null);
   return to ? { kind: 'moved', to } : { kind: 'shown' };
};

type Account = { app: string; rows: Row[]; days: Set<string>; holder: string | null };
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/** Every history of one person → have we seen the account they spend from? Pesos only. Pure. */
export const spendingOf = (histories: readonly History[], today: string, ownName: string | null = null): Spending => {
   const from = iso(dayMs(today) - LOOK_BACK_DAYS * DAY);
   const accounts = new Map<string, Account>();
   for (const h of histories) {
      if ((h.currency ?? 'PHP').toUpperCase() !== 'PHP') continue;
      const app = appOf(h);
      const a: Account = accounts.get(app) ?? { app, rows: [], days: new Set(), holder: null };
      a.holder = a.holder ?? h.holder_name ?? null;
      if (isDay(h.period_start) && isDay(h.period_end)) {
         const [start, end] = [h.period_start > from ? h.period_start : from, h.period_end < today ? h.period_end : today];
         for (let at = dayMs(start); at <= dayMs(end); at += DAY) a.days.add(iso(at));
      }
      const rows = (h.transactions ?? []).filter((t) => !!t && String(t.date ?? '').slice(0, 10) >= from);
      a.rows = a.rows.length ? mergeTransactions([{ transactions: a.rows as ExtractedTransaction[] }, { transactions: rows }]) : rows;
      accounts.set(app, a);
   }
   // A page that prints no bank name belongs to the one bank we know of: never a second account.
   const nameless = accounts.get(NO_NAME);
   const banks = [...accounts.values()].filter((a) => a.app !== NO_NAME && !IS_WALLET.has(a.app));
   if (nameless && banks.length === 1) {
      banks[0].rows = mergeTransactions([{ transactions: banks[0].rows as ExtractedTransaction[] }, { transactions: nameless.rows as ExtractedTransaction[] }]);
      for (const d of nameless.days) banks[0].days.add(d);
      accounts.delete(NO_NAME);
   }

   const all = [...accounts.values()].map((a) => {
      const out = a.rows.filter((t) => amountOf(t) < 0);
      const sum = (rows: Row[]) => rows.reduce((s, t) => s + Math.abs(amountOf(t)), 0);
      const went = out.map((t) => ({ php: Math.abs(amountOf(t)), to: wentTo(t, a.app, ownName ?? a.holder) }));
      return {
         app: a.app,
         days: a.days.size,
         n: out.length,
         out: sum(out),
         in: sum(a.rows.filter((t) => amountOf(t) > 0)),
         cash: went.reduce((s, w) => s + (w.to.kind === 'cash' ? w.php : 0), 0),
         moved: went.flatMap((w) => (w.to.kind === 'moved' ? [{ to: w.to.to, php: w.php }] : []))
      };
   });
   const no = (why: SpendingWhy, words: string, of: { app: string; days: number } | null, more: Partial<Spending> = {}): Spending => ({
      seen: false,
      why,
      words,
      app: of?.app ?? null,
      days: of?.days ?? 0,
      out_php: Math.round(all.reduce((s, a) => s + a.out, 0)),
      unseen_php: 0,
      unseen_to: [],
      ...more
   });
   const longest = [...all].sort((a, b) => b.days - a.days || b.out - a.out)[0] ?? null;
   if (!longest || !longest.days) return no('no_history', 'no money history with dates is here yet', null);
   const month = all.filter((a) => a.days >= SEEN_DAYS);
   if (!month.length) return no('short', `only ${longest.days} day${longest.days === 1 ? '' : 's'} of ${longest.app} seen, not a whole month`, longest);
   const real = month.filter((a) => a.n >= REAL_ROWS && a.out >= REAL_PHP).sort((a, b) => b.out - a.out);
   if (!real.length)
      return no('quiet', `${longest.app} shows only ${longest.n} payment${longest.n === 1 ? '' : 's'} in a month, so they spend from another account`, longest);

   // Where the money moved on to. An account we have seen a month of explains what went there, and as much of the transfers
   // that say nothing as came into it.
   const seenApps = new Set(month.map((a) => a.app));
   const unseen = new Map<string, number>();
   let [unnamed, named] = [0, 0];
   for (const a of all)
      for (const m of a.moved) {
         if (m.to === '?') unnamed += m.php;
         else if (seenApps.has(m.to)) named += m.php;
         else unseen.set(m.to, (unseen.get(m.to) ?? 0) + m.php);
      }
   const cameIn = month.filter((a) => IS_WALLET.has(a.app) && !a.moved.some((m) => m.to === '?')).reduce((s, a) => s + a.in, 0);
   const left = Math.max(0, unnamed - Math.max(0, cameIn - named));
   const unseenPhp = [...unseen.values()].reduce((s, n) => s + n, 0) + left;
   const outPhp = all.reduce((s, a) => s + a.out, 0);
   if (unseenPhp >= UNSEEN_PHP && unseenPhp >= outPhp * UNSEEN_SHARE) {
      const to = [...unseen].sort((a, b) => b[1] - a[1]).map(([app]) => app);
      return no('moves_on', `${peso(unseenPhp)} went ${to.length ? `to ${list(to)}${left > 0 ? ' and in transfers that do not say where' : ''}, which we have not seen` : 'out in transfers that do not say where'}`, real[0], {
         unseen_php: Math.round(unseenPhp),
         unseen_to: to
      });
   }
   const [cash, spent] = [real.reduce((s, a) => s + a.cash, 0), real.reduce((s, a) => s + a.out, 0)];
   if (!real.some((a) => IS_WALLET.has(a.app)) && cash >= spent * CASH_SHARE)
      return no('cash', `they take it out of ${real[0].app} as cash, and no GCash or other wallet is here`, real[0]);
   return {
      seen: true,
      why: null,
      words: `a month of ${list(real.slice(0, 2).map((a) => a.app))} seen`,
      app: real[0].app,
      days: real[0].days,
      out_php: Math.round(outPhp),
      unseen_php: Math.round(unseenPhp),
      unseen_to: []
   };
};

type Svc = Pick<SupabaseClient, 'from' | 'rpc'>;
/** Worked out from these histories and saved. A run that started earlier never saves over a later one. Never throws. */
export const saveSpending = async (
   svc: Pick<Svc, 'from'>,
   userId: string,
   histories: readonly History[],
   o: { today: string; checkedAt: string; dry?: boolean }
): Promise<Spending | null> => {
   try {
      const id = await svc.from('kyc_identities').select('full_name').eq('user_id', userId).eq('session_status', 'Approved').not('full_name', 'is', null).order('session_created_at', { ascending: false }).limit(1);
      const name = id.error ? null : ((id.data as Array<{ full_name: string | null }> | null)?.[0]?.full_name ?? null);
      const spending = spendingOf(histories, o.today, name);
      if (!o.dry) {
         const row = { ...spending, checked_at: o.checkedAt };
         const changed = await svc.from('spending_seen').update(row).eq('user_id', userId).lte('checked_at', o.checkedAt).select('user_id');
         const { error } =
            changed.error || changed.data?.length ? changed : await svc.from('spending_seen').upsert({ user_id: userId, ...row }, { onConflict: 'user_id', ignoreDuplicates: true });
         if (error) console.warn('spending account: not saved', error.message);
      }
      return spending;
   } catch (err) {
      console.warn('spending account failed', err instanceof Error ? err.message : String(err));
      return null;
   }
};

export type SpendingState = { state: 'seen' | 'missing' | 'checking'; words: string };
/**
 * What the one rule in the database says (public.spending_states). null = the rule is off, or nothing to say about them.
 * A look that fails is "checking": an automatic yes then waits, a person can still go on.
 */
export const spendingState = async (svc: Pick<Svc, 'rpc'>, userId: string | null): Promise<SpendingState | null> => {
   if (!userId) return null;
   try {
      const { data, error } = await svc.rpc('spending_states', { p_users: [userId] });
      if (error) throw new Error(error.message);
      const row = ((data ?? []) as Array<{ state?: string; words?: string | null }>)[0];
      if (!row) return null;
      return { state: row.state === 'seen' || row.state === 'missing' ? row.state : 'checking', words: row.words ?? '' };
   } catch (err) {
      console.warn('spending account: rule not read', err instanceof Error ? err.message : String(err));
      return { state: 'checking', words: 'we could not check which account they spend from' };
   }
};
/** The line under a Telegram card when an automatic yes waits for this. Pure. */
export const noCallYetLine = (s: SpendingState): string =>
   s.state === 'checking'
      ? '⏸ No call yet: their money history is still being read.'
      : `⏸ No call yet, the answers are good: ${s.words}. Ask for the last 30 days of the account they spend from (like GCash).`;

/** ✅ on a card while this is open: it says what is missing and asks once more. A person may still say yes. Pure. */
export const callAnywayRows = (id: string): Array<Array<{ text: string; callback_data: string }>> => [
   [
      { text: '📞 Approve for call anyway', callback_data: `ps:call:${id}` },
      { text: '↩️ Back', callback_data: `ps:back:${id}` }
   ]
];
/** Telegram cuts a button's answer at 200 characters. Pure. */
export const callAnywayAsk = (s: SpendingState): string =>
   (s.state === 'checking' ? 'Their money history is still being read. Approve for a call anyway?' : `Not seen yet: ${s.words}. Approve for a call anyway?`).slice(0, 200);
