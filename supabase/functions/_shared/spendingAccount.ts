// Have we seen a month of the account they SPEND from? (George, 2026-12-28: two calls in one morning were with people whose
// bank list was clean and whose wallet was not: "at some point it's kind of pointless". "Build it": no call before that.)
//
// A payroll account shows the pay coming in and the money leaving again. What they do with it is on the account it goes to.
// So this follows the money, over every history we hold for one person (payLanding.historiesOf):
//   1. a month (SEEN_DAYS) of at least one account they really pay from, and
//   2. no ₱1,000 or more going to a wallet or another account of theirs we have not seen a month of (George, 2026-12-29:
//      people held the GCash back until the call, "because of how bad it looks"), and
//   3. not a big part of the money leaving in transfers that do not say where.
// It is a fact about our papers, never about the person: no points, no betting word, and nobody is turned down for it.
//
// Saved in public.spending_seen, one row a person, after every read. What it MEANS (is a call allowed) is one rule in the
// database, app_private.spending_state: every place that says yes to a call reads that one (spendingRule.ts). spendingOf is pure.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { bankOf, plainName } from './bankNames.ts';
import type { ExtractedTransaction } from './incomeDocs.ts';
import { mergeTransactions } from './intakeHistory.ts';
import { isNoNameTransfer } from './noNameTransfers.ts';
import { onlyTheirName } from './ownName.ts';
import type { HistoryDoc } from './payLanding.ts';
import { QUIET_GAP_DAYS } from './statementCoverage.ts';

const DAY = 86_400_000;
/** "A month": the days we need of one account. A few quiet days at either end are normal. */
export const SEEN_DAYS = 25;
/** Older than this says nothing about how they live now. Last month's full statement still counts. */
export const LOOK_BACK_DAYS = 60;
/** Fewer payments or less money out than this = not the account they spend from. */
export const REAL_ROWS = 5;
export const REAL_PHP = 2_000;
/** Money to a wallet (GCash, Maya) or another account of theirs, all of it together: from this much we need that account too. */
export const OWN_PHP = 1_000;
/** Transfers that do not say where are often to a shop or a person: they count from this much AND this share of all the money out. */
export const UNSEEN_PHP = 5_000;
export const UNSEEN_SHARE = 0.25;
/** A transfer fee that can be inside the amount that left. */
const FEE_PHP = 25;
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
/** Another account in their own name, when the line does not say at which app or bank. */
const OWN = 'another account of theirs';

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

/** "InstaPay SEA ****1234", "InstaPay GXI ****1234": the letters are the code of an app or a bank, not a person. */
const CODE = /\b(?:insta ?pay|peso ?net)\s+([A-Z]{2,5})\s*[*•xX]{2,}\s*\d{2,}/i;
const CODES: Record<string, string> = { GXI: 'GCash', SEA: 'MariBank', PYMY: 'Maya', MAYA: 'Maya', GOT: 'GoTyme', GOTY: 'GoTyme' };
/** The last digits of the account it went to, when the line prints them. */
const DIGITS = /[*•xX]{2,}\s*(\d{3,4})\b/;
/** "Transfer to R.T G-Xchange", "to J G-Xchange": initials are a person too. */
const INITIALS = /(?:\bto\s+|^)\p{L}\.\p{L}?\.?\s|\bto\s+\p{L}\s/iu;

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
   INITIALS.test(text) ||
   /\p{L}[*•]{2,}|[*•]{2,}\p{L}/u.test(text) || text.split(/[^\p{L}\p{N}]+/u).some((w) => /^\p{L}{3,}$/u.test(w) && !NOT_A_NAME.has(plainName(w)));

/** The line without the name of the app it went to ("… MariBank Philippines (SeaBank), Account No. …"): that is nobody's name. */
const withoutApps = (line: string) => WALLETS.reduce((l, [, re]) => l.replace(new RegExp(re.source, 'gi'), ' '), line).replace(/\bphilippines\b|\binc\b|\bwallet\b|\baccount no\b/gi, ' ');

type Went = { kind: 'cash' | 'shown' } | { kind: 'moved'; to: string; /** May be somebody else's. */ unsure?: true; digits?: string };
/**
 * Where one payment went: "cash", "shown" (a shop, a bill, a person), or on to an account ("?" = the line does not say which;
 * OWN = theirs, by the name on the line). GCash and Maya send to anybody's bank without saying whose: "unsure". With the last
 * digits printed and no name, spendingOf looks how often that one account was paid. Pure.
 */
