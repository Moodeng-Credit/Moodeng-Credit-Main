import { HEAVY_SHARE, type IncomePicture, moneyText } from '@/app/admin/scorecard/incomePicture';
import { BAR_FILL } from '@/app/admin/scorecard/scorecardLook';

// Opened under the evidence card's Payslip row: one payslip's gross pay as a bar, split by kind of deduction, and what
// the payslip does not explain. Drawn from incomePicture.ts; display only.

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;
/** What the payslip itself leaves open. The rest of what is missing has its own row on the card. */
const OPEN_KEYS = new Set(['deduction_lines', 'unexplained']);

export function PayslipSplit({ income }: { income: IncomePicture }) {
   const p = income.payslip;
   if (!p) return null;
   const money = (n: number) => moneyText(income.currency, n);
   const open = income.missing.filter((m) => OPEN_KEYS.has(m.key));
   return (
      <div data-testid="payslip-split">
         <div
            aria-label={`Gross pay split: ${p.bar.map((b) => `${b.label} ${pct(b.share)}`).join(', ')}`}
            className="flex h-3 w-full gap-px overflow-hidden rounded"
            data-testid="income-bar"
            role="img"
         >
            {p.bar.map((b) => (
               <span
                  className={`${BAR_FILL[b.key]} h-full`}
                  data-part={b.key}
                  key={b.key}
                  style={{ width: `${Math.max(b.share * 100, 1.5)}%` }}
                  title={`${b.label}: ${money(b.php)} (${pct(b.share)} of gross)`}
               />
            ))}
         </div>
         <ul className="mt-2 space-y-1">
            {p.bar.map((b) => (
               <li className="flex items-baseline gap-2 text-[13px]" data-part-row={b.key} key={b.key}>
                  <span aria-hidden="true" className={`${BAR_FILL[b.key]} size-2.5 shrink-0 translate-y-px rounded-sm`} />
                  <span className="min-w-0 flex-1 text-white">
                     {b.label}
                     {b.lines.length ? <span className="text-[#a89bb8]"> ({b.lines.map((l) => l.label).join(', ')})</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-white">{money(b.php)}</span>
                  <span className="w-10 shrink-0 text-right tabular-nums text-[#a89bb8]">{pct(b.share)}</span>
               </li>
            ))}
         </ul>
         {open.length ? (
            <ul className="mt-2 space-y-1 text-[13px]" data-testid="payslip-open">
               {open.map((m) => (
                  <li className={p.taken >= HEAVY_SHARE ? 'text-amber-300' : 'text-[#cfc6dd]'} data-missing={m.key} key={m.key}>
                     Not known: {m.text.charAt(0).toLowerCase() + m.text.slice(1)}. {m.why}.
                  </li>
               ))}
            </ul>
         ) : null}
      </div>
   );
}
