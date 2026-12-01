// How answer videos are recorded in the browser: one place for both recorders (the pre-screening page's
// AnswerRecorder and the income interview's useClip). Pure (src/test/videoRecorder.test.ts).
//
// 2026-12-01 "the sound is always choppy": in real clips from Android phones (Chrome / Facebook browser), the
// files are fragmented MP4, H.264 + Opus mono 48 kHz at ~19-30 kbps. Their audio timeline has no missing audio
// and headless Chrome and WebKit play them exactly as decoded. The only defect measured: some phones (3 of 9
// clips) gate the pauses between words to below -90 dBFS. That is not proven to be the cause. The cause is not
// established.

/** Container order: the first one this browser can record wins. mp4 first (unchanged): iPhones only record
 * mp4, and Android Chrome's mp4 (H.264 on the phone's encoder + Opus) played back clean in the tests above;
 * webm (VP8 / VP9 + Opus) for browsers without mp4 recording (older Chrome, Firefox). */
export const RECORDER_TYPES = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'] as const;
/** Voice: 64 kbps (was 32 kbps). A quality step, not a proven fix. */
export const AUDIO_BITS_PER_SECOND = 64_000;
/** Picture: a hint only; phone encoders produced 0.17-1.2 Mbps at 500 kbps. */
export const VIDEO_BITS_PER_SECOND = 500_000;
/** Chunks every second (kept as they come; one Blob at the end). */
export const RECORDER_TIMESLICE_MS = 1000;
/** The microphone: the phone's echo / noise processing stays on (the voice check's levels are measured on it);
 * gain control asked for explicitly. */
export const MIC_CONSTRAINTS: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export type RecorderPick = { mimeType: string; options: MediaRecorderOptions };

/** The container + bitrates for this browser, or null when it cannot record in the page. Pure. */
export const pickRecorder = (isTypeSupported: ((type: string) => boolean) | null | undefined): RecorderPick | null => {
   if (typeof isTypeSupported !== 'function') return null;
   const mimeType = RECORDER_TYPES.find((t) => {
      try {
         return isTypeSupported(t);
      } catch {
         return false;
      }
   });
   if (!mimeType) return null;
   return { mimeType, options: { mimeType, audioBitsPerSecond: AUDIO_BITS_PER_SECOND, videoBitsPerSecond: VIDEO_BITS_PER_SECOND } };
};

/** pickRecorder for this browser's MediaRecorder (null when there is none). */
export const browserRecorder = (): RecorderPick | null => {
   if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
   return pickRecorder((t) => MediaRecorder.isTypeSupported(t));
};