export const wentTo = (t: Row, at: string, ownName: string | null): Went => {
   const text = textOf(t);
   if (FEE.test(text)) return { kind: 'shown' };
   if (CASH.test(text)) return { kind: 'cash' };
   const sendsToAll = at === 'GCash' || at === 'Maya';
   // GCash and Maya "Send money" goes to a person, also when the line does not say who.
   if (!sendsToAll && isNoNameTransfer(t)) return { kind: 'moved', to: '?' };
   if (!MOVES.test(text)) return { kind: 'shown' };
   const own = [t.description, t.source_text].some((line) => !!line && (onlyTheirName(line, ownName) || onlyTheirName(withoutApps(line), ownName)));
   const code = CODE.exec(text)?.[1]?.toUpperCase();
   if (!own && !code && namesSomeone(text)) return { kind: 'shown' };
   const to = WALLETS.find(([name, re]) => name !== at && re.test(text))?.[0] ?? (code ? CODES[code] : undefined) ?? (own ? OWN : code ? '?' : null);
   if (!to || to === at) return { kind: 'shown' };
   if (own) return { kind: 'moved', to };
   const digits = DIGITS.exec(text)?.[1];
   return { kind: 'moved', to, ...(sendsToAll ? { unsure: true as const } : {}), ...(digits ? { digits } : {}) };
};

