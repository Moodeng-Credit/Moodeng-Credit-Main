// A statement in another currency (George, 2026-12-27): a Wise history in Australian dollars was kept as if the dollars were
// pesos: 1,000 dollars read as ₱1,000. (The question for a second account was right, for another reason: people are paid on
// Wise and spend from another account. It is asked for every account in another currency: statementRead's seen.foreign.)
//   - Every file's rows are turned into pesos before they join the statement (rates: foreignPay.ts, the only list). A row
//     from another currency keeps its code in `cur`; no `cur` = pesos. The printed amount stays in source_text.
//   - A currency we have no rate for is never read as pesos: its rows keep their own amount and never count as money in.
//   - MONEY IN COMES FROM ONE CURRENCY, NEVER THE SUM: pay that lands on Wise is sent on to the peso bank the same day, so
//     the two accounts show the same money. The currency with the most money in counts. A little low, never twice.
// Money going out is left as it is, whatever the currency: betting and other lenders are looked for in every row.
// Pure.
import type { ExtractedTransaction } from './incomeDocs.ts';
import { currencyOf, PER_USD, toPhp } from './foreignPay.ts';

/** A statement's row: pesos, or (cur set) pesos worked out from that currency. */
export type StatementTx = ExtractedTransaction & { cur?: string };

/** An amount in pesos to the centavo; as printed when it is pesos already or there is no rate. Pure. */
export const pesosOf = (amount: number, currency: unknown): number => {
   const php = currencyOf(currency) === 'PHP' ? null : toPhp(amount, currency);
   return php == null ? amount : Math.round(php * 100) / 100;
};

/** One file's rows, in pesos. A peso file comes back untouched. Pure. */
export const rowsInPesos = (rows: ReadonlyArray<ExtractedTransaction>, currency: unknown): StatementTx[] => {
   const cur = currencyOf(currency);
   if (cur === 'PHP') return rows as StatementTx[];
   return rows.map((t) => ({ ...t, amount: pesosOf(t.amount, cur), balance: t.balance == null ? t.balance : pesosOf(t.balance, cur), cur }));
};

const curOf = (t: StatementTx) => t.cur ?? 'PHP';

/** The currency whose money in counts: the one with the most, in pesos. Null = money in is only in one without a rate. Pure. */
export const countedCurrency = (rows: readonly StatementTx[]): string | null => {
   const by = new Map<string, number>();
   for (const t of rows) if (t.amount > 0) by.set(curOf(t), (by.get(curOf(t)) ?? 0) + t.amount);
   if (!by.size) return 'PHP';
   return [...by].filter(([cur]) => PER_USD[cur]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** The rows with money in from that currency only. All peso rows (almost everyone) come back untouched. Pure. */
export const moneyInOnce = (rows: readonly StatementTx[], cur: string | null): StatementTx[] =>
   rows.every((t) => curOf(t) === cur) ? (rows as StatementTx[]) : rows.filter((t) => t.amount < 0 || curOf(t) === cur);

// ── a payment that came back ──
const CAME_BACK = /\b(reversal|reversed|refund(ed)?|chargeback|returned)\b/i;
/**
 * Money in that is only their own payment coming back ("Reversal of …", "Refund for card payment"): never money they got
 * (2026-12-27: a transfer that failed and came back was counted as money coming in). The one rule for it: income
 * (incomeDocs.notIncomeRows), a history's money in (intakeHistory.historyFacts), pay on a payday (intakeRead.payInput) and
 * what we ask about (scanFacts). The payment that went out stays as it is. Pure.
 */
export const cameBack = (row: { amount?: unknown; description?: unknown }): boolean =>
   typeof row.amount === 'number' && row.amount > 0 && typeof row.description === 'string' && CAME_BACK.test(row.description);
