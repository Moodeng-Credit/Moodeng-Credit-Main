// Everything Pandesal can get, outfits and things for her room in ONE list: what each screen shows of it, in which order,
// and the line after a payout. Pure: no React, no CSS, no network. Prices, who owns what and what is sold today are the
// server's (my_wardrobe); nothing here changes them.
import { ROOM_ART, roomName } from '@/views/pandesal/roomModel';
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { RoomId, WardrobeId, WardrobeState } from '@/views/pandesal/types';
import { WARDROBE_ART, wardrobeName } from '@/views/pandesal/wardrobe';
import { rushText } from '@/views/tansan/rush/strings';

export type ThingId = RoomId | WardrobeId;
export type Thing = {
   id: ThingId;
   kind: 'room' | 'hat';
   /** As it stands in a sentence: "watering can". */
   name: string;
   title: string;
   art: string;
   /** What the picture shows, for a screen reader. */
   alt: string;
   /** 0 for a gift. */
   price: number;
   owned: boolean;
   worn: boolean;
   /** "A gift at Morning Rush level 10": it has no price and no button. */
   gift: string | null;
   /** The gift's Morning Rush level; 0 = not a gift. */
   level: number;
   /** "Only in January". */
   only: string | null;
};

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The month's line by the last day it is sold. A month without words yet says nothing. */
export const onlyLine = (until: string | undefined, lang: PdlLang): string | null =>
   until && until.slice(5, 7) === '01' ? bt(lang, 'onlyJan') : null;

/** Cheapest first; the gifts last, in the order of their levels. At one price the server's order stays. */
export const thingsOf = (s: WardrobeState, lang: PdlLang): Thing[] => {
   const room = (s.room ?? []).map((i): Thing => {
      const name = roomName(lang, i.id);
      return {
         id: i.id,
         kind: 'room',
         name,
         title: title(name),
         art: ROOM_ART(i.id),
         alt: title(name),
         price: i.price,
         owned: i.owned,
         worn: false,
         gift: i.gift ? rushText(lang, 'giftAt', { n: i.gift }) : null,
         only: onlyLine(i.until, lang),
         level: i.gift ?? 0
      };
   });
   const hats = s.items.map((i): Thing => {
      const name = wardrobeName(lang, i.id);
      return {
         id: i.id,
         kind: 'hat',
         name,
         title: title(name),
         art: WARDROBE_ART(i.id),
         alt: bt(lang, 'wAlt', { name }),
         price: i.price,
         owned: i.owned,
         worn: i.worn,
         gift: null,
         only: null,
         level: 0
      };
   });
   return [...room, ...hats].sort((a, b) => a.level - b.level || a.price - b.price);
};

const toBuy = (things: Thing[]) => things.filter((t) => !t.owned && !t.gift);

/** Her goal as a thing she can still save for; null when it is hers already, or no longer sold. */
export const goalThing = (things: Thing[], id: string | null): Thing | null => toBuy(things).find((t) => t.id === id) ?? null;

export type GetView = {
   /** She can have these now. */
   now: Thing[];
   /** The one to save for: her goal, else the nearest thing she cannot afford yet. */
   next: { thing: Thing; more: number; goal: boolean } | null;
   gifts: Thing[];
   /** Nothing is left to buy. */
   complete: boolean;
};
export const getView = (things: Thing[], have: number, goalId: string | null): GetView => {
   const buy = toBuy(things);
   const goal = goalThing(things, goalId);
   const next = goal && goal.price > have ? goal : buy.find((t) => t.price > have);
   return {
      now: buy.filter((t) => t.price <= have),
      next: next ? { thing: next, more: next.price - have, goal: next.id === goal?.id } : null,
      gifts: things.filter((t) => t.gift && !t.owned),
      complete: buy.length === 0
   };
};

/** The bakery: what she can have, then what is still to save for (the gifts last), then what is hers. */
export const bakeryView = (things: Thing[], have: number) => {
   const v = getView(things, have, null);
   return {
      now: v.now,
      later: [...toBuy(things).filter((t) => t.price > have), ...v.gifts],
      hats: things.filter((t) => t.owned && t.kind === 'hat'),
      room: things.filter((t) => t.owned && t.kind === 'room')
   };
};

/** After a payout: about her goal, else about the cheapest thing she does not own. Null for someone who has everything. */
export const nearestThing = (things: Thing[], have: number, goalId: string | null): { thing: Thing; more: number } | null => {
   const thing = goalThing(things, goalId) ?? toBuy(things)[0];
   return thing ? { thing, more: Math.max(0, thing.price - have) } : null;
};
export const nearestLine = (n: { thing: Thing; more: number }, lang: PdlLang): string =>
   n.more > 0 ? bt(lang, 'moreFor', { n: n.more, thing: n.thing.name }) : bt(lang, 'canGet', { thing: n.thing.name });
