import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { ImagesBinding } from '../../cloudflare/imageStrips';
import { answerFor, partOf, type Rule } from '../../cloudflare/rules';
import worker from '../../cloudflare/worker';
import config from '../../vercel.json';

const rules = config.routes as Rule[];
const get = (path: string) => answerFor(rules, path, 'GET');

describe('the address rules on Cloudflare follow vercel.json', () => {
   it('answers the pages with their own file first', () => {
      expect(get('/').files[0]).toBe('/landing/index.html');
      expect(get('/about/').files[0]).toBe('/landing/about.html');
      expect(get('/blogs/some-article').files[0]).toBe('/blogs/some-article/index.html');
      expect(get('/gcrypto/1.2').files[0]).toBe('/gcrypto-guide.html');
      expect(get('/invite/xMAHJx').files[0]).toBe('/scam-warning.html');
   });
   it('opens the app for an article that has no page of its own, as Vercel does', () => {
      expect(get('/blogs/not-written-yet').files).toEqual(['/blogs/not-written-yet/index.html', '/index.html']);
      expect(get('/about').files).toEqual(['/landing/about.html', '/index.html']);
   });
   it('gives every other address the app', () => {
      expect(get('/dashboard').files).toEqual(['/dashboard', '/index.html']);
      expect(get('/admin/user/1').files.at(-1)).toBe('/index.html');
   });
   it('never answers a missing code file with the app', () => {
      const old = get('/assets/index-old.js');
      expect(old.files).not.toContain('/index.html');
      expect(old.status).toBe(404);
   });
   it('never answers a missing list of kept files with the app', () => {
      expect(get('/kept-files.json')).toMatchObject({ files: ['/kept-files.json'], status: 404 });
   });
   it('sends voucher and Messenger links on, for looking only', () => {
      const id = '00000000-0000-4000-8000-000000000000';
      expect(get(`/v/${id}`).proxy).toMatch(new RegExp(`^https://.+\\?go=${id}$`));
      expect(answerFor(rules, `/v/${id}`, 'POST').proxy).toBeNull();
   });
   it('keeps the old team page moving to About', () => {
      expect(get('/team')).toMatchObject({ status: 301, headers: { Location: '/about' } });
   });
   it('keeps private links out of search and hides where people came from', () => {
      expect(get('/r/abc').headers).toMatchObject({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' });
      expect(get('/dashboard').headers['X-Frame-Options']).toBe('SAMEORIGIN');
   });
   it('cuts a video the way an iPhone asks for it', () => {
      expect(partOf(null, 1000)).toBe('whole');
      expect(partOf('bytes=0-1', 1000)).toEqual({ start: 0, end: 1 });
      expect(partOf('bytes=500-', 1000)).toEqual({ start: 500, end: 999 });
      expect(partOf('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
      expect(partOf('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
      expect(partOf('bytes=1000-', 1000)).toBe('none');
      expect(partOf('lines=1-2', 1000)).toBe('whole');
   });
   it('knows every kind of rule in the file: a new kind must be added to rules.ts first', () => {
      const known = ['src', 'dest', 'status', 'methods', 'headers', 'continue', 'has', 'handle'];
      expect(rules.flatMap((r) => Object.keys(r)).filter((k) => !known.includes(k))).toEqual([]);
      expect(rules.filter((r) => r.has).map((r) => r.dest)).toEqual(['/assets-br/$1']);
      expect(existsSync('wrangler.jsonc')).toBe(true);
   });
});

// The worker itself, with made-up files instead of Cloudflare's store.
describe('the worker answers like the live site', () => {
   const files: Record<string, string> = { '/index.html': 'APP', '/landing/about.html': 'ABOUT', '/clip.mp4': '0123456789' };
   const env = {
      // Only the picture cutter uses it (cloudflareImageStrips.test.ts).
      IMAGES: {} as ImagesBinding,
      ASSETS: {
         fetch: async (req: Request) => {
            const body = files[new URL(req.url).pathname];
            return body === undefined
               ? new Response('no', { status: 404 })
               : new Response(body, { headers: { 'Content-Type': 'text/plain' } });
         }
      }
   };
   const ask = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://moodeng.app${path}`, init), env);

   it('serves a page, the app for the rest, and the headers Vercel sent', async () => {
      const about = await ask('/about');
      expect(await about.text()).toBe('ABOUT');
      expect(about.headers.get('Strict-Transport-Security')).toBe('max-age=63072000');
      expect(about.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(about.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
      expect(await (await ask('/dashboard')).text()).toBe('APP');
      expect((await ask('/assets/gone.js')).status).toBe(404);
      expect((await ask('/api/other', { method: 'POST' })).status).toBe(404);
      expect((await ask('/dashboard', { method: 'POST' })).status).toBe(405);
   });
   it('gives a video in parts', async () => {
      const part = await ask('/clip.mp4', { headers: { Range: 'bytes=2-5' } });
      expect(part.status).toBe(206);
      expect(part.headers.get('Content-Range')).toBe('bytes 2-5/10');
      expect(await part.text()).toBe('2345');
      const whole = await ask('/clip.mp4');
      expect(whole.status).toBe(200);
      expect(whole.headers.get('Accept-Ranges')).toBe('bytes');
      expect((await ask('/clip.mp4', { headers: { Range: 'bytes=50-' } })).status).toBe(416);
      expect((await ask('/none.mp4')).status).toBe(404);
   });
});
