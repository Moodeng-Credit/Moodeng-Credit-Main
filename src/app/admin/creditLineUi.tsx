'use client';

import type { ReactNode } from 'react';

import { bareTxHash, isWaltTx, txExplorerUrl } from '@/lib/txExplorer';

// Small building blocks for Admin → Finance → Credit line: panels, big numbers, status pills, tabs and
// filter chips. Dark classes only; the light admin look remaps them (scripts/gen-admin-figma-look.py).

export const usd = (n: number, digits = 2) =>
   `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const usdcBase = (base: bigint) => usd(Number(base) / 1e6);
export const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
export const shortId = (trackingId: string | null | undefined, id: string) =>
   trackingId ? trackingId.replace(/^LOAN-\d+-/, '').toUpperCase() : id.slice(0, 8);

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';

const PILL: Record<Tone, string> = {
   good: 'bg-emerald-900/50 text-emerald-300',
   warn: 'bg-amber-900/50 text-amber-300',
   bad: 'bg-red-900/50 text-red-300',
   info: 'bg-[#2a1453] text-[#b99cff]',
   neutral: 'bg-[#241044] text-[#a89bb8]'
};
const TEXT: Record<Tone, string> = {
   good: 'text-emerald-300',
   warn: 'text-amber-300',
   bad: 'text-red-300',
   info: 'text-[#b99cff]',
   neutral: 'text-white'
};

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
   return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${PILL[tone]}`}>{children}</span>;
}

export function Panel({
   title,
   aside,
   children,
   className = ''
}: {
   title?: ReactNode;
   aside?: ReactNode;
   children: ReactNode;
   className?: string;
}) {
   return (
      <section className={`rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5 ${className}`}>
         {title || aside ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
               {title ? <h3 className="text-base font-black text-white">{title}</h3> : <span />}
               {aside}
            </div>
         ) : null}
         {children}
      </section>
   );
}

/** One number with its label: the hero figure of a panel, or a smaller one beside it. */
export function Stat({ label, value, sub, tone = 'neutral', big = false }: { label: string; value: string; sub?: ReactNode; tone?: Tone; big?: boolean }) {
   return (
      <div className="min-w-0">
         <p className="text-xs font-bold uppercase tracking-wide text-[#a89bb8]">{label}</p>
         <p className={`mt-1 font-black tabular-nums ${big ? 'text-3xl' : 'text-xl'} ${TEXT[tone]}`}>{value}</p>
         {sub ? <p className="mt-0.5 text-xs text-[#a89bb8]">{sub}</p> : null}
      </div>
   );
}

/** One thing to do: a dot, what it is, the amount, and one button. Rows of a "Do now" list (a <ul>). */
export function DoNowRow({ tone, title, detail, amount, action }: { tone: Tone; title: string; detail?: string; amount?: string; action?: ReactNode }) {
   const dot = tone === 'bad' ? 'bg-red-400' : tone === 'warn' ? 'bg-amber-400' : tone === 'good' ? 'bg-emerald-400' : 'bg-[#8336f0]';
   return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#2a1453] py-3 first:border-t-0 first:pt-0 last:pb-0">
         <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
         <div className="min-w-0 flex-1">
            <p className="font-bold text-white">{title}</p>
            {detail ? <p className="text-xs text-[#a89bb8]">{detail}</p> : null}
         </div>
         {amount ? <p className="text-lg font-black tabular-nums text-white">{amount}</p> : null}
         {action}
      </li>
   );
}

/** A stacked bar: each part's share of the total, with a legend underneath. */
export function SplitBar({ parts }: { parts: Array<{ label: string; value: number; className: string }> }) {
   const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
   return (
      <div>
         <div className="flex h-2.5 overflow-hidden rounded-full bg-[#241044]">
            {total > 0
               ? parts.map((p) =>
                    p.value > 0 ? <div className={p.className} key={p.label} style={{ width: `${(p.value / total) * 100}%` }} /> : null
                 )
               : null}
         </div>
         <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#a89bb8]">
            {parts.map((p) => (
               <span className="inline-flex items-center gap-1.5" key={p.label}>
                  <span className={`h-2 w-2 rounded-full ${p.className}`} />
                  {p.label} <span className="font-bold text-white">{usd(p.value)}</span>
               </span>
            ))}
         </div>
      </div>
   );
}

export function Tabs<T extends string>({
   tabs,
   active,
   onChange
}: {
   tabs: Array<{ id: T; label: string; count?: number; alert?: boolean }>;
   active: T;
   onChange: (id: T) => void;
}) {
   return (
      <div className="flex gap-1 overflow-x-auto border-b border-[#2a1453]" role="tablist">
         {tabs.map((t) => (
            <button
               aria-selected={active === t.id}
               className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-bold ${
                  active === t.id ? 'border-[#8336f0] text-white' : 'border-transparent text-[#a89bb8] hover:text-white'
               }`}
               key={t.id}
               onClick={() => onChange(t.id)}
               role="tab"
               type="button"
            >
               {t.label}
               {t.count != null ? (
                  <span className={`rounded-full px-2 py-0.5 text-xs ${t.alert ? 'bg-amber-900/50 text-amber-300' : 'bg-[#241044] text-[#a89bb8]'}`}>
                     {t.count}
                  </span>
               ) : null}
            </button>
         ))}
      </div>
   );
}

export function Chips<T extends string>({
   options,
   active,
   onChange
}: {
   options: Array<{ id: T; label: string; count: number }>;
   active: T;
   onChange: (id: T) => void;
}) {
   return (
      <div className="flex flex-wrap gap-2">
         {options.map((o) => (
            <button
               className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  active === o.id ? 'border-[#8336f0] bg-[#2a1453] text-white' : 'border-[#2a1453] text-[#a89bb8] hover:text-white'
               }`}
               key={o.id}
               onClick={() => onChange(o.id)}
               type="button"
            >
               {o.label} <span className="ml-1 opacity-70">{o.count}</span>
            </button>
         ))}
      </div>
   );
}

const shortTx = (tx: string) => `${tx.slice(0, 8)}…${tx.slice(-4)}`;

export function TxLinks({ txs }: { txs: string[] }) {
   if (!txs.length) return <span className="text-red-300">missing</span>;
   return (
      <span className="flex flex-col">
         {txs.map((tx) =>
            isWaltTx(tx) ? (
               <span className="font-mono text-xs text-white/70" key={tx} title={tx}>
                  Walt Transfer
               </span>
            ) : (
               <a className="font-mono text-xs text-[#b99cff] underline" href={txExplorerUrl(tx)} key={tx} rel="noreferrer" target="_blank">
                  {shortTx(bareTxHash(tx))}
               </a>
            )
         )}
      </span>
   );
}

export const primaryButton = 'rounded-full bg-[#8336f0] px-4 py-2 text-sm font-black text-white disabled:opacity-40';
export const secondaryButton = 'rounded-full border border-[#8336f0] px-4 py-2 text-sm font-bold text-white disabled:opacity-40';
