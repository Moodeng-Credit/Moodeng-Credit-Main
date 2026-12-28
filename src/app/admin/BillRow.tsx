import { BentoState } from '@/app/admin/bento/Bento';
import { agoWords, dayWords, LoanCode, whenWords } from '@/app/admin/moneyLook';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { type Bill, type BillsDue, usdText } from '@/lib/bills';
import { txExplorerUrl } from '@/lib/txExplorer';

// One bill on Money → Bills: who gets the money, why, since when, and the box to tick. The words are made here from
// what the bill holds; `bill.title` stays as it is for the wallet's confirm text.

/** Who the bill is paid to: the affiliate or the lender. Nobody for a vault loan. */
export const billPerson = (b: Bill): string | null => b.ref.affiliate?.user_id ?? b.ref.cover?.lender_user_id ?? null;

interface BillWords {
   /** A real name where we have one, else the username. */
   who: string;
   /** The username, when a real name stands above it. */
   user: string | null;
   what: string;
   /** Since when, in words. */
   when: string | null;
   code: string | null;
}

const named = (name: string | null | undefined, username: string | null | undefined) => {
   const real = name?.trim();
   return { who: real || (username ? `@${username}` : 'Someone'), user: real && username ? `@${username}` : null };
};

export function billWords(b: Bill, data: BillsDue): BillWords {
   const today = data.today;
   if (b.kind === 'affiliate' && b.ref.affiliate) {
      const a = b.ref.affiliate;
      const funded = a.items.filter((i) => i.label.endsWith(' funded')).length;
      const payday = a.items[a.items.length - 1]?.pay_on ?? today;
      return {
         ...named(a.display_name, a.username),
         what: `Partner payout for ${a.items.length} friend${a.items.length === 1 ? '' : 's'}, ${funded} funded`,
         when: `Payday ${whenWords(payday, today)}`,
         code: null
      };
   }
   if (b.kind === 'cover' && b.ref.cover) {
      const c = b.ref.cover;
      return {
         ...named(c.lender_name, c.lender_username),
         what: `Lender. Their borrower is ${c.days_late} days late. Lent $${Number(c.loan_amount).toFixed(2)}, owed $${c.owed.toFixed(2)}. Later repayments come to us.`,
         when: `Was due ${dayWords(c.due_date, today)}`,
         code: c.tracking_id ?? c.loan_id.slice(0, 8)
      };
   }
   const row = data.vault_loans.find((r) => r.id === b.ref.loanId);
   const due = row?.due_date ?? null;
   return {
      who: 'BitRepo vault',
      user: null,
      what:
         b.vault === 'unpaid'
            ? 'The borrower has not paid yet.'
            : b.vault === 'early'
              ? 'The borrower repaid us early.'
              : 'The borrower repaid us. The vault still shows it unpaid.',
      when: !due
         ? null
         : b.vault === 'early'
           ? `Due to the vault ${whenWords(due, today)}`
           : `Was due ${dayWords(due, today)}, ${agoWords(due, today)}`,
      code: row?.tracking_id ?? row?.id.slice(0, 8) ?? null
   };
}

export default function BillRow({
   bill,
   data,
   ticked,
   busy,
   paidTx,
   trail,
   onToggle
}: {
   bill: Bill;
   data: BillsDue;
   ticked: boolean;
   busy: boolean;
   paidTx: string | undefined;
   trail: PersonLinkTrail;
   onToggle: () => void;
}) {
   const words = billWords(bill, data);
   const person = billPerson(bill);
   // Why and since when, as one line.
   const sentence = `${[words.what, words.when]
      .filter((part): part is string => Boolean(part))
      .map((part) => part.replace(/\.$/, ''))
      .join('. ')}.`;
   return (
      <li className="money-row money-bill" data-bill={bill.key} data-tone={bill.blocked ? 'quiet' : bill.due ? undefined : 'quiet'}>
         <label className="money-check money-row-lead">
            <input
               aria-label={`Pay ${bill.title}`}
               checked={bill.blocked ? false : ticked}
               disabled={Boolean(bill.blocked) || busy}
               onChange={onToggle}
               type="checkbox"
            />
         </label>
         <div className="money-row-who">
            <h3>
               <PersonLink trail={trail} userId={person}>
                  {words.who}
               </PersonLink>
            </h3>
            {words.user ? <p>{words.user}</p> : null}
         </div>
         <div className="money-row-amount">
            <span className="money-num">{usdText(bill.amount)}</span>
            {paidTx ? (
               <a className="bento-link" href={txExplorerUrl(paidTx)} rel="noreferrer" target="_blank">
                  <BentoState tone="good">Paid</BentoState>
               </a>
            ) : null}
         </div>
         <div className="money-row-more">
            <p>{sentence}</p>
            {words.code ? <LoanCode code={words.code} /> : null}
            {bill.blocked ? (
               <BentoState tone="warn">{bill.blocked}</BentoState>
            ) : bill.vault === 'unpaid' ? (
               <BentoState tone="warn">Paying covers it from our own money.</BentoState>
            ) : null}
         </div>
      </li>
   );
}