/** `label` = what the team reads: the app, or "their bank" when most of its rows came from pages that print no name. */
type Account = { app: string; label: string; rows: Row[]; days: Set<string>; holder: string | null };
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/** Every history of one person → have we seen the account they spend from? Pesos only. Pure. */
export const spendingOf = (histories: readonly History[], today: string, ownName: string | null = null): Spending => {
   const from = iso(dayMs(today) - LOOK_BACK_DAYS * DAY);
   const accounts = new Map<string, Account>();
   for (const h of histories) {
      if ((h.currency ?? 'PHP').toUpperCase() !== 'PHP') continue;
      const app = appOf(h);
      const a: Account = accounts.get(app) ?? { app, label: app, rows: [], days: new Set(), holder: null };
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
      if (nameless.rows.length > banks[0].rows.length) banks[0].label = NO_NAME;
      banks[0].rows = mergeTransactions([{ transactions: banks[0].rows as ExtractedTransaction[] }, { transactions: nameless.rows as ExtractedTransaction[] }]);
      for (const d of nameless.days) banks[0].days.add(d);
      accounts.delete(NO_NAME);
   }

   // One screenshot ends on the 23rd and the next starts on the 25th: nothing happened on the 24th, so no picture can show it. Days like
   // that between two pictures count as seen, as everywhere else (statementCoverage.ts). A longer hole does not.
   for (const a of accounts.values()) {
      const at = [...a.days].map(dayMs).sort((x, y) => x - y);
      for (let i = 1; i < at.length; i++) {
         if (at[i] - at[i - 1] > (QUIET_GAP_DAYS + 1) * DAY) continue;
         for (let d = at[i - 1] + DAY; d < at[i]; d += DAY) a.days.add(iso(d));
      }
   }

   const all = [...accounts.values()].map((a) => {
      const out = a.rows.filter((t) => amountOf(t) < 0);
      const sum = (rows: Row[]) => rows.reduce((s, t) => s + Math.abs(amountOf(t)), 0);
      const went = out.map((t) => ({ php: Math.abs(amountOf(t)), day: isDay(t.date) ? dayMs(t.date) : null, to: wentTo(t, a.app, ownName ?? a.holder) }));
      return {
         app: a.app,
         label: a.label,
         days: a.days.size,
         n: out.length,
         out: sum(out),
         in: sum(a.rows.filter((t) => amountOf(t) > 0)),
         cash: went.reduce((s, w) => s + (w.to.kind === 'cash' ? w.php : 0), 0),
         moved: went.flatMap((w) => {
            const to = w.to;
            if (to.kind !== 'moved') return [];
            // Paid once, no name: that is as often another person. Twice or more: an account they use.
            const once = !!to.digits && went.filter((x) => x.to.kind === 'moved' && x.to.to === to.to && x.to.digits === to.digits).length < 2;
            // In their own name, on a day another account of theirs is not here for: it may be that one, so nothing new.
            const known = to.to === OWN && w.day !== null && [...accounts.values()].some((o) => o.app !== a.app && o.days.size > 0 && !o.days.has(iso(w.day as number)));
            return [{ to: to.to, unsure: to.unsure === true || once || known, php: w.php, day: w.day, digits: to.digits }];
         }),
         came: a.rows.flatMap((t) => (amountOf(t) > 0 && isDay(t.date) ? [{ php: amountOf(t), day: dayMs(t.date), used: false }] : []))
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
   const real = (of: typeof all) => of.filter((a) => a.n >= REAL_ROWS && a.out >= REAL_PHP).sort((a, b) => b.out - a.out);
   const dated = all.filter((a) => a.days > 0).sort((a, b) => b.n - a.n || b.days - a.days);
   if (!dated.length) return no('no_history', 'no money history with dates is here yet', null);
   const month = all.filter((a) => a.days >= SEEN_DAYS);
   const used = real(month);
   if (!used.length) {
      // The one they pay from most is the one to ask more of, not a quiet account we have longer.
      const part = real(dated).sort((a, b) => b.n - a.n)[0] ?? (month.length ? null : dated[0]);
      if (part) return no('short', `only ${part.days} day${part.days === 1 ? '' : 's'} of ${part.label} seen, not a whole month`, part);
      const quiet = month.sort((a, b) => b.n - a.n)[0];
      return no('quiet', `${quiet.label} shows only ${quiet.n} payment${quiet.n === 1 ? '' : 's'} in a month, so they spend from another account`, quiet);
   }

   // Where the money moved on to. First, payment by payment: the same amount coming into another account we have a month of,
   // that day or the next, is that payment (a fee can be on top). Then an account we have seen a month of explains what
   // went there, and as much of the transfers that say nothing as came into it.
   const seenApps = new Set(month.map((a) => a.app));
   // One payment read twice, under two bank names (a screenshot with the wrong name on it), counts once.
   const twice = new Map<string, string>();
   const open = all.flatMap((a) =>
      a.moved.filter((m) => {
         const key = m.digits && m.day !== null ? `${m.day}|${m.php}|${m.digits}` : null;
         if (key && (twice.get(key) ?? a.app) !== a.app) return false;
         if (key) twice.set(key, a.app);
         const hit =
            m.day === null
               ? undefined
               : month.filter((o) => o.app !== a.app).flatMap((o) => o.came).find((c) => !c.used && m.php >= c.php && m.php - c.php <= FEE_PHP && Math.abs(c.day - (m.day as number)) <= DAY);
         if (hit) hit.used = true;
         return !hit;
      })
   );
   const sent = (to: string, unsure: boolean) => open.reduce((n, m) => n + (m.to === to && m.unsure === unsure ? m.php : 0), 0);
   const unseen = new Map<string, number>();
   let [named, maybe] = [0, 0];
   for (const to of new Set(open.map((m) => m.to))) {
      if (to === '?') continue;
      if (to === OWN) {
         maybe += sent(OWN, true);
         continue;
      }
      if (seenApps.has(to)) named += sent(to, false) + sent(to, true);
      else {
         if (sent(to, false) > 0) unseen.set(to, sent(to, false));
         maybe += sent(to, true);
      }
   }
   // What came into the wallets we saw explains the lines in their own name first, then the ones that say nothing.
   const cameIn = month
      .filter((a) => IS_WALLET.has(a.app) && !a.moved.some((m) => m.to === '?' || m.to === OWN))
      .reduce((n, a) => n + a.in - a.came.reduce((c, x) => c + (x.used ? x.php : 0), 0), 0);
   const [room, inOwnName] = [Math.max(0, cameIn - named), sent(OWN, false)];
   const own = Math.max(0, inOwnName - room);
   if (own > 0) unseen.set(OWN, own);
   const left = maybe + Math.max(0, sent('?', false) + sent('?', true) - Math.max(0, room - inOwnName));
   const ownPhp = [...unseen.values()].reduce((n, php) => n + php, 0);
   const unseenPhp = ownPhp + left;
   const outPhp = all.reduce((n, a) => n + a.out, 0);
   const [toOwn, toNowhere] = [ownPhp >= OWN_PHP, unseenPhp >= UNSEEN_PHP && unseenPhp >= outPhp * UNSEEN_SHARE];
   if (toOwn || toNowhere) {
      const to = [...unseen].sort((a, b) => b[1] - a[1]).map(([app]) => app);
      // Some days of it are here: say how many, so nobody looks for a file that is there.
      const part = to.length === 1 ? all.find((a) => a.app === to[0] && a.days > 0) : undefined;
      const seenOfIt = part ? `, and only ${part.days} day${part.days === 1 ? '' : 's'} of it ${part.days === 1 ? 'is' : 'are'} here` : ', which we have not seen';
      const words = !to.length
         ? `${peso(unseenPhp)} went out in transfers that do not say where`
         : `${peso(ownPhp)} went to ${list(to)}${seenOfIt}${toNowhere && left > 0 ? `; ${peso(left)} more went out in transfers that do not say where` : ''}`;
      return no('moves_on', words, used[0], { unseen_php: Math.round(unseenPhp), unseen_to: to });
   }
   const [cash, spent] = [used.reduce((s, a) => s + a.cash, 0), used.reduce((s, a) => s + a.out, 0)];
   if (!used.some((a) => IS_WALLET.has(a.app)) && cash >= spent * CASH_SHARE)
      return no('cash', `they take it out of ${used[0].label} as cash, and no GCash or other wallet is here`, used[0]);
   return {
      seen: true,
      why: null,
      words: `a month of ${list(used.slice(0, 2).map((a) => a.label))} seen`,
      app: used[0].app,
      days: used[0].days,
      out_php: Math.round(outPhp),
      unseen_php: Math.round(unseenPhp),
      unseen_to: []
   };
};

/** Worked out from these histories and saved. A run that started earlier never saves over a later one. Never throws. */
export const saveSpending = async (
   svc: Pick<SupabaseClient, 'from'>,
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
