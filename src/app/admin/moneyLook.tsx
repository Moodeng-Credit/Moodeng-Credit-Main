'use client';

import { type ReactNode, useId } from 'react';

import { ChevronDown, CircleAlert, CircleCheck, CircleX } from 'lucide-react';

import '@/app/admin/bento/money.css';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';

// The small pieces Money → Bills, All loans and Credit line share. Their look is bento/money.css.

const DAY_MS = 86_400_000;
const dayOf = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);

/** "3 December" (with the year when it is not this one). `today` is YYYY-MM-DD. */
export function dayWords(value: string, today: string): string {
   const at = new Date(dayOf(value));
   if (Number.isNaN(at.getTime())) return '';
   const year = at.getUTCFullYear() === Number(today.slice(0, 4)) ? undefined : 'numeric';
   return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year, timeZone: 'UTC' });
}

/** "26 days ago", "today", "in 3 days". */
export function agoWords(value: string, today: string): string {
   const days = Math.round((dayOf(value) - dayOf(today)) / DAY_MS);
   if (Number.isNaN(days)) return '';
   if (days === 0) return 'today';
   const count = `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
   return days > 0 ? `in ${count}` : `${count} ago`;
}

/** "3 December, 26 days ago". */
export const whenWords = (value: string, today: string): string =>
   [dayWords(value, today), agoWords(value, today)].filter(Boolean).join(', ');

export const shortWallet = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : 'none');

const NOTE_ICON = { bad: CircleX, warn: CircleAlert, good: CircleCheck } as const;

/** What went wrong, what to watch, what worked. The icon says it too, not only the colour. */
export function MoneyNote({ tone, children, testid }: { tone: keyof typeof NOTE_ICON; children: ReactNode; testid?: string }) {
   const Icon = NOTE_ICON[tone];
   return (
      <div className="money-note" data-testid={testid} data-tone={tone} role={tone === 'bad' ? 'alert' : 'status'}>
         <Icon aria-hidden strokeWidth={2.6} />
         <div>{children}</div>
      </div>
   );
}

/** A loan's code, for whoever needs it: shut until tapped. */
export function LoanCode({ code, label = 'Loan code' }: { code: string; label?: string }) {
   return (
      <details className="money-code">
         <summary>
            {label}
            <ChevronDown aria-hidden strokeWidth={2.6} />
         </summary>
         <span className="money-mono">{code}</span>
      </details>
   );
}

/**
 * A part of a page that stays shut until tapped, like BentoFold, but opened from outside too: a "Do now" button
 * opens the part it is about.
 */
export function MoneyPart({
   id,
   title,
   art,
   hint,
   count,
   alert = false,
   open,
   onToggle,
   children
}: {
   id: string;
   title: string;
   art?: BentoIconName;
   hint?: ReactNode;
   count?: number;
   /** The count is of things to do. */
   alert?: boolean;
   open: boolean;
   onToggle: () => void;
   children: ReactNode;
}) {
   const body = useId();
   return (
      <div className="bento-fold money-part" data-open={open ? '' : undefined} data-part={id} id={`money-part-${id}`}>
         <button aria-controls={open ? body : undefined} aria-expanded={open} className="bento-fold-head" onClick={onToggle} type="button">
            {art ? <BentoIcon inline name={art} size={26} /> : null}
            <span className="bento-fold-title">{title}</span>
            {count === undefined ? null : <b data-alert={alert ? '' : undefined}>{count}</b>}
            {hint && !open ? <span className="bento-fold-hint">{hint}</span> : null}
            <ChevronDown aria-hidden className="bento-fold-arrow" strokeWidth={2.6} />
         </button>
         {open ? (
            <div className="bento-fold-body" id={body}>
               {children}
            </div>
         ) : null}
      </div>
   );
}

/** "Loading" with a dot that breathes. */
export function MoneyWait({ children }: { children: ReactNode }) {
   return (
      <p className="bento-tray money-wait" role="status">
         <span aria-hidden />
         {children}
      </p>
   );
}
