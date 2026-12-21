// Moodeng's wardrobe: the pure parts (art paths, names, what each shelf card shows). No React, no CSS, so the
// dashboard hero can import the art path without pulling the bakery in.
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { WardrobeId, WardrobeState } from '@/views/pandesal/types';

/** The whole dressed Moodeng, square, feet on the bottom edge (scripts/wardrobe-art). */
export const WARDROBE_ART = (id: WardrobeId) => `/wardrobe/${id}.webp`;

export const wardrobeName = (lang: PdlLang, id: WardrobeId) => bt(lang, `w_${id}`);
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** worn = wearing it now; wear = owned, tap to wear; buy = can afford; short = not enough "to spend" yet. */
export type WardrobeCardState = 'worn' | 'wear' | 'buy' | 'short';
export type WardrobeCard = {
   id: WardrobeId;
   title: string;
   art: string;
   alt: string;
   /** null once owned: the price is not shown again. */
   price: number | null;
   state: WardrobeCardState;
   /** The one purple button's words (null = no button: worn, or short). */
   button: string | null;
   /** One plain line under the price (short: "N more to go"; worn: "Wearing"). */
   line: string | null;
   /** For the progress bar of a short card. */
   have: number;
};

export const wardrobeCards = (s: WardrobeState, lang: PdlLang): WardrobeCard[] =>
   s.items.map((it) => {
      const state: WardrobeCardState = it.worn ? 'worn' : it.owned ? 'wear' : s.spend >= it.price ? 'buy' : 'short';
      const name = wardrobeName(lang, it.id);
      return {
         id: it.id,
         title: title(name),
         art: WARDROBE_ART(it.id),
         alt: bt(lang, 'wAlt', { name }),
         price: it.owned ? null : it.price,
         state,
         button: state === 'buy' ? bt(lang, 'wGet') : state === 'wear' ? bt(lang, 'wWear') : null,
         line: state === 'worn' ? bt(lang, 'wWearing') : state === 'short' ? bt(lang, 'more', { n: it.price - s.spend }) : null,
         have: Math.min(s.spend, it.price)
      };
   });

/** The dashboard hero's dressed Moodeng: the worn outfit's art, or null (the hero is unchanged). */
export const wornOutfit = (s: WardrobeState | null | undefined, lang: PdlLang): { src: string; alt: string } | null =>
   s?.worn ? { src: WARDROBE_ART(s.worn), alt: bt(lang, 'wAlt', { name: wardrobeName(lang, s.worn) }) } : null;
