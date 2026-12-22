// Money that does not look like pay: what is the most likely thing going on? (George 2026-12-22, after ₱490k a month of
// other people's transfers: "can't the AI sense that this is someone who is collecting payments, build rules based on
// research".) Worked out from the rows of the history by code, no AI: a best guess, the lines behind it, and the ONE
// question that settles it. It never says yes or no, never scores, and never counts as proof of income.
// What the research gave (found 2026-12-22):
//   IFC 2019, personal wallets used for business (one African operator): many different payers and many active days are
//     what gives a business away; a load seller buys load on most days; half of all wallets send out what comes in, so
//     "in = out" alone says nothing.
//   FATF 2013: many small payments in, then a few big ones to the same place = collecting for somebody.
//   Paluwagan (ROSCA): the same amount from each member within days, then one pot out.
//   No source can tell a collector from a money mule from one month of rows, so that is never claimed: it is asked.
// The numbers below are our own starting points, tried on the 28 people whose rows we have. Pure: no I/O, no clock.
import { walletNotable, type WalletRead, walletParty, walletRead } from './businessWallet.ts';
import { senderOf } from './scanFacts.ts';

type Row = { date?: unknown; amount: number; description?: unknown; source_text?: unknown };
export type MoneyKind = 'pay' | 'own_accounts' | 'load' | 'crypto' | 'paluwagan' | 'collecting' | 'business' | 'back_and_forth' | 'few_payers' | 'family' | 'borrowing' | 'passing_on';
export type MoneyReason = { kind: MoneyKind; why: string[]; ask: string | null; or: MoneyKind | null };

export const MONEY_WORDS: Record<MoneyKind, string> = {
   pay: 'their own pay',
   own_accounts: 'moving money between their own accounts',
   load: 'selling load',
   crypto: 'buying and selling crypto',
   paluwagan: 'running a paluwagan',
   collecting: 'collecting payments for somebody else',
   business: 'a small business or online selling',
   back_and_forth: 'cash-in and cash-out for other people, or lending to them',
   few_payers: 'one or two payers sending nearly all of it (an employer, a client or family)',
   family: 'money sent by family',
   borrowing: 'living on loans',
   passing_on: 'money that comes in and goes straight out, maybe not theirs'
};
const ASK: Record<MoneyKind, string | null> = {
   pay: null,
   own_accounts: 'Are these transfers between your own accounts?',
   load: 'Do you sell load, and how much do you keep from it each month?',
   crypto: 'Do you buy and sell crypto, for yourself or for others?',
   paluwagan: 'Do you run a paluwagan? How many members, and how much does each one pay?',
   collecting: 'Do you collect payments for somebody? For who, and how much of it is yours?',
   business: 'Do you sell something? How much do you keep each month after costs?',
   back_and_forth: 'Do you do cash-in and cash-out or lend money to people? How much do you earn from it each month?',
   few_payers: 'Who sends you this money, and is it for your work?',
   family: 'Who sends you this money, and how often?',
   borrowing: 'Which loans are you paying now, and how much is left?',
   passing_on: 'Whose money is this, and how much of it is yours?'
};

const PAY = /\b(payroll|salary|sahod|sweldo)\b/i;
const LOAD = /\b(?:buy|e)?-?\s?load\b.*?(?:for|to)\s+(\+?\d[\d\s*-]{8,14}\d)/i;
const CRYPTO = /\b(pdax|coins[\s.]?ph|binance|bybit|okx|usdt|crypto|bitcoin)\b/i;
const LOAN = /\b(gloan|ggives|gcredit|bload|loan|lending|lender|cash advance|salary advance|billease|juanhand|cashalo|tala|atome|home credit)\b/i;
const SELLING = /\b(shopee|lazada|tiktok shop|j\s?&\s?t|lalamove|flash express|ninja\s?van|foodpanda|grab\s?food|grab\s?merchant)\b/i;
const REMITTANCE = /\b(wise|western union|remitly|remittance|worldremit|moneygram|palawan|cebuana|lhuillier)\b/i;
const NOBODY = /bancnet|scanned qr|qrph|merchant|other bank|fund transfer$|instapay|^send money|cash[\s-]?in|deposit|^received|credit memo|particulars/i;

