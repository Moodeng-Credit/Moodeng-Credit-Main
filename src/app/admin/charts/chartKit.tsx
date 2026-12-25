'use client';

import { type ReactElement, type ReactNode, useEffect, useId, useState } from 'react';

import '@/app/admin/bento/bento.css';
import { updatedWords } from '@/app/admin/charts/chartModel';
import '@/app/admin/charts/charts.css';
import { secondaryButton } from '@/app/admin/creditLineUi';

export { type LiveSeries, useLiveSeries } from '@/app/admin/charts/useLiveSeries';

// The admin's chart kit: the card every chart sits in, the range switch, the tooltip, the shared axis look and the
// hook that loads a chart's numbers and reloads them when the database changes. The chart library (recharts) is NOT
// imported here, so a page can use the card and the colours without loading it.
//
// Rules every chart here keeps (dataviz method, 2026-12-25):
//  - The card says the chart's point in words (takeaway), so it reads without the picture and by a screen reader.
//  - A read that failed shows "Couldn't load", never a zero.
//  - Marks wear colour; words stay in ink. One axis per chart. Thin marks, a quiet grid, labels only where they help.

/**
 * Chart colours, as CSS values that work in `style`, in SVG attributes and in recharts props. They are the bento
 * look's own (charts.css says how each was checked). `ok`, `warn` and `bad` are for marks that MEAN good, a little
 * late and bad; `warn` is too light for words. `series` is for telling things apart, always in this order and never
 * more than four: fold the rest into "Other" in `muted`.
 */
export const CHART = {
   surface: 'var(--chart-surface)',
   ink: 'var(--chart-ink)',
   ink2: 'var(--chart-ink2)',
   grid: 'var(--chart-grid)',
   axis: 'var(--chart-axis)',
   wash: 'var(--chart-wash)',
   series: ['var(--chart-s1)', 'var(--chart-s2)', 'var(--chart-s3)', 'var(--chart-s4)'],
   /** A lighter step of series 1, for the part of a purple mark that matters less. */
   soft: 'var(--chart-soft)',
   ok: 'var(--chart-ok)',
   warn: 'var(--chart-warn)',
   bad: 'var(--chart-bad)',
   muted: 'var(--chart-muted)',
   /** The butter wash behind today. */
   today: 'var(--chart-today)',
   font: 'var(--bento-body, Figtree, Inter, system-ui, sans-serif)'
} as const satisfies {
   axis: string;
   soft: string;
   surface: string;
   wash: string;
   today: string;
   ink: string;
   ink2: string;
   grid: string;
   series: readonly string[];
   ok: string;
   warn: string;
   bad: string;
   muted: string;
   font: string;
};

/** Shared XAxis / YAxis props: hairline axis, small quiet numbers, no tick marks. */
export const axisProps = {
   stroke: CHART.axis,
   tick: { fill: CHART.ink2, fontSize: 12 },
   tickLine: false,
   tickMargin: 6
} as const;
/** The same for the value axis: no axis line, the grid carries it. */
export const yAxisProps = { ...axisProps, axisLine: false, width: 48 } as const;
/** Shared CartesianGrid props: solid hairlines across, none down. */
export const gridProps = { stroke: CHART.grid, vertical: false } as const;
/** Shared mark shapes: a 2px line with a ringed dot under the pointer; a thin bar, round at its data end. */
export const lineProps = {
   strokeWidth: 2,
   strokeLinecap: 'round',
   strokeLinejoin: 'round',
   dot: false,
   activeDot: { r: 4, stroke: CHART.surface, strokeWidth: 2 }
} as const;
export const barProps = { maxBarSize: 24, radius: [4, 4, 0, 0] as [number, number, number, number] } as const;

export type ChartState = 'ready' | 'loading' | 'empty' | 'failed';

/** The same numbers as a table ("See the numbers"): first column is the row's name. */
export interface ChartTable {
   columns: string[];
   rows: Array<Array<string | number>>;
}

