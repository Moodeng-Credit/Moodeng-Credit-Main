// Business wallets (George 2026-12-13: "the AI needs to notice it exists, needs to say hey this is probably a
// business; is it profitable? if it is clearly not, that's something we need to ask about").
// A GCash statement read as ₱190,818 a month for someone who said they keep ₱20–25k from ₱24,000 of sales. Nothing
// was counted twice (the statement's own Total Credit said the same): it was money passing through. 127 payments
// in from 40 numbers, ₱191,481 out again, and ₱133,138 of it going back and forth with 23 of the same numbers.
// What CODE works out from the rows (no AI):
//   walletParty     the other wallet number on a "Transfer from 09… to 09…" row
//   walletRead      how busy the wallet is, how much went back and forth, and what that looks like:
//                     business = many payments in from many senders and no pay line
//                     passing  = a big share of the money in came from numbers they also send money to
//   walletLines     the team's words for it
//   walletCheck     what they SAID (their sales, what they keep) against what the wallet shows, and whether to ask
//   walletAsk       the one Messenger question
// Thresholds from the 27 statements saved by 2026-12-13: 60 payments in from 20 senders marks 4 of them (each 100+
// payments from 30+ senders); half that marked 10, too many. The question (3x what they said) would have gone to 1.
// Nothing here scores, holds or rejects.
// Pure: no I/O, no clock. Server-only (team wording).
import { senderOf } from './scanFacts.ts';

type Row = { date?: unknown; amount: number; description?: unknown; source_text?: unknown };

const TRANSFER = /transfer\s+from\s+(\+?\d[\d\s-]{8,14}\d)\s+to\s+(\+?\d[\d\s-]{8,14}\d)/i;
const lastTen = (s: string) => {
   const d = s.replace(/\D/g, '');
   return d.length >= 10 ? d.slice(-10) : null;
};
/**
 * The other wallet on a wallet-to-wallet row ("Transfer from 0992… to 0905…"): the sender when money came in, the
 * receiver when it went out, as the number's last 10 digits. Null for anything else (banks, bills, names). Pure.
 */
export const walletParty = (t: Row): string | null => {
   for (const raw of [t.description, t.source_text]) {
      const m = typeof raw === 'string' ? TRANSFER.exec(raw) : null;
      if (m) return lastTen(t.amount > 0 ? m[1] : m[2]);
   }
   return null;
};

/** A month of this many payments in, from this many different senders, with no pay line, looks like a business. */
export const BUSINESS_PAYMENTS_IN = 60;
export const BUSINESS_SENDERS = 20;
/** This share of the money in going back and forth, with this many numbers, is money passing through. */
export const PASSING_SHARE = 0.3;
export const PASSING_NUMBERS = 5;

export type WalletRead = {
   /** Days from the first row to the last (at least 1). */
   days: number;
   payments_in: number;
   /** Different senders of money in (wallet numbers, else the name on the row). */
   senders: number;
   /** Wallet numbers that both sent money in and were sent money. */
   two_way: number;
   in_php: number;
   out_php: number;
   /** Money in that was matched by money sent back to the same number (per number: the smaller of in and out). */
   back_forth_php: number;
   business: boolean;
   passing: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(`${v.slice(0, 10)}T00:00:00Z`) : NaN);

/** The wallet's picture from its rows. `hasPay` = a pay line was found (then it is never called a business). Pure. */
export const walletRead = (tx: readonly Row[], hasPay = false): WalletRead | null => {
   const rows = tx.filter((t) => Number.isFinite(t.amount) && t.amount !== 0);
   if (!rows.length) return null;
   const days = rows.map((t) => dayOf(t.date)).filter(Number.isFinite);
   const span = days.length ? Math.round((Math.max(...days) - Math.min(...days)) / 86_400_000) + 1 : 1;
   const byNumber = new Map<string, { in: number; out: number }>();
   const senders = new Set<string>();
   let paymentsIn = 0;
   let moneyIn = 0;
   let moneyOut = 0;
   for (const t of rows) {
      const number = walletParty(t);
      if (number) {
         const n = byNumber.get(number) ?? { in: 0, out: 0 };
         if (t.amount > 0) n.in += t.amount;
         else n.out -= t.amount;
         byNumber.set(number, n);
      }
      if (t.amount > 0) {
         paymentsIn++;
         moneyIn += t.amount;
         const who = number ?? senderOf(t)?.toLowerCase().replace(/\s+/g, ' ').trim();
         if (who) senders.add(who);
      } else moneyOut -= t.amount;
   }
   const twoWay = [...byNumber.values()].filter((n) => n.in > 0 && n.out > 0);
   const backForth = twoWay.reduce((s, n) => s + Math.min(n.in, n.out), 0);
   const perMonth = (n: number) => (n * 30.4) / Math.max(28, span);
   return {
      days: span,
      payments_in: paymentsIn,
      senders: senders.size,
      two_way: twoWay.length,
      in_php: round2(moneyIn),
      out_php: round2(moneyOut),
      back_forth_php: round2(backForth),
      business: !hasPay && perMonth(paymentsIn) >= BUSINESS_PAYMENTS_IN && senders.size >= BUSINESS_SENDERS,
      passing: moneyIn > 0 && backForth >= PASSING_SHARE * moneyIn && twoWay.length >= PASSING_NUMBERS
   };
};

