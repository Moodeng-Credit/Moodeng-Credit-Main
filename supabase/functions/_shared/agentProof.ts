// "I'm only an agent, that is my players' money": then they show it (George 2026-12-26: "explain themselves but add
// evidence"). We pick a few casino payments from THEIR OWN history, and they send the receipt of the player behind each one.
// They can't choose the easy ones, and the amounts and times can be checked against their history (agentProofCheck.ts).
//
// Asked by itself when an agent has answered every betting question (bettingGoalRun.ts), or by hand: "Ask for proof" →
// "Proof they are an agent". A person always decides: nothing here says yes or no to anybody.
//
// The admin page uses this file too: pure, and no imports from the web.
import { dayIn } from './betSize.ts';
import { GAMBLING_GENERIC, matchGambling } from './intakeInterviewSignals.ts';

/** The old "proof that people sent you the money" (betting rule): a person's yes on it already counts everywhere. */
export const PLAYERS_ITEM = 'bet_business';
export const PAYOUTS_ITEM = 'agent_payouts';
export const PAGE_ITEM = 'agent_page';
export const ACCOUNT_ITEM = 'agent_account';
export const AGENT_ITEMS: readonly string[] = [PLAYERS_ITEM, PAYOUTS_ITEM, PAGE_ITEM, ACCOUNT_ITEM];

/** One payment we picked. day = 2026-11-22, at = 14:14 (24 hours) or null when the paper prints no time. */
export type PickedPayment = { php: number; who: string; day: string; at: string | null };
export type AgentItem = { id: string; kind: 'proof'; label: string; hint: string; list?: PickedPayment[] };
export type Picked = { paid: PickedPayment[]; back: PickedPayment[] };

type LinkItem = { id?: unknown; list?: unknown };
const itemsOf = (items: unknown): LinkItem[] =>
   Array.isArray(items) ? (items as LinkItem[]).filter((i) => !!i && typeof i === 'object') : [];
/** Is this the link that asks an agent for proof? The old betting link has only PLAYERS_ITEM, without a list. Pure. */
export const isAgentLink = (items: unknown): boolean => itemsOf(items).some((i) => i.id === PAGE_ITEM || i.id === ACCOUNT_ITEM);

/**
 * What the automatic betting check may look at (proofBets.ts turns people down over an amount). Proof that the money is the
 * players' shows betting by nature: a person looks at that. On an agent's link also what they send with an answer. Pure.
 */
export const notAgentFiles = <F extends { item: string }>(items: unknown, files: readonly F[]): F[] => {
   const papers = itemsOf(items)
      .filter((i) => (i as { kind?: unknown }).kind === 'proof' && !AGENT_ITEMS.includes(String(i.id)))
      .map((i) => i.id);
   return files.filter((f) => !AGENT_ITEMS.includes(f.item) && (!isAgentLink(items) || papers.includes(f.item)));
};

export type HistoryRow = {
   date?: string | null;
   amount?: number | null;
   balance?: number | null;
   description?: string | null;
   source_text?: string | null;
};
/** One history of theirs, as public.agent_proof_rows gives it. */
export type HistoryDoc = { id: string; rows: HistoryRow[] | null };

const CLOCK = /\b(\d{1,2}):(\d\d)(?::\d\d)?\s*([ap])?\.?(?:m\b)?/i;
/** "02:14 PM" → "14:14", "14:14" → "14:14". Pure. */
export const clockOf = (text: string | null | undefined): string | null => {
   const m = CLOCK.exec(text ?? '');
   if (!m || +m[2] > 59) return null;
   const half = m[3]?.toLowerCase();
   const h = half ? (+m[1] % 12) + (half === 'p' ? 12 : 0) : +m[1];
   return h > 23 || (half && +m[1] > 12) ? null : `${String(h).padStart(2, '0')}:${m[2]}`;
};
/** The printed amount: the reader can misread tiny print, so it must be there as a number of its own. Pure. */
const printed = (text: string, php: number): boolean =>
   [...text.matchAll(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?(?![\d,]|\.\d)|(?<![\d.,])\d+(?:\.\d{1,2})?(?![\d,]|\.\d)/g)].some(
      (m) => Math.abs(Number(m[0].replace(/,/g, '')) - php) < 0.005
   );
