// Moodeng's room (20270101200000): the painted room at the top of her place, the things for it that Pandesal buys
// (same catalogue, ledger and request key as her outfits, and never the limit), and the trophies that only paying on
// time earns. Shown only when my_wardrobe sends the room's things; otherwise the page is what it was without it.
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { newTradeKey } from '@/views/pandesal/api';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { RollIcon } from '@/views/pandesal/art';
import { ROOM_ART, roomName, roomPieceArt, roomRows, shortList, trophies } from '@/views/pandesal/roomModel';
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import type { RoomId, RoomItem, WardrobeState } from '@/views/pandesal/types';

export type RoomState = WardrobeState & { room: RoomItem[] };

/** my_wardrobe for her place. `pending` until it answers; `room` null = no room for them (off, failed, older server). */
export const useRoom = (): { pending: boolean; room: RoomState | null } => {
   const api = usePandesalApi();
   const q = useQuery({
      queryKey: PANDESAL_KEYS.wardrobe,
      queryFn: () => api.wardrobe(),
      retry: false,
      staleTime: 30_000,
      refetchOnWindowFocus: false
   });
   return { pending: q.isPending, room: q.data?.room?.length ? { ...q.data, room: q.data.room } : null };
};

/** The scene: the room, what is hers in its own spot, the earned trophies on the wall shelf, and Moodeng (children). */
export function RoomScene({
   lang,
   items,
   best,
   fresh,
   children
}: {
   lang: PdlLang;
   items: RoomItem[];
   best: number | null;
   /** Just bought: it settles into its spot. */
   fresh: RoomId | null;
   children: ReactNode;
}) {
   const earned = best === null ? [] : trophies(best, lang).filter((t) => t.earned);
   return (
      <div className="room" role="group" aria-label={ht(lang, 'roomAlt')} data-room>
         <img className="room-bg" src={ROOM_ART('bg')} alt="" draggable={false} />
         {items
            .filter((i) => i.owned)
            .map((i) => (
               <img
                  key={i.id}
                  className={`rm rm-${i.id}${fresh === i.id ? ' in' : ''}`}
                  src={roomPieceArt(i.id)}
                  alt={roomName(lang, i.id)}
                  draggable={false}
                  data-piece={i.id}
               />
            ))}
         {earned.length ? (
            <div className="room-shelf" aria-hidden="true">
               {earned.map((t) => (
                  <img key={t.step} className={`t${t.step}`} src={t.art} alt="" draggable={false} />
               ))}
            </div>
         ) : null}
         {children}
      </div>
   );
}

