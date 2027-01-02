import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { extraFiles, extrasScript, pageSources, PRELOADED_EXTRAS, PRELOADED_ROUTES, preloadScript, routeFiles, routePreloadsPlugin } from '../../scripts/routePreloads';

const read = (path: string) => readFileSync(path, 'utf8');
const app = read('src/App.tsx');

describe('pages load as their own files', () => {
   it('App.tsx imports no page directly', () => {
      const SETTINGS_ONLY = ['@/views/dashboard-v2/previewParams']; // a few lines, no screen
      const direct = [...app.matchAll(/^import (?!type)[^;]*from '(@\/(?:app|views)\/[^']+)';/gm)].map((m) => m[1]);
      expect(direct.filter((path) => !SETTINGS_ONLY.includes(path))).toEqual([]);
   });

   it('every preloaded address names a page and a route that exist in App.tsx', () => {
      const sources = pageSources(app);
      for (const [route, page] of Object.entries(PRELOADED_ROUTES)) {
         expect(sources[page], `${page} for ${route}`).toBeTruthy();
         expect(app).toContain(`path="${route}"`);
      }
   });

   it('asks only for what the page adds to the main file', () => {
      const appSource = "const Login = /* @__PURE__ */ lazyPage(() => import('@/app/x/page'));";
      const all = Object.values(PRELOADED_ROUTES)
         .map((page) => appSource.replace('Login', page))
         .join('\n');
      const bundle = {
         'main.js': { type: 'chunk', isEntry: true, imports: ['shared.js'] },
         'shared.js': { type: 'chunk', imports: [] },
         'page.js': { type: 'chunk', facadeModuleId: '/repo/src/app/x/page.tsx', imports: ['shared.js', 'form.js'] },
         'form.js': { type: 'chunk', imports: ['page.js'] }
      };
      expect(routeFiles(bundle, all)['/sign-in']).toEqual(['page.js', 'form.js']);
   });

   it('asks for the wallet stack with a page that uses a wallet, and for the style files of both', () => {
      const all = Object.values(PRELOADED_ROUTES)
         .map((page) => `const ${page} = /* @__PURE__ */ ${page === 'RequestBoard' ? 'walletPage' : 'lazyPage'}(() => import('@/app/x/page'));`)
         .join('\n');
      const bundle = {
         'main.js': { type: 'chunk', isEntry: true, imports: [], viteMetadata: { importedCss: new Set(['main.css']) } },
         'page.js': { type: 'chunk', facadeModuleId: '/repo/src/app/x/page.tsx', imports: ['main.js'], viteMetadata: { importedCss: new Set(['page.css', 'main.css']) } },
         'wallet.js': { type: 'chunk', facadeModuleId: '/repo/src/components/WalletStack.tsx', imports: [], viteMetadata: { importedCss: new Set(['wallet.css']) } }
      };
      expect(routeFiles(bundle, all)['/sign-in']).toEqual(['page.css', 'page.js']);
      expect(routeFiles(bundle, all)['/request-board']).toEqual(['page.css', 'wallet.css', 'page.js', 'wallet.js']);
   });

   it('the script in index.html adds the files for the open address only', () => {
      const script = preloadScript({ '/sign-in': ['a.js', 'b.js'], '/screen': ['c.js'] });
      const asked = (path: string) => {
         document.head.innerHTML = '';
         window.history.replaceState(null, '', path);
         new Function(script)();
         return [...document.head.querySelectorAll('link[rel=modulepreload]')].map((link) => link.getAttribute('href'));
      };
      expect(asked('/sign-in/')).toEqual(['/a.js', '/b.js']);
      expect(asked('/screen/ABC')).toEqual(['/c.js']);
      expect(asked('/team')).toEqual([]);
      expect(asked('/constructor')).toEqual([]);
      new Function(preloadScript({ '/constructor': ['p.css'] }))();
      const style = document.head.querySelector('link');
      expect([style?.rel, (style as HTMLLinkElement | null)?.as, style?.getAttribute('href')]).toEqual(['preload', 'style', '/p.css']);
   });
});

