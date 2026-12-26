// The statement read that is running now, kept on this phone, so a reload (or closing the loan form and opening it again)
// shows the same wait and picks up the same answer: nothing is sent or read twice. File paths and ids only: no picture, no
// password (a read with a typed password is never kept).
export type RunningRead = {
   statementId: string;
   paths: string[];
   tryId: string;
   startedAt: number;
   /** Files counted on the card, these ones included, and the ones that already counted before them. */
   pages: number;
   counted: string[];
};

const KEY = 'moodeng_statement_read';
/** After this long the wait is not shown again: they start from the card, as before. */
export const RUNNING_READ_MS = 30 * 60_000;

const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

export const keepRunningRead = (read: RunningRead) => {
   try {
      window.localStorage.setItem(KEY, JSON.stringify(read));
   } catch {
      // no storage: a reload starts from the card
   }
};

export const forgetRunningRead = () => {
   try {
      window.localStorage.removeItem(KEY);
   } catch {
      // nothing was kept
   }
};

/** The read still running for this open statement; anything else that was kept is dropped. */
export const runningReadOf = (statementId: string | null, now = Date.now()): RunningRead | null => {
   if (!statementId) return null;
   try {
      const kept = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<RunningRead> | null;
      if (!kept) return null;
      const { startedAt, tryId, paths, pages, counted } = kept;
      const age = typeof startedAt === 'number' ? now - startedAt : -1;
      const good =
         kept.statementId === statementId &&
         age >= 0 &&
         age < RUNNING_READ_MS &&
         typeof tryId === 'string' &&
         texts(paths) &&
         paths.length > 0 &&
         texts(counted) &&
         typeof pages === 'number';
      if (good) return kept as RunningRead;
      forgetRunningRead();
   } catch {
      // unreadable: as if nothing was kept
   }
   return null;
};
