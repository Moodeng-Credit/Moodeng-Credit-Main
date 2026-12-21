// The podium + "Today's race" board, built ONLY from the server's game_finish answer (place, pay, rival
// scores, best, balance, plays left). Pure, so it is tested without a browser. Nothing is computed from a
// local pay table: "Beat #2 to win n more" appears only when the server said n; "Faster than n of 10" only
// when the server supplied n.

import { RACES, type RivalId, RIVALS } from '@/views/tansan/config';
import { sharkPulledOut } from '@/views/tansan/sims/tug';
import { type TansanT, UNIT_KEY, UNIT_ONE_KEY } from '@/views/tansan/strings';
import type { GameResult } from '@/views/tansan/types';

export type BoardLine = { id: 'you' | RivalId | 'best'; rank: number | null; name: string; score: number; me: boolean; ghost: boolean; tag: string | null; img: string | null };
export type PodiumSpot = { id: 'you' | RivalId; place: 1 | 2 | 3; me: boolean; img: string };

export type ResultView = {
   headline: string;
   unit: string;
   big: number | null;
   payLine: string;
   beatLine: string;
   extraLine: string | null;
   /** #35: today's game Pandesal is used up (kind line, never an error). */
   dailyLine: string | null;
   fasterLine: string | null;
   playsLine: string;
   podium: PodiumSpot[];
   board: BoardLine[];
   canRaceAgain: boolean;
};

const youImg = (place: number) => (place === 0 ? 'h-star.webp' : 'munch-b.webp');

export function playsLine(t: TansanT, left: number) {
   return left <= 0 ? t('plays0') : left === 1 ? t('plays1') : t('plays', { n: left });
}

export function resultView(r: GameResult, t: TansanT): ResultView {
   const unit = t(UNIT_KEY[RACES[r.game].unit]);
   const rows: { id: 'you' | RivalId; score: number }[] = [...r.rivals.filter((x) => x.id !== 'you'), { id: 'you', score: r.score }];
   // highest first; a tie puts you above the rival (contract v1: ties go to the player)
   rows.sort((a, b) => b.score - a.score || (a.id === 'you' ? -1 : b.id === 'you' ? 1 : 0));
   // the server's place is the truth: if it disagrees with the scores' order, move "you" to it
   const youAt = rows.findIndex((x) => x.id === 'you');
   if (youAt !== r.place && r.place >= 0 && r.place < rows.length) {
      const [me] = rows.splice(youAt, 1);
      rows.splice(r.place, 0, me);
   }
   const img = (id: 'you' | RivalId) => (id === 'you' ? youImg(r.place) : RIVALS[id].img);
   const name = (id: 'you' | RivalId) => (id === 'you' ? t('you') : RIVALS[id].name);
   const order = [1, 0, 2];
   const podium: PodiumSpot[] = order
      .filter((i) => rows[i])
      .map((i) => ({ id: rows[i].id, place: (i + 1) as 1 | 2 | 3, me: rows[i].id === 'you', img: img(rows[i].id) }));

   const board: BoardLine[] = [];
   let rank = 0;
   const withBest: { id: 'you' | RivalId | 'best'; score: number }[] = [...rows];
   if (r.best > 0 && !r.newBest) {
      // the ghost row of their own best sits where it belongs, below an equal real score
      const at = withBest.findIndex((x) => x.score < r.best);
      withBest.splice(at < 0 ? withBest.length : at, 0, { id: 'best', score: r.best });
   }
   for (const x of withBest) {
      if (x.id === 'best') {
         board.push({ id: 'best', rank: null, name: t('yourBest'), score: x.score, me: false, ghost: true, tag: null, img: null });
         continue;
      }
      rank++;
      board.push({ id: x.id, rank, name: name(x.id), score: x.score, me: x.id === 'you', ghost: false, tag: x.id === 'you' && r.newBest ? t('newBest') : null, img: img(x.id) });
   }

   const last = rows.length - 1;
   const payLine =
      r.pay > 0 ? (r.place === last ? t('keep', { n: r.pay }) : t('won', { n: r.pay })) : r.dailyFull ? t('dailyFull') : `${t('tryH')}. ${t('tryL', { n: r.balance })}`;
   const beatLine = r.place === 0 ? t('first') : !r.dailyFull && r.nextPlaceMore != null && r.nextPlaceMore > 0 ? t('beat', { p: r.place, n: r.nextPlaceMore }) : '';
   let extraLine: string | null = null;
   if (r.game === 'tug') extraLine = t(sharkPulledOut(r.score) ? 'sharkWin' : 'sharkLose');
   if (r.game === 'bangka' && r.place === 0 && r.score > 0) extraLine = t('freshTray');
   return {
      // "You: 1 bite" / "You: 2 bites" (the board's column header keeps the plural).
      headline: t('resH', { n: r.score, u: r.score === 1 ? t(UNIT_ONE_KEY[RACES[r.game].unit]) : unit, p: r.place + 1 }),
      unit,
      big: r.pay > 0 ? r.pay : null,
      payLine,
      beatLine,
      extraLine,
      dailyLine: r.dailyFull && r.pay > 0 ? t('dailyFull') : null,
      fasterLine: r.fasterThan != null && r.score > 0 ? t('faster', { n: r.fasterThan }) : null,
      playsLine: playsLine(t, r.playsLeft),
      podium,
      board,
      canRaceAgain: r.playsLeft > 0
   };
}
