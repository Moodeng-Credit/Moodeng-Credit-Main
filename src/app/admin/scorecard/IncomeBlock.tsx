import { CircleDashed } from 'lucide-react';

import {
   type BarKey,
   HEAVY_SHARE,
   HISTORY_ENOUGH_DAYS,
   type IncomePicture,
   moneyText,
   type PayslipPicture
} from '@/app/admin/scorecard/incomePicture';

// The scorecard's income block: one payslip's gross pay as a bar split by kind of deduction, the pay seen landing,
// how much history we hold, and what is missing. Drawn from incomePicture.ts; display only.

const FILL: Record<BarKey, string> = {
   government: 'bg-slate-400',
   loans: 'bg-red-500',
   attendance: 'bg-amber-400',
   company: 'bg-sky-400',
   unexplained: 'bg-[repeating-linear-gradient(135deg,#8c7fa3_0_4px,#c9c0d8_4px_8px)]',
   left: 'bg-emerald-500'
};

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;

const shortDate = (iso: string | null): string | null => {
   const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
   if (!m) return null;
   const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
   return month ? `${Number(m[3])} ${month}` : null;
};

function Bar({ p, money }: { p: PayslipPicture; money: (n: number) => string }) {
   const label = p.bar.map((b) => `${b.label} ${pct(b.share)}`).join(', ');
   return (
      <div>
         <div
            aria-label={`Gross pay split: ${label}`}
            className="flex h-5 w-full gap-px overflow-hidden rounded-md"
            data-testid="income-bar"
            role="img"
         >
            {p.bar.map((b) => (
               <span
                  className={`${FILL[b.key]} h-full`}
                  data-part={b.key}
                  key={b.key}
                  style={{ width: `${Math.max(b.share * 100, 1.5)}%` }}
                  title={`${b.label}: ${money(b.php)} (${pct(b.share)} of gross)`}
               />
            ))}
         </div>
         <ul className="mt-2 space-y-1">
            {p.bar.map((b) => (
               <li className="flex items-baseline gap-2 text-xs" data-part-row={b.key} key={b.key}>
                  <span aria-hidden="true" className={`${FILL[b.key]} size-2.5 shrink-0 translate-y-px rounded-sm`} />
                  <span className="min-w-0 flex-1">
                     <span className="font-black">{b.label}</span>
                     {b.lines.length ? <span className="text-[#a89bb8]"> · {b.lines.map((l) => l.label).join(', ')}</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-[#cfc6dd]">{money(b.php)}</span>
                  <span className="w-9 shrink-0 text-right font-black tabular-nums">{pct(b.share)}</span>
               </li>
            ))}
         </ul>
      </div>
   );
}

function Fact({ label, value, note, tone }: { label: string; value: string; note?: string | null; tone?: 'good' | 'check' | 'none' }) {
   const dot = tone === 'good' ? 'bg-emerald-500' : tone === 'check' ? 'bg-amber-400' : 'bg-[#4a3a66]';
   return (
      <li className="flex items-baseline gap-2 text-xs">
         <span aria-hidden="true" className={`${dot} size-2 shrink-0 rounded-full`} />
         <span className="shrink-0 font-black">{label}</span>
         <span className="min-w-0 flex-1 break-words text-[#cfc6dd]">
            {value}
            {note ? <span className="text-[#8c7fa3]"> · {note}</span> : null}
         </span>
      </li>
   );
}

export function IncomeBlock({ income }: { income: IncomePicture }) {
   const { payslip: p, landing, history, missing } = income;
   const money = (n: number) => moneyText(income.currency, n);
   const when = shortDate(landing?.date ?? null);
   return (
      <div className="mt-3 border-t border-[#2a1453] pt-3" data-testid="scorecard-income">
         <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Income and deductions</p>
            {p ? (
               <p className="text-[11px] text-[#8c7fa3]">
                  {[p.employer, p.period ? `payslip to ${shortDate(p.period) ?? p.period}` : 'payslip'].filter(Boolean).join(' · ')}
               </p>
            ) : null}
         </div>

         {p ? (
            <div className="mt-2">
               <p className="mb-1.5 text-sm">
                  <span className="font-black tabular-nums">{money(p.gross)}</span>
                  <span className="text-[#a89bb8]"> gross on this payslip, </span>
                  <span className="font-black tabular-nums">{money(p.net)}</span>
                  <span className="text-[#a89bb8]"> left ({pct(p.net / p.gross)})</span>
               </p>
               <Bar money={money} p={p} />
               {p.detail === 'total' && p.taken >= HEAVY_SHARE ? (
                  <p className="mt-2 rounded-lg bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-500" data-testid="income-heavy">
                     {pct(p.taken)} is taken and we don’t know what for. Most often this is a loan.
                  </p>
               ) : null}
            </div>
         ) : (
            <div
               className="mt-2 rounded-md border border-dashed border-[#4a3a66] px-3 py-2 text-xs text-[#a89bb8]"
               data-testid="income-no-payslip"
            >
               {income.payslipUnreadable
                  ? 'A payslip was sent, but the read does not add up. No split shown.'
                  : 'No payslip yet. We don’t know their gross pay or what is taken from it.'}
            </div>
         )}

         <ul className="mt-3 space-y-1">
            <Fact
               label="Pay seen landing"
               note={landing ? [landing.text, landing.paper, landing.named ? null : 'not named as pay'].filter(Boolean).join(' · ') : null}
               tone={landing ? (landing.named ? 'good' : 'check') : 'none'}
               value={landing ? `${money(landing.php)}${when ? ` on ${when}` : ''}` : 'Not seen'}
            />
            <Fact
               label="History held"
               note={history?.paper}
               tone={history ? (history.days >= HISTORY_ENOUGH_DAYS ? 'good' : 'check') : 'none'}
               value={history ? `${history.days} day${history.days === 1 ? '' : 's'}` : 'None'}
            />
            {income.agree ? <Fact label="Payslip and history" tone="good" value="The payslip’s net pay is the amount that landed" /> : null}
         </ul>

         <div className="mt-3" data-testid="income-missing">
            <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">
               {missing.length ? `Missing · ${missing.length}` : 'Nothing missing'}
            </p>
            {missing.length ? (
               <ul className="mt-1.5 space-y-1">
                  {missing.map((m) => (
                     <li className="flex items-start gap-2 text-xs" data-missing={m.key} key={m.key}>
                        <CircleDashed aria-hidden="true" className="mt-px size-3.5 shrink-0 text-amber-500" />
                        <span className="min-w-0">
                           <span className="font-black">{m.text}</span>
                           <span className="text-[#a89bb8]"> · {m.why}</span>
                        </span>
                     </li>
                  ))}
               </ul>
            ) : null}
         </div>
      </div>
   );
}
