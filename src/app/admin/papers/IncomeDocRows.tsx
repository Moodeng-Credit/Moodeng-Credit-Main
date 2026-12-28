import type { IncomeAccount } from '@/app/admin/papers/incomeDocWords';

const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Every transaction the AI read with the exact line it came from, so a number in the memo ([T4] = row 4) can be checked. */
export default function IncomeDocRows({ accounts }: { accounts: readonly IncomeAccount[] }) {
   return (
      <div className="papers-rows">
         {accounts.map((account, n) => (
            // A fixed list read once from the files; position is the account's id.
            // eslint-disable-next-line react/no-array-index-key
            <div key={n}>
               {accounts.length > 1 ? (
                  <h4>
                     {account.institution ?? `Account ${n + 1}`} ({account.currency ?? 'currency not printed'})
                  </h4>
               ) : null}
               <table>
                  <thead>
                     <tr>
                        <th>Row</th>
                        <th>Date</th>
                        <th>Description</th>
                        <th data-num="">Amount</th>
                        <th data-num="">Balance</th>
                        <th>Read from (page)</th>
                     </tr>
                  </thead>
                  <tbody>
                     {(account.transactions ?? []).map((row, i) => (
                        // Rows are a fixed list read once from the file; position is their id ([T4]).
                        // eslint-disable-next-line react/no-array-index-key
                        <tr key={i}>
                           <td>T{i + 1}</td>
                           <td className="whitespace-nowrap">{row.date}</td>
                           <td>{row.description}</td>
                           <td data-in={row.amount > 0 ? '' : undefined} data-num="">
                              {row.amount > 0 ? '+' : ''}
                              {money(row.amount)} {account.currency ?? 'PHP'}
                           </td>
                           <td data-num="">{row.balance == null ? 'not shown' : money(row.balance)}</td>
                           <td data-from="">
                              “{row.source_text}” (p{row.page})
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </div>
         ))}
      </div>
   );
}