const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One row of a history we can be sure about. `ok` = the running balance next to it agrees with the amount. */
export type SureRow = { php: number; way: 'in' | 'out'; day: string; at: string | null; text: string; ok: boolean; doc: string };
/** The rows of one history: the day and the amount are both printed on it. Pure. */
export const sureRows = (doc: HistoryDoc): SureRow[] => {
   const rows = Array.isArray(doc.rows) ? doc.rows : [];
   const left = rows.map((r) => num(r?.balance));
   return rows.flatMap((r, i): SureRow[] => {
      const amount = num(r?.amount);
      const text = `${r?.description ?? ''} ${r?.source_text ?? ''}`.trim();
      const day = dayIn(r?.date);
      const said = dayIn(r?.source_text);
      if (!amount || !day || (said && said !== day) || !printed(r?.source_text ?? '', Math.abs(amount))) return [];
      const before = left[i] == null ? null : left[i]! - amount;
      const ok = before != null && [left[i - 1], left[i + 1]].some((b) => b != null && near(b, before));
      return [{ php: Math.abs(amount), way: amount > 0 ? 'in' : 'out', day, at: clockOf(r?.source_text), text, ok, doc: doc.id }];
   });
};

/** The betting name of a row. "casino" or "slot" alone can be a surname or a shop: not enough to ask about. Pure. */
export const siteOf = (text: string, merchants: readonly string[]): string | null => {
   const name = matchGambling(text, merchants);
   return name && !GAMBLING_GENERIC.includes(name.trim().toLowerCase()) ? name : null;
};

/** One payment to or from a betting site, as one reader read it. */
export type SiteRow = PickedPayment & { way: 'in' | 'out' };
/**
 * The casino payments of a saved history. NOT enough to ask about: on tiny print the reader makes rows up, with balances
 * that add up (2026-12-26: two of three picks were not there). agentSecondLook.ts reads the pictures again. Pure.
 */
export const siteRows = (doc: HistoryDoc, merchants: readonly string[]): SiteRow[] =>
   sureRows(doc).flatMap((r) => {
      const who = siteOf(r.text, merchants);
      return who ? [{ php: r.php, who, day: r.day, at: r.at, way: r.way }] : [];
   });

const bare = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
/** One look at their history. by = which kind: two looks of the same kind can make the same mistake. */
export type OneRead = { by: string; rows: readonly SiteRow[] };
/**
 * The payments that two different looks agree on: money in or out, amount, site, day and minute. Where one of the two
 * saw no time, the payment is there but its time is not sure, so it is left off. Pure.
 */
export const agreed = (reads: readonly OneRead[]): SiteRow[] => {
   const out: SiteRow[] = [];
   for (const a of reads)
      for (const r of a.rows) {
         const same = reads
            .filter((b) => b.by !== a.by)
            .flatMap((b) => b.rows)
            .filter(
               (x) =>
                  x.way === r.way &&
                  x.day === r.day &&
                  Math.abs(x.php - r.php) < 0.005 &&
                  bare(x.who) === bare(r.who) &&
                  (x.at === r.at || !x.at || !r.at)
            );
         if (same.length) out.push({ ...r, at: same.some((x) => x.at === r.at) ? r.at : null });
      }
   return out;
};

export const MOST_PAID = 3;
export const MOST_BACK = 2;
/** Of the payments we are sure about (`agreed`): the biggest one of a day, days apart first, so one receipt never explains them all. Pure. */
export const pickPayments = (rows: readonly SiteRow[]): Picked => {
   const choose = (way: 'in' | 'out', most: number): PickedPayment[] => {
      // The same history is often sent twice, and a screenshot of it may show no time.
      const once: SiteRow[] = [];
      for (const r of rows.filter((x) => x.way === way).sort((a, b) => Number(!a.at) - Number(!b.at)))
         if (!once.some((o) => o.day === r.day && o.php === r.php && (o.at === r.at || !r.at))) once.push(r);
      const big = once.sort((a, b) => b.php - a.php || (a.day < b.day ? 1 : -1));
      const days = new Set<string>();
      const first = big.filter((r) => !days.has(r.day) && !!days.add(r.day));
      return [...first, ...big.filter((r) => !first.includes(r))]
         .slice(0, most)
         .sort((a, b) => (`${a.day} ${a.at ?? ''}` < `${b.day} ${b.at ?? ''}` ? -1 : 1))
         .map(({ php, who, day, at }) => ({ php, who, day, at }));
   };
   return { paid: choose('out', MOST_PAID), back: choose('in', MOST_BACK) };
};

