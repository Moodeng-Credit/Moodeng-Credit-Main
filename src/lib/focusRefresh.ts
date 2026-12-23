// Coming back to the app fires focus, visibilitychange and (iPhone) pageshow together, and two listeners reload the
// profile on them (AuthInitializer, JourneyNudge). One shared clock, so one return means one reload.
let lastAt = Number.NEGATIVE_INFINITY;

/** True when the last focus reload was at least `minGapMs` ago; the caller then reloads now. */
export function takeFocusRefresh(minGapMs: number): boolean {
   const now = Date.now();
   if (now >= lastAt && now - lastAt < minGapMs) return false;
   lastAt = now;
   return true;
}

/** Tests only. */
export const resetFocusRefresh = () => {
   lastAt = Number.NEGATIVE_INFINITY;
};
