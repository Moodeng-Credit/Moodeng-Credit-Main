// The dressing room's rules, without React: what she wears, in which order it is drawn, how a piece is got, and saving.
import { COLOURS, POSE_IDS } from '@/views/pandesal/dress/colours';
import { CANVAS, DOLL, type Layer, LAYERS, TOES } from '@/views/pandesal/dress/layers';
import { type DressKey, dt } from '@/views/pandesal/dress/strings';
import type { PdlLang } from '@/views/pandesal/strings';
import type { DressPiece, DressPlace, DressSlot, DressState, DressWearResult, DressWorn, PandesalApi } from '@/views/pandesal/types';
import { DRESS_SLOTS, WEAR_SLOTS } from '@/views/pandesal/types';

export const DRESS_ART = (file: string) => `/pandesal/dress/${file}.webp`;
export const slotOf = (id: string) => id.slice(0, id.indexOf('-')) as DressSlot;
/** `top-ph_kimona.blue`: the piece, and the colour (null = its own). */
export const pieceOf = (id: string) => id.split('.')[0];
export const colourOf = (id: string): string | null => id.split('.')[1] ?? null;
export const inColour = (id: string, colour: string | null) => (colour ? `${pieceOf(id)}.${colour}` : pieceOf(id));
export const pieceName = (lang: PdlLang, id: string) => dt(lang, pieceOf(id).slice(id.indexOf('-') + 1) as DressKey);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Her clothes without the pose, which is for the photo booth: a pose alone dresses nobody. */
export const clothesOf = (worn: DressWorn): DressWorn => {
   const out = { ...worn };
   delete out.pose;
   return out;
};

/** What is drawn: what she wears with the piece she is only trying on in its place. The try-on is never part of `worn`. */
export const lookOf = (worn: DressWorn, trying: string | null): DressWorn => (trying ? { ...worn, [slotOf(trying)]: trying } : worn);

/** A piece's pictures; in another colour they lie in the same place, under the name of that colour. */
export const layersOf = (id: string): readonly Layer[] => {
   const own = LAYERS[pieceOf(id)] ?? [];
   const colour = colourOf(id);
   return colour && COLOURS[pieceOf(id)]?.includes(colour)
      ? own.map(([f, z, x, y, w, h]) => [`${f}.${colour}`, z, x, y, w, h] as const)
      : own;
};

/**
 * The pictures from back to front. Her head is a picture of its own: collars and garlands go under her chin. Whatever she
 * holds hangs from the same paw, and her toes close over it.
 */
export const stack = (worn: DressWorn): { piece: string | null; layer: Layer }[] => {
   const all: { piece: string | null; layer: Layer }[] = DOLL.map((layer) => ({ piece: null, layer }));
   for (const slot of DRESS_SLOTS) {
      const id = worn[slot];
      if (id) for (const layer of layersOf(id)) all.push({ piece: id, layer });
   }
   if (worn.held && layersOf(worn.held).length) all.push({ piece: worn.held, layer: TOES });
   return all.sort((a, b) => a.layer[1] - b.layer[1]);
};

/** A layer's place, in percent of the canvas. */
export const placeOf = ([, , x, y, w, h]: Layer) => ({
   left: `${(x / CANVAS.w) * 100}%`,
   top: `${(y / CANVAS.h) * 100}%`,
   width: `${(w / CANVAS.w) * 100}%`,
   height: `${(h / CANVAS.h) * 100}%`
});

/** The box round all the layers of one piece: it alone, as it comes out of a prize box. */
export const boundsOf = (id: string) => {
   const l = layersOf(id);
   const x = Math.min(...l.map((i) => i[2]));
   const y = Math.min(...l.map((i) => i[3]));
   return { x, y, w: Math.max(...l.map((i) => i[2] + i[4])) - x, h: Math.max(...l.map((i) => i[3] + i[5])) - y };
};

/** Where small picture `i` stands on a sheet of `n` with `cols` in a row. */
const cellOf = (i: number, n: number, cols: number) => {
   const rows = Math.ceil(n / cols);
   return {
      backgroundSize: `${cols * 100}% ${rows * 100}%`,
      backgroundPosition: `${((i % cols) / (cols - 1)) * 100}% ${(Math.floor(i / cols) / Math.max(1, rows - 1)) * 100}%`
   };
};
const ORDER = Object.keys(LAYERS);
/** Its small picture: on thumbs.webp (10 in a row), on the poses' own sheet (5 in a row), or, in another colour, a file of its own. */
export const thumbOf = (id: string): { backgroundImage?: string; backgroundSize: string; backgroundPosition?: string } =>
   colourOf(id)
      ? { backgroundImage: `url(${DRESS_ART(`${id}.thumb`)})`, backgroundSize: '100% 100%' }
      : slotOf(id) === 'pose'
        ? { backgroundImage: `url(${DRESS_ART('thumbs-poses')})`, ...cellOf(POSE_IDS.indexOf(id), POSE_IDS.length, 5) }
        : cellOf(ORDER.indexOf(id), ORDER.length, 10);

