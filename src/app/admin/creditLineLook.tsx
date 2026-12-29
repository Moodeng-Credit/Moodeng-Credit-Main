'use client';

import type { ReactNode } from 'react';

import { CircleAlert, CircleX, Info } from 'lucide-react';

import '@/app/admin/bento/money.css';
import { type Tone, usd } from '@/app/admin/creditLineUi';
import type { TileTone } from '@/app/admin/scorecard/StatTiles';
import { bareTxHash, isWaltTx, txExplorerUrl } from '@/lib/txExplorer';

// Money → Credit line in the bento look: a box for one thing to do, the bar of an amount's parts, the links to a
// transfer. The numbers and their helpers stay in creditLineUi.tsx; the look is bento/money.css.

/** What a figure's state means for its small box: butter = needs us, blush = wrong, else plain. */
export const tileTone = (tone: Tone | undefined): TileTone => (tone === 'warn' ? 'butter' : tone === 'bad' ? 'blush' : 'rice');

const DO_ICON = { warn: CircleAlert, bad: CircleX, info: Info } as const;
const DO_TONE = { warn: 'butter', bad: 'blush', info: 'white' } as const;

/** One thing to do: what it is, why, the amount, and one button. An item of the "Do now" list. */
export function DoBox({
   tone,
   title,
   detail,
   amount,
   action,
   name
}: {
   tone: keyof typeof DO_ICON;
   title: string;
   detail?: string;
   amount?: string;
   action?: ReactNode;
   name: string;
}) {
   const Icon = DO_ICON[tone];
   return (
      <li className="bento-box money-do-box" data-do={name} data-tone={DO_TONE[tone]}>
         <div>
            <h3>
               <Icon aria-hidden strokeWidth={2.6} />
               {title}
            </h3>
            {detail ? <p>{detail}</p> : null}
         </div>
         {amount ? <span className="money-num">{amount}</span> : null}
         <div className="money-do-act">{action}</div>
      </li>
   );
}

/** The parts of one amount as a bar, and under it what each colour is with its figure. */
export function PartsBar({ parts }: { parts: Array<{ label: string; value: number; fill: string }> }) {
   const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
   return (
      <div className="money-bar">
         <div aria-hidden className="money-bar-line">
            {total > 0
               ? parts.map((p) =>
                    p.value > 0 ? <i className={p.fill} key={p.label} style={{ width: `${(p.value / total) * 100}%` }} /> : null
                 )
               : null}
         </div>
         <p className="money-bar-key">
            {parts.map((p) => (
               <span key={p.label}>
                  <i aria-hidden className={p.fill} />
                  {p.label} <b>{usd(p.value)}</b>
               </span>
            ))}
         </p>
      </div>
   );
}

const shortTx = (tx: string) => `${tx.slice(0, 8)}…${tx.slice(-4)}`;

/** Links to the transfers of a loan on Base. None where there has to be one says "missing". */
export function TxList({ txs }: { txs: string[] }) {
   if (!txs.length) return <span data-missing="">missing</span>;
   return (
      <span className="money-tx">
         {txs.map((tx) =>
            isWaltTx(tx) ? (
               <span key={tx} title={tx}>
                  Walt Transfer
               </span>
            ) : (
               <a className="money-mono" href={txExplorerUrl(tx)} key={tx} rel="noreferrer" target="_blank">
                  {shortTx(bareTxHash(tx))}
               </a>
            )
         )}
      </span>
   );
}
