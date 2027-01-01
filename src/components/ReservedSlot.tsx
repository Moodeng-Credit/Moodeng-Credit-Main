import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

// Cards that ask the server first render nothing, then push everything under them down when the answer lands.
// A ReservedSlot remembers, per person on this device, how tall its card was last time and keeps that much room
// free until the card shows (or RESERVE_CAP_MS passes). The card itself is never held back.
// Only heights are stored, under neutral slot names ("home-3"): never what a card said.

/** How long an empty slot keeps its room when the card doesn't come. */
export const RESERVE_CAP_MS = 4_000;
/** Taller than any card: a broken stored value must not leave a hole in the page. */
const MAX_HEIGHT = 900;

const keyOf = (userId: string) => `moodeng:slot-heights:${userId}`;

const readAll = (userId: string): Record<string, unknown> => {
   try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '{}');
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
   } catch {
      return {};
   }
};

/** The height remembered for this person's slot on this device; 0 = nothing remembered. */
export const readSlotHeight = (userId: string | null | undefined, slot: string): number => {
   if (!userId) return 0;
   const height = readAll(userId)[slot];
   return typeof height === 'number' && height > 0 && height <= MAX_HEIGHT ? height : 0;
};

/** Remember a slot's height; 0 forgets it (the card is gone). */
export const writeSlotHeight = (userId: string | null | undefined, slot: string, height: number) => {
   if (!userId) return;
   const rounded = Math.round(height);
   if (rounded === readSlotHeight(userId, slot)) return;
   const all = readAll(userId);
   if (rounded > 0) all[slot] = rounded;
   else delete all[slot];
   try {
      window.localStorage.setItem(keyOf(userId), JSON.stringify(all));
   } catch {
      // Storage blocked: nothing is kept free next time, as before.
   }
};

interface ReservedSlotProps {
   /** A neutral name, unique on the device: it is stored. */
   slot: string;
   /** Null = keep no room and remember nothing (previews). */
   userId: string | null | undefined;
   children: ReactNode;
   className?: string;
   /** The room to keep the first time on this phone, when the card is almost sure to come. */
   guess?: number;
}

export default function ReservedSlot(props: ReservedSlotProps) {
   // Another person on this phone starts clean.
   return <Slot key={props.userId ?? ''} {...props} />;
}

function Slot({ slot, userId, children, className = '', guess = 0 }: ReservedSlotProps) {
   const ref = useRef<HTMLDivElement>(null);
   const [reserved, setReserved] = useState(() => readSlotHeight(userId, slot) || (userId ? guess : 0));

   useLayoutEffect(() => {
      const element = ref.current;
      if (!element || !userId) return undefined;
      let shown = false;
      // Opened by them (a form, a "why"): that height is not the card's usual one.
      let touched = false;
      const remember = () => {
         if (shown && !touched) writeSlotHeight(userId, slot, element.offsetHeight);
      };
      const look = () => {
         if (shown) {
            if (element.childElementCount) return;
            shown = false;
            writeSlotHeight(userId, slot, 0);
            return;
         }
         if (![...element.children].some((child) => child instanceof HTMLElement && child.offsetHeight > 0)) return;
         shown = true;
         setReserved(0);
      };
      look();
      const mutations = new MutationObserver(look);
      mutations.observe(element, { childList: true, subtree: true });
      const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(remember);
      sizes?.observe(element);
      const onTouch = () => {
         touched = true;
      };
      element.addEventListener('pointerdown', onTouch);
      const timer = window.setTimeout(() => {
         look();
         if (shown) return;
         // It didn't come this time: give the room back, and don't keep it next time.
         setReserved(0);
         writeSlotHeight(userId, slot, 0);
      }, RESERVE_CAP_MS);
      return () => {
         mutations.disconnect();
         sizes?.disconnect();
         element.removeEventListener('pointerdown', onTouch);
         window.clearTimeout(timer);
      };
   }, [slot, userId]);

   return (
      <div
         ref={ref}
         data-reserved-slot={slot}
         className={`flex flex-col gap-4 ${reserved ? '' : 'empty:hidden'} ${className}`.replace(/\s+/g, ' ').trim()}
         style={reserved ? { minHeight: reserved } : undefined}
      >
         {children}
      </div>
   );
}
