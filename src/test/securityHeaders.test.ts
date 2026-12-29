import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// vercel.json stops at the first rule that has no `continue`, and the landing pages have none, so the header rules
// must come first or those pages go out without them. No preview deploys here: staging is the live site.

type Route = {
   src?: string;
   dest?: string;
   status?: number;
   handle?: string;
   methods?: string[];
   headers?: Record<string, string>;
   continue?: boolean;
};
const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { routes: Route[]; headers?: unknown };
const { routes } = config;
const beforeFiles = routes.slice(
   0,
   routes.findIndex((r) => r.handle === 'filesystem')
);

/** The rules one address passes through before the files are looked up. */
const rulesFor = (path: string): Route[] => {
   const passed: Route[] = [];
   for (const rule of beforeFiles) {
      if (!new RegExp(rule.src ?? '').test(path)) continue;
      passed.push(rule);
      if (!rule.continue) break;
   }
   return passed;
};
const headersFor = (path: string): Record<string, string> => Object.assign({}, ...rulesFor(path).map((r) => r.headers ?? {}));

const SAFE = {
   'X-Content-Type-Options': 'nosniff',
   'X-Frame-Options': 'SAMEORIGIN',
   'Content-Security-Policy': "frame-ancestors 'self'"
};

describe('vercel.json security headers', () => {
   it('the two header rules come first and only add headers', () => {
      expect(routes[0]).toEqual({ src: '^/.*$', headers: SAFE, continue: true });
      expect(routes[1]).toEqual({
         src: '^/(?!r/).*$',
         headers: { 'Referrer-Policy': 'strict-origin-when-cross-origin' },
         continue: true
      });
      // `headers` next to `routes` is refused by Vercel.
      expect(config.headers).toBeUndefined();
   });

   it('every page and file gets them', () => {
      for (const path of [
         '/',
         '/investor-relations',
         '/admin',
         '/dashboard',
         '/invite/MAHJID',
         '/v/00000000-0000-0000-0000-000000000000',
         '/t/abcdefghij0123456789',
         '/assets/x.js'
      ]) {
         expect(headersFor(path), path).toEqual({ ...SAFE, 'Referrer-Policy': 'strict-origin-when-cross-origin' });
      }
   });

   it('a credit record link still sends no referrer at all, set by one rule only', () => {
      expect(headersFor('/r/7KQ2-M4XD')).toMatchObject({ ...SAFE, 'Referrer-Policy': 'no-referrer' });
      expect(rulesFor('/r/7KQ2-M4XD').filter((r) => r.headers?.['Referrer-Policy'])).toHaveLength(1);
   });

   it('nothing that could break sign-in popups, the camera or the wallet', () => {
      const names = routes.flatMap((r) => Object.keys(r.headers ?? {}));
      expect(names.filter((n) => /^permissions-policy$|^cross-origin-|-report-only$/i.test(n))).toEqual([]);
   });

   it('the short links that go to our functions only pass on a normal page open', () => {
      const proxies = routes.filter((r) => r.dest?.startsWith('https://'));
      expect(proxies).toHaveLength(2);
      for (const rule of proxies) expect(rule.methods).toEqual(['GET', 'HEAD']);
   });
});
