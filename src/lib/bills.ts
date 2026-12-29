import type { VaultLoan } from '@/lib/web3/bitrepoVault';

/**
 * Weekly bills (Admin → Finance → Bills): what the team owes right now, from `admin_bills_due()` plus the
 * BitRepo vault read on Base. Pure helpers here so the numbers are testable without a wallet.
 */

export interface BillsAffiliateItem {
   source: 'code' | 'refund';
   id: string;
   amount: number;
   label: string;
   created_at: string;
   pay_on: string;
}

export interface BillsAffiliate {
   user_id: string;
   username: string | null;
   display_name: string | null;
   wallet_address: string | null;
   ahead: number;
   owed: number;
   items: BillsAffiliateItem[];
}

export interface BillsLenderCover {
   loan_id: string;
   tracking_id: string | null;
   lender_user_id: string;
   lender_username: string | null;
   lender_name: string | null;
   lender_wallet: string | null;
   owed: number;
   loan_amount: number;
   total_repayment_amount: number;
   due_date: string;
   days_late: number;
}

export interface BillsVaultLoanRow {
   id: string;
   tracking_id: string | null;
   loan_amount: number;
   total_repayment_amount: number;
   repaid_amount: number;
   due_date: string;
   lender_wallet: string | null;
}

export interface BillsDue {
   today: string;
   cover_after_days: number;
   affiliates: BillsAffiliate[];
   lender_covers: BillsLenderCover[];
   vault_loans: BillsVaultLoanRow[];
}

export type BillKind = 'vault' | 'affiliate' | 'cover';

export interface Bill {
   /** Stable across reloads: kind + id. */
   key: string;
   kind: BillKind;
   title: string;
   detail: string;
   /** USDC base units (6 decimals). */
   amount: bigint;
   /** Overdue or due today: ticked by default. */
   due: boolean;
   /** Where the money goes (wallet for transfers, loan id for vault repays). */
   to: string;
   /** Why it can't be paid here (no wallet, money paid ahead): shown, never ticked. */
   blocked?: string;
   /** A vault loan only, for the page: they repaid us and it is past due, they repaid us early, or they have not paid. */
   vault?: 'repaid' | 'early' | 'unpaid';
   ref: { loanId?: string; affiliate?: BillsAffiliate; cover?: BillsLenderCover };
}

export const usdcBase = (usd: number): bigint => BigInt(Math.round(Number(usd) * 100)) * 10_000n;
export const usdText = (base: bigint): string => `$${(Number(base) / 1e6).toFixed(2)}`;
const nameOf = (p: {
   display_name?: string | null;
   username?: string | null;
   lender_name?: string | null;
   lender_username?: string | null;
}) =>
   p.display_name?.trim() ||
   p.lender_name?.trim() ||
   (p.username ? `@${p.username}` : p.lender_username ? `@${p.lender_username}` : 'someone');
const WALLET = /^0x[a-fA-F0-9]{40}$/;

/** What's still to pass on to the vault: what the borrower paid us, less what the vault already took, capped at the payoff. */
export const vaultToPassOn = (
   row: { repaid_amount: number | null; total_repayment_amount: number },
   v: Pick<VaultLoan, 'totalDueLeft' | 'payoff'> | undefined
): bigint => {
   if (!v) return 0n;
   const paidUs = usdcBase(Number(row.repaid_amount ?? 0));
   const passedOn = usdcBase(Number(row.total_repayment_amount)) - v.totalDueLeft;
   const left = paidUs - (passedOn > 0n ? passedOn : 0n);
   const capped = left < v.payoff ? left : v.payoff;
   return capped > 0n ? capped : 0n;
};

/** Every bill, overdue first. `onchain` = getLoan per vault loan id (missing = not read yet). */
export function buildBills(data: BillsDue, onchain: Record<string, VaultLoan | undefined>): Bill[] {
   const bills: Bill[] = [];

   for (const row of data.vault_loans) {
      const v = onchain[row.id];
      if (!v || v.payoff === 0n) continue;
      const passOn = vaultToPassOn(row, v);
      const loan = row.tracking_id ?? row.id.slice(0, 8);
      if (passOn > 0n) {
         bills.push({
            key: `vault:${row.id}`,
            kind: 'vault',
            title: `BitRepo vault · loan ${loan}`,
            detail: v.pastDue
               ? `Borrower repaid us, vault still shows it unpaid (was due ${row.due_date.slice(0, 10)})`
               : `Borrower repaid early, not due to the vault until ${row.due_date.slice(0, 10)}`,
            amount: passOn,
            due: v.pastDue,
            vault: v.pastDue ? 'repaid' : 'early',
            to: row.id,
            ref: { loanId: row.id }
         });
      } else if (v.pastDue) {
         bills.push({
            key: `vault:${row.id}`,
            kind: 'vault',
            title: `BitRepo vault · loan ${loan}`,
            detail: `Borrower hasn’t paid yet (due ${row.due_date.slice(0, 10)}). Paying covers it from our money.`,
            amount: v.payoff,
            due: false,
            vault: 'unpaid',
            to: row.id,
            ref: { loanId: row.id }
         });
      }
   }

   for (const a of data.affiliates) {
      const owed = usdcBase(a.owed);
      if (owed <= 0n) continue;
      const blocked =
         !a.wallet_address || !WALLET.test(a.wallet_address)
            ? 'No Moodeng wallet yet: they need to open the app once'
            : a.ahead > 0
              ? `They have $${a.ahead.toFixed(2)} paid ahead: settle on Affiliate payouts`
              : undefined;
      bills.push({
         key: `affiliate:${a.user_id}`,
         kind: 'affiliate',
         title: `${nameOf(a)} · affiliate payout`,
         detail: `${a.items.length} friend${a.items.length === 1 ? '' : 's'} (${a.items.filter((i) => i.label.endsWith(' funded')).length} funded, payday ${a.items[a.items.length - 1]?.pay_on ?? data.today})`,
         amount: owed,
         due: !blocked,
         to: a.wallet_address ?? '',
         blocked,
         ref: { affiliate: a }
      });
   }

   for (const c of data.lender_covers) {
      const owed = usdcBase(c.owed);
      if (owed <= 0n) continue;
      const blocked = !c.lender_wallet || !WALLET.test(c.lender_wallet) ? 'No lender wallet on this loan' : undefined;
      bills.push({
         key: `cover:${c.loan_id}`,
         kind: 'cover',
         title: `${nameOf(c)} · lender, borrower ${c.days_late} days late`,
         detail: `Loan ${c.tracking_id ?? c.loan_id.slice(0, 8)}: lent $${Number(c.loan_amount).toFixed(2)}, owed $${c.owed.toFixed(2)}. Later repayments come to us.`,
         amount: owed,
         due: !blocked,
         to: c.lender_wallet ?? '',
         blocked,
         ref: { cover: c }
      });
   }

   const rank = (b: Bill) => (b.due ? 0 : b.blocked ? 2 : 1);
   return bills.sort((x, y) => rank(x) - rank(y));
}

export const billsTotal = (bills: Bill[]): bigint => bills.reduce((sum, b) => sum + b.amount, 0n);
