import type { ReactNode } from 'react';

import { Circle, CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react';

// The few shapes the person page and the call page are built from. One card look, one heading size, one way to show a
// state. Colour means something: green is done or proven, amber is worth a look, red is a stop. Nothing else is coloured.

export const CARD = 'rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5';
export const LINK =
   'inline-flex items-center gap-1 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';
export const BUTTON =
   'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6b55f7] disabled:opacity-60';

export type Tone = 'default' | 'good' | 'warn' | 'bad';

export function Card({
   id,
   title,
   children,
   right,
   className = ''
}: {
   id?: string;
   title: string;
   children: ReactNode;
   right?: ReactNode;
   className?: string;
}) {
   return (
      <section className={`${CARD} scroll-mt-16 ${className}`} id={id}>
         <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="text-lg font-bold text-white">{title}</h2>
            {right}
         </div>
         {children}
      </section>
   );
}

/** One fact: its name on the left, the fact on the right. Nothing when there is no fact. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
   if (children == null || children === '' || children === false) return null;
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <span className="w-36 shrink-0 text-[#a89bb8]">{label}</span>
         <span className="min-w-0 flex-1 break-words font-medium text-white first-letter:uppercase">{children}</span>
      </div>
   );
}

const PILL: Record<Tone, string> = {
   default: 'bg-[#34234f] text-[#cfc6dd]',
   good: 'bg-emerald-900/60 text-emerald-200',
   warn: 'bg-amber-900/60 text-amber-200',
   bad: 'bg-red-900/60 text-red-200'
};
/** A state in a word or two, starting with a capital. */
export function Pill({ children, tone = 'default' }: { children: ReactNode; tone?: Tone }) {
   return (
      <span className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold first-letter:uppercase ${PILL[tone]}`}>
         {children}
      </span>
   );
}

export function Empty({ children }: { children: ReactNode }) {
   return <p className="text-sm text-[#a89bb8]">{children}</p>;
}

export function List({ items }: { items: string[] | null | undefined }) {
   if (!items?.length) return null;
   return (
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[#cfc6dd]">
         {items.map((t, i) => (
            <li key={i}>{t}</li>
         ))}
      </ul>
   );
}

const STATUS = {
   ok: { Icon: CircleCheck, tone: 'text-emerald-300', word: 'Fine' },
   watch: { Icon: TriangleAlert, tone: 'text-amber-300', word: 'Look at this' },
   stop: { Icon: OctagonAlert, tone: 'text-red-300', word: 'Stop' },
   none: { Icon: Circle, tone: 'text-[#a89bb8]', word: 'Not known' }
} as const;
/** The state of one check, as a shape and a colour; its word is read out. */
export function StatusIcon({ status }: { status: keyof typeof STATUS }) {
   const { Icon, tone, word } = STATUS[status] ?? STATUS.none;
   return <Icon aria-label={word} className={`mt-0.5 size-4 shrink-0 ${tone}`} role="img" />;
}
