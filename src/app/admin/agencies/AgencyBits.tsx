import { type ReactNode, useState } from 'react';

import type { NoteTone } from '@/app/admin/agencies/agenciesModel';
import { FIELD, useAgencyActions } from '@/app/admin/agencies/agencyActions';
import { BUTTON } from '@/app/admin/user/pageParts';

// Small shapes shared by the parts of Admin → Agencies. Only colours other admin pages already use, so the light
// look covers them; every button is at least 44px high for phones.

const BTN = `${BUTTON} !min-h-[44px] bg-transparent`;
const MAIN_BTN =
   'inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#8336f0] px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50';

export function Button({
   children,
   onClick,
   main = false,
   disabled = false,
   expanded
}: {
   children: ReactNode;
   onClick: () => void;
   main?: boolean;
   disabled?: boolean;
   expanded?: boolean;
}) {
   const { busy } = useAgencyActions();
   return (
      <button aria-expanded={expanded} className={main ? MAIN_BTN : BTN} disabled={busy || disabled} onClick={onClick} type="button">
         {children}
      </button>
   );
}

/** The answer to the last action in one place (a company, a person, a list). */
export function PlaceNote({ place }: { place: string }) {
   const note = useAgencyActions().notes[place];
   if (!note) return null;
   const tone: Record<NoteTone, string> = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-300' };
   return (
      <p className={`mt-2 break-words text-sm font-semibold ${tone[note.tone]}`} role={note.tone === 'bad' ? 'alert' : 'status'}>
         {note.text}
      </p>
   );
}

export function Labelled({ label, children }: { label: string; children: ReactNode }) {
   return (
      <label className="block min-w-0 text-sm font-semibold text-[#cfc6dd]">
         {label}
         {children}
      </label>
   );
}

/** "Are you sure" in one line, with its two buttons. */
export function ConfirmStep({ ask, yes, onYes, onNo }: { ask: string; yes: string; onYes: () => void; onNo: () => void }) {
   return (
      <div className="mt-3 w-full">
         <p className="text-sm font-semibold text-white">{ask}</p>
         <div className="mt-2 flex flex-wrap gap-2">
            <Button main onClick={onYes}>
               {yes}
            </Button>
            <Button onClick={onNo}>Cancel</Button>
         </div>
      </div>
   );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
   const [said, setSaid] = useState<string | null>(null);
   const copy = async () => {
      try {
         await navigator.clipboard.writeText(text);
         setSaid('Copied');
      } catch {
         setSaid('Could not copy');
      }
      window.setTimeout(() => setSaid(null), 2000);
   };
   return (
      <button aria-live="polite" className={BTN} onClick={() => void copy()} type="button">
         {said ?? label}
      </button>
   );
}

/** One or two pay days of the month. '' = none. */
export function PaydayPicker({ picks, onChange }: { picks: [string, string]; onChange: (picks: [string, string]) => void }) {
   const select = (index: 0 | 1, label: string) => (
      <Labelled label={label}>
         <select
            className={FIELD}
            onChange={(e) => onChange(index === 0 ? [e.target.value, picks[1]] : [picks[0], e.target.value])}
            value={picks[index]}
         >
            <option value="">None</option>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
               <option key={d} value={d}>
                  {d === 31 ? 'Last day' : d}
               </option>
            ))}
         </select>
      </Labelled>
   );
   return (
      <div className="grid grid-cols-2 gap-3">
         {select(0, 'Pay day')}
         {select(1, 'Second pay day')}
      </div>
   );
}

export function Section({ title, count, right, children }: { title: string; count?: number; right?: ReactNode; children: ReactNode }) {
   return (
      <section className="space-y-3">
         <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xl font-bold text-white">
               {title} {count ? <span className="text-[#a89bb8]">{count}</span> : null}
            </h3>
            {right}
         </div>
         {children}
      </section>
   );
}

/** The first few of a long list, and one button for the rest. */
export function FirstFew<T>({ items, first, children }: { items: T[]; first: number; children: (shown: T[]) => ReactNode }) {
   const [all, setAll] = useState(false);
   return (
      <>
         {children(all ? items : items.slice(0, first))}
         {!all && items.length > first ? (
            <button className={`${BTN} mt-3`} onClick={() => setAll(true)} type="button">
               Show all {items.length}
            </button>
         ) : null}
      </>
   );
}
