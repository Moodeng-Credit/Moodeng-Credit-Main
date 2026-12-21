// What admin_interview_videos sends back, checked, and the lines the team reads. Pure (src/test/interviewVideosModel.test.ts).
import { VIDEO_COPY, type VideoId } from '@/lib/intake/interview';

export type InterviewClip = {
   key: string;
   question: string;
   path: string | null;
   /** What they typed at a video question instead of recording. */
   typed: string | null;
   /** The intro is not read while a pre-screening is unfinished. */
   intro: boolean;
   read: { said: string; note: string; transcript: string; answers: boolean; silent: boolean; reading: boolean; prompted: boolean } | null;
};
export type InterviewVideos = { clips: InterviewClip[]; unfinished: boolean };

const rec = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

const FOLLOW_UP = 'A follow-up question';
const questionOf = (qid: string, level: unknown): string => {
   if (qid === 'intro') return 'Introduce yourself in English.';
   const copy = VIDEO_COPY[qid.replace(/^video:/, '') as VideoId] as (typeof VIDEO_COPY)[VideoId] | undefined;
   return copy ? copy[level === 2 ? 1 : 0].en : FOLLOW_UP;
};

const readOf = (raw: unknown): InterviewClip['read'] => {
   const r = rec(raw);
   if (!r || typeof r.answers !== 'boolean') return null;
   // Two lines in English: what they said, then anything notable.
   const [said = '', ...rest] = (str(r.english) ?? '').split('\n');
   const auth = rec(r.auth);
   const transcript = str(r.transcript) ?? '';
   return {
      said: said.trim(),
      note: rest.join(' ').trim(),
      transcript,
      answers: r.answers,
      silent: !transcript,
      reading: auth?.reading === true,
      prompted: auth?.prompted === true
   };
};

export const parseInterviewVideos = (raw: unknown): InterviewVideos => {
   const rows = (Array.isArray(raw) ? raw : []).map(rec).filter((r): r is Record<string, unknown> => Boolean(r && str(r.qid)));
   return {
      clips: rows.map((r) => ({
         key: `${String(r.ps)}:${String(r.seq)}`,
         question: questionOf(str(r.qid) as string, r.level),
         path: str(r.path),
         typed: str(r.typed),
         intro: r.qid === 'intro',
         read: readOf(r.read)
      })),
      // The newest one is what counts: an old unfinished try says nothing about today.
      unfinished: rows.at(-1)?.unfinished === true
   };
};

/** The state shown next to one clip, or null when there is nothing to point out. Pure.
 *  'silent' = our AI heard no words. Not the same as "they said nothing": a muffled voice reads the same way. */
export const clipState = (c: InterviewClip): 'silent' | 'no_answer' | null =>
   !c.read || c.read.answers ? null : c.read.silent ? 'silent' : 'no_answer';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The one line under the title. Pure. */
export const interviewVideosLine = (v: InterviewVideos): string => {
   const recorded = v.clips.filter((c) => !c.typed);
   const silent = recorded.filter((c) => clipState(c) === 'silent').length;
   const missed = recorded.filter((c) => clipState(c) === 'no_answer').length;
   const bad = [
      silent ? `${silent} where we heard no words` : '',
      missed ? `${missed} that ${missed === 1 ? 'does' : 'do'} not answer the question` : ''
   ].filter(Boolean);
   return `${count(recorded.length, 'video', 'videos')} from their pre-screening${bad.length ? `, ${bad.join(' and ')}` : ''}.`;
};
