// The dressing room's state: one read (my_dress), what she wears (changed at once, saved after), buying, opening a box, her name.
import { useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { newTradeKey } from '@/views/pandesal/api';
import { PANDESAL_KEYS, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { cleanName, clothesOf, nameOk, newlyOwned, pieceOf, slotOf, wearSaver } from '@/views/pandesal/dress/model';
import type { DressPiece, DressSlot, DressState, DressWorn } from '@/views/pandesal/types';

export type Won = { piece: string } | { points: number };

export const useDress = () => {
   const api = usePandesalApi();
   const client = useQueryClient();
   const saver = useRef<ReturnType<typeof wearSaver> | null>(null);
   const readPage = async () => {
      const d = (await api.dress?.()) ?? null;
      // (read again while she is being dressed: what was tapped here counts, its saving is on the way)
      return d && saver.current ? { ...d, worn: saver.current.wanted() } : d;
   };
   const q = useQuery({
      queryKey: PANDESAL_KEYS.dress,
      queryFn: () => readPage(),
      retry: false,
      staleTime: 30_000,
      refetchOnWindowFocus: false
   });
   const s = q.data ?? null;
   const patch = (fn: (old: DressState) => DressState) =>
      client.setQueryData<DressState | null>(PANDESAL_KEYS.dress, (old) => (old ? fn(old) : old));
   const reread = (...keys: (readonly string[])[]) => keys.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
   const spent = () =>
      reread(
         PANDESAL_KEYS.entry,
         PANDESAL_KEYS.summary,
         PANDESAL_KEYS.shelf,
         PANDESAL_KEYS.today,
         PANDESAL_KEYS.wardrobe,
         PANDESAL_KEYS.hub
      );

   const [failed, setFailed] = useState<'wear' | 'buy' | 'box' | 'name' | null>(null);
   const buying = useOnce();
   const boxing = useOnce();
   const naming = useOnce();
   const sharing = useOnce();

   // ── what she wears ──
   const wearNow = (next: DressWorn) => {
      patch((old) => ({ ...old, worn: next }));
      // the dashboard and the tile show her like this at once
      client.setQueryData(PANDESAL_KEYS.dressLook, clothesOf(next));
   };
   const want = (next: DressWorn) => {
      if (!s) return;
      saver.current ??= wearSaver(api, s.worn, {
         saved: () => undefined,
         fail: (back) => {
            wearNow(back);
            setFailed('wear');
         }
      });
      setFailed(null);
      wearNow(next);
      void saver.current.want(next);
   };
   /** One place; null = bare. The other places stay as they are. */
   const wear = (slot: DressSlot, piece: string | null) => {
      const next = { ...(saver.current?.wanted() ?? s?.worn ?? {}) };
      if (piece) next[slot] = piece;
      else delete next[slot];
      want(next);
      api.event('dress_wear', { item: piece ?? 'none', from: slot });
   };

   // ── buying: one key per intended purchase, kept across a retry after a lost answer, so it can never charge twice ──
   const buyKey = useRef<{ piece: string; key: string } | null>(null);
   const buy = (p: DressPiece, as: string = p.id): Promise<boolean | undefined> =>
      buying.run(async () => {
         setFailed(null);
         if (buyKey.current?.piece !== p.id) buyKey.current = { piece: p.id, key: newTradeKey() };
         const r = (await api.dressBuy?.(p.id, buyKey.current.key)) ?? { ok: false as const, reason: 'error' as const, need: null };
         if (!r.ok && (r.reason === 'error' || r.reason === 'too_fast')) {
            setFailed('buy'); // same key next tap
            return false;
         }
         buyKey.current = null;
         api.event('dress_buy', { item: p.id, ok: r.ok, reason: r.ok ? null : r.reason });
         if (!r.ok) {
            setFailed('buy');
            reread(PANDESAL_KEYS.dress);
            return false;
         }
         patch((old) => ({ ...old, spend: r.spend, pieces: old.pieces.map((i) => (i.id === r.piece ? { ...i, owned: true } : i)) }));
         wear(slotOf(r.piece), pieceOf(as) === r.piece ? as : r.piece); // she has it on already, in this colour: now it stays
         spent();
         return true;
      });

   // ── a prize box ──
   const openBox = (): Promise<Won | null | undefined> =>
      boxing.run(async () => {
         setFailed(null);
         const before = s;
         const r = (await api.dressBox?.()) ?? { ok: false as const, reason: 'error' as const };
         api.event('dress_box', { ok: r.ok, item: r.ok ? (r.piece ?? 'points') : null, reason: r.ok ? null : r.reason });
         if (r.ok) {
            patch((old) => ({
               ...old,
               spend: r.spend,
               boxes: { ...old.boxes, waiting: r.waiting },
               pieces: old.pieces.map((i) => (i.id === r.piece ? { ...i, owned: true } : i))
            }));
            if (r.points) spent();
            return r.piece ? { piece: r.piece } : { points: r.points };
         }
         // The answer got lost, or another phone was faster: what is hers now says whether this box was opened.
         const after = (await api.dress?.()) ?? null;
         if (after) {
            client.setQueryData(PANDESAL_KEYS.dress, { ...after, worn: saver.current?.wanted() ?? after.worn });
            const piece = before && after.boxes.waiting < before.boxes.waiting ? newlyOwned(before, after) : null;
            if (piece) return { piece };
         }
         setFailed('box');
         return null;
      });

   // ── her picture was shared: the server pays at most once a week ──
   const share = (): Promise<number | undefined> =>
      sharing.run(async () => {
         const r = (await api.dressShare?.()) ?? { ok: false as const, reason: 'error' as const };
         api.event('dress_share', { ok: r.ok, amount: r.ok ? r.paid : 0, reason: r.ok ? null : r.reason });
         if (!r.ok || !r.paid) {
            reread(PANDESAL_KEYS.dress);
            return 0;
         }
         patch((old) => ({ ...old, spend: r.spend ?? old.spend + r.paid, share: { amount: r.paid, done: true } }));
         spent();
         return r.paid;
      });

   /** 'bad' = not a name (the line says the rule); false = not saved. */
   const rename = (raw: string): Promise<true | false | 'bad' | undefined> =>
      naming.run(async () => {
         setFailed(null);
         const name = cleanName(raw);
         if (!nameOk(name)) return 'bad';
         const r = (await api.dressName?.(name)) ?? { ok: false as const, reason: 'error' as const };
         if (r.ok) {
            patch((old) => ({ ...old, name: r.name }));
            return true;
         }
         if (r.reason === 'bad_name') return 'bad';
         setFailed('name');
         return false;
      });

   return {
      pending: q.isPending,
      s,
      failed,
      clear: () => setFailed(null),
      wear,
      want,
      buy,
      openBox,
      share,
      rename,
      setSpend: (spend: number) => patch((old) => ({ ...old, spend })),
      busy: { buy: buying.busy, box: boxing.busy, name: naming.busy }
   };
};
