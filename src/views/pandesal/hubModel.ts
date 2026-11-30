// "While you wait": what each hub screen SHOWS, from hub_state() (pure: no React, no network). Every count, cap
// and amount is the server's; the only client arithmetic is the jar's "set aside this week" split of the
// server's total over the server's weeks (a display, never stored).
import { ht, money, type PdlLang } from '@/views/pandesal/strings';
import type { HubFeed, HubJar, HubState, HubSure } from '@/views/pandesal/types';

export type HubPose = 'eat' | 'sleep' | 'hungry';

export type FeedView = {
   streak: number;
   fed: boolean;
   missed: boolean;
   pose: HubPose;
   line: string;
   best: string | null;
   /** The 7 footprints, oldest first; `now` = today's, not fed yet. */
   feet: { label: string; on: boolean; now: boolean }[];
   milestoneLine: string | null;
   button: { label: string; disabled: boolean };
};

export const feedView = (f: HubFeed, lang: PdlLang): FeedView => {
   // "She missed you": a streak they had is broken (the server reset it to 0) and they haven't fed today.
   const missed = !f.fedToday && f.streak === 0 && f.best > 0;
   const week =
      f.week.length === 7
         ? f.week
         : [...Array.from({ length: 7 - Math.min(7, f.week.length) }, () => ({ day: '', fed: false })), ...f.week].slice(-7);
   const feet = week.map((d, i) => {
      const today = i === 6;
      return { label: today && !f.fedToday ? ht(lang, 'today') : String(i + 1), on: d.fed, now: today && !f.fedToday };
   });
   const line = f.fedToday
      ? ht(lang, 'fedLine', { n: f.streak })
      : missed
        ? ht(lang, 'missed')
        : f.streak > 0
          ? ht(lang, 'keep', { n: f.streak + 1 })
          : ht(lang, 'hungry');
   const to = f.toMilestone;
   return {
      streak: missed ? 0 : f.streak,
      fed: f.fedToday,
      missed,
      pose: f.fedToday ? 'eat' : missed ? 'sleep' : 'hungry',
      line,
      best: missed && f.best > 0 ? ht(lang, 'best', { n: f.best }) : null,
      feet,
      milestoneLine:
         f.every && to !== null && to > 0
            ? f.milestoneAmount
               ? to === 1
                  ? ht(lang, 'feet7a1', { a: f.milestoneAmount })
                  : ht(lang, 'feet7a', { n: to, a: f.milestoneAmount })
               : to === 1
                 ? ht(lang, 'feet7one')
                 : ht(lang, 'feet7', { n: to })
            : null,
      button: { label: ht(lang, f.fedToday ? 'fedBtn' : 'feed'), disabled: f.fedToday }
   };
};

/**
 * The sure-path bar, from the server's own `state` (CHANGES 28): filling; waiting (a +$X is theirs to claim now);
 * needs_repay (full, "Repay a loan on time to unlock it"); month_full (saved for next month); at_top (kept).
 */
export type SureMode = 'filling' | 'ready' | 'locked' | 'saved' | 'kept';
export type SureView = {
   mode: SureMode;
   title: string;
   have: number;
   need: number;
   countLine: string;
   /** The tile's line under the notches. */
   tileLine: string;
   monthLine: string | null;
   howLine: string | null;
   /** "Where yours came from": one line per filled notch, oldest first. */
   sources: string[];
   /** "+$1 saved for next month" / "+$1 kept safe for you" (null when nothing is saved). */
   savedLine: string | null;
   /** The one purple button on the bar screen. */
   button: { kind: 'claim' | 'ok'; label: string };
   justFilled: string | null;
};

export const sureView = (s: HubSure, waiting: number, lang: PdlLang, justFilled = false): SureView => {
   const a = money(s.state === 'waiting' && waiting > 0 ? waiting : s.amount);
   const mode: SureMode =
      s.state === 'waiting'
         ? 'ready'
         : s.state === 'needs_repay'
           ? 'locked'
           : s.state === 'month_full'
             ? 'saved'
             : s.state === 'at_top'
               ? 'kept'
               : 'filling';
   // A full bar resets on the server when its raise is earned: show it full while that raise waits.
   const have = mode === 'ready' && s.notches === 0 ? s.need : s.notches;
   const countLine = ht(lang, 'barN', { h: have, n: s.need });
   const tile: Record<SureMode, string> = {
      ready: ht(lang, 'winUp', { a }),
      locked: ht(lang, 'barLocked'),
      saved: ht(lang, 'winMonth'),
      kept: ht(lang, 'winTop'),
      filling: countLine
   };
   const how: Record<SureMode, string> = {
      ready: ht(lang, 'winPre'),
      locked: ht(lang, 'barLocked'),
      saved: ht(lang, 'winMonth2', { a: money(s.amount) }),
      kept: ht(lang, 'winTop2', { a: money(s.amount) }),
      filling: s.notches === 0 ? ht(lang, 'barNone') : ht(lang, 'barHow')
   };
   return {
      mode,
      title: ht(lang, mode === 'kept' ? 'barTop' : 'barT', { n: s.need, a: money(s.amount) }),
      have,
      need: s.need,
      countLine,
      tileLine: tile[mode],
      monthLine: s.month ? ht(lang, 'month', { u: money(s.month.used), c: money(s.month.cap) }) : null,
      howLine: how[mode],
      sources: s.sources.map((x) => ht(lang, x === 'spin' ? 'srcSpin' : 'srcTry')),
      savedLine: s.saved > 0 ? ht(lang, mode === 'kept' ? 'keptN' : 'savedN', { n: money(s.saved) }) : null,
      button: mode === 'ready' ? { kind: 'claim', label: ht(lang, 'claim', { a }) } : { kind: 'ok', label: ht(lang, 'ok') },
      justFilled: justFilled && mode === 'filling' && s.notches > 0 ? ht(lang, 'justFilled') : null
   };
};

