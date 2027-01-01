// Moodeng's room: the pure parts (art paths, names, what each row and trophy shows). No React, no CSS.
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import type { PlayPrizes, RoomId, RoomItem } from '@/views/pandesal/types';
import { rushText } from '@/views/tansan/rush/strings';

export const ROOM_ART = (name: string) => `/pandesal/room/${name}.webp`;
/** The picture that stands in the room (the curtains hang on a rod as wide as the window there). */
export const roomPieceArt = (id: RoomId) => ROOM_ART(id === 'curtains' ? 'curtains-window' : id);

/** Hours and minutes in Manila. */
export const manilaTime = (now = Date.now()) => {
   const m = Math.floor((now + 8 * 3_600_000) / 60_000) % 1440;
   return { h: Math.floor(m / 60), m: m % 60 };
};

export const roomName = (lang: PdlLang, id: RoomId) => ht(lang, `r_${id}`);
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How many rows the list shows before "See everything". */
export const ROOM_SHORT_LIST = 3;

export type RoomRow = {
   id: RoomId;
   title: string;
   price: number;
   state: 'owned' | 'buy' | 'short' | 'gift';
   /** short: "N more to go"; owned: "In her room"; gift: where it comes from; null when she can have it now. */
   line: string | null;
};

export const roomRows = (items: RoomItem[], spend: number, lang: PdlLang): RoomRow[] =>
   items.map((it) => {
      const state = it.owned ? 'owned' : it.gift ? 'gift' : spend >= it.price ? 'buy' : 'short';
      return {
         id: it.id,
         title: title(roomName(lang, it.id)),
         price: it.price,
         state,
         line:
            state === 'owned'
               ? ht(lang, 'roomIn')
               : state === 'short'
                 ? bt(lang, 'more', { n: it.price - spend })
                 : state === 'gift'
                   ? rushText(lang, 'giftAt', { n: it.gift ?? 0 })
                   : null
      };
   });

/** The rows of the short list: the cheapest things not hers yet, a gift only when nothing is left to buy. Picked once a visit, so a row never jumps away after "Get it". */
export const shortList = (items: RoomItem[]): RoomId[] =>
   items
      .filter((i) => !i.owned)
      .sort((a, b) => Number(Boolean(a.gift)) - Number(Boolean(b.gift)))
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

// Earned by playing (2027-01-02): Morning Rush stars and race wins. The counts are the server's (my_play_prizes).
export const PLAY_PRIZES = [
   { kind: 'stars', step: 30 },
   { kind: 'stars', step: 60 },
   { kind: 'stars', step: 90 },
   { kind: 'wins', step: 10 },
   { kind: 'wins', step: 25 }
] as const;
export type PlayPrize = {
   id: string;
   name: string;
   art: string;
   earned: boolean;
   /** What is still missing; null once earned. */ line: string | null;
};

/** Every earned one, then only the next one still to earn of each kind. */
export const playPrizes = (p: PlayPrizes, lang: PdlLang): PlayPrize[] => {
   const have = { stars: p.stars, wins: p.wins };
   const all = PLAY_PRIZES.flatMap(({ kind, step }) => {
      const n = have[kind];
      if (n === null) return [];
      const more = step - n;
      const line =
         kind === 'stars'
            ? ht(lang, more === 1 ? 'priStarsMore1' : 'priStarsMore', { n: more })
            : ht(lang, more === 1 ? 'priWinsMore1' : 'priWinsMore', { n: more });
      return [
         {
            id: `${kind}-${step}`,
            name: ht(lang, kind === 'stars' ? 'priStars' : 'priWins', { n: step }),
            art: ROOM_ART(`play-${kind}-${step}`),
            earned: more <= 0,
            line: more <= 0 ? null : line
         }
      ];
   });
   const next = (['stars', 'wins'] as const).flatMap((k) => all.filter((x) => x.id.startsWith(k) && !x.earned).slice(0, 1));
   return [...all.filter((x) => x.earned), ...next];
};
