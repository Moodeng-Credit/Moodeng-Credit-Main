// A page reload in the middle of the interview (the phone drops the page while they pick a file, or a new
// version of the site loads) used to send people back to the first screen: type your name again, tap Start,
// tap through the videos again. Many people saw the first screen more than once, and some of them gave up there.
//
// This small note on the phone says "this person already started interview <token> under this name, and
// (maybe) is past the videos", so a reload goes straight back to where they were. The answers themselves
// are on the server (pre_screening_save); this only replaces the two things the server cannot know
// without being asked again: the name they typed and whether they are past the videos.
const KEY = 'md_prescreen_resume';

/** The server picks an open interview back up for 20 hours; stay inside that. */
export const RESUME_MARK_TTL_MS = 19 * 3_600_000;
/** After this the server no longer has the interview open: Start makes a new, empty one. */
export const ANSWERS_KEPT_MS = 20 * 3_600_000;

export type ResumeMark = {
   /** The account that started it: two people can share one phone. */
   userId: string;
   token: string;
   name: string;
   /** When this interview was first started on this phone. */
   at: number;
   pastVideos: boolean;
   /** The whole income part is behind them (cards, statement step, follow-up interview): next is the health question. */
   pastIncome?: boolean;
};

/** A stored mark that can still be used by this account for this interview, or null. Pure. */
export const usableResumeMark = (
   raw: unknown,
   token: string | null | undefined,
   userId: string | null | undefined,
   now = Date.now()
): ResumeMark | null => {
   if (!raw || typeof raw !== 'object' || !token || !userId) return null;
   const mark = raw as Partial<ResumeMark>;
   if (mark.userId !== userId || mark.token !== token || typeof mark.name !== 'string' || typeof mark.at !== 'number') return null;
   if (mark.name.trim().length < 2) return null;
   if (now - mark.at < 0 || now - mark.at >= RESUME_MARK_TTL_MS) return null;
   return {
      userId,
      token,
      name: mark.name.trim(),
      at: mark.at,
      pastVideos: mark.pastVideos === true,
      pastIncome: mark.pastIncome === true
   };
};

/** The mark to store after a start: keeps the first start time and "past the videos" for the same interview. Pure. */
export const nextResumeMark = (previous: ResumeMark | null, token: string, userId: string, name: string, now = Date.now()): ResumeMark =>
   previous && previous.token === token && previous.userId === userId
      ? {
           userId,
           token,
           name: name.trim() || previous.name,
           at: previous.at,
           pastVideos: previous.pastVideos,
           pastIncome: previous.pastIncome === true
        }
      : { userId, token, name: name.trim(), at: now, pastVideos: false, pastIncome: false };

const readRaw = (): unknown => {
   try {
      return JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
   } catch {
      return null;
   }
};

export const readResumeMark = (token: string | null | undefined, userId: string | null | undefined, now = Date.now()): ResumeMark | null =>
   usableResumeMark(readRaw(), token, userId, now);

export const writeResumeMark = (mark: ResumeMark | null) => {
   try {
      if (mark) window.localStorage.setItem(KEY, JSON.stringify(mark));
      else window.localStorage.removeItem(KEY);
   } catch {
      // Storage blocked: a reload shows the first screen, as before.
   }
};

/** This account started this interview on this phone more than 20 hours ago: the first screen says the answers ran out. */
export const answersRanOut = (token: string | null | undefined, userId: string | null | undefined, now = Date.now()): boolean => {
   const mark = readRaw() as Partial<ResumeMark> | null;
   return Boolean(
      mark &&
      token &&
      userId &&
      mark.token === token &&
      mark.userId === userId &&
      typeof mark.at === 'number' &&
      now - mark.at >= ANSWERS_KEPT_MS
   );
};

/** The income part is done (or, going back into it, not any more): where a reload after it lands. */
export const markPastIncome = (token: string, userId: string | null | undefined, past: boolean) => {
   const mark = readResumeMark(token, userId);
   if (mark && mark.pastIncome !== past) writeResumeMark({ ...mark, pastIncome: past });
};

/** They are past the videos of this interview: a reload does not show them again. */
export const markPastVideos = (token: string, userId: string | null | undefined) => {
   const mark = readResumeMark(token, userId);
   if (mark && !mark.pastVideos) writeResumeMark({ ...mark, pastVideos: true });
};