/** "For her room": what can be bought. "Get it" opens the question in the same row; the yes buys. */
export function RoomList({ lang, state, onBought }: { lang: PdlLang; state: RoomState; onBought: (id: RoomId) => void }) {
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const once = useOnce();
   // Held for the visit: the row of a thing just bought stays where it was.
   const short = useRef(shortList(state.room));
   const [all, setAll] = useState(false);
   const [ask, setAsk] = useState<RoomId | null>(null);
   const [failed, setFailed] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const yes = useRef<HTMLButtonElement>(null);
   // One key per intended purchase, kept across a retry after a lost answer: it can never charge twice.
   const buyKey = useRef<{ item: RoomId; key: string } | null>(null);
   useEffect(() => {
      if (ask) yes.current?.focus({ preventScroll: true });
   }, [ask]);

   const rows = roomRows(state.room, state.spend, lang);
   const shown = all ? rows : rows.filter((r) => short.current.includes(r.id));
   const complete = state.room.every((i) => i.owned);

   const pick = (id: RoomId) => {
      setNote(null);
      setFailed(false);
      setAsk(id);
      api.event('room_pick', { item: id });
   };
   const buy = (id: RoomId) =>
      void once.run(async () => {
         setFailed(false);
         if (buyKey.current?.item !== id) buyKey.current = { item: id, key: newTradeKey() };
         const r = await api.roomBuy(id, buyKey.current.key);
         if (!r.ok && (r.reason === 'error' || r.reason === 'too_fast')) {
            setFailed(true); // same key next tap
            return;
         }
         buyKey.current = null;
         api.event('room_buy', { item: id, ok: r.ok, reason: r.ok ? null : r.reason });
         setAsk(null);
         if (!r.ok) {
            setNote(
               r.reason === 'owned'
                  ? bt(lang, 'wHave')
                  : r.reason === 'short' && r.need
                    ? bt(lang, 'more', { n: r.need })
                    : ht(lang, 'closed')
            );
            void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.wardrobe });
            return;
         }
         queryClient.setQueryData<WardrobeState | null>(PANDESAL_KEYS.wardrobe, (old) =>
            old ? { ...old, spend: r.spend, room: old.room?.map((i) => (i.id === r.item ? { ...i, owned: true } : i)) } : old
         );
         for (const key of [PANDESAL_KEYS.entry, PANDESAL_KEYS.summary, PANDESAL_KEYS.shelf, PANDESAL_KEYS.today])
            void queryClient.invalidateQueries({ queryKey: key });
         onBought(r.item);
      });

   return (
      <section className="rl" aria-labelledby="room-list" data-roomlist>
         <div className="rl-h">
            <h2 id="room-list">{ht(lang, 'roomT')}</h2>
            <span data-roomspend>{ht(lang, 'panBal', { n: state.spend })}</span>
         </div>
         {complete ? <p className="rl-full">{ht(lang, 'roomFull')}</p> : null}
         {note ? (
            <p className="rl-note" role="status">
               {note}
            </p>
         ) : null}
         {shown.length ? (
            <ul>
               {shown.map((r) => (
                  <li key={r.id} data-roomrow={r.id} data-state={r.state}>
                     <span className="rl-art">
                        <img src={ROOM_ART(r.id)} alt="" draggable={false} loading="lazy" />
                     </span>
                     {ask === r.id ? (
                        <div className="rl-ask">
                           <b>{bt(lang, 'wAsk', { name: roomName(lang, r.id), n: r.price })}</b>
                           <div>
                              <button
                                 ref={yes}
                                 type="button"
                                 className="rl-yes"
                                 disabled={once.busy}
                                 onClick={() => buy(r.id)}
                                 data-testid="room-yes"
                              >
                                 {bt(lang, once.busy ? 'busy' : 'wYes')}
                              </button>
                              <button type="button" className="rl-no" disabled={once.busy} onClick={() => setAsk(null)}>
                                 {ht(lang, 'back')}
                              </button>
                           </div>
                           {failed ? (
                              <p role="status" className="rl-note">
                                 {ht(lang, 'failed')}
                              </p>
                           ) : null}
                        </div>
                     ) : (
                        <>
                           <div className="rl-w">
                              <b>{r.title}</b>
                              {r.state === 'owned' ? null : (
                                 <span className="rl-p">
                                    <RollIcon />
                                    {r.price}
                                 </span>
                              )}
                           </div>
                           {r.state === 'buy' ? (
                              <button
                                 type="button"
                                 className="rl-get"
                                 disabled={once.busy}
                                 onClick={() => pick(r.id)}
                                 aria-label={`${ht(lang, 'roomGet')}: ${r.title}`}
                              >
                                 {ht(lang, 'roomGet')}
                              </button>
                           ) : (
                              <span className="rl-s">{r.line}</span>
                           )}
                        </>
                     )}
                  </li>
               ))}
            </ul>
         ) : null}
         {!all && !complete && shown.length < rows.length ? (
            <button type="button" className="lnk" onClick={() => setAll(true)} data-testid="room-all">
               {ht(lang, 'roomAll')}
            </button>
         ) : null}
      </section>
   );
}

/** The trophies: earned ones stand on the shelf; the next one is faint, with how to earn it. Never sold. */
export function TrophyShelf({ lang, best }: { lang: PdlLang; best: number }) {
   const list = trophies(best, lang);
   return (
      <section className="tro-s" aria-labelledby="trophy-shelf" data-trophies>
         <h2 id="trophy-shelf">{ht(lang, 'troT')}</h2>
         <ul>
            {list.map((t) => (
               <li key={t.step} className={t.earned ? '' : 'next'} data-trophy={t.step} data-earned={t.earned ? '' : undefined}>
                  <span>
                     <img className={`t${t.step}`} src={t.art} alt="" draggable={false} />
                  </span>
                  <b>{t.name}</b>
               </li>
            ))}
         </ul>
         {list.some((t) => !t.earned) ? <p>{ht(lang, 'troNext')}</p> : null}
      </section>
   );
}