describe('what lies over the pages for some people only', () => {
   const bundle = {
      'main.js': { type: 'chunk', isEntry: true, imports: ['shared.js'] },
      'shared.js': { type: 'chunk', imports: [] },
      'signed.js': { type: 'chunk', facadeModuleId: '/repo/src/components/SignedInExtras.tsx', imports: ['shared.js', 'card.js'] },
      'card.js': { type: 'chunk', imports: [] },
      'more.js': { type: 'chunk', moduleIds: ['/repo/src/views/indonesia/ui.tsx'], imports: ['shared.js'] },
      'open.js': { type: 'chunk', facadeModuleId: '/repo/src/components/OpenInBrowserScreen.tsx', imports: ['card.js'] }
   };
   const script = extrasScript(extraFiles(bundle));
   const asked = (path: string, { cookie = '', ua = 'Mozilla/5.0 (Linux; Android 13) Chrome/140.0.0.0 Mobile Safari/537.36' } = {}) => {
      document.head.innerHTML = '';
      window.history.replaceState(null, '', path);
      const page = { get cookie() { return cookie; }, createElement: (tag: string) => document.createElement(tag), head: document.head };
      new Function('document', 'navigator', script)(page, { userAgent: ua });
      return [...document.head.querySelectorAll('link')].map((link) => link.getAttribute('href'));
   };
   const FB = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/23G83 [FBAN/FBIOS;FBAV/582.0]';

   it('is asked for with the main file, by the people it is for', () => {
      expect(asked('/dashboard', { cookie: 'a=1; sb-abc123-auth-token.0=x' })).toEqual(['/signed.js', '/card.js', '/more.js']);
      expect(asked('/sign-up', { ua: FB })).toEqual(['/more.js', '/open.js', '/card.js']);
      expect(asked('/screen/ABC')).toEqual(['/more.js']);
   });
   it('and by nobody else', () => {
      expect(asked('/')).toEqual([]);
      expect(asked('/dashboard')).toEqual([]);
      expect(asked('/sign-up')).toEqual(['/more.js']);
      expect(asked('/dashboard', { ua: FB })).toEqual([]);
   });
   it('before the main file, so it is there as early as when it was in it', () => {
      const pages = Object.values(PRELOADED_ROUTES)
         .map((page) => `const ${page} = /* @__PURE__ */ lazyPage(() => import('@/app/x/page'));`)
         .join('\n');
      const html = '<head><meta charset="UTF-8"><script type="module" src="/main.js"></script></head>';
      const plugin = routePreloadsPlugin(() => pages) as unknown as {
         transformIndexHtml: { handler: (html: string, ctx: { bundle: object }) => { html: string } };
      };
      const page = { type: 'chunk', facadeModuleId: '/repo/src/app/x/page.tsx', imports: [] };
      const wallet = { type: 'chunk', facadeModuleId: '/repo/src/components/WalletStack.tsx', imports: [] };
      const out = plugin.transformIndexHtml.handler(html, { bundle: { ...bundle, 'page.js': page, 'wallet.js': wallet } }).html;
      expect(out.indexOf('charset')).toBeLessThan(out.indexOf('signed.js'));
      expect(out.indexOf('signed.js')).toBeGreaterThan(0);
      expect(out.indexOf('signed.js')).toBeLessThan(out.indexOf('type="module"'));
   });
   it('names files that App.tsx really loads later', () => {
      const source = app + read('src/components/OpenInBrowserPrompt.tsx');
      const named = PRELOADED_EXTRAS.flatMap(({ sources }) => sources);
      for (const file of ['src/components/SignedInExtras', 'src/components/OpenInBrowserScreen']) {
         expect(named).toContain(file);
         expect(source).toContain(`import('@/${file.slice(4)}')`);
      }
   });
});

describe('the Fund window (team only)', () => {
   it('is never imported directly, so borrowers opening the board do not download it', () => {
      const direct = globSync('src/{views,components,app,hooks,lib}/**/*.{ts,tsx}').filter((path) =>
         /^(?:import|export) (?!type)[^;]*from '@\/components\/funding\/(?:FundingMethodModal|FundCheck|fundSignals)'/m.test(read(path))
      );
      expect(direct.filter((path) => !path.startsWith('src/components/funding/'))).toEqual([]);
      expect(read('src/views/dashboard/components/UserCard.tsx')).toContain("import('@/components/funding/FundingMethodModal')");
   });
});