// ── repay jar ──
const DAY = 864e5;
const parseDay = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** "Dec 23" / "Dis 23" (dates are Manila calendar days from the server: shown as written, no zone shift). */
export const dayLabel = (d: string, lang: PdlLang) => {
   const t = parseDay(d);
   if (!Number.isFinite(t)) return d;
   const months =
      lang === 'fil'
         ? ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis']
         : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
   const dt = new Date(t);
   return `${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
};

/** Up to 3 day choices between the server's first and due day: weekly from the due day back, the due day last. */
export const jarDays = (j: HubJar): { day: string; due: boolean }[] => {
   const first = parseDay(j.firstDay);
   const due = parseDay(j.dueDay);
   if (!Number.isFinite(first) || !Number.isFinite(due) || due < first) return [];
   const out: { day: string; due: boolean }[] = [];
   for (let t = due; t >= first && out.length < 3; t -= 7 * DAY) out.unshift({ day: isoDay(t), due: t === due });
   if (j.plannedDay && !out.some((o) => o.day === j.plannedDay)) out.splice(0, out.length >= 3 ? 1 : 0, { day: j.plannedDay, due: false });
   return out;
};

export type JarView = {
   picked: boolean;
   full: boolean;
   /** 0..1 of the jar filled (ticks of weeks). */
   fill: number;
   amountLine: string;
   thisWeek: string | null;
   aside: string | null;
   days: { day: string; label: string; due: boolean; on: boolean }[];
   button: { kind: 'tick' | 'none' | 'ok'; label: string; disabled: boolean };
   tileBig: string;
   tileLine: string;
};

export const jarView = (j: HubJar, lang: PdlLang, fmt: (usd: number) => string): JarView => {
   const picked = Boolean(j.plannedDay);
   const full = j.full || j.ticks >= j.weeks;
   const fill = full ? 1 : Math.max(0, Math.min(1, j.ticks / j.weeks));
   const saved = j.total * fill;
   const left = Math.max(0, j.weeks - j.ticks);
   const thisWeek = picked && !full ? fmt((j.total - saved) / Math.max(1, left)) : null;
   const days = jarDays(j).map((d) => ({ ...d, label: dayLabel(d.day, lang), on: d.day === j.plannedDay }));
   const aside = !picked
      ? ht(lang, 'jarPick')
      : full
        ? ht(lang, 'jarReady2', { d: dayLabel(j.plannedDay ?? j.dueDay, lang) })
        : j.tickedThisWeek
          ? ht(lang, 'jarWait')
          : left <= 1
            ? ht(lang, 'jarLast')
            : ht(lang, 'jarLeft', { n: left });
   return {
      picked,
      full,
      fill,
      amountLine: `${fmt(saved)} / ${fmt(j.total)}`,
      thisWeek,
      aside,
      days,
      button: !picked
         ? { kind: 'none', label: ht(lang, 'jarFirst'), disabled: true }
         : full
           ? { kind: 'ok', label: ht(lang, 'ok'), disabled: false }
           : { kind: 'tick', label: ht(lang, j.tickedThisWeek ? 'jarDone' : 'jarBtn'), disabled: j.tickedThisWeek },
      tileBig: !picked ? ht(lang, 'jarTile0') : full ? ht(lang, 'jarReady') : (thisWeek ?? ''),
      tileLine: !picked || full ? '' : ht(lang, 'jarWeek')
   };
};

export const luckLabel = (lang: PdlLang, luck: 1 | 2 | 3) => ht(lang, luck === 3 ? 'luck3' : luck === 2 ? 'luck2' : 'luck1');

export const playDaysLine = (lang: PdlLang, n: number, target: number | null = null) =>
   target ? ht(lang, 'playDaysN', { h: Math.min(n, target), n: target }) : n === 1 ? ht(lang, 'playDays1') : ht(lang, 'playDays', { n });
export const playLine = (lang: PdlLang, target: number | null) => (target ? ht(lang, 'playLineN', { n: target }) : ht(lang, 'playLine'));

/** The streak board: their own rank and count only. Never another borrower (decision e). */
export const boardView = (h: HubState, lang: PdlLang) => {
   const days = h.feed?.streak ?? 0;
   if (!h.board || days <= 0) return { rank: null, title: ht(lang, 'boardNone'), daysLine: null };
   return {
      rank: h.board.rank,
      title: ht(lang, 'boardYou', { n: h.board.rank }),
      daysLine: days === 1 ? ht(lang, 'day1') : ht(lang, 'days', { n: days })
   };
};

/** Which hub parts are drawn. The hub itself needs `on.hub`; the bakery tile needs spending + the bakery. */
export const hubParts = (h: HubState | null) => {
   if (!h || !h.on.hub) return null;
   return {
      feed: Boolean(h.feed),
      sure: Boolean(h.sure),
      jar: Boolean(h.jar),
      lesson: Boolean(h.lesson),
      play: Boolean(h.play) && h.luck !== null,
      board: Boolean(h.feed),
      bakery: h.on.spend && h.on.bakery && h.pandesal.spend !== null
   };
};
