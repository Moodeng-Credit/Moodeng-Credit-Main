import type { Plugin } from 'vite';

// Every page is its own file (App.tsx), so without help a phone would fetch the main file, run it, and only then learn
// which page file it needs. This puts a tiny script in index.html that knows it from the address and asks for the
// page's files at the same time as the main one. A page missing from this list still works; it just starts later.

/** Address → the name of its page in App.tsx. The most opened pages (PostHog, December 2026). */
export const PRELOADED_ROUTES: Record<string, string> = {
   '/sign-in': 'Login',
   '/sign-up': 'SignUp',
   '/auth/verify-code': 'AuthVerifyCode',
   '/forgot-password': 'ForgotPassword',
   '/screen': 'PreScreeningPage',
   '/onboarding/connect': 'ConnectBeforeKycPage',
   '/dashboard': 'DashboardV2',
   '/request-board': 'RequestBoard',
   '/repay': 'RepayRoute',
   '/withdraw': 'WithdrawRoute',
   '/documents': 'DocumentsPage',
   '/history': 'TransactionHistory',
   '/account': 'Account',
   '/account/settings': 'AccountSettings',
   '/account-restricted': 'AccountRestrictedPage',
   '/affiliate': 'AffiliateDashboardPage',
   '/lender/dashboard': 'LenderDashboard'
};

/** Page name → the file App.tsx loads it from, e.g. Login → src/app/sign-in/page. */
export const pageSources = (appSource: string): Record<string, string> =>
   Object.fromEntries(
      [...appSource.matchAll(/const (\w+) = \/\* @__PURE__ \*\/ (?:lazyPage|walletPage)\(\(\) =>\s*import\('@\/([^']+)'\)/g)].map((m) => [
         m[1],
         `src/${m[2]}`
      ])
   );

/** The pages that bring the wallet stack (src/lib/walletPage.tsx): its files are asked for with theirs. */
const WALLET_STACK = 'src/components/WalletStack';
const usesWallet = (appSource: string, page: string) => new RegExp(`const ${page} = [^\\n]*walletPage\\(`).test(appSource);

type Chunk = {
   type: string;
   isEntry?: boolean;
   imports?: string[];
   moduleIds?: string[];
   isDynamicEntry?: boolean;
   facadeModuleId?: string | null;
   /** What Vite notes down: the style files that come with this one. */
   viteMetadata?: { importedCss?: Set<string> };
};

/** The start of the app. A dictionary (scripts/stableChunks.ts) is a file with an address of its own too, and is no start. */
const isStart = (chunk: Chunk) => Boolean(chunk.isEntry) && !chunk.facadeModuleId?.includes('/src/i18n/coverage/');

const withImports = (start: string, bundle: Record<string, Chunk>, seen = new Set<string>()): Set<string> => {
   if (seen.has(start) || bundle[start]?.type !== 'chunk') return seen;
   seen.add(start);
   for (const next of bundle[start].imports ?? []) withImports(next, bundle, seen);
   return seen;
};

/**
 * What lies over the pages for some people only (src/lib/lateComponent.tsx), and who they are: a test the small script can do before the app runs.
 * It was in the main file for everybody until 2027-01-02. Asked for together with the main file, it is there as early as it was.
 */
export const PRELOADED_EXTRAS: Array<{ sources: string[]; when: string }> = [
   // Somebody is signed in: the same question as hasStoredSession (src/lib/inAppHandoff.ts).
   {
      sources: [
         'src/components/SignedInExtras',
         // In app-more (scripts/stableChunks.ts), which most pages of a signed-in person need.
         'src/views/indonesia/ui'
      ],
      when: '/(?:^|;\\s*)sb-[a-z0-9]+-auth-token(?:\\.0)?=/i.test(document.cookie)'
   },
   // app-more again, for the first pages of somebody who is not signed in: they use it too.
   { sources: ['src/views/indonesia/ui'], when: '/^\\/(sign-in|sign-up|screen)(\\/|$)/.test(p)' },
   // "Open Moodeng in Chrome / Safari": only on these two pages and in these browsers (src/lib/openInBrowserPrompt.ts).
   {
      sources: ['src/components/OpenInBrowserScreen'],
      when: "(p==='/sign-in'||p==='/sign-up')&&/FBA[NV]|FB_IAB|FB4A|FBIOS|Instagram|Messenger/i.test(navigator.userAgent)"
   }
];

