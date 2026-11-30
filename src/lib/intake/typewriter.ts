// The dialogue box's typewriter (designer handoff, reg-cards/HANDOFF.md): 36 characters a second, a longer
// breath after , ; : (+90 ms) and after . ? ! … (+240 ms), 900 ms (or a tap) between two lines of one turn.
// A tap finishes the line at once; a second tap skips the pause. Reduced motion: the whole turn at once.
// Pure, so the timing and the taps are tested without a browser (src/test/typewriter.test.ts).
export const TYPE_MS = 28;
export const PAUSE_SOFT_MS = 90;
export const PAUSE_HARD_MS = 240;
/** Between two lines of one turn. */
export const BETWEEN_MS = 900;
/** Her short reply after an answer, before moving on (after the line is complete). */
export const REACT_MS = 700;
/** Answers rise one by one: this far apart, each this long. */
export const STAGGER_MS = 90;
export const RISE_MS = 340;

/** For each character of `text`: the moment (ms from the start) it appears. */
export const typeSchedule = (text: string): number[] => {
   const out: number[] = [];
   let t = 0;
   for (const ch of Array.from(text)) {
      out.push(t);
      t += TYPE_MS + (/[,;:]/.test(ch) ? PAUSE_SOFT_MS : /[.?!…]/.test(ch) ? PAUSE_HARD_MS : 0);
   }
   return out;
};
/** How many characters are showing `elapsed` ms in. */
export const typedCount = (schedule: number[], elapsed: number): number => {
   let n = 0;
   while (n < schedule.length && schedule[n] <= elapsed) n += 1;
   return n;
};
/** When the whole line is showing. */
export const typeDuration = (text: string): number => {
   const s = typeSchedule(text);
   return s.length ? s[s.length - 1] + TYPE_MS : 0;
};

/** One piece of a line: bold where the copy says **x**, and every peso amount (₱11,800) is bold as it appears. */
export type Seg = { text: string; bold: boolean };
export const segmentsOf = (line: string): Seg[] => {
   const out: Seg[] = [];
   for (const part of line.split(/(\*\*[^*]+\*\*)/).filter(Boolean)) {
      if (part.startsWith('**') && part.endsWith('**')) {
         out.push({ text: part.slice(2, -2), bold: true });
         continue;
      }
      for (const p of part.split(/(₱\s?[\d,]+(?:\.\d+)?k?)/).filter(Boolean)) out.push({ text: p, bold: /^₱/.test(p) });
   }
   return out;
};
/** The sentence without the markers (what aria-label carries and what is typed). */
export const plainOf = (line: string) => line.replace(/\*\*([^*]+)\*\*/g, '$1');
/** The segments with the first `n` characters showing: [shown, hidden] for each (the hidden part is laid out, invisible). */
export const revealed = (segs: Seg[], n: number): Array<Seg & { shown: string; rest: string }> => {
   let left = n;
   return segs.map((s) => {
      const chars = Array.from(s.text);
      const k = Math.max(0, Math.min(chars.length, left));
      left -= k;
      return { ...s, shown: chars.slice(0, k).join(''), rest: chars.slice(k).join('') };
   });
};

/** `now`: shown at once (the question kept in big words while recording; the prototype's lineNow). */
export type TurnLine = { text: string; think?: boolean; now?: boolean };
export type Turn = {
   lines: TurnLine[];
   /** The line on screen. */
   i: number;
   /** When it started typing (ms). */
   start: number;
   /** Characters showing. */
   shown: number;
   phase: 'typing' | 'pause' | 'done';
   pauseUntil: number;
};
const lenOf = (l: TurnLine | undefined) => (l ? Array.from(plainOf(l.text)).length : 0);
const ended = (t: Turn, now: number): Turn =>
   t.i >= t.lines.length - 1 ? { ...t, shown: lenOf(t.lines[t.i]), phase: 'done' } : { ...t, shown: lenOf(t.lines[t.i]), phase: 'pause', pauseUntil: now + BETWEEN_MS };
/** A new turn (one or more lines). Reduced motion: every line at once, as one. */
export const startTurn = (lines: TurnLine[], now: number, reduced = false): Turn => {
   const ls = lines.filter((l) => l.text);
   if (reduced || !ls.length || ls.every((l) => l.now)) {
      const one = ls.length ? [{ text: ls.map((l) => l.text).join(' '), think: ls.length === 1 && ls[0].think }] : [{ text: '' }];
      return { lines: one, i: 0, start: now, shown: lenOf(one[0]), phase: 'done', pauseUntil: 0 };
   }
   return { lines: ls, i: 0, start: now, shown: 0, phase: 'typing', pauseUntil: 0 };
};
/** The clock moved on. */
export const tickTurn = (t: Turn, now: number): Turn => {
   if (t.phase === 'typing') {
      const line = plainOf(t.lines[t.i].text);
      const n = typedCount(typeSchedule(line), now - t.start);
      return n >= lenOf(t.lines[t.i]) ? ended(t, now) : n === t.shown ? t : { ...t, shown: n };
   }
   if (t.phase === 'pause' && now >= t.pauseUntil) return { ...t, i: t.i + 1, start: now, shown: 0, phase: 'typing' };
   return t;
};
/** A tap on the card: finishes the line; a second tap (during the pause) goes straight to the next line. */
export const tapTurn = (t: Turn, now: number): Turn => {
   if (t.phase === 'typing') return ended(t, now);
   if (t.phase === 'pause') return { ...t, i: t.i + 1, start: now, shown: 0, phase: 'typing' };
   return t;
};
