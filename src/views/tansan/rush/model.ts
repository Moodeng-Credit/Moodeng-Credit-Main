// What the street, the cards and the result say, worked out from the server's answers. No DOM, no numbers of its own.
import type { RushResult, RushState } from '@/views/tansan/rush/api';
import { BREADS, type RushLevel } from '@/views/tansan/rush/sim';
import { breadName, type RushKey } from '@/views/tansan/rush/strings';

/** Something a level brings for the first time; each has its picture and its one line. */
export type News = {
   key: RushKey;
   vars?: Record<string, string>;
   pic: 'how' | 'two' | 'oven' | 'shark' | 'three' | 'bread' | 'child' | 'lola';
   bread?: number;
};

/** How to play: what level 1 brings. */
export const HOW_NEWS: News[] = [{ key: 'how1', pic: 'how' }];

/** What is new in this level against the one before it. Level 1 is how to play. */
export function newsOf(level: RushLevel, before: RushLevel | undefined): News[] {
   if (level.level === 1 || !before) return level.level === 1 ? HOW_NEWS : [];
   const out: News[] = [];
   if (level.counter > before.counter) out.push(level.counter === 2 ? { key: 'newTwo', pic: 'two' } : { key: 'newThree', pic: 'three' });
   if (level.oven && !before.oven) out.push({ key: 'newOven', pic: 'oven' });
   for (let i = before.breads; i < level.breads; i++)
      out.push({ key: 'newBread', vars: { bread: breadName(BREADS[i]) }, pic: 'bread', bread: i });
   if (level.family && !before.family) out.push({ key: 'newChild', pic: 'child' }, { key: 'newLola', pic: 'lola' });
   if (level.shark && !before.shark) out.push({ key: 'newShark', pic: 'shark' });
   return out;
}

/** Each of them is shown once on this phone. */
const SEEN = 'rush-news';
const readSeen = (): number[] => {
   try {
      const v: unknown = JSON.parse(window.localStorage.getItem(SEEN) ?? '[]');
      return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
   } catch {
      return [];
   }
};
export const newsSeen = (level: number) => readSeen().includes(level);
export function newsMark(level: number) {
   try {
      window.localStorage.setItem(SEEN, JSON.stringify([...new Set([...readSeen(), level])]));
   } catch {
      // private mode: the card shows again next time
   }
}

export type Spot = { level: number; stars: number; open: boolean; here: boolean };
export function spots(s: RushState): Spot[] {
   return s.levels.map((l) => ({
      level: l.level,
      stars: s.stars[l.level] ?? 0,
      open: l.level <= s.openLevel,
      here: l.level === s.openLevel
   }));
}
export const allCleared = (s: RushState) => s.levels.every((l) => (s.stars[l.level] ?? 0) > 0);

/** The state after a finish, without asking again: the server's own numbers laid over what it sent before. */
export function afterFinish(s: RushState, level: number | 'daily', r: RushResult): RushState {
   const money = { owed: r.owed, leftToday: r.leftToday, toSpend: r.toSpend };
   if (level === 'daily')
      return { ...s, ...money, daily: { ...s.daily, stars: Math.max(s.daily.stars ?? 0, r.stars), done: s.daily.done || r.stars === 3 } };
   const stars = r.stars ? { ...s.stars, [level]: Math.max(s.stars[level] ?? 0, r.stars) } : s.stars;
   const last = s.levels[s.levels.length - 1].level;
   // today's rush opens with level 5
   return {
      ...s,
      ...money,
      stars,
      openLevel: r.stars ? Math.min(last, Math.max(s.openLevel, level + 1)) : s.openLevel,
      daily: { ...s.daily, open: s.daily.open || (r.stars > 0 && level === 5) }
   };
}

export type ResultView = {
   title: RushKey;
   lines: { key: RushKey; vars?: Record<string, number>; id: string }[];
   main: 'next' | 'again' | 'all';
   again: boolean;
};
/** `s` is the state after this finish. */
export function resultOf(s: RushState, level: number | 'daily', r: RushResult): ResultView {
   const title = (['res0', 'res1', 'res2', 'res3'] as const)[r.stars];
   const lines: ResultView['lines'] = [];
   if (r.owed > 0) lines.push({ key: 'owed', vars: { n: r.owed }, id: 'owed' });
   const last = s.levels[s.levels.length - 1].level;
   if (level === 'daily') {
      if (s.daily.done) lines.push({ key: 'dailyDone', id: 'daily' });
      else if (r.stars > 0) lines.push({ key: 'dailyL', vars: { n: s.daily.pay }, id: 'daily' });
      return { title, lines, main: r.stars === 0 || !s.daily.done ? 'again' : 'all', again: false };
   }
   if (r.stars > 0 && r.newStars === 0 && (s.stars[level] ?? 0) < 3) lines.push({ key: 'noNew', id: 'nonew' });
   if (level === last && r.stars > 0 && allCleared(s)) lines.push({ key: 'allDone', id: 'alldone' });
   if (!r.stars) return { title, lines, main: 'again', again: false };
   return level < last ? { title, lines, main: 'next', again: true } : { title, lines, main: 'all', again: true };
}