const text = (t: Row) => [t.description, t.source_text].filter((x) => typeof x === 'string').join(' ');
const day = (t: Row) => (typeof t.date === 'string' ? Date.parse(`${t.date.slice(0, 10)}T00:00:00Z`) / 86_400_000 : NaN);
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const sum = (rows: Row[]) => rows.reduce((s, t) => s + Math.abs(t.amount), 0);
const payer = (t: Row) => walletParty(t) ?? senderOf(t)?.toLowerCase() ?? null;
/** Letters only, in one order: "Cruz, Ana - Transfer" and "Ana Cruz Transfer" are the same payer. */
const plain = (s: string) => s.toLowerCase().replace(/\d+/g, ' ').split(/[^a-zñ]+/).filter((x) => x.length > 1 && !/^(transfer|from|received|gcash|with|account|ending|in|and|invno|to)$/.test(x)).sort();
/** Who a payment went to, when the row says it (a QR code or "other bank" says nobody). */
const paidTo = (t: Row): string | null => {
   const number = walletParty(t);
   if (number) return number;
   const d = String(t.description ?? '');
   const m = /\b(?:sent(?: gcash)? to|payment to|transfer to|paid to)\s+(.{3,60})/i.exec(d);
   return !m || NOBODY.test(d) ? null : m[1].toLowerCase().replace(/\b(with account|and invno).*?(\d{3,}).*$/, '$2').replace(/\s+/g, ' ').trim();
};

/** The same amount from five or more people within two days, and exactly that pot (give or take one member) out within four more. */
const pot = (tx: Row[]): { amount: number; people: number; out: number } | null => {
   const by = new Map<number, Row[]>();
   for (const t of tx) if (t.amount >= 200 && payer(t) && Number.isFinite(day(t))) by.set(t.amount, [...(by.get(t.amount) ?? []), t]);
   for (const [amount, rows] of by)
      for (const first of rows) {
         const round = rows.filter((t) => day(t) >= day(first) && day(t) <= day(first) + 2);
         const people = new Set(round.map(payer)).size;
         if (people < 5) continue;
         const last = Math.max(...round.map(day));
         const out = tx.find((t) => [people - 1, people, people + 1].some((n) => Math.abs(-t.amount - amount * n) <= 20) && day(t) >= day(first) && day(t) <= last + 4);
         if (out) return { amount, people, out: -out.amount };
      }
   return null;
};

/** This much a month through one account is not the pay for the work people here tell us about. */
export const BIG_MONEY_IN = 100_000;
/** This much of the month has to be there before the shape of the money means anything. */
const MIN_DAYS = 14;
const MIN_ROWS = 10;

/**
 * The most likely reason for the money on one history, best first. `own` = what the caller knows is theirs: money
 * matched to their own accounts, and the name on the history. Null when there is too little to go on. Pesos only (the caller checks). Pure.
 */
