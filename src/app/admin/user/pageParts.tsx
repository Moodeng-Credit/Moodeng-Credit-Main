import type { ReactNode } from 'react';

import { Circle, CircleCheck, type LucideIcon, OctagonAlert, TriangleAlert } from 'lucide-react';

// The few shapes the person page and the call page are built from. One card look, one heading size, one way to show a
// state. Colour means something: green is done or proven, amber is worth a look, red is a stop. Nothing else is coloured.

export const CARD = 'rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5';
export const LINK =
   'inline-flex items-center gap-1 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';
export const BUTTON =
   'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6b55f7] disabled:opacity-60';

// Edge to edge from inside the page's centred column (the same trick as the sticky page links).
const FULL = 'mx-[calc(50%-50vw)] px-[calc(50vw-50%)]';
/** What a section's ground says: open = evidence to weigh, sheet = facts on record, band = our side (what we set, checked and told the team). */
const SURFACE = { open: '', sheet: `${FULL} bg-[#1c0a3a]`, band: `${FULL} bg-[#241044]` } as const;

/** One part of the person page: what it answers in a title and a line, on the ground that says what kind of thing it is. */
export function Section({
   id,
   title,
   description,
   icon: Icon,
   kind,
   first = false,
   children
}: {
   id: string;
   title: string;
   description: string;
   icon: LucideIcon;
   kind: keyof typeof SURFACE;
   first?: boolean;
   children: ReactNode;
}) {
   return (
      <section
         aria-labelledby={`${id}-title`}
         className={`scroll-mt-12 pb-12 ${first ? 'pt-8' : 'border-t border-[#3d1f6e] pt-10'} ${SURFACE[kind]}`}
         data-surface={kind}
         id={id}
      >
         <header className="mb-6 flex items-start gap-3">
            <Icon aria-hidden="true" className="mt-[3px] size-[22px] shrink-0 text-white" />
            <div className="min-w-0">
               <h2 className="text-balance text-[22px] font-bold leading-7 tracking-[-0.01em] text-white" id={`${id}-title`}>
                  {title}
               </h2>
               <p className="mt-0.5 max-w-[68ch] text-pretty text-sm text-[#cfc6dd]">{description}</p>
            </div>
         </header>
         {children}
      </section>
   );
}

export type Tone = 'default' | 'good' | 'warn' | 'bad';

export function Card({
   id,
   title,
   children,
   right,
   flat = false,
   className = ''
}: {
   id?: string;
   title: string;
   children: ReactNode;
   right?: ReactNode;
   /** On a sheet section: no card, a title with a line under it. */
   flat?: boolean;
   className?: string;
}) {
   return (
      <section className={`${flat ? 'min-w-0' : CARD} scroll-mt-16 ${className}`} id={id}>
         <div
            className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 ${flat ? 'mb-1 border-b border-[#3d1f6e] pb-2' : 'mb-3'}`}
         >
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
export function Pill({
   children,
   tone = 'default',
   href
}: {
   children: ReactNode;
   tone?: Tone;
   /** The part of this page that has all of it, as "#loans". */
   href?: string;
}) {
   const look = `inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold first-letter:uppercase ${PILL[tone]}`;
   if (href)
      return (
         <a
            className={`${look} no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]`}
            href={href}
         >
            {children}
         </a>
      );
   return <span className={look}>{children}</span>;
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
