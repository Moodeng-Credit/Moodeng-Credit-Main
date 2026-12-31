// Moodeng's wardrobe in the bakery (switch 'wardrobe', 20261201203000): eight outfits bought once with "to spend"
// and kept for good, one worn at a time (or none). It never touches the limit and says so. Renders NOTHING while
// loading, when the read fails, or when the switch is off: the bakery is then exactly what it was.
// One purple button per card; the buy has a confirm step; the worn outfit shows on the dashboard hero.
import { useEffect, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { newTradeKey } from '@/views/pandesal/api';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { RollIcon } from '@/views/pandesal/art';
import { WARDROBE_HASH } from '@/views/pandesal/entry';
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { WardrobeId, WardrobeState } from '@/views/pandesal/types';
import { WARDROBE_ART, wardrobeCards, wardrobeName } from '@/views/pandesal/wardrobe';

export function WardrobeShelf({ lang, onSpend }: { lang: PdlLang; onSpend: (spend: number) => void }) {
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const once = useOnce();
   const q = useQuery({
      queryKey: PANDESAL_KEYS.wardrobe,
      queryFn: () => api.wardrobe(),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false
   });
   const [ask, setAsk] = useState<WardrobeId | null>(null);
   const [bought, setBought] = useState<WardrobeId | null>(null);
   const [failed, setFailed] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   // One key per intended purchase, kept across a retry after a lost answer: it can never charge twice.
   const buyKey = useRef<{ item: WardrobeId; key: string } | null>(null);
   const top = useRef<HTMLElement>(null);
   const s = q.data ?? null;
   // Opened from her place ("Moodeng's wardrobe"): start here, not at the top of the bakery.
   const ready = Boolean(s);
   useEffect(() => {
      if (ready && window.location.hash === `#${WARDROBE_HASH}`) top.current?.scrollIntoView?.();
   }, [ready]);
   if (!s) return null;

   const patch = (fn: (old: WardrobeState) => WardrobeState) =>
      queryClient.setQueryData<WardrobeState | null>(PANDESAL_KEYS.wardrobe, (old) => (old ? fn(old) : old));
   const refresh = () => void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.wardrobe });
   const back = () => {
      setAsk(null);
      setBought(null);
      setFailed(false);
   };
   const open = (id: WardrobeId) => {
      setNote(null);
      setFailed(false);
      setBought(null);
      setAsk(id);
      api.event('wardrobe_pick', { item: id });
      if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView();
   };

   const wear = (id: WardrobeId | null) =>
      void once.run(async () => {
         setFailed(false);
         const r = await api.wardrobeWear(id);
         api.event('wardrobe_wear', { item: id ?? 'none', ok: r.ok });
         if (!r.ok) {
            if (r.reason === 'error' || r.reason === 'too_fast') setFailed(true);
            else refresh();
            return;
         }
         // The same cache the dashboard hero reads: Moodeng is dressed there on the next visit, no refetch needed.
         patch((old) => ({ ...old, worn: r.worn, items: old.items.map((i) => ({ ...i, worn: i.id === r.worn })) }));
         back();
      });

   const buy = (id: WardrobeId) =>
      void once.run(async () => {
         setFailed(false);
         if (!buyKey.current || buyKey.current.item !== id) buyKey.current = { item: id, key: newTradeKey() };
         const r = await api.wardrobeBuy(id, buyKey.current.key);
         if (!r.ok && (r.reason === 'error' || r.reason === 'too_fast')) {
            setFailed(true); // same key next tap
            return;
         }
         buyKey.current = null;
         api.event('wardrobe_buy', { item: id, ok: r.ok, reason: r.ok ? null : r.reason });
         if (!r.ok) {
            setAsk(null);
            setNote(
               r.reason === 'owned'
                  ? bt(lang, 'wHave')
                  : r.reason === 'short' && r.need
                    ? bt(lang, 'more', { n: r.need })
                    : bt(lang, 'closed')
            );
            refresh();
            return;
         }
         patch((old) => ({ ...old, spend: r.spend, items: old.items.map((i) => (i.id === r.item ? { ...i, owned: true } : i)) }));
         onSpend(r.spend);
         void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
         setBought(r.item);
      });

   const item = ask ? s.items.find((i) => i.id === ask) : undefined;
   return (
      <section className="ward" data-wardrobe ref={top}>
         <div className="sh-t">{bt(lang, 'wTitle')}</div>
         <p className="w-line">{bt(lang, 'wLine')}</p>
         {ask && item ? (
            <div className="plank w-ask" data-wask={ask} data-done={bought ? '' : undefined}>
               <img className="w-big" src={WARDROBE_ART(ask)} alt={bt(lang, 'wAlt', { name: wardrobeName(lang, ask) })} draggable={false} />
               {bought ? (
                  <>
                     <div className="sum">{bt(lang, 'wMine')}</div>
                     <button type="button" className="go" disabled={once.busy} onClick={() => wear(ask)} data-testid="wardrobe-wear-now">
                        <span>{once.busy ? bt(lang, 'busy') : bt(lang, 'wWearNow')}</span>
                     </button>
                  </>
               ) : (
                  <>
                     <div className="sum" data-wq>
                        {bt(lang, 'wAsk', { name: wardrobeName(lang, ask), n: item.price })}
                     </div>
                     <p className="w-keep">{bt(lang, 'wKeep')}</p>
                     <button type="button" className="go" disabled={once.busy} onClick={() => buy(ask)} data-testid="wardrobe-yes">
                        <span>{once.busy ? bt(lang, 'busy') : bt(lang, 'wYes')}</span>
                     </button>
                  </>
               )}
               {failed ? (
                  <p className="fail" role="status">
                     {bt(lang, 'failed')}
                  </p>
               ) : null}
               <button type="button" className="lnk" onClick={back}>
                  {bt(lang, 'back')}
               </button>
            </div>
         ) : (
            <>
               {note ? (
                  <div className="note" role="status" data-wnote>
                     {note}
                  </div>
               ) : null}
               <div className="w-grid">
                  {wardrobeCards(s, lang).map((c) => (
                     <div key={c.id} className={`plank w-card ${c.state}`} data-ward={c.id} data-state={c.state}>
                        <img className="w-art" src={c.art} alt={c.alt} draggable={false} loading="lazy" />
                        <div className="nm">{c.title}</div>
                        {c.price !== null ? (
                           <span className="price">
                              <RollIcon />
                              {c.price}
                           </span>
                        ) : null}
                        {c.line ? <div className="w-note">{c.line}</div> : null}
                        {c.state === 'short' && c.price ? (
                           <div className="gbar" aria-hidden="true">
                              <i style={{ width: `${Math.round((c.have / c.price) * 100)}%` }} />
                           </div>
                        ) : null}
                        {c.button ? (
                           <button
                              type="button"
                              className="go"
                              disabled={once.busy}
                              data-wbtn={c.state}
                              onClick={() => (c.state === 'buy' ? open(c.id) : wear(c.id))}
                           >
                              <span>{c.button}</span>
                           </button>
                        ) : null}
                     </div>
                  ))}
               </div>
               {s.worn ? (
                  <button type="button" className="lnk" disabled={once.busy} onClick={() => wear(null)} data-testid="wardrobe-none">
                     {bt(lang, 'wNone')}
                  </button>
               ) : null}
               {failed ? (
                  <p className="fail" role="status">
                     {bt(lang, 'failed')}
                  </p>
               ) : null}
            </>
         )}
      </section>
   );
}
