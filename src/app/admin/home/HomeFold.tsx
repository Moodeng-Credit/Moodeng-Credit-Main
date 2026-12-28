'use client';

import { type ReactNode, useId, useState } from 'react';

import { ChevronDown } from 'lucide-react';

import '@/app/admin/bento/home.css';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';

// Admin → Home: a part that stays shut until somebody wants it. What is inside is only put on the page while it is
// open (a closed <details> would still load everything, and each chart reads the database), and taken off again when
// it shuts, so its live reads stop. Open or shut is remembered in this browser.

const KEY = 'moodeng.admin.home.fold.';

/** Was this fold left open? Storage can be blocked: then it is shut. */
function readOpen(id: string): boolean {
   try {
      return window.localStorage.getItem(KEY + id) === '1';
   } catch {
      return false;
   }
}

function saveOpen(id: string, open: boolean) {
   try {
      if (open) window.localStorage.setItem(KEY + id, '1');
      else window.localStorage.removeItem(KEY + id);
   } catch {
      // Not remembered, and that is all.
   }
}

export default function HomeFold({
   id,
   title,
   art,
   hint,
   startOpen,
   children
}: {
   /** Its name in storage: one per fold. */
   id: string;
   title: string;
   /** The picture before its name. */
   art: BentoIconName;
   /** One line that says what is inside, shown while it is shut. */
   hint: string;
   /** For the look check: open or shut whatever was remembered. */
   startOpen?: boolean;
   children: ReactNode;
}) {
   const [open, setOpen] = useState(() => startOpen ?? readOpen(id));
   const panel = useId();
   const toggle = () => {
      saveOpen(id, !open);
      setOpen(!open);
   };
   return (
      <section className="home-fold" data-open={open ? '' : undefined}>
         <h3>
            <button aria-controls={panel} aria-expanded={open} className="home-fold-head" onClick={toggle} type="button">
               <span className="home-fold-title">
                  <BentoIcon inline name={art} size={26} />
                  {title}
               </span>
               <span className="home-fold-hint">{open ? 'Tap to close' : hint}</span>
               <ChevronDown aria-hidden className="home-fold-arrow" size={22} strokeWidth={2.6} />
            </button>
         </h3>
         <div className="home-fold-body" hidden={!open} id={panel}>
            {open ? children : null}
         </div>
      </section>
   );
}
