// Scene start times (seconds) of our own cash-out videos in public/cashout-videos/, made together with
// the videos. Both languages have the same scenes but different lengths, so switching language has to
// jump by scene, never by seconds. New video = new numbers here.

export type VideoApp = 'gcrypto' | 'pdax';
export type VideoLang = 'fil' | 'en';

export const VIDEO_SCENES: Record<VideoApp, { cashOutScene: number; starts: Record<VideoLang, number[]> }> = {
   gcrypto: {
      cashOutScene: 8,
      starts: {
         fil: [0, 4.75, 13.31, 25.49, 28.67, 31.7, 39.27, 42.83, 48.05, 50.84, 56.87, 64.79],
         en: [0, 5.17, 12.48, 23.49, 25.91, 28.65, 36.05, 39.84, 44.12, 46.95, 52.46, 59.09]
      }
   },
   pdax: {
      cashOutScene: 7,
      starts: {
         fil: [0, 5.68, 12.14, 22.88, 30.37, 37.67, 41.23, 46.65, 53.92, 61.6, 64.85, 71.29, 74.69, 80.39, 88.44],
         en: [0, 5.38, 10.55, 21.32, 26.82, 33.88, 37.41, 41.93, 48.19, 55.12, 57.59, 61.97, 65.16, 70.92, 76.98]
      }
   }
};

/** Which scene is playing at this second. */
export function sceneAt(app: VideoApp, lang: VideoLang, seconds: number): number {
   const starts = VIDEO_SCENES[app].starts[lang];
   let scene = 0;
   starts.forEach((start, i) => {
      if (seconds >= start - 0.05) scene = i;
   });
   return scene;
}

/** Where the same scene starts in another language's video. A touch later, so the still picture is
 *  this scene and not the end of the one before. */
export function sceneStart(app: VideoApp, lang: VideoLang, scene: number): number {
   const starts = VIDEO_SCENES[app].starts[lang];
   const i = Math.min(Math.max(scene, 0), starts.length - 1);
   return i === 0 ? 0 : starts[i] + 0.25;
}
