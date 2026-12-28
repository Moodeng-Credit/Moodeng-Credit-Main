import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { sceneAt, sceneStart, VIDEO_SCENES, type VideoApp, type VideoLang } from '@/views/withdraw/cashOutVideos';

const APPS: VideoApp[] = ['gcrypto', 'pdax'];
const LANGS: VideoLang[] = ['fil', 'en'];

describe('cash-out videos', () => {
   it('has the same scenes in both languages, in order', () => {
      for (const app of APPS) {
         const { fil, en } = VIDEO_SCENES[app].starts;
         expect(fil).toHaveLength(en.length);
         for (const starts of [fil, en]) expect([...starts].sort((a, b) => a - b)).toEqual(starts);
      }
   });

   it('keeps the scene when the language changes', () => {
      for (const app of APPS)
         VIDEO_SCENES[app].starts.fil.forEach((start, scene) => {
            expect(sceneAt(app, 'fil', start + 1)).toBe(scene);
            expect(sceneAt(app, 'en', sceneStart(app, 'en', scene))).toBe(scene);
         });
   });

   it('has a video and a first picture for every app and language', () => {
      for (const app of APPS)
         for (const lang of LANGS)
            for (const ext of ['mp4', 'jpg']) expect(existsSync(join(process.cwd(), 'public/cashout-videos', `${app}-${lang}.${ext}`))).toBe(true);
   });
});
