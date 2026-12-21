// Sunday bills ping (loan-weekly-digest { event: 'bills' }): the same list as Admin → Finance → Bills,
// from app_private.bills_due() plus the BitRepo vault read on Base. Pure text builder here (tested);
// the chain read lives in billsDigestRead.ts so vitest never resolves the npm: import.

export const BILLS_ADMIN_URL = 'https://moodeng.app/admin/bills';

export interface BillsDueRow {
   today: string;
   cover_after_days: number;
   affiliates: Array<{
      username: string | null;
      display_name: string | null;
      wallet_address: string | null;
      ahead: number;
      owed: number;
      items: unknown[];
   }>;
   lender_covers: Array<{
      lender_username: string | null;
      lender_name: string | null;
      owed: number;
      days_late: number;
      tracking_id: string | null;
      loan_id: string;
   }>;
   vault_loans: Array<{ id: string; tracking_id: string | null; total_repayment_amount: number; repaid_amount: number; due_date: string }>;
}

export interface VaultRead {
   pastDue: boolean;
   totalDueLeft: bigint;
   payoff: bigint;
}

const units = (usd: number) => BigInt(Math.round(Number(usd) * 100)) * 10_000n;
const dollars = (base: bigint) => `$${(Number(base) / 1e6).toFixed(2)}`;
const who = (name: string | null, username: string | null) => name?.trim() || (username ? `@${username}` : 'someone');

/** Same rule as src/lib/bills.ts vaultToPassOn: borrower paid us − already passed on, capped at the payoff. */
export const passOn = (row: { repaid_amount: number; total_repayment_amount: number }, v: VaultRead): bigint => {
   const passedOn = units(row.total_repayment_amount) - v.totalDueLeft;
   const left = units(row.repaid_amount) - (passedOn > 0n ? passedOn : 0n);
   const capped = left < v.payoff ? left : v.payoff;
   return capped > 0n ? capped : 0n;
};

/** The Telegram text, or null when nothing is due (no message that week). */
export function buildBillsText(data: BillsDueRow, vault: Record<string, VaultRead | undefined>): string | null {
   const lines: string[] = [];
   let total = 0n;

   let vaultDue = 0n;
   let vaultCount = 0;
   let early = 0n;
   let unpaidLate = 0;
   for (const row of data.vault_loans) {
      const v = vault[row.id];
      if (!v || v.payoff === 0n) continue;
      const amt = passOn(row, v);
      if (amt > 0n && v.pastDue) {
         vaultDue += amt;
         vaultCount += 1;
      } else if (amt > 0n) early += amt;
      else if (v.pastDue) unpaidLate += 1;
   }
   if (vaultDue > 0n) {
      lines.push(
         `• BitRepo vault: ${dollars(vaultDue)} (${vaultCount} loan${vaultCount === 1 ? '' : 's'} borrowers repaid, vault shows late)`
      );
      total += vaultDue;
   }

   for (const a of data.affiliates) {
      if (!(a.owed > 0)) continue;
      const note = !a.wallet_address ? ' (no wallet yet)' : a.ahead > 0 ? ` ($${a.ahead.toFixed(2)} paid ahead)` : '';
      lines.push(
         `• ${who(a.display_name, a.username)}: $${a.owed.toFixed(2)} affiliate payout, ${a.items.length} friend${a.items.length === 1 ? '' : 's'}${note}`
      );
      total += units(a.owed);
   }

   for (const c of data.lender_covers) {
      if (!(c.owed > 0)) continue;
      lines.push(`• ${who(c.lender_name, c.lender_username)}: $${c.owed.toFixed(2)} lender cover, borrower ${c.days_late} days late`);
      total += units(c.owed);
   }

   if (!lines.length) return null;
   const extra: string[] = [];
   if (early > 0n) extra.push(`${dollars(early)} repaid early to the vault (not due yet)`);
   if (unpaidLate) extra.push(`${unpaidLate} vault loan${unpaidLate === 1 ? '' : 's'} late with the borrower not paid yet`);
   return [
      `💸 Bills due this week: ${dollars(total)}`,
      '',
      ...lines,
      ...(extra.length ? ['', `Also: ${extra.join('; ')}.`] : []),
      '',
      'Pay all in one tap: Admin → Finance → Bills'
   ].join('\n');
}