function UpdatedLabel({ at, stale }: { at: number; stale: boolean }) {
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      setNow(Date.now());
      const timer = window.setInterval(() => setNow(Date.now()), 30_000);
      return () => window.clearInterval(timer);
   }, [at]);
   // A new key each time numbers arrive replays the short flash.
   return (
      <span className="ck-updated" data-testid="chart-updated" key={at}>
         {stale ? `Couldn’t refresh. ${updatedWords(at, now)}.` : updatedWords(at, now)}
      </span>
   );
}

/**
 * The card around every chart: title, the one sentence the chart says, the chart, and when it was last read.
 * `state` picks what the body shows; anything but 'ready' hides the chart and the takeaway.
 */
export function ChartCard({
   title,
   takeaway,
   state = 'ready',
   emptyText,
   onRetry,
   updatedAt,
   controls,
   footer,
   children,
   table,
   stale = false,
   busy = false,
   className = ''
}: {
   title: string;
   /** The one sentence the chart says, in words: "Most late money is 8 to 14 days old." */
   takeaway?: ReactNode;
   state?: ChartState;
   emptyText?: string;
   onRetry?: () => void;
   /** When the data was last read; shows "Updated just now". */
   updatedAt?: number | null;
   /** Range switch and the like, top right. */
   controls?: ReactNode;
   footer?: ReactNode;
   children: ReactNode;
   /** The chart's numbers as a table, behind "See the numbers". */
   table?: ChartTable;
   /** The last reload failed: the chart still shows the numbers from `updatedAt`, and says so. */
   stale?: boolean;
   /** New numbers are on their way after a tap: the chart dims instead of jumping. */
   busy?: boolean;
   className?: string;
}): ReactElement {
   const id = useId();
   const ready = state === 'ready';
   return (
      <section
         aria-describedby={ready && takeaway ? `${id}-say` : undefined}
         aria-labelledby={`${id}-title`}
         className={`ck-card min-w-0 rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5 ${className}`}
         data-state={state}
         data-testid="chart-card"
      >
         <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-56">
               <h3 className="text-base font-black text-white" id={`${id}-title`}>
                  {title}
               </h3>
               {ready && takeaway ? (
                  <p className="ck-ink mt-1 text-sm" data-testid="chart-takeaway" id={`${id}-say`}>
                     {takeaway}
                  </p>
               ) : null}
            </div>
            {controls ? <div className="flex max-w-full flex-wrap items-center gap-2">{controls}</div> : null}
         </div>

         {ready ? (
            <div className="ck-body" data-busy={busy ? 'true' : undefined}>
               {children}
            </div>
         ) : state === 'failed' ? (
            <div className="ck-state" data-state="failed" role="alert">
               <p className="ck-ink text-sm font-bold">Couldn’t load these numbers.</p>
               <p className="ck-ink text-sm">Nothing is shown, so nothing here is wrong.</p>
               {onRetry ? (
                  <button className={secondaryButton} onClick={onRetry} type="button">
                     Try again
                  </button>
               ) : null}
            </div>
         ) : (
            <div className="ck-state" data-state={state} role="status">
               <p className="ck-ink2 text-sm">{state === 'loading' ? 'Loading…' : (emptyText ?? 'Nothing to show yet.')}</p>
            </div>
         )}

         {ready && table ? (
            <details className="ck-table mt-3 text-sm">
               <summary>See the numbers</summary>
               <div className="overflow-x-auto">
                  <table>
                     <thead>
                        <tr>
                           {table.columns.map((column) => (
                              <th key={column} scope="col">
                                 {column}
                              </th>
                           ))}
                        </tr>
                     </thead>
                     <tbody>
                        {table.rows.map((row) => (
                           <tr key={String(row[0])}>
                              {row.map((cell, i) =>
                                 // Cells never change place, so their place is a good key.
                                 i === 0 ? (
                                    <th className="ck-ink" key={i} scope="row">
                                       {cell}
                                    </th>
                                 ) : (
                                    <td className="ck-ink" key={i}>
                                       {cell}
                                    </td>
                                 )
                              )}
                           </tr>
                        ))}
                     </tbody>
                  </table>
               </div>
            </details>
         ) : null}

         {footer || (ready && updatedAt) ? (
            <div className="ck-ink2 mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
               <div className="min-w-0">{footer}</div>
               {ready && updatedAt ? (
                  <span className="inline-flex items-center gap-2">
                     <UpdatedLabel at={updatedAt} stale={stale} />
                     {stale && onRetry ? (
                        <button className="font-bold underline" onClick={onRetry} style={{ color: CHART.series[0] }} type="button">
                           Try again
                        </button>
                     ) : null}
                  </span>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

/** A row of choices with one pressed: "12 weeks | 26 weeks", "Dollars | Loans". */
export function RangeSwitch<T extends string>({
   value,
   options,
   onChange,
   label
}: {
   value: T;
   options: ReadonlyArray<{ id: T; label: string }>;
   onChange: (value: T) => void;
   label?: string;
}): ReactElement {
   return (
      <div aria-label={label} className="ck-switch" role="group">
         {options.map((option) => (
            <button aria-pressed={option.id === value} key={option.id} onClick={() => onChange(option.id)} type="button">
               {option.label}
            </button>
         ))}
      </div>
   );
}

export interface LegendItem {
   label: ReactNode;
   color: string;
   /** Mirrors the mark: a stroke for a line (default), a block for bars, a dot, a dashed stroke for a reference line. */
   shape?: 'line' | 'bar' | 'dot' | 'dash';
   /** A number to print after the name, in ink. */
   value?: ReactNode;
}

/** Which colour is what, in words. Needed from two series up; one series is named by the card's title. */
export function ChartLegend({ items, className = '' }: { items: LegendItem[]; className?: string }): ReactElement {
   return (
      <ul className={`ck-ink2 flex flex-wrap gap-x-4 gap-y-1 text-xs ${className}`} data-testid="chart-legend">
         {items.map((item, i) => (
            // The list never reorders, so its place is a good key.
            <li className="inline-flex items-center gap-1.5" key={i}>
               <span
                  aria-hidden
                  className="ck-key"
                  data-shape={item.shape ?? 'line'}
                  style={{ background: item.color, color: item.color }}
               />
               {item.label}
               {item.value != null ? <strong className="ck-ink tabular-nums">{item.value}</strong> : null}
            </li>
         ))}
      </ul>
   );
}

interface TipItem {
   name?: ReactNode;
   value?: unknown;
   color?: string;
   stroke?: string;
   fill?: string;
   dataKey?: unknown;
   type?: string;
   hide?: boolean;
   formatter?: TipFormatter;
}
type TipFormatter = (
   value: unknown,
   name: unknown,
   item: TipItem,
   index: number,
   payload: readonly TipItem[]
) => ReactNode | [ReactNode, ReactNode];
interface TipProps {
   active?: boolean;
   label?: unknown;
   payload?: readonly TipItem[];
   formatter?: TipFormatter;
   labelFormatter?: (label: unknown, payload: readonly TipItem[]) => ReactNode;
}

const plainValue = (value: unknown): ReactNode =>
   typeof value === 'number' ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(value ?? '');

/**
 * recharts tooltip `content` renderer in the admin look: `<Tooltip content={ChartTooltip} formatter={…} />`.
 * One box for every series at that point; the number leads, the name follows, keyed by a short stroke of its colour.
 * It honours the Tooltip's own `formatter` and `labelFormatter`.
 */
export function ChartTooltip(props: unknown): ReactElement | null {
   const tip = (props ?? {}) as TipProps;
   const items = (tip.payload ?? []).filter((item) => item && item.type !== 'none' && !item.hide && item.value != null);
   if (!tip.active || !items.length) return null;
   const label = tip.labelFormatter ? tip.labelFormatter(tip.label, items) : (tip.label as ReactNode);
   return (
      <div className="ck-tip" data-testid="chart-tip">
         {label != null && label !== '' ? <p className="ck-tip-label">{label}</p> : null}
         {items.map((item, i) => {
            const format = item.formatter ?? tip.formatter;
            const out = format ? format(item.value, item.name, item, i, items) : plainValue(item.value);
            const [value, name] = Array.isArray(out) ? out : [out, item.name];
            return (
               <p className="ck-tip-row" key={String(item.dataKey ?? i)}>
                  <span aria-hidden className="ck-key" style={{ background: item.color ?? item.stroke ?? item.fill }} />
                  <strong>{value}</strong>
                  <span>{name}</span>
               </p>
            );
         })}
      </div>
   );
}
