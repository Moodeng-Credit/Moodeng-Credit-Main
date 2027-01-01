// Moodeng's wardrobe: the pure parts (art paths, names, what she wears; the shelf itself is things.ts). No React, no CSS, so the
// dashboard hero can import the art path without pulling the bakery in.
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { WardrobeId, WardrobeState } from '@/views/pandesal/types';

/** The whole dressed Moodeng, square, feet on the bottom edge (scripts/wardrobe-art). */
export const WARDROBE_ART = (id: WardrobeId) => `/wardrobe/${id}.webp`;

export const wardrobeName = (lang: PdlLang, id: WardrobeId) => bt(lang, `w_${id}`);

/** The dashboard hero's dressed Moodeng: the worn outfit's art, or null (the hero is unchanged). */
export const wornOutfit = (s: WardrobeState | null | undefined, lang: PdlLang): { src: string; alt: string } | null =>
   s?.worn ? { src: WARDROBE_ART(s.worn), alt: bt(lang, 'wAlt', { name: wardrobeName(lang, s.worn) }) } : null;