export const COUNTRIES = ['ph', 'th', 'kh', 'id'] as const;
/** One place's pieces under their countries, in the server's order; a country with none has no heading. */
export const shelfOf = (pieces: DressPiece[], slot: DressPlace) =>
   COUNTRIES.map((country) => ({ country, pieces: pieces.filter((p) => p.slot === slot && p.country === country) })).filter(
      (g) => g.pieces.length > 0
   );

/** The whole line on how a piece is got; null = it has a price (or is hers from the start). */
export const howLine = (p: DressPiece, lang: PdlLang): string | null =>
   p.how === 'gold'
      ? p.owned
         ? dt(lang, 'goldMine')
         : p.gold === 1
           ? dt(lang, 'gold1')
           : dt(lang, 'gold', { n: p.gold ?? 0 })
      : p.how === 'box' && !p.owned
        ? dt(lang, 'inBox')
        : null;

/** Her clothes; poses are for the photo booth. */
export const ownedCount = (pieces: DressPiece[]) => pieces.filter((p) => p.owned && p.slot !== 'pose').length;

/** "Surprise me": one of her own for every place she has something for. Never what she wears now, when there is another outfit. */
export const surprise = (pieces: DressPiece[], worn: DressWorn, random: () => number = Math.random): DressWorn => {
   const draw = () => {
      const out: DressWorn = worn.pose ? { pose: worn.pose } : {}; // (her pose is for the photo booth: it stays)
      for (const slot of DRESS_SLOTS) {
         const mine = pieces.filter((p) => p.owned && p.slot === slot);
         if (mine.length) out[slot] = mine[Math.min(mine.length - 1, Math.floor(random() * mine.length))].id;
      }
      return out;
   };
   let next = draw();
   for (let i = 0; i < 6 && changed(worn, next).length === 0; i++) next = draw();
   return next;
};

/** The places where two outfits differ. */
export const changed = (a: DressWorn, b: DressWorn): DressSlot[] => WEAR_SLOTS.filter((s) => (a[s] ?? null) !== (b[s] ?? null));

/** The server's rule (dress_name_at): letters, spaces, apostrophes and hyphens, 2 to 14, a letter first. '' = no name. */
export const cleanName = (raw: string) =>
   raw
      .replace(/\u2019/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
export const nameOk = (name: string) =>
   name === '' || /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF' -]{1,13}$/.test(name);

/**
 * Saving what she wears: the screen changes at once, this sends it after. One call at a time; what was tapped meanwhile goes
 * in the next one. A refusal or a lost connection puts the last saved outfit back (`onFail`).
 */
export const wearSaver = (
   api: Pick<PandesalApi, 'dressWear' | 'dressWearAll'>,
   first: DressWorn,
   on: { saved: (worn: DressWorn) => void; fail: (worn: DressWorn) => void }
) => {
   let saved = first;
   let wanted = first;
   let running = false;
   const run = async () => {
      if (running) return;
      running = true;
      while (changed(saved, wanted).length > 0) {
         const goal = wanted;
         const diff = changed(saved, goal);
         const slot = diff[0];
         const r: DressWearResult = (diff.length === 1
            ? await api.dressWear?.(slot, goal[slot] ?? null)
            : await api.dressWearAll?.(goal)) ?? { ok: false, reason: 'error' };
         if (!r.ok) {
            wanted = saved;
            on.fail(saved);
            break;
         }
         saved = goal;
         on.saved(saved);
      }
      running = false;
   };
   return {
      want: (next: DressWorn) => {
         wanted = next;
         return run();
      },
      /** What she will wear once everything tapped is saved. */
      wanted: () => wanted
   };
};

/** After a lost answer: the piece that is hers now and was not before. */
export const newlyOwned = (before: DressState, after: DressState): string | null =>
   after.pieces.find((p) => p.owned && p.how !== 'gold' && before.pieces.some((b) => b.id === p.id && !b.owned))?.id ?? null;