/** The asks of the link. No casino money in their history = nothing to prove, so null. Pure. */
export const agentItems = (picked: Picked): AgentItem[] | null => {
   if (!picked.paid.length && !picked.back.length) return null;
   return [
      ...(picked.paid.length
         ? [
              {
                 id: PLAYERS_ITEM,
                 kind: 'proof' as const,
                 label: 'Receipts from the people you paid for',
                 hint: 'We picked these payments from your history. For each one, send the GCash receipt of the person who sent you that money.',
                 list: picked.paid
              }
           ]
         : []),
      ...(picked.back.length
         ? [
              {
                 id: PAYOUTS_ITEM,
                 kind: 'proof' as const,
                 label: 'Receipts for paying them out',
                 hint: 'This money came to you from the app or site. Send the receipt that shows you gave it to the person it was for.',
                 list: picked.back
              }
           ]
         : []),
      { id: PAGE_ITEM, kind: 'proof', label: 'Your agent page', hint: 'A screenshot that shows your name or number, and what you earned.' },
      {
         id: ACCOUNT_ITEM,
         kind: 'proof',
         label: 'Your account on the site',
         hint: 'A screenshot of the profile page, with the name or number on it.'
      }
   ];
};

/** The payments saved on an item, cleaned. Pure. */
export const listOf = (item: LinkItem | null | undefined): PickedPayment[] =>
   (Array.isArray(item?.list) ? (item!.list as Array<Partial<PickedPayment>>) : []).flatMap((p) => {
      const php = Number(p?.php);
      const day = dayIn(p?.day);
      return php > 0 && day && typeof p?.who === 'string' ? [{ php, who: p.who, day, at: clockOf(p.at) }] : [];
   });
export const picksIn = (items: unknown): Picked => {
   const list = (id: string) => listOf(itemsOf(items).find((i) => i.id === id));
   return { paid: list(PLAYERS_ITEM), back: list(PAYOUTS_ITEM) };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const pesos = (n: number): string => `₱${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export const clock12 = (at: string): string => `${+at.slice(0, 2) % 12 || 12}:${at.slice(3)} ${+at.slice(0, 2) < 12 ? 'AM' : 'PM'}`;
export const whenWords = (p: Pick<PickedPayment, 'day' | 'at'>): string =>
   `${MONTHS[+p.day.slice(5, 7) - 1]} ${+p.day.slice(8)}${p.at ? `, ${clock12(p.at)}` : ''}`;
/** "₱500 to Play Zone, Nov 22, 2:14 PM". Pure. */
export const paymentWords = (p: PickedPayment, way: 'paid' | 'back'): string =>
   `${pesos(p.php)} ${way === 'paid' ? 'to' : 'from'} ${p.who}, ${whenWords(p)}`;

/** The team's line when the link goes out. Pure. */
export const askedWords = (picked: Picked): string =>
   `📎 We asked for proof that it is players' money: receipts for ${[
      picked.paid.length ? `${picked.paid.length} casino payment${picked.paid.length === 1 ? '' : 's'}` : '',
      picked.back.length ? `${picked.back.length} payout${picked.back.length === 1 ? '' : 's'}` : ''
   ]
      .filter(Boolean)
      .join(' and ')} we picked, their agent page and their account there. You get a post when they send it.`;

/** The team's line when they have casino money, but no payment was read the same way twice: nobody is asked about a guess. */
export const UNSURE_WORDS =
   '📎 There are casino payments in their history, but we could not read one for sure, so we did not ask for receipts. To ask: open the history, then “Ask for proof” → “Proof they are an agent”, and add the payments you can see.';
