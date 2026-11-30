// "…but you got a cap!" (prototype miss_h / See my cap): one gold reward tile after a spin's result and on
// the repay paid screen, ONLY when the server says caps are on AND there is an unpeeled cap. Anything
// missing, slow or failing = nothing rendered (never a spinner, never blocks the card it sits in). When
// both the spin result and the paid screen mount one, only the spin's shows (one tile per screen).
// Gold, not purple: the screen's one main purple button stays the card's own.

import './handoff.css';

import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';

import { ASSET } from '@/views/tansan/config';
import { useTansanApi, useTansanCopy } from '@/views/tansan/context';
import type { TansanApi } from '@/views/tansan/types';

export const CAP_PATH = '/play/cap';

// one tile per screen: the highest priority mounted instance shows
const mounted = new Map<string, number>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());
const subscribe = (s: () => void) => {
   subs.add(s);
   return () => {
      subs.delete(s);
   };
};
const winner = () => {
   let best: string | null = null;
   let p = -1;
   for (const [id, pr] of mounted) if (pr > p) [best, p] = [id, pr];
   return best;
};

/** Is there a cap to peel (caps on + one unpeeled)? Its design, or null. Never throws. */
export async function capWaiting(api: TansanApi): Promise<number | null> {
   const p = await api.myPandesal();
   if (!p?.capsOn) return null;
   const c = await api.myCaps();
   return c.enabled && c.unpeeled.length ? c.unpeeled[0].design : null;
}

export default function CapHandoff({ where, lost = false, className = '' }: { where: 'spin' | 'repay'; lost?: boolean; className?: string }) {
   const api = useTansanApi();
   const { t } = useTansanCopy();
   const navigate = useNavigate();
   const id = useId();
   const [design, setDesign] = useState<number | null>(null);
   const top = useSyncExternalStore(subscribe, winner, winner);

   useEffect(() => {
      let live = true;
      capWaiting(api)
         .then((d) => live && setDesign(d))
         .catch(() => undefined);
      return () => {
         live = false;
      };
   }, [api]);

   useEffect(() => {
      if (design == null) return;
      mounted.set(id, where === 'spin' ? 2 : 1);
      emit();
      return () => {
         mounted.delete(id);
         emit();
      };
   }, [design, id, where]);

   if (design == null || top !== id) return null;
   const i = Math.max(0, design - 1);
   const hue = [0, 55, 100, 262][i % 4];
   const emb = ['roll', 'pin', 'foot', 'trophy', 'f-mango'][Math.floor(i / 4) % 5];
   return (
      <div className={`tsh ${className}`} data-i18n-skip="" data-testid="cap-handoff">
         <button
            type="button"
            className="handoff"
            onClick={() => {
               api.event('cap_handoff', { where, lost });
               navigate(CAP_PATH);
            }}
         >
            <span className="hc" aria-hidden="true">
               <img className="c" src={ASSET('cap-front.webp')} alt="" style={{ filter: `hue-rotate(${hue}deg)` }} />
               <img className="e" src={ASSET(`${emb}.webp`)} alt="" />
            </span>
            <span className="tx">
               <b>{lost ? t('missH') : t('gotCap')}</b>
               <small>{t('missL')}</small>
            </span>
            <i>{t('seeCap')}</i>
         </button>
      </div>
   );
}
