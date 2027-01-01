// my_wardrobe as the one list of things (things.ts), and buying one of them: the same calls, the same request key and the
// same question before it as ever, wherever the purchase happens.
import { useContext, useMemo, useRef, useState } from 'react';

import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';

import { newTradeKey } from '@/views/pandesal/api';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { useGoal } from '@/views/pandesal/goal';
import { addArrival } from '@/views/pandesal/moo/arrivals';
import { bt, type PdlLang } from '@/views/pandesal/strings';
import { type Thing, type ThingId, thingsOf } from '@/views/pandesal/things';
import type { RoomId, WardrobeId, WardrobeState } from '@/views/pandesal/types';

// A page drawn without a QueryClient (tests of the games): nothing is read, nothing is offered.
const idleClient = new QueryClient();

/** `things` null = not known: still loading (`pending`), switched off, or the read failed. */
export const useThings = (lang: PdlLang): { pending: boolean; things: Thing[] | null; spend: number | null } => {
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const q = useQuery(
      {
         queryKey: PANDESAL_KEYS.wardrobe,
         queryFn: () => api.wardrobe(),
         enabled: Boolean(client),
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client ?? idleClient
   );
   const s = client ? (q.data ?? null) : null;
   const things = useMemo(() => (s ? thingsOf(s, lang) : null), [s, lang]);
   return { pending: Boolean(client) && q.isPending, things, spend: s?.spend ?? null };
};

export const useBuyThing = (lang: PdlLang, onSpend?: (spend: number) => void) => {
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const once = useOnce();
   const goal = useGoal();
   const [ask, setAsk] = useState<ThingId | null>(null);
   const [bought, setBought] = useState<ThingId | null>(null);
   const [failed, setFailed] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   // One key per intended purchase, kept across a retry after a lost answer: it can never charge twice.
   const buyKey = useRef<{ item: ThingId; key: string } | null>(null);

   const patch = (fn: (old: WardrobeState) => WardrobeState) =>
      client?.setQueryData<WardrobeState | null>(PANDESAL_KEYS.wardrobe, (old) => (old ? fn(old) : old));
   const reread = (...keys: (readonly string[])[]) => keys.forEach((queryKey) => void client?.invalidateQueries({ queryKey }));

   const pick = (t: Thing) => {
      setNote(null);
      setFailed(false);
      setBought(null);
      setAsk(t.id);
      api.event(t.kind === 'room' ? 'room_pick' : 'wardrobe_pick', { item: t.id });
   };
   const back = () => {
      setAsk(null);
      setBought(null);
      setFailed(false);
   };
   const buy = (t: Thing) =>
      once.run(async () => {
         setFailed(false);
         if (buyKey.current?.item !== t.id) buyKey.current = { item: t.id, key: newTradeKey() };
         const key = buyKey.current.key;
         const r = t.kind === 'room' ? await api.roomBuy(t.id as RoomId, key) : await api.wardrobeBuy(t.id as WardrobeId, key);
         if (!r.ok && (r.reason === 'error' || r.reason === 'too_fast')) {
            setFailed(true); // same key next tap
            return;
         }
         buyKey.current = null;
         api.event(t.kind === 'room' ? 'room_buy' : 'wardrobe_buy', { item: t.id, ok: r.ok, reason: r.ok ? null : r.reason });
         if (!r.ok) {
            setAsk(null);
            setNote(
               r.reason === 'owned'
                  ? bt(lang, 'wHave')
                  : r.reason === 'short' && r.need
                    ? bt(lang, 'more', { n: r.need })
                    : bt(lang, 'closed')
            );
            reread(PANDESAL_KEYS.wardrobe);
            return;
         }
         const got = r.item;
         patch((old) => ({
            ...old,
            spend: r.spend,
            items: old.items.map((i) => (i.id === got ? { ...i, owned: true } : i)),
            ...(old.room ? { room: old.room.map((i) => (i.id === got ? { ...i, owned: true } : i)) } : {})
         }));
         if (t.kind === 'room') addArrival(got as RoomId); // it drops into her room the next time the room is seen
         if (goal.id === got) goal.set(null);
         onSpend?.(r.spend);
         reread(PANDESAL_KEYS.entry, PANDESAL_KEYS.summary, PANDESAL_KEYS.shelf, PANDESAL_KEYS.today);
         setBought(got);
      });
   /** An outfit she owns; null = no outfit. */
   const wear = (id: WardrobeId | null) =>
      once.run(async () => {
         setFailed(false);
         const r = await api.wardrobeWear(id);
         api.event('wardrobe_wear', { item: id ?? 'none', ok: r.ok });
         if (!r.ok) {
            if (r.reason === 'error' || r.reason === 'too_fast') setFailed(true);
            else reread(PANDESAL_KEYS.wardrobe);
            return;
         }
         // The same cache the dashboard hero reads: Moodeng is dressed there on the next visit, no refetch needed.
         patch((old) => ({ ...old, worn: r.worn, items: old.items.map((i) => ({ ...i, worn: i.id === r.worn })) }));
         back();
      });
   return { ask, bought, failed, note, busy: once.busy, pick, back, buy, wear };
};