export const moneyReason = (tx: readonly Row[], own: { php?: number; holder?: string | null } = {}): MoneyReason | null => {
   const rows = tx.filter((t) => Number.isFinite(t.amount) && t.amount !== 0);
   const w: WalletRead | null = walletRead(rows);
   if (!w || rows.length < MIN_ROWS || w.days < MIN_DAYS || !(w.in_php > 0)) return null;
   const [ins, outs] = [rows.filter((t) => t.amount > 0), rows.filter((t) => t.amount < 0)];
   const perMonth = (n: number) => (n * 30) / Math.max(30, w.days);
   const share = (n: number, of = w.in_php) => Math.round((n / of) * 100);
   const found: Array<{ kind: MoneyKind; sure: number; why: string[] }> = [];
   const say = (kind: MoneyKind, sure: number, ...why: string[]) => found.push({ kind, sure, why });

   // Everything one payer sent, whatever order their name is written in.
   const from = new Map<string, number>();
   for (const t of ins) {
      const name = senderOf(t) ?? String(t.description ?? '');
      const who = walletParty(t) ?? (NOBODY.test(name) ? '' : plain(name).join(' '));
      if (who) from.set(who, (from.get(who) ?? 0) + t.amount);
   }
   const me = plain(own.holder ?? '');
   const mine = me.length < 2 ? 0 : [...from].reduce((s, [who, php]) => s + (me.every((x) => who.split(' ').includes(x)) ? php : 0), 0);
   const ownPhp = Math.max(mine, own.php ?? 0);

   const pay = sum(ins.filter((t) => PAY.test(text(t))));
   if (share(pay) >= 50) say('pay', 4, `${share(pay)}% of the money in is marked as pay`);
   if (share(ownPhp) >= 50) say('own_accounts', 4, `${peso(ownPhp)} came from their own name or an account they also send to`);

   const load = outs.filter((t) => LOAD.test(text(t)));
   const loadFor = new Set(load.map((t) => LOAD.exec(text(t))![1].replace(/\D/g, '').slice(-10))).size;
   if (perMonth(load.length) >= 15 && loadFor >= 5) say('load', 3, `bought load ${load.length} times for ${loadFor} different numbers`);

   const coins = rows.filter((t) => CRYPTO.test(text(t)));
   if (coins.length >= 2 && sum(coins) >= 0.2 * (w.in_php + w.out_php)) say('crypto', coins.length >= 5 ? 3 : 2, `${coins.length} payments with a crypto exchange, ${peso(sum(coins))}`);

   const round = pot(rows);
   if (round) say('paluwagan', 3, `${peso(round.amount)} each from ${round.people} people within days, then ${peso(round.out)} out`);

   if (w.passing) say('back_and_forth', 3, `${peso(w.back_forth_php)} went back and forth with ${w.two_way} of the same people`);

   // A place that also pays in is their own account or a friend, not who they collect for.
   const paysIn = [...new Set(ins.map((t) => walletParty(t) ?? plain(String(t.description ?? '')).join(' ')))].map((p) => p.split(' '));
   const to = new Map<string, number>();
   for (const t of outs) {
      const who = paidTo(t);
      const back = (walletParty(t) ?? plain(who ?? '').join(' ')).split(' ');
      if (who && !SELLING.test(who) && !paysIn.some((p) => back.every((x) => p.includes(x)))) to.set(who, (to.get(who) ?? 0) - t.amount);
   }
   const top = Math.max(0, ...to.values());
   if (w.senders >= 10 && share(w.out_php) >= 50 && share(top, w.out_php || 1) >= 50) say('collecting', 3, `${w.senders} people paid in`, `${share(top, w.out_php)}% of what went out went to one place`);

   const selling = rows.filter((t) => SELLING.test(text(t))).length;
   const manyPayers = w.senders >= 20 && perMonth(w.payments_in) >= 30;
   if (manyPayers || (selling >= 3 && w.senders >= 5))
      say('business', manyPayers && selling >= 3 ? 3 : 2, `${w.payments_in} payments in from ${w.senders} people`, ...(selling ? [`${selling} payments with shops or couriers`] : []));

   const few = [...from.values()].sort((a, b) => b - a).slice(0, 2).reduce((s, n) => s + n, 0);
   if (share(few) >= 80 && ins.length >= 2) say('few_payers', 2, `${share(few)}% of the money in is from ${from.size > 1 ? 'two payers' : 'one payer'}`);

   const sent = ins.filter((t) => REMITTANCE.test(text(t)));
   if (sent.length >= 2 && share(sum(sent)) >= 40) say('family', 2, `${share(sum(sent))}% of the money in came through a remittance`);

   const lent = sum(ins.filter((t) => LOAN.test(text(t))));
   if (share(lent) >= 30) say('borrowing', 3, `${share(lent)}% of the money in is loans`);

   if (!found.length) {
      if (perMonth(w.in_php) < BIG_MONEY_IN || share(w.out_php) < 90) return null;
      say('passing_on', 1, `${peso(w.in_php)} came in and ${peso(w.out_php)} went out again in ${w.days} days`, ...(w.senders * 3 < w.payments_in ? ['the rows do not say who most of it is from'] : [`from ${w.senders} people`]));
   }
   found.sort((a, b) => b.sure - a.sure);
   const [best, next] = found;
   return { kind: best.kind, why: best.why, ask: ASK[best.kind], or: next && best.kind !== 'pay' ? next.kind : null };
};

/** Only money that is out of the ordinary gets a reason: a lot of it, or a wallet that is busy like a shop or a middleman. Pure. */
export const oddMoney = (monthlyIn: number, w: WalletRead | null | undefined): boolean => monthlyIn >= BIG_MONEY_IN || walletNotable(w);

/** "Most likely selling load: bought load 25 times for 19 different numbers. Could also be a small business …" */
export const moneyReasonLine = (r: MoneyReason): string =>
   `${r.kind === 'passing_on' ? 'Looks like' : 'Most likely'} ${MONEY_WORDS[r.kind]}: ${r.why.join(', ')}.${r.or ? ` Could also be ${MONEY_WORDS[r.or]}.` : ''}`;
