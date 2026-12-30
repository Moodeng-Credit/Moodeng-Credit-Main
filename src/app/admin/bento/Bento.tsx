'use client';

import { Fragment, type ReactNode, useState } from 'react';

import { CircleAlert, CircleCheck, CircleX, Clock } from 'lucide-react';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import '@/app/admin/bento/bento.css';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// The small pieces every bento page of the admin is made of. The look itself is in bento.css.

export type BentoTone = 'good' | 'warn' | 'bad' | 'plain';
const ICON = { good: CircleCheck, warn: CircleAlert, bad: CircleX, plain: Clock } as const;

/** What state something is in: an icon and words, so the colour is never the only sign. */
export function BentoState({
   tone,
   pill = false,
   className = '',
   children
}: {
   tone: BentoTone;
   pill?: boolean;
   className?: string;
   children: ReactNode;
}) {
   const Icon = ICON[tone];
   return (
      <span className={`bento-state ${className}`} data-tone={tone} data-pill={pill ? '' : undefined}>
         <Icon aria-hidden strokeWidth={2.6} />
         <span className="min-w-0">{children}</span>
      </span>
   );
}

/** "@ana" gives A: the sign in front is not a letter. */
const firstLetter = (name: string): string => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();

/** Their picture: a still of their intro video, else a photo they took, else their sign-in picture, else their initial. */
type PhotoProps = {
   face?: AdminCallFace | null;
   name: string;
   className?: string;
   /** Whose face it is. With it, a tap on the face opens their page, like the name beside it. Leave it out inside a button. */
   userId?: string | null;
   /** The list the face sits on, so their page can go back to it. */
   trail?: PersonLinkTrail;
};

export function BentoPhoto({ face, name, className = '', userId, trail }: PhotoProps) {
   const [broken, setBroken] = useState<readonly string[]>([]);
   const failed = (url: string) => setBroken((all) => [...all, url]);
   const clip = face?.clip && !broken.includes(face.clip) ? face.clip : null;
   const still = [face?.photos[0]?.url, face?.avatar].find((url) => url && !broken.includes(url));
   const picture = clip ? (
      // #t=0.5 shows a frame half a second in instead of a black first frame.
      <video src={`${clip}#t=0.5`} muted playsInline preload="metadata" tabIndex={-1} onError={() => failed(clip)} />
   ) : still ? (
      <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => failed(still)} />
   ) : (
      firstLetter(name)
   );
   if (userId)
      return (
         <PersonLink className={`bento-photo ${className}`} title={`Open everything about ${name}`} trail={trail} twin userId={userId}>
            {picture}
         </PersonLink>
      );
   return (
      <span className={`bento-photo ${className}`} aria-hidden="true">
         {picture}
      </span>
   );
}

/** Text in the title font that may hold a peso sign, which that font does not have. */
export function Peso({ children }: { children: string }) {
   return children.split('₱').map((part, i) => (
      // The parts never move, so their place is a good key.
      <Fragment key={i}>
         {i ? <span className="bento-peso">₱</span> : null}
         {part}
      </Fragment>
   ));
}