describe('page stylesheets', () => {
   // Loaded with their own page before 2026-12-23 too, so they always came after Tailwind.
   const OWN_FILE = [
      'src/app/screen/intake/interviewCards/iv.css',
      'src/components/agency/companyApp.css',
      'src/components/creditRecord/recordDocument.css',
      'src/components/statement/meter.css',
      'src/components/statement/statement.css',
      'src/views/pandesal/pandesal.css',
      'src/views/tansan/handoff.css',
      'src/views/tansan/tansan.css',
      // New on 2026-12-23: the Fund window (admins only) loads it, with the admin's bento.css, on top of Tailwind.
      'src/components/funding/fund.css',
      // New on 2026-12-29: the follow-up page (team only). Every class starts with fu, so no other page changes.
      'src/app/follow-up/followUp.css',
      // New on 2026-12-29: the slide on cash out and repay. Every class starts with money-slide, so no other page changes.
      'src/components/slide/slide.css',
      // New on 2026-12-29: the race track on the home screen. Every class starts with at-, so no other page changes.
      'src/components/track/track.css',
      // New on 2026-12-30: the family band on "About you". Every class starts with fs- (is-in, is-out and is-off only together with one), so no other page changes.
      'src/components/aboutYou/familyStage.css',
      // New on 2026-12-30: the paw on the guide screenshots. Every class starts with guide-paw or guide-chip, so no other page changes.
      'src/components/guide/guideShot.css',
      // New on 2026-12-31: the progress pill over the papers step. Every class starts with ppl-, so no other page changes.
      'src/components/papersGuide/papersPill.css',
      // New on 2026-12-31: a question about a paper slides in. Every class starts with pq-, so no other page changes.
      'src/components/paperQuestion.css',
      // New on 2026-12-31: the repayment day on the loan request. Every class starts with repay-, so no other page changes.
      'src/views/dashboard/components/repayDay.css',
      // New on 2027-01-01: Morning Rush, its own page. Every rule starts with .tsn.rush, so no other page changes.
      'src/views/tansan/rush/rush.css',
      // New on 2027-01-02: the purse and "What you can get". Every class starts with purse or wyg, so no other page changes.
      'src/views/pandesal/purse.css',
      // New on 2027-01-02: the dressing room, its own page. Every rule starts with .drs or doll-, so no other page changes.
      'src/views/pandesal/dress/dress.css',
      // New on 2027-01-01: Moodeng who moves, in her room. Every class is moo or starts with moo-, so no other page changes.
      'src/views/pandesal/moo/moo.css',
      // New on 2027-01-02: the zoo gift's card and its keepsake. Every rule names .zoo, zoo- or data-zoo, so no other page changes.
      'src/views/pandesal/zoo/zoo.css'
   ];
   // Used by nothing that is live.
   const UNUSED = ['src/components/mecha/mecha.css', 'src/views/landing/styles/MainLandingPage.css', 'src/views/login/styles/Login.css'];

   it('are in the main file ahead of Tailwind, or known to load with their page', () => {
      const listed = [...read('src/styles/pageStyles.ts').matchAll(/import '@\/([^']+\.css)'/g)].map((m) => `src/${m[1]}`);
      const found = globSync('src/{views,components,app}/**/*.css').filter((path) => !path.startsWith('src/app/admin/'));
      expect(found.filter((path) => ![...listed, ...OWN_FILE, ...UNUSED].includes(path))).toEqual([]);
      const main = read('src/main.tsx');
      expect(main.indexOf('@/styles/pageStyles')).toBeGreaterThan(-1);
      expect(main.indexOf('@/styles/pageStyles')).toBeLessThan(main.indexOf('./globals.css'));
   });

   it('keep their order (later ones win ties; sorting them alphabetically changes how pages look)', () => {
      const names = [...read('src/styles/pageStyles.ts').matchAll(/^import '.*\/([^/]+)\.css';$/gm)].map((m) => m[1]);
      expect(names.join(' ')).toBe(
         'BorrowerBenefits MoodengBlogs AcademyGuide CreditLevelingGuide papersGuide HowCreditLevelsWork PublicGuide WhyUsdc signup cards2 style LenderBenefits recordSeal requestStatus nextStep baseLessons withdraw-theme'
      );
   });

   it('the landing pages show before Google has sent the fonts, and still get them', () => {
      for (const path of globSync('public/landing/*.css')) expect(read(path), path).not.toMatch(/@import\s+(url\()?['"]?https?:/);
      for (const name of ['index', 'old-mobile', 'how-it-works', 'how-to-repay', 'how-to-cash-out', 'credit-levels', 'for-lenders', 'about', 'companies', 'book']) {
         const html = read(`public/landing/${name}.html`).replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
         const fonts = html.match(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/g) ?? [];
         expect(fonts.length, name).toBe(1);
         expect(fonts[0], name).toContain(`media="print" onload="this.media='all'"`);
      }
      // The sections that stay still while you scroll have a measured height: measured again once the fonts are there.
      for (const path of ['public/landing/flow-section.js', 'public/landing/how-it-works.html'])
         expect(read(path), path).toContain("document.fonts.addEventListener('loadingdone'");
   });

   it('no stylesheet waits for another server before the page can show', () => {
      expect(read('src/globals.css')).not.toMatch(/@import\s+(url\()?['"]?https?:/);
      expect(read('src/styles/fonts.css').match(/font-family: 'SF Pro Display'/g)?.length).toBe(
         read('src/styles/fonts.css').match(/font-display: swap/g)?.length
      );
   });
});

describe('vercel.json file caching', () => {
   type Route = { src?: string; dest?: string; status?: number; handle?: string; headers?: Record<string, string>; continue?: boolean };
   const routes = (JSON.parse(read('vercel.json')) as { routes: Route[] }).routes;
   const hit = routes.findIndex((r) => r.handle === 'hit');
   const files = routes.findIndex((r) => r.handle === 'filesystem');
   const cacheOf = (path: string) => routes.slice(hit + 1).find((r) => new RegExp(r.src ?? '').test(path))?.headers?.['Cache-Control'];

   it('a missing code file is a real 404, never the app page', () => {
      const first = routes.slice(files + 1, hit).find((r) => new RegExp(r.src ?? '').test('/assets/gone-123.js'));
      expect(first?.status).toBe(404);
      const copy = routes.slice(files + 1, hit).find((r) => new RegExp(r.src ?? '').test('/assets-br/gone-123.js'));
      expect(copy?.status).toBe(404);
      expect(routes.slice(files + 1, hit).find((r) => new RegExp(r.src ?? '').test('/dashboard'))?.dest).toBe('/index.html');
   });

   it('code and style files go out as our own brotli copy, only to a browser that takes brotli', () => {
      const swap = routes.slice(0, files).filter((r) => r.dest === '/assets-br/$1') as (Route & { has?: { type: string; key: string; value: string }[] })[];
      expect(swap).toHaveLength(1);
      const [{ src, has }] = swap;
      const takes = (path: string) => new RegExp(src ?? '').test(path);
      expect(['/assets/index-a.js', '/assets/index-a.css', '/assets/deep/w.mjs'].every(takes)).toBe(true);
      expect(['/assets/a.wasm', '/assets/a.woff2', '/assets/a.png', '/landing/site.js', '/sw.js'].some(takes)).toBe(false);
      expect(has).toHaveLength(1);
      expect([has?.[0].type, has?.[0].key]).toEqual(['header', 'accept-encoding']);
      const br = new RegExp(`^${has?.[0].value}$`);
      expect(br.test('gzip, deflate, br, zstd')).toBe(true);
      expect(br.test('gzip, deflate')).toBe(false);
      // vercel.json never looks back at the plain file, so the copies must be made last in the build.
      expect((JSON.parse(read('vercel.json')) as { buildCommand: string }).buildCommand).toMatch(/&& node scripts\/precompress\.mjs$/);
   });

   it('the long cache is only given to files that were found', () => {
      expect(cacheOf('/assets/index-abc.js')).toBe('public, max-age=31536000, immutable');
      expect(cacheOf('/assets-br/index-abc.js')).toBe('public, max-age=31536000, immutable');
      expect(cacheOf('/hippos/loadstory/frame-a.webp')).toBe('public, max-age=86400');
      expect(cacheOf('/landing/site.js')).toBeUndefined();
      expect(cacheOf('/index.html')).toBeUndefined();
      expect(routes.slice(0, hit).some((r) => r.headers?.['Cache-Control'])).toBe(false);
      expect(routes.slice(hit + 1).every((r) => r.continue && !r.dest && !r.status)).toBe(true);
      // "This is brotli" is only said of a file that was found, and only of our own copies.
      expect(routes.filter((r) => r.headers?.['Content-Encoding']).map((r) => r.src)).toEqual(['^/assets-br/.*$']);
      expect(routes.slice(0, hit).some((r) => r.headers?.['Content-Encoding'])).toBe(false);
   });
});