const finder = (bundle: Record<string, Chunk>) => {
   const names = Object.keys(bundle);
   const everyPage = new Set(names.filter((name) => isStart(bundle[name])).flatMap((name) => [...withImports(name, bundle)]));
   const fileHolding = (source: string, whose: string) => {
      const isIt = (id?: string | null) =>
         (id ?? '')
            .replace(/\\/g, '/')
            .replace(/\.(tsx|ts)$/, '')
            .endsWith(`/${source}`);
      const chunk = names.find((name) => isIt(bundle[name].facadeModuleId)) ?? names.find((name) => (bundle[name].moduleIds ?? []).some(isIt));
      if (!chunk) throw new Error(`routePreloads: no built file holds ${source} (for ${whose})`);
      return chunk;
   };
   const everyPageStyles = new Set([...everyPage].flatMap((name) => [...(bundle[name].viteMetadata?.importedCss ?? [])]));
   /** The files these need beyond the ones every page loads. */
   return (sourcesWanted: string[], whose: string): string[] => {
      const scripts = [...new Set(sourcesWanted.flatMap((file) => [...withImports(fileHolding(file, whose), bundle)]))].filter((name) => !everyPage.has(name));
      // Their style files too: the page is not shown before those are in, and the app would only ask for them once it runs.
      const styles = new Set(scripts.flatMap((name) => [...(bundle[name].viteMetadata?.importedCss ?? [])]).filter((name) => !everyPageStyles.has(name)));
      return [...styles, ...scripts];
   };
};

/** Address → the files its page needs beyond the ones every page loads. */
export const routeFiles = (bundle: Record<string, Chunk>, appSource: string): Record<string, string[]> => {
   const sources = pageSources(appSource);
   const filesFor = finder(bundle);
   const out: Record<string, string[]> = {};
   for (const [route, page] of Object.entries(PRELOADED_ROUTES)) {
      const source = sources[page];
      if (!source) throw new Error(`routePreloads: App.tsx has no lazyPage called ${page} (for ${route})`);
      out[route] = filesFor([source, ...(usesWallet(appSource, page) ? [WALLET_STACK] : [])], route);
   }
   return out;
};

type Extra = { when: string; files: string[] };
/** The files of PRELOADED_EXTRAS, each with its question. */
export const extraFiles = (bundle: Record<string, Chunk>): Extra[] => {
   const filesFor = finder(bundle);
   // Their style files, if they ever get one, come with them as always.
   return PRELOADED_EXTRAS.map(({ sources, when }) => ({
      when,
      files: filesFor(sources, 'PRELOADED_EXTRAS').filter((name) => name.endsWith('.js'))
   }));
};

/** The script for index.html. Files are listed once and pointed at by number, to keep it small. */
export const preloadScript = (routes: Record<string, string[]>, base = '/'): string => {
   const files = [...new Set(Object.values(routes).flat())];
   const byNumber = Object.fromEntries(Object.entries(routes).map(([route, names]) => [route, names.map((name) => files.indexOf(name))]));
   return `(function(){var f=${JSON.stringify(files)},r=${JSON.stringify(byNumber)},p=location.pathname.replace(/\\/+$/,'').replace(/^\\/screen\\/[^/]+$/,'/screen');(r.hasOwnProperty(p)?r[p]:[]).forEach(function(i){var l=document.createElement('link');if(/\\.css$/.test(f[i])){l.rel='preload';l.as='style'}else l.rel='modulepreload';l.crossOrigin='';l.href=${JSON.stringify(base)}+f[i];document.head.appendChild(l)})})();`;
};

/** The one for PRELOADED_EXTRAS. */
export const extrasScript = (extras: Extra[], base = '/'): string =>
   `(function(){var p=location.pathname.replace(/\\/+$/,'');function g(f){f.forEach(function(u){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href=${JSON.stringify(base)}+u;document.head.appendChild(l)})}${extras
      .map(({ when, files }) => `if(${when})g(${JSON.stringify(files)});`)
      .join('')}})();`;

export const routePreloadsPlugin = (readApp: () => string): Plugin => ({
   name: 'route-preloads',
   apply: 'build',
   transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
         if (!ctx.bundle) return html;
         const bundle = ctx.bundle as unknown as Record<string, Chunk>;
         const script = preloadScript(routeFiles(bundle, readApp()));
         // After the stylesheet, on purpose: a script there can't run until the stylesheet is in, so these files never
         // compete with it for a slow line. (The browser's "first paint" number reads later on these pages than what
         // people see: it misses the hippo fading in and waits for the font. Filmed: hippo at 2.8 s, 3.0 s before.)
         // The other one before it, on purpose: it is some 12 KB that used to be in the main file, and a card that lies over the page (confirm your
         // email) came while the page itself was still loading. After the stylesheet it came 2 seconds later.
         const start = html.search(/<script[^>]*type="module"/);
         if (start < 0) throw new Error('routePreloads: index.html has no main file to put the small script in front of');
         const extras = `<script>${extrasScript(extraFiles(bundle))}</script>\n      `;
         return { html: html.slice(0, start) + extras + html.slice(start), tags: [{ tag: 'script', children: script, injectTo: 'head' }] };
      }
   }
});