/** Worth a word to the team (and to the AI that writes the note). */
export const walletNotable = (w: WalletRead | null | undefined): w is WalletRead => Boolean(w && (w.business || w.passing));

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** "about ₱191,000": a round figure for a borrower. */
const about = (n: number) => `₱${(Math.round(n / 1000) * 1000).toLocaleString('en-US')}`;

/** The team's lines (empty when there is nothing to say). `sym` = the currency sign of the document. Pure. */
export const walletLines = (w: WalletRead | null | undefined, sym = '₱'): string[] => {
   if (!walletNotable(w)) return [];
   const money = (n: number) => `${sym}${Math.round(n).toLocaleString('en-US')}`;
   const out: string[] = [];
   if (w.business)
      out.push(
         `🏪 Looks like a business wallet: ${w.payments_in} payments in from ${w.senders} senders in ${w.days} days, no pay line. ${money(w.in_php)} in, ${money(w.out_php)} out: that is turnover, not what they keep.`
      );
   if (w.passing)
      out.push(
         `🔁 Money passing through: ${money(w.back_forth_php)} of the ${money(w.in_php)} in (${Math.round((w.back_forth_php / w.in_php) * 100)}%) went back and forth with ${w.two_way} of the same numbers. Not counted as income.`
      );
   return out;
};

/** What they told us on the income questions (pesos a month; null = not asked or no top to the band). */
export type WalletSaid = { salesPhp: number | null; keepLoPhp: number | null; keepHiPhp: number | null };
export type WalletCheck = { line: string; ask: boolean };
/** Money in this many times what they said (their sales, else the top of what they keep) is worth one question. */
export const ASK_TIMES_SAID = 3;

/**
 * What they said against what the wallet shows. Profit can't be read from the wallet itself (half of all wallets
 * send out what comes in), so it is THEIR numbers that are checked: the sales they said, what they said they
 * keep, the money that came in, and what is left of it after cleaning (`countedPhp`, a month). Asks when the
 * wallet is a business or pass-through one and the money in is 3x or more what they said. Null when the wallet
 * is neither, or they said nothing to compare. Pure.
 */
export const walletCheck = (w: WalletRead | null | undefined, said: WalletSaid, countedPhp: number | null): WalletCheck | null => {
   if (!walletNotable(w)) return null;
   // A month of it, as the income questions count one (intakeCards.monthlyInOf).
   const inMonth = (w.in_php * 30.4) / Math.max(28, w.days);
   const keepTop = said.keepHiPhp ?? (said.keepLoPhp ? said.keepLoPhp * 2 : null);
   const saidTop = Math.max(said.salesPhp ?? 0, keepTop ?? 0);
   if (!(saidTop > 0)) return null;
   const keep =
      said.keepLoPhp != null
         ? said.keepHiPhp != null
            ? `${peso(said.keepLoPhp)}–${peso(said.keepHiPhp)}`
            : `${peso(said.keepLoPhp)}+`
         : said.keepHiPhp != null
           ? `under ${peso(said.keepHiPhp)}`
           : null;
   const times = inMonth / saidTop;
   const saidBit = [said.salesPhp ? `sales of ${peso(said.salesPhp)} a month` : null, keep ? `keeps ${keep}` : null]
      .filter(Boolean)
      .join(', ');
   const shows = `the wallet shows ${peso(w.in_php)} in over ${w.days} days${countedPhp != null && countedPhp > 0 ? `, ${peso(countedPhp)} a month after cleaning` : ''}`;
   const ask = times >= ASK_TIMES_SAID;
   return {
      line: ask
         ? `🧮 Said ${saidBit}; ${shows} (${times >= 10 ? Math.round(times) : Math.round(times * 10) / 10}× what they said). Not explained: ask what the money is for and how much they keep.`
         : `🧮 Said ${saidBit}; ${shows}. That fits.`,
      ask
   };
};

/** The wallet question goes out at most once: an earlier question that starts like this counts. */
export const WALLET_ASK_START = 'In the history you sent, about ₱';
/** The one Messenger question when walletCheck says to ask. Says what we saw, asks what it is and what they keep. Pure. */
export const walletAsk = (
   w: WalletRead | null | undefined,
   check: WalletCheck | null
): { team: string; en: string; local: string } | null => {
   if (!walletNotable(w) || !check?.ask) return null;
   const days = Math.min(31, Math.max(1, w.days));
   return {
      team: `Business / pass-through wallet: asked what the ${peso(w.in_php)} in is for and how much they keep.`,
      en: `${WALLET_ASK_START}${about(w.in_php).slice(1)} came in and about ${about(w.out_php)} went out in ${days} days. What is this money for, and how much of it do you keep for yourself each month?`,
      // FIL: native check
      local: `Sa history na ipinadala mo, mga ${about(w.in_php)} ang pumasok at mga ${about(w.out_php)} ang lumabas sa loob ng ${days} araw. Para saan ang perang ito, at magkano ang natitira sa iyo kada buwan?`
   };
};
