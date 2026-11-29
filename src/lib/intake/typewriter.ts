// The dialogue box's typewriter (designer handoff, reg-cards/HANDOFF.md): 36 characters a second, a longer
// breath after , ; : (+90 ms) and after . ? ! … (+240 ms). Pure, so the timing is tested without a browser.
export const TYPE_MS = 28;
export const PAUSE_SOFT_MS = 90;
export const PAUSE_HARD_MS = 240;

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
