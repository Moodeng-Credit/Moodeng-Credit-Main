// Did she speak in her video answer? (2026-12-01: the first statement-step applicant's work video was recorded
// silent — 0 s spoken — and nothing told her.) Measured ON THE PHONE while recording: the microphone's level
// every VOICE_FRAME_MS (Web Audio AnalyserNode RMS of the time-domain signal, -1..1), then counted here. Pure
// (src/test/videoVoice.test.ts).
//
// The rule: a frame is voice when it is clearly above the room. The room is the quiet end of this recording
// (its 20th-percentile level, capped at ROOM_MAX so someone who talks the whole time is never measured against
// her own voice); voice is at least VOICE_OVER_ROOM × that, and never below VOICE_MIN_RMS (the browser's noise
// suppression leaves a quiet room around 0.001–0.006; normal talking at arm's length is 0.02–0.2). Fewer than MIN_VOICE_SECONDS of voice = "I couldn't hear you": the clip is not taken.
// FAILS OPEN: no measurement (no Web Audio, a camera-app file, an audio graph that never ran → all exact
// zeros) = null = not checked, never "silent".
export const VOICE_FRAME_MS = 100;
export const VOICE_MIN_RMS = 0.015;
export const VOICE_OVER_ROOM = 4;
export const ROOM_MAX = 0.006;
export const MIN_VOICE_SECONDS = 3;

/** RMS of one frame of samples. Pure. */
export const rmsOf = (buf: ArrayLike<number>): number => {
   let s = 0;
   for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
   return buf.length ? Math.sqrt(s / buf.length) : 0;
};

/** The level above which a frame counts as voice, for this recording. Pure. */
export const voiceThreshold = (levels: number[]): number => {
   if (!levels.length) return VOICE_MIN_RMS;
   const sorted = [...levels].sort((a, b) => a - b);
   const room = Math.min(ROOM_MAX, sorted[Math.floor(sorted.length * 0.2)]);
   return Math.max(VOICE_MIN_RMS, room * VOICE_OVER_ROOM);
};

/** Seconds of voice in a recording's levels, or null when it could not be measured. Pure. */
export const voicedSeconds = (levels: number[], frameMs = VOICE_FRAME_MS): number | null => {
   if (!levels.length || levels.every((l) => l === 0)) return null;
   const t = voiceThreshold(levels);
   const n = levels.filter((l) => l >= t).length;
   return Math.round(((n * frameMs) / 1000) * 10) / 10;
};

/** null (not measured) is never silent. Pure. */
export const isSilent = (voiced: number | null | undefined) => typeof voiced === 'number' && voiced < MIN_VOICE_SECONDS;

/** The question, short enough for her bubble ("Please answer out loud: …"). Pure. */
export const shortQuestion = (q: string, max = 90): string => {
   const plain = q.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
   const first = /^(.+?[?.!])(\s|$)/.exec(plain)?.[1] ?? plain;
   return first.length <= max ? first : `${first.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
};

export type SilentStep = { level: 1 | 2 | 3; pose: string; line: 'vSilent1' | 'vSilent2' | 'vSilent3' };
/** Each silent try makes her firmer on the same card (the proof flow's order). Pure. */
export const silentStepOf = (tries: number): SilentStep => {
   const level = Math.min(3, Math.max(1, tries)) as 1 | 2 | 3;
   return level === 3
      ? { level, pose: 'h-serious', line: 'vSilent3' }
      : level === 2
        ? { level, pose: 'h-disappointed', line: 'vSilent2' }
        : { level, pose: 'h-sad', line: 'vSilent1' };
};
