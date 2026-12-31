// Moodeng's room: the pure parts (art paths, names, what each row and trophy shows). No React, no CSS.
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import type { RoomId, RoomItem } from '@/views/pandesal/types';

export const ROOM_ART = (name: string) => `/pandesal/room/${name}.webp`;
/** The picture that stands in the room (the curtains hang on a rod as wide as the window there). */
export const roomPieceArt = (id: RoomId) => ROOM_ART(id === 'curtains' ? 'curtains-window' : id);

export const roomName = (lang: PdlLang, id: RoomId) => ht(lang, `r_${id}`);
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How many rows the list shows before "See everything". */
export const ROOM_SHORT_LIST = 3;

export type RoomRow = {
   id: RoomId;
   title: string;
   price: number;
   state: 'owned' | 'buy' | 'short';
   /** short: "N more to go"; owned: "In her room"; null when she can have it now. */
   line: string | null;
};

export const roomRows = (items: RoomItem[], spend: number, lang: PdlLang): RoomRow[] =>
   items.map((it) => {
      const state = it.owned ? 'owned' : spend >= it.price ? 'buy' : 'short';
      return {
         id: it.id,
         title: title(roomName(lang, it.id)),
         price: it.price,
         state,
         line: state === 'owned' ? ht(lang, 'roomIn') : state === 'short' ? bt(lang, 'more', { n: it.price - spend }) : null
      };
   });

/** The rows of the short list: the cheapest things not hers yet. Picked once a visit, so a row never jumps away after "Get it". */
export const shortList = (items: RoomItem[]): RoomId[] =>
   items
      .filter((i) => !i.owned)
      .slice(0, ROOM_SHORT_LIST)
      .map((i) => i.id);

export const TROPHY_STEPS = [1, 3, 5, 10] as const;
export type TrophyStep = (typeof TROPHY_STEPS)[number];
export type Trophy = { step: TrophyStep; name: string; art: string; earned: boolean };

/** The trophies to draw: every earned one, then only the next one still to earn. `best` = their longest on-time run. */
export const trophies = (best: number, lang: PdlLang): Trophy[] => {
   const all = TROPHY_STEPS.map((step) => ({ step, name: ht(lang, `tro${step}`), art: ROOM_ART(`trophy-${step}`), earned: best >= step }));
   const next = all.find((t) => !t.earned);
   return all.filter((t) => t.earned || t === next);
};
