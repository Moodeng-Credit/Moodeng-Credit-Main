import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VIDEO_SCENES } from '@/views/withdraw/cashOutVideos';

const routes = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { routes: { src?: string; dest?: string }[] }).routes;
const servedBy = (path: string) => routes.find((r) => r.src && r.dest && new RegExp(r.src).test(path))?.dest;
const page = readFileSync('public/cash-out-video.html', 'utf8');
const video = () => document.querySelector('video') as HTMLVideoElement;
const src = () => video().getAttribute('src');

const open = (path: string) => {
   window.history.replaceState({}, '', path);
   document.body.innerHTML = /<body>([\s\S]*)<script>/.exec(page)?.[1] ?? '';
   new Function(/<script>([\s\S]*)<\/script>/.exec(page)?.[1] ?? '')();
};

describe('the cash-out video page (moodeng.app/watch/…)', () => {
   beforeEach(() => {
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
   });

   it('is served on its links only', () => {
      for (const path of ['/watch/gcrypto', '/watch/pdax/', '/watch/gcrypto/fil', '/watch/pdax/en']) expect(servedBy(path), path).toBe('/cash-out-video.html');
      for (const path of ['/watch', '/watch/maya', '/watch/pdax/xx']) expect(servedBy(path), path).toBe('/index.html');
   });

   it('opens the right video, and every file exists', () => {
      for (const app of ['gcrypto', 'pdax'])
         for (const lang of ['fil', 'en']) {
            open(`/watch/${app}/${lang}`);
            expect(src()).toBe(`/cashout-videos/${app}-${lang}.mp4`);
            expect(existsSync(`public${src()}`)).toBe(true);
            expect(existsSync(`public${video().getAttribute('poster')}`)).toBe(true);
         }
   });

   it('has the same scene times as the Cash out page', () => {
      const starts = JSON.parse(/var STARTS = (.*);/.exec(page)?.[1] ?? '{}');
      expect(starts).toEqual({ gcrypto: VIDEO_SCENES.gcrypto.starts, pdax: VIDEO_SCENES.pdax.starts });
   });

   it('keeps the scene when the language changes', () => {
      open('/watch/pdax/fil');
      Object.defineProperty(video(), 'readyState', { value: 4, configurable: true });
      video().currentTime = VIDEO_SCENES.pdax.starts.fil[7] + 1;
      document.querySelector<HTMLButtonElement>('[data-lang="en"]')?.click();
      expect(src()).toBe('/cashout-videos/pdax-en.mp4');
      video().dispatchEvent(new Event('loadedmetadata'));
      expect(video().currentTime).toBeCloseTo(VIDEO_SCENES.pdax.starts.en[7] + 0.25);
   });
});
