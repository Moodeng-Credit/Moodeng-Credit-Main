// "This week" on the daily card (2027-01-02): the seven day marks, the ONE reward that is nearest for her, and the list of
// every reward as its rule is. Pure. Every number is the server's (today_state); no rule is decided or changed here:
//   back   days in a row with any of the three daily things: a bonus on fixed days of the run (today_state streak, week.steps)
//   feed   feeding her so many days in a row (week.feed)
//   luck   days played this week: better luck on the spin (week.play.luck)
//   try    days played this week: a free lucky try (today_state mission)
import { bt, ht, type PdlLang } from '@/views/pandesal/strings';
import { tt } from '@/views/pandesal/todayStrings';
import type { TodayState } from '@/views/pandesal/types';

const DAY = 864e5;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** 0 = Monday. */
const weekdayOf = (day: string) => (new Date(at(day)).getUTCDay() + 6) % 7;

export type WeekMark = { letter: string; name: string; on: boolean; today: boolean };
/** Monday to Sunday of the card's own (Manila) day. Empty = the server sent no days. */
export const weekMarks = (s: TodayState, lang: PdlLang): WeekMark[] => {
   if (!s.week || !s.day || !Number.isFinite(at(s.day))) return [];
   const here = weekdayOf(s.day);
   const monday = at(s.day) - here * DAY;
   return tt(lang, 'weekLetters')
      .split(' ')
      .map((letter, i) => {
         const t = monday + i * DAY;
         return {
            letter,
            name: new Date(t).toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-US', { weekday: 'long', timeZone: 'UTC' }),
            on: s.week?.days.includes(new Date(t).toISOString().slice(0, 10)) ?? false,
            today: i === here
         };
      });
};

export type RewardId = 'back' | 'feed' | 'luck' | 'try';
export type Reward = {
   id: RewardId;
   /** Days still to go; null = nothing to go for (reached, used, or not possible any more this week). */
   left: number | null;
   /** What the strip says when this one is the nearest. */
   near: string | null;
   /** The rule, as it is; `had` = this part is reached. */
   rule: { text: string; had: boolean }[];
   /** Where she stands. */
   stand: string;
};

/** In this order when two are equally near: the one that needs the least first. */
export const weekRewards = (s: TodayState, lang: PdlLang): Reward[] => {
   const out: Reward[] = [];
   const w = s.week;
   const steps = w?.steps.length ? w.steps : s.streak.next ? [s.streak.next] : [];
   if (steps.length) {
      const next = s.streak.next;
      const left = next ? next.at - s.streak.days : null;
      out.push({
         id: 'back',
         left,
         near:
            next && left
               ? left === 1
                  ? tt(lang, 'nearBack1', { a: next.amount })
                  : tt(lang, 'nearBack', { n: left, a: next.amount })
               : null,
         rule: steps.map((x) => ({ text: tt(lang, 'streakNext', { d: x.at, a: x.amount }), had: s.streak.days >= x.at })),
         stand: tt(lang, 'streak', { n: s.streak.days })
      });
   }
   if (w?.feed) {
      const { every, amount, to } = w.feed;
      out.push({
         id: 'feed',
         left: to,
         near: to === 1 ? tt(lang, 'nearFeed1', { a: amount }) : tt(lang, 'nearFeed', { n: to, a: amount }),
         rule: [{ text: `${bt(lang, 'e_feed', { n: every })}: ${tt(lang, 'spinGot', { n: amount })}`, had: false }],
         stand: ht(lang, 'playDaysN', { h: every - to, n: every })
      });
   }
   // Days of this week she can still play on, today too while it is not one of them yet.
   const days = s.day && w?.play ? 7 - weekdayOf(s.day) - (w.play.today ? 1 : 0) : 7;
   const inReach = (left: number) => (left > 0 && left <= days ? left : null);
   if (w?.play?.luck) {
      const { days: played, luck } = w.play;
      const left = inReach(luck - played);
      out.push({
         id: 'luck',
         left,
         near: left ? (left === 1 ? tt(lang, 'nearLuck1') : tt(lang, 'nearLuck', { n: left })) : null,
         rule: [{ text: ht(lang, 'playLineN', { n: luck }), had: played >= luck }],
         stand: ht(lang, 'playDaysN', { h: Math.min(played, luck), n: luck })
      });
   }
   if (s.mission) {
      const m = s.mission;
      const left = m.done || m.ready || m.used ? null : inReach(m.need - m.days);
      out.push({
         id: 'try',
         left,
         near: left ? (left === 1 ? tt(lang, 'nearTry1') : tt(lang, 'nearTry', { n: left })) : null,
         rule: [{ text: tt(lang, 'mission', { need: m.need }), had: m.done || m.days >= m.need }],
         stand: m.ready ? tt(lang, 'missionDone') : m.used ? tt(lang, 'missionUsed') : ht(lang, 'playDaysN', { h: m.days, n: m.need })
      });
   }
   return out;
};

/** The card's state as a spin leaves it (daily_spin answers the days in a row), for the line under the result. Nothing is asked again. */
export const afterSpin = (s: TodayState, streak: number): TodayState => {
   if (!(streak > s.streak.days)) return s;
   const steps = s.week?.steps.length ? s.week.steps : s.streak.next ? [s.streak.next] : [];
   return { ...s, streak: { ...s.streak, days: streak, today: true, next: steps.find((x) => x.at > streak) ?? null } };
};

/** The one line under the marks; null when nothing is left to go for. */
export const nearestReward = (list: Reward[]): Reward | null =>
   list
      .filter((r) => r.left !== null && r.left > 0)
      .reduce<Reward | null>((best, r) => (best && (best.left ?? 99) <= (r.left ?? 99) ? best : r), null);
